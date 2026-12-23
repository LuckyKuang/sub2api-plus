package service

import (
	"archive/zip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	infraerrors "github.com/LuckyKuang/sub2api-plus/internal/pkg/errors"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/logger"
	"github.com/google/uuid"
	"go.uber.org/zap"
)

const (
	ImageTaskStatusProcessing = "processing"
	ImageTaskStatusCompleted  = "completed"
	ImageTaskStatusFailed     = "failed"

	defaultImageTaskTTL                    = 24 * time.Hour
	defaultImageTaskExecutionTimeout       = 30 * time.Minute
	maxImageTaskZipImages                  = 16
	maxImageTaskZipBytes             int64 = 128 << 20 // 128 MiB
	maxImageTaskZipDuration                = 2 * time.Minute
)

var (
	ErrImageTaskDownloadLimited  = infraerrors.New(http.StatusTooManyRequests, "IMAGE_TASK_DOWNLOAD_LIMITED", "another image download is already in progress")
	ErrImageTaskNotFound         = infraerrors.New(http.StatusNotFound, "IMAGE_TASK_NOT_FOUND", "image task not found")
	ErrImageTaskForbidden        = infraerrors.New(http.StatusForbidden, "IMAGE_TASK_FORBIDDEN", "image task does not belong to this API key")
	ErrImageTaskUnavailable      = infraerrors.New(http.StatusServiceUnavailable, "IMAGE_TASK_UNAVAILABLE", "image task storage is unavailable")
	ErrImageTaskDeleteNotAllowed = infraerrors.New(http.StatusConflict, "IMAGE_TASK_DELETE_NOT_ALLOWED", "only failed image tasks or completed image tasks without archived images can be deleted")
	ErrImageTaskNoImages         = infraerrors.New(http.StatusConflict, "IMAGE_TASK_NO_IMAGES", "image task has no generated images to download")
	ErrImageTaskObjectMissing    = infraerrors.New(http.StatusNotFound, "IMAGE_TASK_OBJECT_MISSING", "stored image object is missing")
	ErrImageTaskDownload         = infraerrors.New(http.StatusServiceUnavailable, "IMAGE_TASK_DOWNLOAD_UNAVAILABLE", "generated image download is unavailable")
	ErrImageTaskZipTooLarge      = infraerrors.New(http.StatusRequestEntityTooLarge, "IMAGE_TASK_DOWNLOAD_TOO_LARGE", "generated images exceed the download size limit")
)

// ImageTaskRecord is the private Redis representation of an asynchronous image
// request. Ownership fields are intentionally omitted from the public view.
type ImageTaskRecord struct {
	ExecutionUntil int64 `json:"execution_until,omitempty"`
	// An upload claim is private. A reader sees processing until its owner
	// publishes a terminal record. Never re-upload after a lost response.
	UploadClaim      string                   `json:"upload_claim,omitempty"`
	UploadUntil      int64                    `json:"upload_until,omitempty"`
	APIKeyDeleted    bool                     `json:"api_key_deleted,omitempty"`
	HistoryPersisted bool                     `json:"history_persisted,omitempty"`
	ID               string                   `json:"id"`
	UserID           int64                    `json:"user_id"`
	APIKeyID         int64                    `json:"api_key_id"`
	RequestType      string                   `json:"request_type,omitempty"`
	Model            string                   `json:"model,omitempty"`
	Platform         string                   `json:"platform,omitempty"`
	PromptPreview    string                   `json:"prompt_preview,omitempty"`
	RequestedImages  int                      `json:"requested_images"`
	ActualImages     int                      `json:"actual_images"`
	Status           string                   `json:"status"`
	HTTPStatus       int                      `json:"http_status,omitempty"`
	Result           json.RawMessage          `json:"result,omitempty"`
	Thumbnails       []ImageTaskThumbnailKeys `json:"-"`
	ThumbnailPending bool                     `json:"-"`
	StorageKeys      []string                 `json:"storage_keys,omitempty"`
	Error            json.RawMessage          `json:"error,omitempty"`
	CreatedAt        int64                    `json:"created_at"`
	CompletedAt      *int64                   `json:"completed_at,omitempty"`
	ExpiresAt        int64                    `json:"expires_at"`
}

