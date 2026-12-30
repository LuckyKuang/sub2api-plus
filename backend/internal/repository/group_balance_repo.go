package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"

	dbent "github.com/LuckyKuang/sub2api-plus/ent"
	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/lib/pq"
)

// groupBalanceExec 是分组余额 SQL 的最小执行面。*dbent.Client 在 context 携带
// Ent 事务时路由到该事务，*sql.Tx 用于统一扣费事务内的结算，两者签名一致。
type groupBalanceExec interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
}

// groupBalanceActiveGroupSQL 判定分组当前是否可作为分组余额的支出目标：
// 未软删除、启用、且采用余额计费。临时停用或转为订阅计费会暂停新分配，
// 恢复后仍可继续使用尚有效且归属原组的额度。
const groupBalanceActiveGroupSQL = `deleted_at IS NULL AND status = 'active' AND subscription_type <> 'subscription'`

const groupBalanceOnlineHoldSQL = `status = 'reserved' AND left(request_id, 17) <> 'batch_image_hold:'`

type groupBalanceRepository struct {
	client *dbent.Client
}

// NewGroupBalanceRepository 创建分组余额仓储。
func NewGroupBalanceRepository(client *dbent.Client) service.GroupBalanceRepository {
	if client == nil {
		return nil
	}
	return &groupBalanceRepository{client: client}
}

// withTx 在 context 已携带 Ent 事务时直接复用，否则开启并提交一个短事务。
//
// 回调拿到的是事务绑定的执行器：Ent 的客户端本身不感知 context 中的事务，
// 只有 tx.Client() 才把语句送到该事务，行锁与原子提交因此才真正生效。
func (r *groupBalanceRepository) withTx(ctx context.Context, fn func(context.Context, groupBalanceExec) error) error {
	if tx := dbent.TxFromContext(ctx); tx != nil {
		return fn(ctx, tx.Client())
	}
	tx, err := r.client.Tx(ctx)
	if err != nil {
		return err
	}
	txCtx := dbent.NewTxContext(ctx, tx)
	if err := fn(txCtx, tx.Client()); err != nil {
		_ = tx.Rollback()
		return err
	}
	return tx.Commit()
}

func (r *groupBalanceRepository) IssueGrant(ctx context.Context, grant *service.GroupBalanceGrant) (*service.GroupBalanceGrant, error) {
	if grant == nil {
		return nil, errors.New("group balance grant is required")
	}
	if grant.Amount <= 0 {
		return nil, service.ErrGroupBalanceValueInvalid
	}
	var issued service.GroupBalanceGrant
	err := r.withTx(ctx, func(txCtx context.Context, ex groupBalanceExec) error {
		// 分组行共享锁：与软删除的排他行锁串行化，删除先提交时本次发放失败，
		// 发放先提交时删除等待其完成。
		gate, err := ex.QueryContext(txCtx, `
			SELECT grp.is_exclusive, u.restrict_public_groups, EXISTS (
				SELECT 1 FROM user_allowed_groups a WHERE a.user_id = u.id AND a.group_id = grp.id
			)
			FROM (SELECT * FROM groups WHERE id = $1 AND `+groupBalanceActiveGroupSQL+`) grp
			JOIN users u ON u.id = $2 AND u.deleted_at IS NULL
			FOR SHARE OF grp, u
		`, grant.GroupID, grant.UserID)
		if err != nil {
			return err
		}
		active := gate.Next()
		var exclusive, restricted, allowed bool
		if active {
			err = gate.Scan(&exclusive, &restricted, &allowed)
		} else {
			err = gate.Err()
		}
		_ = gate.Close()
		if err != nil {
			return err
		}
		if !active {
			return service.ErrGroupBalanceGroupUnavailable
		}
		if (exclusive || restricted) && !allowed {
			return service.ErrGroupBalanceGroupForbidden
		}

		rows, err := ex.QueryContext(txCtx, `
			INSERT INTO group_balance_grants (
				user_id, group_id, source_redeem_code_id, source_code,
				amount, remaining, reserved, expires_at, created_at, updated_at
			)
			VALUES ($1, $2, $3, $4, $5, $5, 0, $6, clock_timestamp(), clock_timestamp())
			RETURNING id, user_id, group_id, source_redeem_code_id, source_code,
				amount, remaining, reserved, expires_at, created_at
		`, grant.UserID, grant.GroupID, groupBalanceNullableInt64(grant.SourceRedeemCodeID), grant.SourceCode,
			grant.Amount, groupBalanceNullableTime(grant.ExpiresAt))
		if err != nil {
			if isGroupBalanceSourceConflict(err) {
				// 同一兑换码已有发放记录：并发核销或重放，调用方按已核销处理。
				return service.ErrRedeemCodeUsed
			}
			return err
		}
		defer func() { _ = rows.Close() }()
		if !rows.Next() {
			return errors.New("insert group balance grant returned no row")
		}
		issued, err = scanGroupBalanceGrant(rows)
		return err
	})
	if err != nil {
		return nil, err
	}
	return &issued, nil
}

