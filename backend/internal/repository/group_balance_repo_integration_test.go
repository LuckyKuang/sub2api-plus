//go:build integration

package repository

import (
	"context"
	"fmt"
	"sync"
	"testing"
	"time"

	dbent "github.com/LuckyKuang/sub2api-plus/ent"
	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/stretchr/testify/require"
)

// groupBalanceTestUser 创建一个独立用户，避免跨用例串数据。
func groupBalanceTestUser(t *testing.T, ctx context.Context, client *dbent.Client) int64 {
	t.Helper()
	user, err := client.User.Create().
		SetEmail(fmt.Sprintf("group-balance-%d-%d@example.com", time.Now().UnixNano(), testCounter())).
		SetPasswordHash("test-password-hash").
		Save(ctx)
	require.NoError(t, err)
	// 硬删除夹具：分组余额表没有外键级联，留存量会干扰其他套件对分组与用户的统计断言。
	t.Cleanup(func() {
		cleanupCtx := context.Background()
		_, _ = integrationDB.ExecContext(cleanupCtx, `DELETE FROM group_balance_reservations WHERE user_id = $1`, user.ID)
		_, _ = integrationDB.ExecContext(cleanupCtx, `DELETE FROM group_balance_grants WHERE user_id = $1`, user.ID)
		_, _ = integrationDB.ExecContext(cleanupCtx, `DELETE FROM users WHERE id = $1`, user.ID)
	})
	return user.ID
}

func groupBalanceTestGroup(t *testing.T, ctx context.Context, client *dbent.Client, subscriptionType string) int64 {
	t.Helper()
	group, err := client.Group.Create().
		SetName(fmt.Sprintf("group-balance-%d-%d", time.Now().UnixNano(), testCounter())).
		SetStatus(service.StatusActive).
		SetSubscriptionType(subscriptionType).
		Save(ctx)
	require.NoError(t, err)
	t.Cleanup(func() {
		cleanupCtx := context.Background()
		_, _ = integrationDB.ExecContext(cleanupCtx, `DELETE FROM group_balance_reservations WHERE group_id = $1`, group.ID)
		_, _ = integrationDB.ExecContext(cleanupCtx, `DELETE FROM group_balance_grants WHERE group_id = $1`, group.ID)
		_, _ = integrationDB.ExecContext(cleanupCtx, `DELETE FROM groups WHERE id = $1`, group.ID)
	})
	return group.ID
}

func testCounter() int64 {
	return time.Now().UnixNano() % 1_000_000
}

func issueGroupBalanceGrant(t *testing.T, repo service.GroupBalanceRepository, userID, groupID int64, amount float64, expiresAt *time.Time) *service.GroupBalanceGrant {
	t.Helper()
	grant, err := repo.IssueGrant(context.Background(), &service.GroupBalanceGrant{
		UserID:     userID,
		GroupID:    groupID,
		SourceCode: "TEST-CODE",
		Amount:     amount,
		ExpiresAt:  expiresAt,
	})
	require.NoError(t, err)
	return grant
}

