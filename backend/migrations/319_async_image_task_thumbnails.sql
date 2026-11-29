-- Historical and newly completed tasks enter the same durable thumbnail queue.
-- A finite timestamp represents either a claim lease or a retry time. NULL
-- marks finished work, including images that could not be previewed.
ALTER TABLE async_image_tasks
    ADD COLUMN IF NOT EXISTS thumbnails JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS thumbnail_retry_at TIMESTAMPTZ DEFAULT '-infinity',
    ADD COLUMN IF NOT EXISTS thumbnail_attempts INT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS async_image_tasks_thumbnail_queue_idx
    ON async_image_tasks (created_at DESC, id DESC)
    WHERE status = 'completed' AND storage_keys <> '[]'::jsonb AND thumbnail_retry_at IS NOT NULL;