// ImageTask is the API-safe task representation returned to callers.
type ImageTask struct {
	APIKeyDeleted   bool            `json:"api_key_deleted,omitempty"`
	ArchiveStatus   string          `json:"archive_status"`
	ReadStatus      string          `json:"read_status"`
	ExecutionStatus string          `json:"execution_status,omitempty"`
	ID              string          `json:"id"`
	TaskID          string          `json:"task_id"`
	Object          string          `json:"object"`
	RequestType     string          `json:"request_type,omitempty"`
	Model           string          `json:"model,omitempty"`
	Platform        string          `json:"platform,omitempty"`
	PromptPreview   string          `json:"prompt_preview,omitempty"`
	RequestedImages int             `json:"requested_images"`
	ActualImages    int             `json:"actual_images"`
	Status          string          `json:"status"`
	HTTPStatus      int             `json:"http_status,omitempty"`
	ImageURL        string          `json:"image_url,omitempty"`
	Result          json.RawMessage `json:"result,omitempty"`
	Error           json.RawMessage `json:"error,omitempty"`
	CreatedAt       int64           `json:"created_at"`
	CompletedAt     *int64          `json:"completed_at,omitempty"`
	ExpiresAt       int64           `json:"expires_at"`
}

// ImageTaskOwner scopes a task read. A zero APIKeyID means the whole user:
// the console lists every key of the signed-in owner, while gateway callers
// keep the stricter user-and-key pair.
type ImageTaskOwner struct {
	UserID   int64
	APIKeyID int64
}

// Matches reports whether the task belongs to this owner. It never widens
// access for another user, even when the key scope is omitted.
func (o ImageTaskOwner) Matches(task *ImageTaskRecord) bool {
	if task == nil || o.UserID <= 0 || task.UserID != o.UserID {
		return false
	}
	return o.APIKeyID <= 0 || task.APIKeyID == o.APIKeyID
}

// CanDelete reports whether the record can be removed without discarding an
// archived image. Failed tasks and completed tasks with no stored objects are
// safe to delete; processing and archived/incomplete tasks are retained.
func (t *ImageTaskRecord) CanDelete() bool {
	return t != nil && (t.Status == ImageTaskStatusFailed ||
		(t.Status == ImageTaskStatusCompleted && len(t.StorageKeys) == 0))
}

type ImageTaskStore interface {
	// CompareAndSwap must not recreate an expired record. A zero ttl
	// preserves the existing retention during the upload claim.
	CompareAndSwap(ctx context.Context, before, after *ImageTaskRecord, ttl time.Duration) (bool, error)
	Save(ctx context.Context, task *ImageTaskRecord, ttl time.Duration) error
	Get(ctx context.Context, id string) (*ImageTaskRecord, error)
	DeleteIfStatus(ctx context.Context, id, status string) (deleted bool, exists bool, err error)
}

// ImageStorageResolver reports the currently effective object-storage binding
// and whether it accepts new submissions. A non-nil uploader can remain usable
// for existing tasks while enabled is false.
type ImageStorageResolver func() (uploader *ImageResultUploader, enabled bool)

type ImageTaskService struct {
	downloadMu       sync.Mutex
	downloads        map[int64]bool
	store            ImageTaskStore
	uploader         *ImageResultUploader
	enabled          bool
	resolve          ImageStorageResolver
	history          ImageTaskHistoryRepository
	ttl              time.Duration
	resultTTL        time.Duration
	executionTimeout time.Duration
	retryQueue       ImageTaskHistoryRetryQueue
	thumbnailCancel  context.CancelFunc
	thumbnailDone    chan struct{}
}

// SetHistoryRetryQueue installs durable compensation for history write
// failures. It is wired once at startup.
func (s *ImageTaskService) SetHistoryRetryQueue(queue ImageTaskHistoryRetryQueue) {
	if s == nil {
		return
	}
	s.retryQueue = queue
}

// SetHistoryRepository enables durable list records. It is set once during
// application wiring; the Redis task store remains the execution-state source.
func (s *ImageTaskService) SetHistoryRepository(history ImageTaskHistoryRepository) {
	if s == nil {
		return
	}
	s.history = history
}

func NewImageTaskService(store ImageTaskStore) *ImageTaskService {
	return NewImageTaskServiceWithOptions(store, defaultImageTaskTTL, defaultImageTaskExecutionTimeout)
}

func NewImageTaskServiceWithOptions(store ImageTaskStore, ttl, executionTimeout time.Duration) *ImageTaskService {
	return NewImageTaskServiceWithResultTTL(store, ttl, executionTimeout, ttl)
}

func NewImageTaskServiceWithResultTTL(store ImageTaskStore, ttl, executionTimeout, resultTTL time.Duration) *ImageTaskService {
	if ttl <= 0 {
		ttl = defaultImageTaskTTL
	}
	if resultTTL <= 0 {
		resultTTL = defaultImageTaskTTL
	}
	if executionTimeout <= 0 {
		executionTimeout = defaultImageTaskExecutionTimeout
	}
	return &ImageTaskService{store: store, ttl: ttl, resultTTL: resultTTL, executionTimeout: executionTimeout}
}