// Public access and explicit grants allow redemption. Exclusive groups and a
// public-group restriction deny redemption and leave the code unused.
func TestGroupBalanceRedemptionChecksCurrentAccess(t *testing.T) {
	ctx := context.Background()
	client := testEntClient(t)
	repo := NewGroupBalanceRepository(client)
	codes := NewRedeemCodeRepository(client)
	redeem := service.NewRedeemService(codes, NewUserRepository(client, integrationDB), nil, nil, nil, client, nil, nil, repo)
	for _, tc := range []struct {
		name                               string
		exclusive, restricted, grant, okay bool
	}{
		{name: "public", okay: true},
		{name: "exclusive denied", exclusive: true},
		{name: "exclusive allowed", exclusive: true, grant: true, okay: true},
		{name: "restricted denied", restricted: true},
		{name: "restricted allowed", restricted: true, grant: true, okay: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			userID := groupBalanceTestUser(t, ctx, client)
			groupID := groupBalanceTestGroup(t, ctx, client, service.SubscriptionTypeStandard)
			require.NoError(t, client.Group.UpdateOneID(groupID).SetIsExclusive(tc.exclusive).Exec(ctx))
			update := client.User.UpdateOneID(userID).SetRestrictPublicGroups(tc.restricted)
			if tc.grant {
				update.AddAllowedGroupIDs(groupID)
				t.Cleanup(func() {
					require.NoError(t, client.User.UpdateOneID(userID).RemoveAllowedGroupIDs(groupID).Exec(ctx))
				})
			}
			require.NoError(t, update.Exec(ctx))
			code := &service.RedeemCode{Code: fmt.Sprintf("group-%d", userID), Type: service.RedeemTypeGroupBalance,
				Status: service.StatusUnused, Value: 1, GroupID: &groupID}
			require.NoError(t, codes.Create(ctx, code))
			t.Cleanup(func() { require.NoError(t, codes.Delete(ctx, code.ID)) })
			_, err := redeem.Redeem(ctx, userID, code.Code)
			if tc.okay {
				require.NoError(t, err)
				stored, err := codes.GetByID(ctx, code.ID)
				require.NoError(t, err)
				require.Equal(t, service.StatusUsed, stored.Status)
				available, err := repo.Available(ctx, userID, groupID)
				require.NoError(t, err)
				require.Equal(t, 1.0, available)
			} else {
				require.ErrorIs(t, err, service.ErrGroupBalanceGroupForbidden)
				stored, err := codes.GetByID(ctx, code.ID)
				require.NoError(t, err)
				require.Equal(t, service.StatusUnused, stored.Status)
				available, err := repo.Available(ctx, userID, groupID)
				require.NoError(t, err)
				require.Zero(t, available)
			}
		})
	}
}

// Zero-cost capture releases both sources. A failed over-capture keeps both
// holds intact, and replay leaves the restored balance unchanged.
func TestGroupBalanceBatchImageCaptureReleasesUnusedFunds(t *testing.T) {
	ctx := context.Background()
	client := testEntClient(t)
	groups := NewGroupBalanceRepository(client)
	billing := NewUsageBillingRepository(client, integrationDB)
	userID := groupBalanceTestUser(t, ctx, client)
	require.NoError(t, client.User.UpdateOneID(userID).SetBalance(10).Exec(ctx))
	key := mustCreateApiKey(t, client, &service.APIKey{
		UserID: userID, Key: fmt.Sprintf("sk-group-batch-%d", userID), Name: "group-batch",
	})
	t.Cleanup(func() {
		cleanupCtx := context.Background()
		_, err := integrationDB.ExecContext(cleanupCtx, "DELETE FROM usage_billing_dedup WHERE api_key_id = $1", key.ID)
		require.NoError(t, err)
		_, err = integrationDB.ExecContext(cleanupCtx, "DELETE FROM api_keys WHERE id = $1", key.ID)
		require.NoError(t, err)
	})
	groupID := groupBalanceTestGroup(t, ctx, client, service.SubscriptionTypeStandard)
	issueGroupBalanceGrant(t, groups, userID, groupID, 3, nil)
	batchID := fmt.Sprintf("group-batch-%d", userID)
	holdID := service.BatchImageHoldRequestID(batchID)
	hold := service.BatchImageBalanceHoldCommand{RequestID: holdID, APIKeyID: key.ID, UserID: userID, BatchID: batchID,
		GroupID: groupID, GroupReservationID: holdID, HoldAmount: 5}
	result, err := billing.ReserveBatchImageBalance(ctx, &hold)
	require.NoError(t, err)
	require.True(t, result.Applied)
	user, err := client.User.Get(ctx, userID)
	require.NoError(t, err)
	require.Equal(t, 8.0, user.Balance)
	capture := hold
	capture.RequestID = service.BatchImageCaptureRequestID(batchID)
	capture.RequestFingerprint = ""
	capture.ActualAmount = 6
	_, err = billing.CaptureBatchImageBalance(ctx, &capture)
	require.Error(t, err)
	available, err := groups.Available(ctx, userID, groupID)
	require.NoError(t, err)
	require.Zero(t, available)
	capture.RequestFingerprint = ""
	capture.ActualAmount = 0
	for i := 0; i < 2; i++ {
		result, err := billing.CaptureBatchImageBalance(ctx, &capture)
		require.NoError(t, err)
		require.Equal(t, i == 0, result.Applied)
		user, err := client.User.Get(ctx, userID)
		require.NoError(t, err)
		require.Equal(t, 10.0, user.Balance)
		available, err := groups.Available(ctx, userID, groupID)
		require.NoError(t, err)
		require.Equal(t, 3.0, available)
	}
}

