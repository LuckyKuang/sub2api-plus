package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strconv"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/service"
)

type imageTaskHistoryRepository struct {
	db *sql.DB
}

func NewImageTaskHistoryRepository(db *sql.DB) service.ImageTaskHistoryRepository {
	return &imageTaskHistoryRepository{db: db}
}

func (r *imageTaskHistoryRepository) Save(ctx context.Context, task *service.ImageTaskRecord) error {
	if r == nil || r.db == nil {
		return fmt.Errorf("async image task history database is unavailable")
	}
	if task == nil || task.ID == "" || task.UserID <= 0 || task.APIKeyID <= 0 {
		return fmt.Errorf("invalid async image task history record")
	}
	storageKeyValues := task.StorageKeys
	if storageKeyValues == nil {
		storageKeyValues = []string{}
	}
	storageKeys, err := json.Marshal(storageKeyValues)
	if err != nil {
		return fmt.Errorf("marshal async image task storage keys: %w", err)
	}

	query := `
INSERT INTO async_image_tasks (
    task_id, user_id, api_key_id, request_type, model, platform, prompt_preview,
    status, http_status, image_url, result, error, storage_keys, requested_images, actual_images,
    created_at, completed_at, expires_at, updated_at
) VALUES (
    $1, $2, $3, $4, $5, $6, NULLIF($7, ''),
    $8, NULLIF($9, 0), NULLIF($10, ''), $11::jsonb, $12::jsonb, $13::jsonb, $14, $15,
    $16, $17, $18, NOW()
)
ON CONFLICT (task_id) DO UPDATE SET
    request_type = EXCLUDED.request_type,
    model = EXCLUDED.model,
    platform = EXCLUDED.platform,
    prompt_preview = EXCLUDED.prompt_preview,
    status = EXCLUDED.status,
    http_status = EXCLUDED.http_status,
    image_url = EXCLUDED.image_url,
    result = EXCLUDED.result,
    error = EXCLUDED.error,
    thumbnails = CASE WHEN async_image_tasks.storage_keys <> EXCLUDED.storage_keys THEN '[]'::jsonb ELSE async_image_tasks.thumbnails END,
    thumbnail_retry_at = CASE WHEN async_image_tasks.storage_keys <> EXCLUDED.storage_keys THEN '-infinity' ELSE async_image_tasks.thumbnail_retry_at END,
    thumbnail_attempts = CASE WHEN async_image_tasks.storage_keys <> EXCLUDED.storage_keys THEN 0 ELSE async_image_tasks.thumbnail_attempts END,
    storage_keys = EXCLUDED.storage_keys,
    requested_images = EXCLUDED.requested_images,
    actual_images = EXCLUDED.actual_images,
    completed_at = EXCLUDED.completed_at,
    expires_at = EXCLUDED.expires_at,
    updated_at = NOW()`
	if task.Status != service.ImageTaskStatusProcessing {
		query = `UPDATE async_image_tasks SET
        request_type=$4, model=$5, platform=$6, prompt_preview=NULLIF($7,''),
        status=$8, http_status=NULLIF($9,0), image_url=NULLIF($10,''),
        result=$11::jsonb, error=$12::jsonb, storage_keys=$13::jsonb,
        thumbnails=CASE WHEN storage_keys <> $13::jsonb THEN '[]'::jsonb ELSE thumbnails END,
        thumbnail_retry_at=CASE WHEN storage_keys <> $13::jsonb THEN '-infinity' ELSE thumbnail_retry_at END,
        thumbnail_attempts=CASE WHEN storage_keys <> $13::jsonb THEN 0 ELSE thumbnail_attempts END,
        requested_images=$14, actual_images=$15, created_at=$16, completed_at=$17,
        expires_at=$18, updated_at=NOW()
        WHERE task_id=$1 AND user_id=$2 AND api_key_id=$3`
	}
	_, err = r.db.ExecContext(ctx, query,
		task.ID,
		task.UserID,
		task.APIKeyID,
		task.RequestType,
		task.Model,
		task.Platform,
		task.PromptPreview,
		task.Status,
		task.HTTPStatus,
		imageTaskFirstURL(task.Result),
		serviceImageTaskJSONText(task.Result),
		serviceImageTaskJSONText(task.Error),
		string(storageKeys),
		task.RequestedImages,
		task.ActualImages,
		time.Unix(task.CreatedAt, 0).UTC(),
		imageTaskHistoryCompletedAt(task.CompletedAt),
		time.Unix(task.ExpiresAt, 0).UTC(),
	)
	return err
}