// NewImageTaskServiceWithUploader 构造一个已启用的图片任务服务：结果会先经 uploader
// 转存到对象存储再落 Redis。uploader 为 nil 时不做转存（仅用于测试）。
func NewImageTaskServiceWithUploader(store ImageTaskStore, uploader *ImageResultUploader, ttl, executionTimeout time.Duration) *ImageTaskService {
	s := NewImageTaskServiceWithOptions(store, ttl, executionTimeout)
	s.uploader = uploader
	s.enabled = true
	return s
}

// NewImageTaskServiceWithResolver 构造一个由 resolver 决定启用状态的服务：
// 开关与凭证来自后台设置，保存后立即生效，无需重启。
func NewImageTaskServiceWithResolver(store ImageTaskStore, resolve ImageStorageResolver, ttl, executionTimeout time.Duration) *ImageTaskService {
	s := NewImageTaskServiceWithOptions(store, ttl, executionTimeout)
	s.resolve = resolve
	return s
}

func NewImageTaskServiceWithResolverAndResultTTL(store ImageTaskStore, resolve ImageStorageResolver, ttl, executionTimeout, resultTTL time.Duration) *ImageTaskService {
	s := NewImageTaskServiceWithResultTTL(store, ttl, executionTimeout, resultTTL)
	s.resolve = resolve
	return s
}

// current 返回当前生效的 uploader 与启用状态。
// 注入了 resolver 时以 resolver 为准（后台设置可热切换），否则回落到构造时固定的值。
func (s *ImageTaskService) current() (*ImageResultUploader, bool) {
	if s == nil {
		return nil, false
	}
	if s.resolve != nil {
		return s.resolve()
	}
	return s.uploader, s.enabled
}

// Enabled 表示异步图片任务功能是否可用（总开关 + 凭证齐全）。
// 关闭时 handler 直接返回 404，不创建任务、不写 Redis。
func (s *ImageTaskService) Enabled() bool {
	if s == nil || s.store == nil {
		return false
	}
	_, enabled := s.current()
	return enabled
}

// Pollable 表示已创建的任务能否被查询。
// 比 Enabled 弱：只要 store 可用即可，从而在功能被关掉后仍能取回进行中的任务结果。
func (s *ImageTaskService) Pollable() bool {
	return s != nil && s.store != nil
}

func (s *ImageTaskService) ExecutionTimeout() time.Duration {
	if s == nil || s.executionTimeout <= 0 {
		return defaultImageTaskExecutionTimeout
	}
	return s.executionTimeout
}

func (s *ImageTaskService) Create(ctx context.Context, owner ImageTaskOwner) (*ImageTask, error) {
	return s.CreateWithMetadata(ctx, owner, ImageTaskMetadata{})
}

// CreateWithMetadata persists a compact, user-visible task index before the
// caller starts upstream work. The raw request body is intentionally excluded.
func (s *ImageTaskService) CreateWithMetadata(ctx context.Context, owner ImageTaskOwner, metadata ImageTaskMetadata) (*ImageTask, error) {
	if s == nil || s.store == nil {
		return nil, ErrImageTaskUnavailable
	}
	metadata = normalizeImageTaskMetadata(metadata)
	now := time.Now().UTC()
	task := &ImageTaskRecord{
		ExecutionUntil:  now.Add(s.ExecutionTimeout()).UnixMilli(),
		ID:              "imgtask_" + strings.ReplaceAll(uuid.NewString(), "-", ""),
		UserID:          owner.UserID,
		APIKeyID:        owner.APIKeyID,
		RequestType:     metadata.RequestType,
		Model:           metadata.Model,
		Platform:        metadata.Platform,
		PromptPreview:   metadata.PromptPreview,
		RequestedImages: metadata.RequestedImages,
		Status:          ImageTaskStatusProcessing,
		CreatedAt:       now.Unix(),
		ExpiresAt:       now.Add(s.ttl).Unix(),
	}
	if s.history != nil {
		if err := s.history.Save(ctx, task); err != nil {
			logger.L().Error("image_task.history_create_failed", zap.String("task_id", task.ID), zap.Error(err))
			return nil, ErrImageTaskUnavailable.WithCause(err)
		}
	}
	if err := s.store.Save(ctx, task, s.ttl); err != nil {
		if s.history != nil {
			task.Status = ImageTaskStatusFailed
			task.HTTPStatus = http.StatusServiceUnavailable
			task.Error = imageTaskErrorJSON("api_error", "image task storage is unavailable")
			completedAt := time.Now().UTC().Unix()
			task.CompletedAt = &completedAt
			if historyErr := s.history.Save(context.Background(), task); historyErr != nil {
				logger.L().Error("image_task.history_mark_storage_failure_failed", zap.String("task_id", task.ID), zap.Error(historyErr))
			}
		}
		return nil, ErrImageTaskUnavailable.WithCause(err)
	}
	return imageTaskToPublic(task), nil
}