func (r *groupBalanceRepository) Available(ctx context.Context, userID, groupID int64) (float64, error) {
	if r == nil || r.client == nil {
		return 0, service.ErrGroupBalanceServiceUnavailable
	}
	return availableGroupBalanceTx(ctx, r.client, userID, groupID)
}

// AdminLedger 查询指定用户的全部分组余额发放批次，保留已用完、已过期及分组不可用的批次供管理端对账。
func (r *groupBalanceRepository) AdminLedger(ctx context.Context, userID int64) ([]service.GroupBalanceAdminBatch, error) {
	if r == nil || r.client == nil {
		return nil, service.ErrGroupBalanceServiceUnavailable
	}
	const grpActive = "grp.deleted_at IS NULL AND grp.status = 'active' AND grp.subscription_type <> 'subscription'"
	rows, err := r.client.QueryContext(ctx, `
		SELECT g.id, g.group_id, COALESCE(grp.name, ''), grp.i18n,
		       COALESCE(grp.platform, ''),
		       CASE WHEN grp.id IS NOT NULL AND `+grpActive+` THEN true ELSE false END,
		       CASE WHEN grp.subscription_type = 'subscription' THEN 'subscription' ELSE 'balance' END,
		       g.source_redeem_code_id, COALESCE(g.source_code, ''), g.amount, g.remaining, g.reserved,
		       CASE WHEN grp.id IS NOT NULL AND `+grpActive+`
		                  AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp())
		            THEN GREATEST(g.remaining - g.reserved, 0) ELSE 0 END,
		       g.expires_at, g.created_at
		FROM group_balance_grants g
		LEFT JOIN groups grp ON grp.id = g.group_id
		WHERE g.user_id = $1
		ORDER BY g.group_id ASC, g.expires_at ASC NULLS LAST, g.id ASC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make([]service.GroupBalanceAdminBatch, 0, 8)
	for rows.Next() {
		var (
			item    service.GroupBalanceAdminBatch
			i18nRaw []byte
			codeID  sql.NullInt64
			expires sql.NullTime
		)
		if err := rows.Scan(
			&item.ID, &item.GroupID, &item.GroupName, &i18nRaw,
			&item.Platform, &item.GroupAvailable, &item.GroupBillingType,
			&codeID, &item.SourceCode, &item.Amount, &item.Remaining, &item.Reserved,
			&item.Available, &expires, &item.CreatedAt,
		); err != nil {
			return nil, err
		}
		if len(i18nRaw) > 0 {
			_ = json.Unmarshal(i18nRaw, &item.GroupI18n)
		}
		if codeID.Valid {
			v := codeID.Int64
			item.SourceRedeemCodeID = &v
		}
		if expires.Valid {
			t := expires.Time.UTC()
			item.ExpiresAt = &t
		}
		item.CreatedAt = item.CreatedAt.UTC()
		out = append(out, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

// AvailableTotalsByUserIDs 按用户汇总当前可消费的分组余额（与用户端 Summaries 口径一致）。
func (r *groupBalanceRepository) AvailableTotalsByUserIDs(ctx context.Context, userIDs []int64) (map[int64]float64, error) {
	if r == nil || r.client == nil {
		return nil, service.ErrGroupBalanceServiceUnavailable
	}
	out := make(map[int64]float64, len(userIDs))
	if len(userIDs) == 0 {
		return out, nil
	}
	rows, err := r.client.QueryContext(ctx, `
		SELECT g.user_id, COALESCE(SUM(GREATEST(g.remaining - g.reserved, 0)), 0)
		FROM group_balance_grants g
		JOIN groups grp ON grp.id = g.group_id
		WHERE g.user_id = ANY($1)
		  AND g.remaining > g.reserved
		  AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp())
		  AND grp.`+groupBalanceActiveGroupSQL+`
		GROUP BY g.user_id
	`, pq.Array(userIDs))
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	for rows.Next() {
		var userID int64
		var total float64
		if err := rows.Scan(&userID, &total); err != nil {
			return nil, err
		}
		out[userID] = total
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *groupBalanceRepository) Summaries(ctx context.Context, userID int64) ([]service.GroupBalanceSummary, error) {
	if r == nil || r.client == nil {
		return nil, service.ErrGroupBalanceServiceUnavailable
	}
	rows, err := r.client.QueryContext(ctx, `
		SELECT g.group_id, grp.name, grp.i18n, g.id, g.remaining - g.reserved, g.expires_at
		FROM group_balance_grants g
		JOIN groups grp ON grp.id = g.group_id
		WHERE g.user_id = $1
		  AND g.remaining > g.reserved
		  AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp())
		  AND grp.`+groupBalanceActiveGroupSQL+`
		ORDER BY g.group_id ASC, g.expires_at ASC NULLS LAST, g.id ASC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make([]service.GroupBalanceSummary, 0, 4)
	index := make(map[int64]int, 4)
	for rows.Next() {
		var (
			groupID   int64
			name      string
			i18nRaw   []byte
			grantID   int64
			available float64
			expiresAt sql.NullTime
		)
		if err := rows.Scan(&groupID, &name, &i18nRaw, &grantID, &available, &expiresAt); err != nil {
			return nil, err
		}
		pos, ok := index[groupID]
		if !ok {
			summary := service.GroupBalanceSummary{GroupID: groupID, GroupName: name}
			if len(i18nRaw) > 0 {
				_ = json.Unmarshal(i18nRaw, &summary.GroupI18n)
			}
			out = append(out, summary)
			pos = len(out) - 1
			index[groupID] = pos
		}
		batch := service.GroupBalanceBatch{GrantID: grantID, AvailableBalance: available}
		if expiresAt.Valid {
			expiry := expiresAt.Time.UTC()
			batch.ExpiresAt = &expiry
		}
		out[pos].AvailableBalance += available
		out[pos].Batches = append(out[pos].Batches, batch)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *groupBalanceRepository) Reserve(ctx context.Context, params service.GroupBalanceReserveParams) (float64, error) {
	if r == nil || r.client == nil {
		return 0, service.ErrGroupBalanceServiceUnavailable
	}
	var reserved float64
	err := r.withTx(ctx, func(txCtx context.Context, ex groupBalanceExec) error {
		amount, err := reserveGroupBalanceTx(txCtx, ex, params)
		if err != nil {
			return err
		}
		reserved = amount
		return nil
	})
	if err != nil {
		return 0, err
	}
	return reserved, nil
}

