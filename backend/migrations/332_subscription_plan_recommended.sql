-- Mark a subscription plan as recommended (top ribbon on the purchase page).
-- Existing plans stay unmarked until an administrator enables it, except the
-- first for-sale plan, which keeps the ribbon the purchase page used to put on
-- its first card.
ALTER TABLE subscription_plans
    ADD COLUMN IF NOT EXISTS recommended BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE subscription_plans
SET recommended = TRUE
WHERE id = (
    SELECT id
    FROM subscription_plans
    WHERE for_sale = TRUE
    ORDER BY sort_order ASC, id ASC
    LIMIT 1
);
