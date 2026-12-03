ALTER TABLE usage_logs
    ADD COLUMN IF NOT EXISTS inbound_domain VARCHAR(253);

ALTER TABLE batch_image_jobs
    ADD COLUMN IF NOT EXISTS inbound_domain VARCHAR(253);