// An abandoned hold becomes available again. Renewal keeps an active online
// hold alive, batch holds keep their own lifecycle, and a replay releases nothing.
func TestGroupBalanceRecoveryReleasesOnlyAbandonedOnlineHolds(t *testing.T) {
	ctx := context.Background()
	client := testEntClient(t)
	repo := NewGroupBalanceRepository(client)
	userID := groupBalanceTestUser(t, ctx, client)
	groupID := groupBalanceTestGroup(t, ctx, client, service.SubscriptionTypeStandard)
	issueGroupBalanceGrant(t, repo, userID, groupID, 15, nil)
	batchID := service.BatchImageHoldRequestID(fmt.Sprint(userID))
	for _, id := range []string{"abandoned", "active", batchID} {
		amount, err := repo.Reserve(ctx, service.GroupBalanceReserveParams{UserID: userID, GroupID: groupID, RequestID: id, APIKeyID: userID, Amount: 5})
		require.NoError(t, err)
		require.Equal(t, 5.0, amount)
	}
	_, err := client.ExecContext(ctx, `UPDATE group_balance_reservations SET updated_at = NOW() - interval '20 minutes'
		WHERE user_id = $1 AND request_id <> 'active'`, userID)
	require.NoError(t, err)
	_, err = client.ExecContext(ctx, `UPDATE group_balance_reservations SET updated_at = NOW() - interval '10 minutes'
		WHERE user_id = $1 AND request_id = 'active'`, userID)
	require.NoError(t, err)
	require.NoError(t, repo.Renew(ctx, "active", userID, 15*time.Minute))
	require.NoError(t, repo.Renew(ctx, "abandoned", userID, 15*time.Minute))
	for i := 0; i < 2; i++ {
		require.NoError(t, repo.ReleaseExpired(ctx, 15*time.Minute))
		available, err := repo.Available(ctx, userID, groupID)
		require.NoError(t, err)
		require.Equal(t, 5.0, available)
	}
	require.NoError(t, repo.Release(ctx, "active", userID))
	available, err := repo.Available(ctx, userID, groupID)
	require.NoError(t, err)
	require.Equal(t, 10.0, available, "batch funds remain held")
}

// 需求：按到期时间升序分配有限期批次，同一到期时刻按记录 ID 升序，永久批次排在最后。
// 场景：早到期 2、晚到期 3、永久 2 的可用余额，预留 8 时全部占用。
func TestGroupBalanceReserveAllocatesByExpiryThenPermanent(t *testing.T) {
	ctx := context.Background()
	client := testEntClient(t)
	repo := NewGroupBalanceRepository(client)

	userID := groupBalanceTestUser(t, ctx, client)
	groupID := groupBalanceTestGroup(t, ctx, client, service.SubscriptionTypeStandard)

	now := time.Now().UTC()
	early := now.Add(24 * time.Hour)
	late := now.Add(72 * time.Hour)
	earlyGrant := issueGroupBalanceGrant(t, repo, userID, groupID, 2, &early)
	lateGrant := issueGroupBalanceGrant(t, repo, userID, groupID, 3, &late)
	permanentGrant := issueGroupBalanceGrant(t, repo, userID, groupID, 2, nil)

	reserved, err := repo.Reserve(ctx, service.GroupBalanceReserveParams{
		UserID:    userID,
		GroupID:   groupID,
		RequestID: "gb-order-1",
		APIKeyID:  11,
		Amount:    8,
	})
	require.NoError(t, err)
	require.InDelta(t, 7, reserved, 1e-9, "reservation must stop at the total available amount")

	settlement, err := settleGroupBalance(ctx, client, "gb-order-1", 11, userID, 8)
	require.NoError(t, err)
	require.InDelta(t, 7, settlement.GroupAmount, 1e-9)
	require.InDelta(t, 0, settlement.ReleasedAmount, 1e-9)

	// 每个批次都被扣尽，说明分配覆盖了三笔且没有遗漏。
	require.InDelta(t, 0, remainingOfGrant(t, ctx, client, earlyGrant.ID), 1e-9)
	require.InDelta(t, 0, remainingOfGrant(t, ctx, client, lateGrant.ID), 1e-9)
	require.InDelta(t, 0, remainingOfGrant(t, ctx, client, permanentGrant.ID), 1e-9)

	available, err := repo.Available(ctx, userID, groupID)
	require.NoError(t, err)
	require.InDelta(t, 0, available, 1e-9)
}

