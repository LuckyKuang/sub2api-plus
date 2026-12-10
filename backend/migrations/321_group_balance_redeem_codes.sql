-- Group-scoped balance grants issued by `group_balance` redeem codes.
--
-- A grant is one redemption batch: it records the issuing code, the target
-- group, the granted amount, the amount still unspent, the amount currently
-- held by in-flight requests and an optional expiry. `expires_at` is NULL for
-- permanent batches. Grants are never deleted with their group or code, so the
-- history stays reconcilable after a hard-deleted redeem code or a soft-deleted
-- group. `source_redeem_code_id` is deliberately not a foreign key.
CREATE TABLE IF NOT EXISTS group_balance_grants (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL,
    group_id BIGINT NOT NULL,
    source_redeem_code_id BIGINT,
    source_code VARCHAR(32) NOT NULL DEFAULT '',
    amount NUMERIC(20, 8) NOT NULL,
    remaining NUMERIC(20, 8) NOT NULL,
    reserved NUMERIC(20, 8) NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT group_balance_grants_amount_positive CHECK (amount > 0),
    CONSTRAINT group_balance_grants_remaining_nonnegative CHECK (remaining >= 0),
    CONSTRAINT group_balance_grants_reserved_nonnegative CHECK (reserved >= 0),
    CONSTRAINT group_balance_grants_reserved_within_remaining CHECK (reserved <= remaining)
);

-- One grant per redeemed code: a retried or concurrent redemption can never
-- issue the same code twice.
CREATE UNIQUE INDEX IF NOT EXISTS idx_group_balance_grants_source_redeem_code
    ON group_balance_grants (source_redeem_code_id)
    WHERE source_redeem_code_id IS NOT NULL;

-- Bounded range scan for one user's spendable batches in one group, already in
-- allocation order (earliest expiry first, permanent last, then by record id).
CREATE INDEX IF NOT EXISTS idx_group_balance_grants_user_group_expiry
    ON group_balance_grants (user_id, group_id, expires_at, id);

-- Per-request, per-batch holds taken before any upstream side effect. Rows are
-- retained after settlement so a replayed settlement or release resolves to the
-- same outcome instead of allocating a second time.
CREATE TABLE IF NOT EXISTS group_balance_reservations (
    id BIGSERIAL PRIMARY KEY,
    request_id VARCHAR(160) NOT NULL,
    api_key_id BIGINT NOT NULL DEFAULT 0,
    user_id BIGINT NOT NULL,
    group_id BIGINT NOT NULL,
    grant_id BIGINT NOT NULL,
    amount NUMERIC(20, 8) NOT NULL,
    settled_amount NUMERIC(20, 8) NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'reserved',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT group_balance_reservations_amount_nonnegative CHECK (amount >= 0),
    CONSTRAINT group_balance_reservations_settled_nonnegative CHECK (settled_amount >= 0),
    CONSTRAINT group_balance_reservations_settled_within_amount CHECK (settled_amount <= amount),
    CONSTRAINT group_balance_reservations_status_valid CHECK (status IN ('reserved', 'settled', 'released'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_group_balance_reservations_owner_grant
    ON group_balance_reservations (request_id, api_key_id, grant_id);

CREATE INDEX IF NOT EXISTS idx_group_balance_reservations_open
    ON group_balance_reservations (request_id, api_key_id)
    WHERE status = 'reserved';