func (r *groupBalanceRepository) Release(ctx context.Context, requestID string, apiKeyID int64) error {
	if r == nil || r.client == nil {
		return nil
	}
	return r.withTx(ctx, func(txCtx context.Context, ex groupBalanceExec) error {
		_, err := releaseGroupBalanceTx(txCtx, ex, requestID, apiKeyID)
		return err
	})
}

// Renew extends a live online hold, including during handoff to usage billing.
func (r *groupBalanceRepository) Renew(ctx context.Context, requestID string, apiKeyID int64, maxIdle time.Duration) error {
	_, err := r.client.ExecContext(ctx, `
		UPDATE group_balance_reservations SET updated_at = statement_timestamp()
		WHERE request_id = $1 AND api_key_id = $2 AND `+groupBalanceOnlineHoldSQL+`
		  AND updated_at > statement_timestamp() - make_interval(secs => $3)
	`, requestID, apiKeyID, maxIdle.Seconds())
	return err
}

// ReleaseExpired reclaims abandoned online holds. Batch-image holds have their
// own recovery lifecycle and can outlive an online hold by days.
func (r *groupBalanceRepository) ReleaseExpired(ctx context.Context, maxIdle time.Duration) error {
	rows, err := r.client.QueryContext(ctx, `
		SELECT request_id, api_key_id, statement_timestamp() - make_interval(secs => $1) AS cutoff
		FROM group_balance_reservations
		WHERE `+groupBalanceOnlineHoldSQL+` AND updated_at <= statement_timestamp() - make_interval(secs => $1)
		ORDER BY updated_at
		LIMIT 256
	`, maxIdle.Seconds())
	if err != nil {
		return err
	}
	type owner struct {
		requestID string
		apiKeyID  int64
	}
	expired := make(map[owner]time.Time)
	for rows.Next() {
		var key owner
		var cutoff time.Time
		if err := rows.Scan(&key.requestID, &key.apiKeyID, &cutoff); err != nil {
			_ = rows.Close()
			return err
		}
		expired[key] = cutoff
	}
	err = rows.Err()
	_ = rows.Close()
	if err != nil {
		return err
	}
	var releaseErr error
	for key, cutoff := range expired {
		err := r.withTx(ctx, func(txCtx context.Context, ex groupBalanceExec) error {
			_, err := releaseGroupBalanceBeforeTx(txCtx, ex, key.requestID, key.apiKeyID, &cutoff)
			return err
		})
		releaseErr = errors.Join(releaseErr, err)
		if ctx.Err() != nil {
			break
		}
	}
	return releaseErr
}