// List returns the owner's tasks. A zero APIKeyID lists every key of the user,
// which is what the signed-in console uses; gateway callers keep the key scope.
func (r *imageTaskHistoryRepository) List(ctx context.Context, owner service.ImageTaskOwner, filter service.ImageTaskHistoryFilter) ([]*service.ImageTaskRecord, bool, error) {
	return r.list(ctx, owner, filter, false)
}

func (r *imageTaskHistoryRepository) ListConsole(ctx context.Context, owner service.ImageTaskOwner, filter service.ImageTaskHistoryFilter) ([]*service.ImageTaskRecord, bool, error) {
	return r.list(ctx, owner, filter, true)
}

func (r *imageTaskHistoryRepository) list(ctx context.Context, owner service.ImageTaskOwner, filter service.ImageTaskHistoryFilter, console bool) ([]*service.ImageTaskRecord, bool, error) {
	if r == nil || r.db == nil {
		return nil, false, fmt.Errorf("async image task history database is unavailable")
	}
	filter = normalizeRepositoryImageTaskFilter(filter)
	query := imageTaskHistorySelect(console) + " WHERE user_id = $1"
	args := []any{owner.UserID}
	if owner.APIKeyID > 0 {
		query += " AND api_key_id = $" + strconv.Itoa(len(args)+1)
		args = append(args, owner.APIKeyID)
	}
	if filter.Status != "" {
		query += " AND status = $" + strconv.Itoa(len(args)+1)
		args = append(args, filter.Status)
	}
	if filter.Platform != "" {
		if filter.Platform == "unknown" {
			filter.Platform = ""
		}
		query += " AND platform = $" + strconv.Itoa(len(args)+1)
		args = append(args, filter.Platform)
	}
	if filter.Model != "" {
		query += " AND model = $" + strconv.Itoa(len(args)+1)
		args = append(args, filter.Model)
	}
	if filter.Since > 0 {
		query += " AND created_at >= $" + strconv.Itoa(len(args)+1)
		args = append(args, time.Unix(filter.Since, 0).UTC())
	}
	if filter.Until > 0 {
		// Exclusive upper bound: [since, until) is easy to page over.
		query += " AND created_at < $" + strconv.Itoa(len(args)+1)
		args = append(args, time.Unix(filter.Until, 0).UTC())
	}
	query += " ORDER BY created_at DESC, id DESC LIMIT $" + strconv.Itoa(len(args)+1) + " OFFSET $" + strconv.Itoa(len(args)+2)
	args = append(args, filter.Limit+1, filter.Offset)

	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, false, err
	}
	defer func() { _ = rows.Close() }()

	tasks := make([]*service.ImageTaskRecord, 0, filter.Limit)
	for rows.Next() {
		task, scanErr := scanImageTaskHistory(rows, console)
		if scanErr != nil {
			return nil, false, scanErr
		}
		tasks = append(tasks, task)
	}
	if err := rows.Err(); err != nil {
		return nil, false, err
	}
	hasMore := len(tasks) > filter.Limit
	if hasMore {
		tasks = tasks[:filter.Limit]
	}
	return tasks, hasMore, nil
}

func (r *imageTaskHistoryRepository) Get(ctx context.Context, owner service.ImageTaskOwner, id string) (*service.ImageTaskRecord, error) {
	return r.get(ctx, owner, id, false)
}

func (r *imageTaskHistoryRepository) GetConsole(ctx context.Context, owner service.ImageTaskOwner, id string) (*service.ImageTaskRecord, error) {
	return r.get(ctx, owner, id, true)
}