// 需求：实际费用低于预留时，未使用部分释放回原批次。
func TestGroupBalanceSettleReleasesUnusedAmount(t *testing.T) {
	ctx := context.Background()
	client := testEntClient(t)
	repo := NewGroupBalanceRepository(client)

	userID := groupBalanceTestUser(t, ctx, client)
	groupID := groupBalanceTestGroup(t, ctx, client, service.SubscriptionTypeStandard)
	grant := issueGroupBalanceGrant(t, repo, userID, groupID, 10, nil)

	reserved, err := repo.Reserve(ctx, service.GroupBalanceReserveParams{
		UserID: userID, GroupID: groupID, RequestID: "gb-release-unused", APIKeyID: 12, Amount: 4,
	})
	require.NoError(t, err)
	require.InDelta(t, 4, reserved, 1e-9)

	settlement, err := settleGroupBalance(ctx, client, "gb-release-unused", 12, userID, 3)
	require.NoError(t, err)
	require.InDelta(t, 3, settlement.GroupAmount, 1e-9)
	require.InDelta(t, 1, settlement.ReleasedAmount, 1e-9)

	require.InDelta(t, 7, remainingOfGrant(t, ctx, client, grant.ID), 1e-9)
	available, err := repo.Available(ctx, userID, groupID)
	require.NoError(t, err)
	require.InDelta(t, 7, available, 1e-9)
}

// 需求：结算金额超过分组预留时，分组部分最多等于已确认的预留。
func TestGroupBalanceSettleCapsAtReservation(t *testing.T) {
	ctx := context.Background()
	client := testEntClient(t)
	repo := NewGroupBalanceRepository(client)

	userID := groupBalanceTestUser(t, ctx, client)
	groupID := groupBalanceTestGroup(t, ctx, client, service.SubscriptionTypeStandard)
	grant := issueGroupBalanceGrant(t, repo, userID, groupID, 10, nil)

	_, err := repo.Reserve(ctx, service.GroupBalanceReserveParams{
		UserID: userID, GroupID: groupID, RequestID: "gb-cap", APIKeyID: 13, Amount: 4,
	})
	require.NoError(t, err)

	settlement, err := settleGroupBalance(ctx, client, "gb-cap", 13, userID, 5)
	require.NoError(t, err)
	require.InDelta(t, 4, settlement.GroupAmount, 1e-9, "group funds must not exceed the confirmed reservation")
	require.InDelta(t, 6, remainingOfGrant(t, ctx, client, grant.ID), 1e-9)
}

// 需求：预留被释放后金额回到原批次，重复释放幂等。
func TestGroupBalanceReleaseIsIdempotent(t *testing.T) {
	ctx := context.Background()
	client := testEntClient(t)
	repo := NewGroupBalanceRepository(client)

	userID := groupBalanceTestUser(t, ctx, client)
	groupID := groupBalanceTestGroup(t, ctx, client, service.SubscriptionTypeStandard)
	issueGroupBalanceGrant(t, repo, userID, groupID, 5, nil)

	_, err := repo.Reserve(ctx, service.GroupBalanceReserveParams{
		UserID: userID, GroupID: groupID, RequestID: "gb-idem", APIKeyID: 14, Amount: 5,
	})
	require.NoError(t, err)

	available, err := repo.Available(ctx, userID, groupID)
	require.NoError(t, err)
	require.InDelta(t, 0, available, 1e-9)

	require.NoError(t, repo.Release(ctx, "gb-idem", 14))
	require.NoError(t, repo.Release(ctx, "gb-idem", 14))

	available, err = repo.Available(ctx, userID, groupID)
	require.NoError(t, err)
	require.InDelta(t, 5, available, 1e-9, "released funds return exactly once")
}