func (s *ImageTaskService) List(ctx context.Context, owner ImageTaskOwner, filter ImageTaskHistoryFilter) (*ImageTaskListResponse, error) {
	if s == nil || s.history == nil {
		return nil, ErrImageTaskUnavailable
	}
	filter = normalizeImageTaskHistoryFilter(filter)
	records, hasMore, err := s.history.List(ctx, owner, filter)
	if err != nil {
		return nil, ErrImageTaskUnavailable.WithCause(err)
	}
	data := make([]*ImageTask, 0, len(records))
	for _, record := range records {
		data = append(data, s.publicTask(ctx, record))
	}
	return &ImageTaskListResponse{Object: "list", Data: data, HasMore: hasMore}, nil
}

// Get returns one task. The execution record has a shorter lifetime than the
// durable history row, so a poll after that TTL still resolves the task instead
// of reporting it missing.
// HasAnyTask reports whether the user has at least one ordinary history row.
func (s *ImageTaskService) HasAnyTask(ctx context.Context, userID int64) (bool, error) {
	if s == nil || s.history == nil || userID <= 0 {
		return false, nil
	}
	return s.history.HasAnyTaskForUser(ctx, userID)
}

func (s *ImageTaskService) Get(ctx context.Context, owner ImageTaskOwner, id string) (*ImageTask, error) {
	if s == nil || s.store == nil {
		return nil, ErrImageTaskUnavailable
	}
	task, err := s.readRecord(ctx, owner, strings.TrimSpace(id))
	if err != nil {
		return nil, err
	}
	return s.publicTask(ctx, task), nil
}

// readRecord permits durable terminal history during cache outages. A missing
// execution record cannot establish the outcome of an unfinished provider call.
func (s *ImageTaskService) readRecord(ctx context.Context, owner ImageTaskOwner, id string) (*ImageTaskRecord, error) {
	task, cacheErr := s.store.Get(ctx, id)
	if cacheErr == nil {
		if !owner.Matches(task) {
			return nil, ErrImageTaskNotFound
		}
		if task.expired() {
			// Time out abandoned work only after verifying ownership. This never
			// authorizes a retry, a refund or a second model execution.
			if err := s.timeout(ctx, task); err != nil {
				return nil, err
			}
			reloaded, err := s.store.Get(ctx, id)
			if err != nil {
				return nil, imageTaskStoreError(err)
			}
			if !owner.Matches(reloaded) {
				return nil, ErrImageTaskNotFound
			}
			task = reloaded
		}
		if s.history != nil && task.Status != ImageTaskStatusProcessing {
			if durable, err := s.history.Get(ctx, owner, id); err == nil && durable.Status == task.Status {
				return durable, nil
			}
		}
		return task, nil
	}
	if s.history == nil {
		if errors.Is(cacheErr, ErrImageTaskNotFound) {
			return nil, ErrImageTaskNotFound
		}
		return nil, ErrImageTaskUnavailable.WithCause(cacheErr)
	}
	task, err := s.history.Get(ctx, owner, id)
	if err != nil {
		if errors.Is(err, ErrImageTaskNotFound) {
			return nil, ErrImageTaskNotFound
		}
		return nil, ErrImageTaskUnavailable.WithCause(err)
	}
	if !owner.Matches(task) {
		return nil, ErrImageTaskNotFound
	}
	if task.Status == ImageTaskStatusProcessing {
		// No live execution record exists. Preserve the generation state, but
		// don't present an orphaned in-process worker as confirmed running.
		taskCopy := *task
		task = &taskCopy
		task.ExpiresAt = 0
	}
	return task, nil
}

// Delete removes a deletable task's execution state and durable history. The
// Redis key is deleted first so an infrastructure failure leaves the history
// row visible and the operation retryable.
func (s *ImageTaskService) Delete(ctx context.Context, owner ImageTaskOwner, id string) error {
	if s == nil || s.store == nil || s.history == nil {
		return ErrImageTaskUnavailable
	}
	taskID := strings.TrimSpace(id)
	task, err := s.history.Get(ctx, owner, taskID)
	if err != nil {
		if errors.Is(err, ErrImageTaskNotFound) {
			return ErrImageTaskNotFound
		}
		return ErrImageTaskUnavailable.WithCause(err)
	}
	if !task.CanDelete() {
		return ErrImageTaskDeleteNotAllowed
	}
	if task.Status == ImageTaskStatusCompleted {
		cached, cacheErr := s.store.Get(ctx, taskID)
		if cacheErr == nil {
			if !owner.Matches(cached) {
				return ErrImageTaskNotFound
			}
			if !cached.CanDelete() {
				return ErrImageTaskDeleteNotAllowed
			}
		} else if !errors.Is(cacheErr, ErrImageTaskNotFound) {
			return ErrImageTaskUnavailable.WithCause(cacheErr)
		}
	}
	deleted, exists, err := s.store.DeleteIfStatus(ctx, taskID, task.Status)
	if err != nil {
		return ErrImageTaskUnavailable.WithCause(err)
	}
	if exists && !deleted {
		return ErrImageTaskDeleteNotAllowed
	}
	deleted, err = s.history.Delete(ctx, owner, taskID)
	if err != nil {
		return ErrImageTaskUnavailable.WithCause(err)
	}
	if deleted {
		return nil
	}

	// A concurrent identical deletion is already in the desired state. If the
	// row still exists, its status or archive state changed and deletion is no
	// longer safe.
	current, err := s.history.Get(ctx, owner, taskID)
	if errors.Is(err, ErrImageTaskNotFound) {
		return nil
	}
	if err != nil {
		return ErrImageTaskUnavailable.WithCause(err)
	}
	if !current.CanDelete() {
		return ErrImageTaskDeleteNotAllowed
	}
	return ErrImageTaskUnavailable
}