func (r *imageTaskHistoryRepository) get(ctx context.Context, owner service.ImageTaskOwner, id string, console bool) (*service.ImageTaskRecord, error) {
	if r == nil || r.db == nil {
		return nil, fmt.Errorf("async image task history database is unavailable")
	}
	query := imageTaskHistorySelect(console) + `
WHERE task_id = $1 AND user_id = $2`
	args := []any{id, owner.UserID}
	if owner.APIKeyID > 0 {
		query += " AND api_key_id = $3"
		args = append(args, owner.APIKeyID)
	}
	task, err := scanImageTaskHistory(r.db.QueryRowContext(ctx, query, args...), console)
	if err == sql.ErrNoRows {
		return nil, service.ErrImageTaskNotFound
	}
	return task, err
}

func (r *imageTaskHistoryRepository) Delete(ctx context.Context, owner service.ImageTaskOwner, id string) (bool, error) {
	if r == nil || r.db == nil {
		return false, fmt.Errorf("async image task history database is unavailable")
	}
	query := `
DELETE FROM async_image_tasks
WHERE task_id = $1 AND user_id = $2`
	args := []any{id, owner.UserID}
	if owner.APIKeyID > 0 {
		query += " AND api_key_id = $3"
		args = append(args, owner.APIKeyID)
	}
	statusPlaceholder := strconv.Itoa(len(args) + 1)
	completedPlaceholder := strconv.Itoa(len(args) + 2)
	query += " AND (status = $" + statusPlaceholder + " OR (status = $" + completedPlaceholder + " AND storage_keys = '[]'::jsonb))"
	args = append(args, service.ImageTaskStatusFailed, service.ImageTaskStatusCompleted)

	result, err := r.db.ExecContext(ctx, query, args...)
	if err != nil {
		return false, err
	}
	affected, err := result.RowsAffected()
	if err != nil {
		return false, err
	}
	return affected > 0, nil
}

