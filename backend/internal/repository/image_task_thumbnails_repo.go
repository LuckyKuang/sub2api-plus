package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"

	"github.com/LuckyKuang/sub2api-plus/internal/service"
)

func (r *imageTaskHistoryRepository) ClaimThumbnailJob(ctx context.Context) (*service.ImageTaskThumbnailJob, error) {
	const query = `
WITH next_task AS (
    SELECT id
    FROM async_image_tasks
    WHERE status = 'completed' AND storage_keys <> '[]'::jsonb
      AND thumbnail_retry_at IS NOT NULL AND thumbnail_retry_at <= now()
    ORDER BY created_at DESC, id DESC
    LIMIT 1
    FOR UPDATE SKIP LOCKED
)
UPDATE async_image_tasks AS task
SET thumbnail_retry_at = now() + interval '2 minutes'
FROM next_task
WHERE task.id = next_task.id
RETURNING task.task_id, task.status, task.storage_keys::text, task.actual_images,
          task.thumbnails::text, task.thumbnail_retry_at`
	var job service.ImageTaskThumbnailJob
	var keys, thumbnails string
	err := r.db.QueryRowContext(ctx, query).Scan(
		&job.Task.ID, &job.Task.Status, &keys, &job.Task.ActualImages, &thumbnails, &job.LeaseUntil,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal([]byte(keys), &job.Task.StorageKeys); err != nil {
		return nil, err
	}
	if err := json.Unmarshal([]byte(thumbnails), &job.Task.Thumbnails); err != nil {
		return nil, err
	}
	return &job, nil
}

func (r *imageTaskHistoryRepository) FinishThumbnailJob(ctx context.Context, job *service.ImageTaskThumbnailJob, retry bool) error {
	thumbnails := job.Task.Thumbnails
	if thumbnails == nil {
		thumbnails = []service.ImageTaskThumbnailKeys{}
	}
	encoded, err := json.Marshal(thumbnails)
	if err != nil {
		return err
	}
	const query = `
UPDATE async_image_tasks
SET thumbnails = $3::jsonb,
    thumbnail_retry_at = CASE WHEN $4 AND thumbnail_attempts < 4
        THEN now() + interval '15 minutes' ELSE NULL END,
    thumbnail_attempts = thumbnail_attempts + 1
WHERE task_id = $1 AND status = 'completed' AND thumbnail_retry_at = $2 AND thumbnail_retry_at > now()`
	_, err = r.db.ExecContext(ctx, query, job.Task.ID, job.LeaseUntil, string(encoded), retry)
	return err
}

var _ service.ImageTaskThumbnailRepository = (*imageTaskHistoryRepository)(nil)