// StreamDownloadZip creates one ZIP archive for every image associated with a
// completed task. Files are opened through the configured object storage using
// exact keys recorded at upload time, never by fetching the URLs stored in the
// task response.
func (s *ImageTaskService) StreamDownloadZip(ctx context.Context, owner ImageTaskOwner, id string, writer io.Writer) (int, error) {
	if writer == nil {
		return 0, ErrImageTaskDownload
	}
	if s == nil || s.store == nil {
		return 0, ErrImageTaskUnavailable
	}
	task, err := s.readRecord(ctx, owner, strings.TrimSpace(id))
	if err != nil {
		return 0, err
	}
	if !s.acquireDownload(owner.UserID) {
		return 0, ErrImageTaskDownloadLimited
	}
	defer s.releaseDownload(owner.UserID)
	urls := imageTaskURLs(task.Result)
	if len(urls) == 0 {
		return 0, ErrImageTaskNoImages
	}
	if len(urls) > maxImageTaskZipImages {
		return 0, ErrImageTaskZipTooLarge
	}
	if len(task.StorageKeys) != len(urls) {
		return 0, ErrImageTaskDownload
	}
	uploader, _ := s.current()
	if uploader == nil {
		return 0, ErrImageTaskDownload
	}

	streamCtx, cancel := context.WithTimeout(ctx, maxImageTaskZipDuration)
	defer cancel()
	limited := &imageTaskZipLimitWriter{writer: writer, limit: maxImageTaskZipBytes}
	archive := zip.NewWriter(limited)
	var sourceBytes int64
	for index := range urls {
		object, extension, openErr := uploader.OpenStoredTaskImage(streamCtx, task.StorageKeys[index])
		if openErr != nil {
			_ = archive.Close()
			return index, ErrImageTaskDownload.WithCause(openErr)
		}
		entry, createErr := archive.Create(fmt.Sprintf("image-%d%s", index+1, extension))
		if createErr != nil {
			_ = object.Body.Close()
			_ = archive.Close()
			return index, imageTaskZipError(createErr)
		}
		remaining := maxImageTaskZipBytes - sourceBytes
		if object.Size > remaining || remaining <= 0 {
			_ = object.Body.Close()
			_ = archive.Close()
			return index, ErrImageTaskZipTooLarge
		}
		copied, copyErr := io.Copy(entry, io.LimitReader(object.Body, remaining+1))
		closeErr := object.Body.Close()
		if copyErr != nil {
			_ = archive.Close()
			return index, imageTaskZipError(copyErr)
		}
		sourceBytes += copied
		if copied > remaining {
			_ = archive.Close()
			return index, ErrImageTaskZipTooLarge
		}
		if closeErr != nil {
			_ = archive.Close()
			return index, ErrImageTaskDownload.WithCause(closeErr)
		}
		if limited.exceeded {
			_ = archive.Close()
			return index, ErrImageTaskZipTooLarge
		}
	}
	if err := archive.Close(); err != nil {
		return len(urls), imageTaskZipError(err)
	}
	return len(urls), nil
}

func (s *ImageTaskService) acquireDownload(userID int64) bool {
	s.downloadMu.Lock()
	defer s.downloadMu.Unlock()
	if s.downloads == nil {
		s.downloads = make(map[int64]bool)
	}
	if s.downloads[userID] {
		return false
	}
	s.downloads[userID] = true
	return true
}
func (s *ImageTaskService) releaseDownload(userID int64) {
	s.downloadMu.Lock()
	defer s.downloadMu.Unlock()
	delete(s.downloads, userID)
}

type imageTaskZipLimitWriter struct {
	writer   io.Writer
	limit    int64
	written  int64
	exceeded bool
}