// HasAnyTaskForUser reports whether the user owns any ordinary image task. It
// lets the console show history for users who can no longer submit.
func (r *imageTaskHistoryRepository) HasAnyTaskForUser(ctx context.Context, userID int64) (bool, error) {
	if r == nil || r.db == nil {
		return false, fmt.Errorf("async image task history database is unavailable")
	}
	var exists bool
	err := r.db.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM async_image_tasks WHERE user_id = $1)`, userID).Scan(&exists)
	if err != nil {
		return false, err
	}
	return exists, nil
}

const asyncImageTaskMetadataColumns = `
task_id, user_id, api_key_id, request_type, model, platform, prompt_preview,
status, http_status,`

const asyncImageTaskHistoryColumns = `
storage_keys::text, requested_images, actual_images,
created_at, completed_at, expires_at,
NOT EXISTS (SELECT 1 FROM api_keys WHERE api_keys.id = async_image_tasks.api_key_id AND api_keys.deleted_at IS NULL)`

const asyncImageTaskSelectSQL = `SELECT ` + asyncImageTaskMetadataColumns + `
image_url, result::text, error::text,` + asyncImageTaskHistoryColumns + ` FROM async_image_tasks`

const asyncImageTaskConsoleSelectSQL = `SELECT ` + asyncImageTaskMetadataColumns + `
NULL::text, NULL::text,
CASE WHEN status = 'failed' AND error IS NOT NULL THEN jsonb_build_object(
    'message', left(error->>'message', 1024),
    'type', left(error->>'type', 128),
    'code', left(error->>'code', 128)
)::text END,` + asyncImageTaskHistoryColumns + `,
thumbnails::text, thumbnail_retry_at IS NOT NULL FROM async_image_tasks`

func imageTaskHistorySelect(console bool) string {
	if console {
		return asyncImageTaskConsoleSelectSQL
	}
	return asyncImageTaskSelectSQL
}

func scanImageTaskHistory(row interface{ Scan(...any) error }, console bool) (*service.ImageTaskRecord, error) {
	var task service.ImageTaskRecord
	task.HistoryPersisted = true
	var promptPreview, imageURL, result, taskError, storageKeys sql.NullString
	var httpStatus sql.NullInt64
	var completedAt sql.NullTime
	var createdAt, expiresAt time.Time
	var thumbnails string
	dest := []any{
		&task.ID, &task.UserID, &task.APIKeyID, &task.RequestType, &task.Model, &task.Platform, &promptPreview,
		&task.Status, &httpStatus, &imageURL, &result, &taskError,
		&storageKeys, &task.RequestedImages, &task.ActualImages,
		&createdAt, &completedAt, &expiresAt, &task.APIKeyDeleted,
	}
	if console {
		dest = append(dest, &thumbnails, &task.ThumbnailPending)
	}
	if err := row.Scan(dest...); err != nil {
		return nil, err
	}
	if promptPreview.Valid {
		task.PromptPreview = promptPreview.String
	}
	if httpStatus.Valid {
		task.HTTPStatus = int(httpStatus.Int64)
	}
	if result.Valid {
		task.Result = json.RawMessage(result.String)
	}
	if taskError.Valid {
		task.Error = json.RawMessage(taskError.String)
	}
	if storageKeys.Valid {
		_ = json.Unmarshal([]byte(storageKeys.String), &task.StorageKeys)
	}
	if console {
		if err := json.Unmarshal([]byte(thumbnails), &task.Thumbnails); err != nil {
			return nil, err
		}
	}
	task.CreatedAt = createdAt.Unix()
	if completedAt.Valid {
		unix := completedAt.Time.Unix()
		task.CompletedAt = &unix
	}
	task.ExpiresAt = expiresAt.Unix()
	return &task, nil
}

func normalizeRepositoryImageTaskFilter(filter service.ImageTaskHistoryFilter) service.ImageTaskHistoryFilter {
	if filter.Limit <= 0 {
		filter.Limit = 20
	}
	if filter.Limit > 100 {
		filter.Limit = 100
	}
	if filter.Offset < 0 {
		filter.Offset = 0
	}
	return filter
}

func imageTaskHistoryCompletedAt(value *int64) any {
	if value == nil {
		return nil
	}
	return time.Unix(*value, 0).UTC()
}

func serviceImageTaskJSONText(value json.RawMessage) any {
	if len(value) == 0 || !json.Valid(value) {
		return nil
	}
	return string(value)
}

func imageTaskFirstURL(result json.RawMessage) string {
	var payload struct {
		Data []struct {
			URL string `json:"url"`
		} `json:"data"`
	}
	if err := json.Unmarshal(result, &payload); err != nil || len(payload.Data) == 0 {
		return ""
	}
	return payload.Data[0].URL
}

var _ service.ImageTaskHistoryRepository = (*imageTaskHistoryRepository)(nil)

func (r *imageTaskHistoryRepository) GetForCompletion(ctx context.Context, id string) (*service.ImageTaskRecord, error) {
	task, err := scanImageTaskHistory(r.db.QueryRowContext(ctx, asyncImageTaskSelectSQL+" WHERE task_id = $1", id), false)
	if err == sql.ErrNoRows {
		return nil, service.ErrImageTaskNotFound
	}
	return task, err
}

// Filter options describe only this user's historical records, including retired
// models and unprovable legacy platforms. They never come from current accounts.
func (r *imageTaskHistoryRepository) Filters(ctx context.Context, userID int64) (*service.ImageTaskHistoryFilters, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT DISTINCT platform, model FROM async_image_tasks WHERE user_id=$1 ORDER BY platform, model`, userID)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	out := &service.ImageTaskHistoryFilters{Platforms: []string{}, Models: []string{}}
	platforms, models := map[string]bool{}, map[string]bool{}
	for rows.Next() {
		var platform, model string
		if err := rows.Scan(&platform, &model); err != nil {
			return nil, err
		}
		if platform == "" {
			platform = "unknown"
		}
		if !platforms[platform] {
			platforms[platform] = true
			out.Platforms = append(out.Platforms, platform)
		}
		if model != "" && !models[model] {
			models[model] = true
			out.Models = append(out.Models, model)
		}
	}
	return out, rows.Err()
}
