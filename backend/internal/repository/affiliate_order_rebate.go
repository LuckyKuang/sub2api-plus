package repository

import (
	"context"

	dbent "github.com/LuckyKuang/sub2api-plus/ent"
	"github.com/shopspring/decimal"
)

func (r *affiliateRepository) LockOrderRebateQuota(ctx context.Context, orderID int64) error {
	client := clientFromContext(ctx, r.client)
	_, err := client.ExecContext(ctx, `
SELECT a.user_id FROM user_affiliates a
JOIN user_affiliate_ledger l ON l.user_id = a.user_id
WHERE l.source_order_id = $1 AND l.action = 'accrue' AND l.strict_order_rebate
FOR UPDATE OF a`, orderID)
	return err
}

// consumeAffiliateOrderQuota attributes a completed payout after debiting the
// aggregate, under the same affiliate row lock. Use legacy quota first and then
// the oldest available order credits. Credits held for refunds stay assigned.
func consumeAffiliateOrderQuota(ctx context.Context, client *dbent.Client, userID int64, amount float64) error {
	_, err := client.ExecContext(ctx, `
WITH open AS (
    SELECT l.id, l.available_amount, COALESCE(po.status IN ('REFUNDING', 'REFUND_PENDING'), false) AS held
    FROM user_affiliate_ledger l LEFT JOIN payment_orders po ON po.id = l.source_order_id
    WHERE l.user_id = $1 AND l.strict_order_rebate AND l.action = 'accrue' AND l.available_amount > 0
), budget AS (
    SELECT LEAST($2::numeric, GREATEST(COALESCE((SELECT SUM(available_amount) FROM open), 0) - aff_quota, 0)) AS spend
    FROM user_affiliates WHERE user_id = $1
), fifo AS (
    SELECT id, available_amount, SUM(available_amount) OVER (ORDER BY id) - available_amount AS older
    FROM open WHERE NOT held
)
UPDATE user_affiliate_ledger l
SET available_amount = l.available_amount - LEAST(f.available_amount, b.spend - f.older), updated_at = NOW()
FROM fifo f, budget b WHERE l.id = f.id AND b.spend > f.older`, userID, amount)
	return err
}

// ReverseOrderQuota applies the cumulative confirmed refund to the original USD credit.
func (r *affiliateRepository) ReverseOrderQuota(ctx context.Context, orderID int64, cumulativeFraction decimal.Decimal) error {
	return r.withTx(ctx, func(ctx context.Context, client *dbent.Client) error {
		rows, err := client.QueryContext(ctx, `SELECT user_id FROM user_affiliate_ledger
WHERE source_order_id = $1 AND action = 'accrue' AND strict_order_rebate`, orderID)
		if err != nil {
			return err
		}
		var userID int64
		if rows.Next() {
			err = rows.Scan(&userID)
		} else {
			err = rows.Err()
		}
		if closeErr := rows.Close(); err == nil {
			err = closeErr
		}
		if err != nil || userID == 0 {
			return err
		}
		if err := lockRebateQuota(ctx, client, userID); err != nil {
			return err
		}
		_, err = client.ExecContext(ctx, `
WITH claim AS (
    SELECT id, source_user_id, frozen_until IS NOT NULL AS frozen, available_amount,
           ROUND(amount * LEAST($3::numeric, 1), 8) - reversed_amount AS delta
    FROM user_affiliate_ledger
    WHERE source_order_id = $1 AND user_id = $2 AND action = 'accrue' AND strict_order_rebate
), changed AS (
    UPDATE user_affiliate_ledger l
    SET reversed_amount = l.reversed_amount + c.delta,
        available_amount = GREATEST(l.available_amount - c.delta, 0), updated_at = NOW()
    FROM claim c WHERE l.id = c.id AND c.delta > 0
    RETURNING c.delta, c.frozen, c.source_user_id, LEAST(c.delta, c.available_amount) AS taken
), deducted AS (
    UPDATE user_affiliates a
    SET aff_frozen_quota = a.aff_frozen_quota - CASE WHEN c.frozen THEN c.delta ELSE 0 END,
        aff_quota = a.aff_quota - c.taken,
        aff_rebate_debt = a.aff_rebate_debt + CASE WHEN c.frozen THEN 0 ELSE c.delta - c.taken END,
        aff_history_quota = a.aff_history_quota - c.delta,
        updated_at = NOW()
    FROM changed c WHERE a.user_id = $2
    RETURNING c.delta, c.source_user_id, a.aff_quota, a.aff_frozen_quota, a.aff_history_quota
)
INSERT INTO user_affiliate_ledger (user_id, action, amount, source_user_id, source_order_id,
    aff_quota_after, aff_frozen_quota_after, aff_history_quota_after, created_at, updated_at)
SELECT $2, 'reverse', delta, source_user_id, $1, aff_quota, aff_frozen_quota, aff_history_quota, NOW(), NOW()
FROM deducted`, orderID, userID, cumulativeFraction.String())
		return err
	})
}