func (w *imageTaskZipLimitWriter) Write(data []byte) (int, error) {
	if w == nil || w.writer == nil {
		return 0, io.ErrClosedPipe
	}
	if w.limit > 0 && w.written+int64(len(data)) > w.limit {
		w.exceeded = true
		return 0, ErrImageTaskZipTooLarge
	}
	n, err := w.writer.Write(data)
	w.written += int64(n)
	return n, err
}

func imageTaskZipError(err error) error {
	if errors.Is(err, ErrImageTaskZipTooLarge) {
		return ErrImageTaskZipTooLarge.WithCause(err)
	}
	return ErrImageTaskDownload.WithCause(err)
}

func (s *ImageTaskService) Complete(ctx context.Context, id string, statusCode int, result json.RawMessage) error {
	defer closeImageResultDownloadClient(ctx)
	if !json.Valid(result) {
		return s.Fail(ctx, id, http.StatusBadGateway, imageTaskErrorJSON("api_error", "upstream returned a non-JSON image response"))
	}
	task, err := s.pending(ctx, id)
	if err != nil || task == nil {
		return err
	}
	uploader, _ := s.current()
	if s.resolve != nil && uploader == nil {
		return s.finish(ctx, task, ImageTaskStatusFailed, http.StatusServiceUnavailable, nil, imageTaskErrorJSON("api_error", "image storage unavailable"), nil)
	}
	var storageKeys []string
	if uploader != nil {
		// The native uploader uses deterministic object keys. Acquiring the
		// claim AFTER Rewrite would still let a losing worker replace bytes.
		claim := *task
		claim.UploadClaim = uuid.NewString()
		uploadCtx, cancel := context.WithTimeout(ctx, s.ExecutionTimeout())
		defer cancel()
		deadline, _ := uploadCtx.Deadline()
		claim.UploadUntil = deadline.UnixMilli()
		ok, err := s.store.CompareAndSwap(ctx, task, &claim, 0)
		if err != nil {
			return imageTaskStoreError(err)
		}
		if !ok {
			return nil
		}
		task = &claim
		rewritten, keys, err := uploader.rewriteWithKeys(uploadCtx, id, result)
		if err != nil {
			// 转存失败不回退存 base64，避免大 blob 撑爆 Redis：直接把任务标记为失败。
			logger.L().Error("image_task.offload_failed", zap.String("task_id", id), zap.Error(err))
			return s.finish(ctx, task, ImageTaskStatusFailed, http.StatusBadGateway, nil, imageTaskErrorJSON("api_error", "failed to store generated image to object storage"), nil)
		}
		if task.expired() {
			return s.timeout(ctx, task)
		}
		if firstImageTaskURL(rewritten) == "" {
			return s.finish(ctx, task, ImageTaskStatusFailed, http.StatusBadGateway, nil, imageTaskErrorJSON("api_error", "image storage returned no image"), nil)
		}
		result = rewritten
		storageKeys = keys
	}
	return s.finish(ctx, task, ImageTaskStatusCompleted, statusCode, result, nil, storageKeys)
}

func (task *ImageTaskRecord) expired() bool {
	until := task.ExecutionUntil
	if task.UploadClaim != "" {
		until = task.UploadUntil
	}
	return task.Status == ImageTaskStatusProcessing && until > 0 && time.Now().UnixMilli() >= until
}

func (s *ImageTaskService) timeout(ctx context.Context, task *ImageTaskRecord) error {
	return s.finish(ctx, task, ImageTaskStatusFailed, http.StatusGatewayTimeout, nil, imageTaskErrorJSON("timeout_error", "image task timed out"), nil)
}

func imageTaskStoreError(err error) error {
	if errors.Is(err, ErrImageTaskNotFound) {
		return ErrImageTaskNotFound
	}
	return ErrImageTaskUnavailable.WithCause(err)
}

func (s *ImageTaskService) pending(ctx context.Context, id string) (*ImageTaskRecord, error) {
	if s == nil || s.store == nil {
		return nil, ErrImageTaskUnavailable
	}
	lookupCtx, lookupCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	task, err := s.store.Get(lookupCtx, id)
	lookupCancel()
	if err != nil {
		// Internal completion already owns this accepted task ID. Redis outages
		// and timeouts must not discard an observed provider result: recover the
		// accepted identity from durable history with an independent budget.
		if s.history != nil {
			if reader, ok := s.history.(ImageTaskCompletionReader); ok && !errors.Is(err, ErrImageTaskNotFound) {
				recoveryCtx, recoveryCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
				recovered, recoveryErr := reader.GetForCompletion(recoveryCtx, id)
				recoveryCancel()
				if recoveryErr != nil {
					return nil, imageTaskStoreError(err)
				}
				task = recovered
			}
		}
		if task == nil {
			return nil, imageTaskStoreError(err)
		}
	}
	if task.expired() {
		return nil, s.timeout(ctx, task)
	}
	if task.Status != ImageTaskStatusProcessing || task.UploadClaim != "" {
		return nil, nil
	}
	return task, nil
}

