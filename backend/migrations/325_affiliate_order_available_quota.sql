ALTER TABLE user_affiliate_ledger
    ADD COLUMN available_amount numeric(20,8) NOT NULL DEFAULT 0,
    ADD CONSTRAINT affiliate_order_available_amount_range
        CHECK (available_amount >= 0 AND available_amount <= GREATEST(amount - reversed_amount, 0));

-- A deployment already running migration 323 may have aggregated payouts.
-- Attribute the existing available quota to surviving credits newest first.
WITH credits AS (
    SELECT l.id, l.amount - l.reversed_amount AS net, a.aff_quota,
           SUM(l.amount - l.reversed_amount) OVER (
               PARTITION BY l.user_id ORDER BY l.updated_at DESC, l.id DESC
           ) - (l.amount - l.reversed_amount) AS newer
    FROM user_affiliate_ledger l
    JOIN user_affiliates a ON a.user_id = l.user_id
    WHERE l.action = 'accrue' AND l.frozen_until IS NULL AND l.amount > l.reversed_amount
      AND EXISTS (
          SELECT 1 FROM user_affiliate_ledger tracked
          WHERE tracked.user_id = l.user_id AND tracked.strict_order_rebate
      )
)
UPDATE user_affiliate_ledger l
SET available_amount = LEAST(c.net, GREATEST(c.aff_quota - c.newer, 0))
FROM credits c WHERE c.id = l.id AND l.strict_order_rebate;

CREATE INDEX idx_user_affiliate_ledger_open_order_quota
    ON user_affiliate_ledger (user_id, id)
    WHERE strict_order_rebate AND action = 'accrue' AND available_amount > 0;