func (r *groupBalanceRepository) ExpiriesByRedeemCodeIDs(ctx context.Context, codeIDs []int64) (map[int64]*time.Time, error) {
	out := make(map[int64]*time.Time, len(codeIDs))
	if r == nil || r.client == nil || len(codeIDs) == 0 {
		return out, nil
	}
	rows, err := r.client.QueryContext(ctx, `
		SELECT source_redeem_code_id, expires_at
		FROM group_balance_grants
		WHERE source_redeem_code_id = ANY($1)
	`, pq.Array(codeIDs))
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	for rows.Next() {
		var (
			codeID    int64
			expiresAt sql.NullTime
		)
		if err := rows.Scan(&codeID, &expiresAt); err != nil {
			return nil, err
		}
		if expiresAt.Valid {
			expiry := expiresAt.Time.UTC()
			out[codeID] = &expiry
		} else {
			out[codeID] = nil
		}
	}
	return out, rows.Err()
}

// availableGroupBalanceTx 返回用户在某分组当前可用（未过期、未占用）的金额。
// 分组当前不可作为支出目标时返回 0，使停用、删除或转为订阅计费立即停止新支出。
func availableGroupBalanceTx(ctx context.Context, ex groupBalanceExec, userID, groupID int64) (float64, error) {
	rows, err := ex.QueryContext(ctx, `
		SELECT COALESCE(SUM(g.remaining - g.reserved), 0)
		FROM group_balance_grants g
		JOIN groups grp ON grp.id = g.group_id
		WHERE g.user_id = $1 AND g.group_id = $2
		  AND g.remaining > g.reserved
		  AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp())
		  AND grp.`+groupBalanceActiveGroupSQL+`
	`, userID, groupID)
	if err != nil {
		return 0, err
	}
	defer func() { _ = rows.Close() }()
	if !rows.Next() {
		return 0, nil
	}
	var available float64
	if err := rows.Scan(&available); err != nil {
		return 0, err
	}
	return available, rows.Err()
}