func (s *ImageTaskService) Fail(ctx context.Context, id string, statusCode int, taskErr json.RawMessage) error {
	task, err := s.pending(ctx, id)
	if task == nil || err != nil {
		return err
	}
	if !json.Valid(taskErr) {
		taskErr = imageTaskErrorJSON("api_error", "image generation failed")
	}
	return s.finish(ctx, task, ImageTaskStatusFailed, statusCode, nil, taskErr, nil)
}

func (s *ImageTaskService) finish(ctx context.Context, task *ImageTaskRecord, status string, statusCode int, result, taskErr json.RawMessage, storageKeys []string) error {
	if s == nil || s.store == nil {
		return ErrImageTaskUnavailable
	}
	next := *task
	now := time.Now().UTC()
	completedAt := now.Unix()
	next.UploadClaim, next.UploadUntil, next.ExecutionUntil = "", 0, 0
	next.HistoryPersisted = false
	next.Status = status
	next.HTTPStatus = statusCode
	next.Result = result
	next.StorageKeys = append([]string(nil), storageKeys...)
	next.ActualImages = imageTaskResultCount(result)
	next.Error = taskErr
	next.CompletedAt = &completedAt
	next.ExpiresAt = now.Add(s.resultTTL).Unix()
	// The execution cache and history are independent writes. A Redis outage
	// must not prevent a completed provider result from reaching durable history.
	historyCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	var persistenceErr error
	if s.history != nil {
		if historyErr := s.history.Save(historyCtx, &next); historyErr != nil {
			persistenceErr = historyErr
			logger.L().Error("image_task.history_update_failed", zap.String("task_id", next.ID), zap.Error(historyErr))
			if s.retryQueue != nil {
				retryCtx, retryCancel := context.WithTimeout(context.Background(), 5*time.Second)
				if enqueueErr := s.retryQueue.Enqueue(retryCtx, &next); enqueueErr != nil {
					logger.L().Error("image_task.history_retry_enqueue_failed", zap.String("task_id", next.ID), zap.Error(enqueueErr))
				} else {
					persistenceErr = nil
				}
				retryCancel()
			}
		} else {
			next.HistoryPersisted = true
		}
	}
	cacheCtx, cacheCancel := context.WithTimeout(context.Background(), 5*time.Second)
	cacheChanged, cacheErr := s.store.CompareAndSwap(cacheCtx, task, &next, s.resultTTL)
	cacheCancel()
	if cacheErr == nil && !cacheChanged {
		// Another worker or timeout already published a terminal state. Keep
		// durable history according to the winning terminal record.
		cacheErr = nil
	}
	if persistenceErr != nil {
		return ErrImageTaskUnavailable.WithCause(persistenceErr)
	}
	if cacheErr != nil && s.history == nil {
		return ErrImageTaskUnavailable.WithCause(cacheErr)
	}
	return nil
}

func imageTaskToPublic(task *ImageTaskRecord) *ImageTask {
	if task == nil {
		return nil
	}
	requestedImages := task.RequestedImages
	if requestedImages <= 0 {
		requestedImages = 1
	}
	actualImages := normalizedImageTaskActualImages(task)
	return &ImageTask{
		APIKeyDeleted:   task.APIKeyDeleted,
		ID:              task.ID,
		TaskID:          task.ID,
		Object:          "image.generation.task",
		RequestType:     task.RequestType,
		Model:           task.Model,
		Platform:        task.Platform,
		PromptPreview:   task.PromptPreview,
		RequestedImages: requestedImages,
		ActualImages:    actualImages,
		Status:          task.Status,
		HTTPStatus:      task.HTTPStatus,
		ImageURL:        firstImageTaskURL(task.Result),
		Result:          task.Result,
		Error:           task.Error,
		CreatedAt:       task.CreatedAt,
		CompletedAt:     task.CompletedAt,
		ExpiresAt:       task.ExpiresAt,
	}
}

// publicTask is the API view of a stored record. Stored result URLs were
// minted when the image was uploaded; a presigned one expires long before the
// history row does, so every read re-signs the recorded object keys instead of
// replaying the captured string.
func (s *ImageTaskService) publicTask(ctx context.Context, record *ImageTaskRecord) *ImageTask {
	task := imageTaskToPublic(record)
	if task == nil {
		return nil
	}
	if record.Status == ImageTaskStatusProcessing && record.HistoryPersisted {
		if s.store == nil {
			task.ExecutionStatus = "unconfirmed"
		} else if _, err := s.store.Get(ctx, record.ID); err != nil {
			task.ExecutionStatus = "unconfirmed"
		}
	}
	s.refreshTaskImageURLs(ctx, record, task)
	return task
}