// 需求：账务时刻达到到期时间后停止新分配，过期金额不会加入通用余额。
func TestGroupBalanceExpiredGrantIsNotAllocatable(t *testing.T) {
	ctx := context.Background()
	client := testEntClient(t)
	repo := NewGroupBalanceRepository(client)

	userID := groupBalanceTestUser(t, ctx, client)
	groupID := groupBalanceTestGroup(t, ctx, client, service.SubscriptionTypeStandard)
	past := time.Now().UTC().Add(-time.Minute)
	issueGroupBalanceGrant(t, repo, userID, groupID, 5, &past)

	available, err := repo.Available(ctx, userID, groupID)
	require.NoError(t, err)
	require.InDelta(t, 0, available, 1e-9)

	reserved, err := repo.Reserve(ctx, service.GroupBalanceReserveParams{
		UserID: userID, GroupID: groupID, RequestID: "gb-expired", APIKeyID: 15, Amount: 5,
	})
	require.NoError(t, err)
	require.InDelta(t, 0, reserved, 1e-9)
}

// 需求：分组删除后，该组余额不可用于新支出，且历史记录保留。
func TestGroupBalanceDeletedGroupStopsSpending(t *testing.T) {
	ctx := context.Background()
	client := testEntClient(t)
	repo := NewGroupBalanceRepository(client)

	userID := groupBalanceTestUser(t, ctx, client)
	groupID := groupBalanceTestGroup(t, ctx, client, service.SubscriptionTypeStandard)
	issueGroupBalanceGrant(t, repo, userID, groupID, 5, nil)

	require.NoError(t, client.Group.UpdateOneID(groupID).SetDeletedAt(time.Now().UTC()).Exec(ctx))

	available, err := repo.Available(ctx, userID, groupID)
	require.NoError(t, err)
	require.InDelta(t, 0, available, 1e-9)

	reserved, err := repo.Reserve(ctx, service.GroupBalanceReserveParams{
		UserID: userID, GroupID: groupID, RequestID: "gb-deleted", APIKeyID: 16, Amount: 5,
	})
	require.NoError(t, err)
	require.InDelta(t, 0, reserved, 1e-9)

	// 已发放记录保留，供对账与历史展示。
	var count int
	require.NoError(t, integrationDB.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM group_balance_grants WHERE user_id = $1 AND group_id = $2`,
		userID, groupID).Scan(&count))
	require.Equal(t, 1, count)
}

// 需求：并发请求同一组最后的可用金额时至多一个确认预留，不产生超卖。
func TestGroupBalanceConcurrentReserveDoesNotOversell(t *testing.T) {
	ctx := context.Background()
	client := testEntClient(t)
	repo := NewGroupBalanceRepository(client)

	userID := groupBalanceTestUser(t, ctx, client)
	groupID := groupBalanceTestGroup(t, ctx, client, service.SubscriptionTypeStandard)
	issueGroupBalanceGrant(t, repo, userID, groupID, 5, nil)

	var wg sync.WaitGroup
	results := make([]float64, 2)
	errs := make([]error, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(index int) {
			defer wg.Done()
			results[index], errs[index] = repo.Reserve(ctx, service.GroupBalanceReserveParams{
				UserID:    userID,
				GroupID:   groupID,
				RequestID: fmt.Sprintf("gb-race-%d", index),
				APIKeyID:  int64(20 + index),
				Amount:    5,
			})
		}(i)
	}
	wg.Wait()

	for _, err := range errs {
		require.NoError(t, err)
	}
	require.InDelta(t, 5, results[0]+results[1], 1e-9, "the last 5 must be reserved at most once")
}

// 需求：同一兑换码最多发放一次分组余额。
func TestGroupBalanceIssueGrantIsUniquePerRedeemCode(t *testing.T) {
	ctx := context.Background()
	client := testEntClient(t)
	repo := NewGroupBalanceRepository(client)

	userID := groupBalanceTestUser(t, ctx, client)
	groupID := groupBalanceTestGroup(t, ctx, client, service.SubscriptionTypeStandard)
	// 每次运行使用不同的兑换码标识，避免重复执行时命中上一次发放。
	codeID := time.Now().UnixNano()

	_, err := repo.IssueGrant(ctx, &service.GroupBalanceGrant{
		UserID: userID, GroupID: groupID, SourceRedeemCodeID: &codeID, SourceCode: "DUP-CODE", Amount: 3,
	})
	require.NoError(t, err)

	_, err = repo.IssueGrant(ctx, &service.GroupBalanceGrant{
		UserID: userID, GroupID: groupID, SourceRedeemCodeID: &codeID, SourceCode: "DUP-CODE", Amount: 3,
	})
	require.ErrorIs(t, err, service.ErrRedeemCodeUsed)

	available, err := repo.Available(ctx, userID, groupID)
	require.NoError(t, err)
	require.InDelta(t, 3, available, 1e-9, "a replayed redemption must not double the grant")
}

// 需求：分组余额查询以当前访问主体限定数据，只返回有效且未占用的金额。
func TestGroupBalanceSummariesScopedToUser(t *testing.T) {
	ctx := context.Background()
	client := testEntClient(t)
	repo := NewGroupBalanceRepository(client)

	ownerID := groupBalanceTestUser(t, ctx, client)
	otherID := groupBalanceTestUser(t, ctx, client)
	groupID := groupBalanceTestGroup(t, ctx, client, service.SubscriptionTypeStandard)
	issueGroupBalanceGrant(t, repo, ownerID, groupID, 6, nil)
	issueGroupBalanceGrant(t, repo, otherID, groupID, 9, nil)

	_, err := repo.Reserve(ctx, service.GroupBalanceReserveParams{
		UserID: ownerID, GroupID: groupID, RequestID: "gb-summary", APIKeyID: 30, Amount: 2,
	})
	require.NoError(t, err)

	summaries, err := repo.Summaries(ctx, ownerID)
	require.NoError(t, err)
	require.Len(t, summaries, 1)
	require.Equal(t, groupID, summaries[0].GroupID)
	require.InDelta(t, 4, summaries[0].AvailableBalance, 1e-9, "available excludes the reserved amount")
	require.NotEmpty(t, summaries[0].GroupName)
	require.Len(t, summaries[0].Batches, 1)
	require.Nil(t, summaries[0].Batches[0].ExpiresAt, "permanent batches have no expiry")
}

func remainingOfGrant(t *testing.T, ctx context.Context, client *dbent.Client, grantID int64) float64 {
	t.Helper()
	rows, err := client.QueryContext(ctx, `SELECT remaining FROM group_balance_grants WHERE id = $1`, grantID)
	require.NoError(t, err)
	defer func() { _ = rows.Close() }()
	require.True(t, rows.Next(), "grant %d must exist", grantID)
	var remaining float64
	require.NoError(t, rows.Scan(&remaining))
	return remaining
}

// settleGroupBalance 在独立事务内结算，模拟扣费事务中的分组资金处理。
func settleGroupBalance(ctx context.Context, client *dbent.Client, requestID string, apiKeyID, userID int64, amount float64) (service.GroupBalanceSettlement, error) {
	tx, err := client.Tx(ctx)
	if err != nil {
		return service.GroupBalanceSettlement{}, err
	}
	settlement, err := settleGroupBalanceTx(ctx, tx.Client(), requestID, apiKeyID, userID, amount)
	if err != nil {
		_ = tx.Rollback()
		return settlement, err
	}
	if err := tx.Commit(); err != nil {
		return settlement, err
	}
	return settlement, nil
}