// reserveGroupBalanceTx 按到期时间升序（同到期时刻按记录 ID，永久批次最后）
// 从用户在该组的批次中预留至多 Amount，返回实际预留金额。
//
// 分组行取共享锁：软删除持有排他行锁，因此删除先提交时本次预留必然读到已删除
// 状态并失败，本次预留先提交时删除等待其完成，两者按提交顺序生效。
func reserveGroupBalanceTx(ctx context.Context, ex groupBalanceExec, params service.GroupBalanceReserveParams) (float64, error) {
	requestID := strings.TrimSpace(params.RequestID)
	if requestID == "" || params.UserID <= 0 || params.GroupID <= 0 {
		return 0, nil
	}
	if params.Amount <= 0 {
		return 0, nil
	}

	gate, err := ex.QueryContext(ctx, `
		SELECT 1 FROM groups WHERE id = $1 AND `+groupBalanceActiveGroupSQL+` FOR SHARE
	`, params.GroupID)
	if err != nil {
		return 0, err
	}
	active := gate.Next()
	gateErr := gate.Err()
	_ = gate.Close()
	if gateErr != nil {
		return 0, gateErr
	}
	if !active {
		return 0, nil
	}

	rows, err := ex.QueryContext(ctx, `
		SELECT id, remaining - reserved
		FROM group_balance_grants
		WHERE user_id = $1 AND group_id = $2
		  AND remaining > reserved
		  AND (expires_at IS NULL OR expires_at > clock_timestamp())
		ORDER BY expires_at ASC NULLS LAST, id ASC
		FOR UPDATE
	`, params.UserID, params.GroupID)
	if err != nil {
		return 0, err
	}

	type grantRow struct {
		id        int64
		available float64
	}
	grants := make([]grantRow, 0, 4)
	for rows.Next() {
		var row grantRow
		if err := rows.Scan(&row.id, &row.available); err != nil {
			_ = rows.Close()
			return 0, err
		}
		grants = append(grants, row)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return 0, err
	}
	_ = rows.Close()

	need := params.Amount
	var reserved float64
	for _, grant := range grants {
		if need <= 0 {
			break
		}
		take := grant.available
		if take > need {
			take = need
		}
		if take <= 0 {
			continue
		}
		upsert, err := ex.QueryContext(ctx, `
			INSERT INTO group_balance_reservations (
				request_id, api_key_id, user_id, group_id, grant_id, amount, created_at, updated_at
			)
			VALUES ($1, $2, $3, $4, $5, $6, clock_timestamp(), clock_timestamp())
			ON CONFLICT (request_id, api_key_id, grant_id) DO UPDATE
			SET amount = group_balance_reservations.amount + EXCLUDED.amount,
				updated_at = clock_timestamp()
			WHERE group_balance_reservations.status = 'reserved'
			RETURNING id
		`, requestID, params.APIKeyID, params.UserID, params.GroupID, grant.id, take)
		if err != nil {
			return 0, err
		}
		applied := upsert.Next()
		upsertErr := upsert.Err()
		_ = upsert.Close()
		if upsertErr != nil {
			return 0, upsertErr
		}
		if !applied {
			// 该批次上同一请求的预留已是终态，不再追加。
			continue
		}
		if _, err := ex.ExecContext(ctx, `
			UPDATE group_balance_grants
			SET reserved = reserved + $1, updated_at = clock_timestamp()
			WHERE id = $2
		`, take, grant.id); err != nil {
			return 0, err
		}
		reserved += take
		need -= take
	}
	return reserved, nil
}

// settleGroupBalanceTx 在扣费事务内按已确认的预留分配扣减分组余额，返回分组承担
// 的金额与释放回原批次的未使用金额。未预留的金额不会使用分组资金。
func settleGroupBalanceTx(ctx context.Context, ex groupBalanceExec, requestID string, apiKeyID, userID int64, amount float64) (service.GroupBalanceSettlement, error) {
	var settlement service.GroupBalanceSettlement
	requestID = strings.TrimSpace(requestID)
	if requestID == "" || userID <= 0 || amount < 0 {
		return settlement, nil
	}

	rows, err := ex.QueryContext(ctx, `
		SELECT id, grant_id, amount
		FROM group_balance_reservations
		WHERE request_id = $1 AND api_key_id = $2 AND user_id = $3 AND status = 'reserved'
		ORDER BY id ASC
		FOR UPDATE
	`, requestID, apiKeyID, userID)
	if err != nil {
		return settlement, err
	}

	type reservationRow struct {
		id      int64
		grantID int64
		amount  float64
	}
	reservations := make([]reservationRow, 0, 4)
	for rows.Next() {
		var row reservationRow
		if err := rows.Scan(&row.id, &row.grantID, &row.amount); err != nil {
			_ = rows.Close()
			return settlement, err
		}
		reservations = append(reservations, row)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return settlement, err
	}
	_ = rows.Close()

	need := amount
	for _, reservation := range reservations {
		used := reservation.amount
		if need < used {
			used = need
		}
		if used < 0 {
			used = 0
		}
		if _, err := ex.ExecContext(ctx, `
			UPDATE group_balance_grants
			SET remaining = remaining - $1,
				reserved = reserved - $2,
				updated_at = clock_timestamp()
			WHERE id = $3
		`, used, reservation.amount, reservation.grantID); err != nil {
			return settlement, err
		}
		if _, err := ex.ExecContext(ctx, `
			UPDATE group_balance_reservations
			SET settled_amount = $1, status = 'settled', updated_at = clock_timestamp()
			WHERE id = $2
		`, used, reservation.id); err != nil {
			return settlement, err
		}
		settlement.GroupAmount += used
		settlement.ReleasedAmount += reservation.amount - used
		settlement.ReservedAmount += reservation.amount
		need -= used
		if need <= 0 {
			need = 0
		}
	}
	return settlement, nil
}

