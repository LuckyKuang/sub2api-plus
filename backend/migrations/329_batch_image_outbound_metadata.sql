-- Persist the batch-create dispatch evidence independently from inbound UA and
-- account settings. No historical backfill: NULL means no runtime observation.
ALTER TABLE batch_image_jobs ADD COLUMN IF NOT EXISTS outbound_metadata JSONB;
ALTER TABLE batch_image_jobs DROP CONSTRAINT IF EXISTS batch_image_jobs_outbound_metadata_check;
ALTER TABLE batch_image_jobs ADD CONSTRAINT batch_image_jobs_outbound_metadata_check CHECK (
    outbound_metadata IS NULL OR (
        jsonb_typeof(outbound_metadata) = 'object'
        AND outbound_metadata->>'transport' = 'native'
        AND outbound_metadata->>'evidence' = 'gateway_send'
    )
);