func (s *ImageTaskService) refreshTaskImageURLs(ctx context.Context, record *ImageTaskRecord, task *ImageTask) {
	if record == nil || task == nil {
		return
	}
	task.ArchiveStatus, task.ReadStatus = "unarchived", "unarchived"
	if record.Status == ImageTaskStatusProcessing && record.ExpiresAt == 0 {
		task.ExecutionStatus = "unconfirmed"
	}
	count := imageTaskResultCount(record.Result)
	// Never replay a URL minted with an earlier endpoint, bucket or signature.
	task.ImageURL = ""
	if count > 0 {
		task.Result = imageTaskResultWithURLs(record.Result, make([]string, count))
	}
	if len(record.StorageKeys) == 0 {
		return
	}
	task.ArchiveStatus, task.ReadStatus = "incomplete", "incomplete"
	if record.Status != ImageTaskStatusCompleted || count == 0 || len(record.StorageKeys) != count {
		return
	}
	for _, key := range record.StorageKeys {
		if strings.TrimSpace(key) == "" {
			return
		}
	}
	if record.HistoryPersisted {
		task.ArchiveStatus = "archived"
	} else {
		task.ArchiveStatus = "unarchived"
	}
	task.ReadStatus = "storage_unavailable"
	uploader, _ := s.current()
	if uploader == nil {
		return
	}
	urls := make([]string, 0, count)
	for _, key := range record.StorageKeys {
		if checker, ok := uploader.storage.(ImageStorageObjectChecker); ok {
			if err := checker.CheckStoredImage(ctx, key); err != nil {
				if errors.Is(err, ErrImageTaskObjectMissing) {
					task.ReadStatus = "object_missing"
				}
				return
			}
		}
		signed, err := uploader.SignStoredTaskImage(ctx, key)
		if err != nil || strings.TrimSpace(signed) == "" {
			return
		}
		urls = append(urls, signed)
	}
	rewritten := imageTaskResultWithURLs(record.Result, urls)
	if len(rewritten) == 0 {
		return
	}
	task.Result, task.ImageURL, task.ReadStatus = rewritten, firstImageTaskURL(rewritten), "readable"
}

func imageTaskResultWithURLs(result json.RawMessage, urls []string) json.RawMessage {
	if len(result) == 0 || len(urls) == 0 || !json.Valid(result) {
		return nil
	}
	var top map[string]json.RawMessage
	if err := json.Unmarshal(result, &top); err != nil {
		return nil
	}
	rawData, ok := top["data"]
	if !ok {
		return nil
	}
	var items []map[string]json.RawMessage
	if err := json.Unmarshal(rawData, &items); err != nil || len(items) != len(urls) {
		return nil
	}
	for index, item := range items {
		if item == nil {
			return nil
		}
		encoded, err := json.Marshal(urls[index])
		if err != nil {
			return nil
		}
		delete(item, "b64_json")
		item["url"] = encoded
		items[index] = item
	}
	newData, err := json.Marshal(items)
	if err != nil {
		return nil
	}
	top["data"] = newData
	out, err := json.Marshal(top)
	if err != nil {
		return nil
	}
	return out
}

func firstImageTaskURL(result json.RawMessage) string {
	urls := imageTaskURLs(result)
	if len(urls) == 0 {
		return ""
	}
	return urls[0]
}

func imageTaskURLs(result json.RawMessage) []string {
	if len(result) == 0 || !json.Valid(result) {
		return nil
	}
	var response struct {
		Data []struct {
			URL string `json:"url"`
		} `json:"data"`
	}
	if json.Unmarshal(result, &response) != nil || len(response.Data) == 0 {
		return nil
	}
	urls := make([]string, 0, len(response.Data))
	for _, data := range response.Data {
		if url := strings.TrimSpace(data.URL); url != "" {
			urls = append(urls, url)
		}
	}
	return urls
}

func imageTaskResultCount(result json.RawMessage) int {
	if len(result) == 0 || !json.Valid(result) {
		return 0
	}
	var response struct {
		Data []json.RawMessage `json:"data"`
	}
	if json.Unmarshal(result, &response) != nil {
		return 0
	}
	return len(response.Data)
}

func normalizedImageTaskActualImages(task *ImageTaskRecord) int {
	if task == nil {
		return 0
	}
	if task.ActualImages > 0 || task.Status != ImageTaskStatusCompleted {
		return task.ActualImages
	}
	return imageTaskResultCount(task.Result)
}

func imageTaskErrorJSON(errorType, message string) json.RawMessage {
	data, _ := json.Marshal(map[string]string{"type": errorType, "message": message})
	return data
}