// releaseGroupBalanceTx 释放一次预留仍未结算的部分并返回释放金额，幂等。
func releaseGroupBalanceTx(ctx context.Context, ex groupBalanceExec, requestID string, apiKeyID int64) (float64, error) {
	return releaseGroupBalanceBeforeTx(ctx, ex, requestID, apiKeyID, nil)
}

func releaseGroupBalanceBeforeTx(ctx context.Context, ex groupBalanceExec, requestID string, apiKeyID int64, cutoff *time.Time) (float64, error) {
	requestID = strings.TrimSpace(requestID)
	if requestID == "" {
		return 0, nil
	}
	rows, err := ex.QueryContext(ctx, `
		SELECT id, grant_id, amount
		FROM group_balance_reservations
		WHERE request_id = $1 AND api_key_id = $2 AND status = 'reserved'
		  AND ($3::timestamptz IS NULL OR updated_at <= $3)
		ORDER BY id ASC
		FOR UPDATE
	`, requestID, apiKeyID, cutoff)
	if err != nil {
		return 0, err
	}
	type reservationRow struct {
		id      int64
		grantID int64
		amount  float64
	}
	reservations := make([]reservationRow, 0, 4)
	for rows.Next() {
		var row reservationRow
		if err := rows.Scan(&row.id, &row.grantID, &row.amount); err != nil {
			_ = rows.Close()
			return 0, err
		}
		reservations = append(reservations, row)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return 0, err
	}
	_ = rows.Close()

	var released float64
	for _, reservation := range reservations {
		if _, err := ex.ExecContext(ctx, `
			UPDATE group_balance_grants
			SET reserved = reserved - $1, updated_at = clock_timestamp()
			WHERE id = $2
		`, reservation.amount, reservation.grantID); err != nil {
			return 0, err
		}
		if _, err := ex.ExecContext(ctx, `
			UPDATE group_balance_reservations
			SET status = 'released', updated_at = clock_timestamp()
			WHERE id = $1
		`, reservation.id); err != nil {
			return 0, err
		}
		released += reservation.amount
	}
	return released, nil
}

func scanGroupBalanceGrant(rows *sql.Rows) (service.GroupBalanceGrant, error) {
	var (
		grant              service.GroupBalanceGrant
		sourceRedeemCodeID sql.NullInt64
		expiresAt          sql.NullTime
	)
	err := rows.Scan(
		&grant.ID, &grant.UserID, &grant.GroupID, &sourceRedeemCodeID, &grant.SourceCode,
		&grant.Amount, &grant.Remaining, &grant.Reserved, &expiresAt, &grant.CreatedAt,
	)
	if err != nil {
		return grant, err
	}
	if sourceRedeemCodeID.Valid {
		id := sourceRedeemCodeID.Int64
		grant.SourceRedeemCodeID = &id
	}
	if expiresAt.Valid {
		expiry := expiresAt.Time.UTC()
		grant.ExpiresAt = &expiry
	}
	grant.CreatedAt = grant.CreatedAt.UTC()
	return grant, nil
}

func isGroupBalanceSourceConflict(err error) bool {
	if err == nil {
		return false
	}
	// 只按唯一索引名判定，避免把其他唯一冲突误报为重复核销。
	var pqErr *pq.Error
	if errors.As(err, &pqErr) {
		return pqErr.Code == "23505" && pqErr.Constraint == "idx_group_balance_grants_source_redeem_code"
	}
	return strings.Contains(err.Error(), "idx_group_balance_grants_source_redeem_code")
}

func groupBalanceNullableInt64(v *int64) any {
	if v == nil {
		return nil
	}
	return *v
}

func groupBalanceNullableTime(v *time.Time) any {
	if v == nil {
		return nil
	}
	return v.UTC()
}

// GroupBalanceGroupAvailable 供计费准入判断使用的分组可用余额读取入口。
// group 为 nil 或采用订阅计费时返回 0，调用方沿用原通用余额规则。
func GroupBalanceGroupAvailable(ctx context.Context, ex groupBalanceExec, userID int64, group *service.Group) (float64, error) {
	if ex == nil || group == nil || userID <= 0 || group.ID <= 0 {
		return 0, nil
	}
	if group.IsSubscriptionType() {
		return 0, nil
	}
	return availableGroupBalanceTx(ctx, ex, userID, group.ID)
}
