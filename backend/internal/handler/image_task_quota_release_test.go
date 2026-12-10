//go:build unit || !integration

package handler

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	middleware "github.com/LuckyKuang/sub2api-plus/internal/server/middleware"
	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

const asyncImageQuotaTestLimit = 4

// asyncImageQuotaStore keeps the rolling-window semantics observable without
// Redis: Reserve and Release maintain the same used-unit counter the Lua script
// derives from ZCARD, so a released failure must free capacity immediately.
type asyncImageQuotaStore struct {
	mu         sync.Mutex
	used       int
	attempts   int
	releases   int
	releaseErr error
}

func (s *asyncImageQuotaStore) Reserve(_ context.Context, _ int64, requested, limit int, _ string) (service.AsyncImageRateLimitStoreResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.used+requested > limit {
		return service.AsyncImageRateLimitStoreResult{Allowed: false, RetryAfter: time.Second}, nil
	}
	s.used += requested
	return service.AsyncImageRateLimitStoreResult{Allowed: true}, nil
}

func (s *asyncImageQuotaStore) Release(_ context.Context, _ int64, _ string, requested int) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.attempts++
	if s.releaseErr != nil {
		return s.releaseErr
	}
	s.releases++
	s.used -= requested
	return nil
}

func (s *asyncImageQuotaStore) releaseCount() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.releases
}

func (s *asyncImageQuotaStore) attemptCount() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.attempts
}

func (s *asyncImageQuotaStore) usedUnits() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.used
}

type asyncImageQuotaSettingRepo struct {
	service.SettingRepository
	values map[string]string
}

func (r *asyncImageQuotaSettingRepo) GetValue(_ context.Context, key string) (string, error) {
	return r.values[key], nil
}

func newAsyncImageQuotaTestHandler(t *testing.T, quota *asyncImageQuotaStore, store *asyncImageMemoryStore) *AsyncImageHandler {
	t.Helper()
	settings := service.NewSettingService(&asyncImageQuotaSettingRepo{values: map[string]string{
		service.SettingKeyAsyncImageUserImagesPerMinute: "4",
	}}, nil)
	return &AsyncImageHandler{
		tasks:       service.NewImageTaskServiceWithUploader(store, nil, time.Hour, time.Minute),
		openAI:      newGatewayAdmissionForTest(),
		rateLimiter: service.NewAsyncImageRateLimiter(quota, settings),
	}
}

func asyncImageQuotaContext(userID, keyID int64) (*gin.Context, *httptest.ResponseRecorder) {
	response := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(response)
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/images/generations/async",
		strings.NewReader(`{"model":"gpt-image-1","prompt":"safe","n":4}`))
	c.Request.Header.Set("Content-Type", "application/json")
	groupID := int64(3)
	c.Set(string(middleware.ContextKeyAPIKey), &service.APIKey{ID: keyID, UserID: userID, GroupID: &groupID, Group: &service.Group{ID: groupID, Platform: service.PlatformOpenAI, AllowImageGeneration: true}})
	c.Set(string(middleware.ContextKeyUser), middleware.AuthSubject{UserID: userID, Concurrency: 3})
	return c, response
}

func submitAsyncImageQuotaTask(t *testing.T, h *AsyncImageHandler, userID, keyID int64) string {
	t.Helper()
	c, response := asyncImageQuotaContext(userID, keyID)
	h.Submit(c)
	require.Equal(t, http.StatusAccepted, response.Code, response.Body.String())
	var created struct {
		ID string `json:"id"`
	}
	require.NoError(t, json.Unmarshal(response.Body.Bytes(), &created))
	require.NotEmpty(t, created.ID)
	return created.ID
}

func waitAsyncImageQuotaTerminal(t *testing.T, h *AsyncImageHandler, owner service.ImageTaskOwner, taskID string) *service.ImageTask {
	t.Helper()
	var terminal *service.ImageTask
	require.Eventually(t, func() bool {
		task, err := h.tasks.Get(context.Background(), owner, taskID)
		if err != nil || task.Status == service.ImageTaskStatusProcessing {
			return false
		}
		terminal = task
		return true
	}, 2*time.Second, time.Millisecond)
	return terminal
}

// A failed request must return its four reserved units before the rolling
// window expires: one n=4 failure previously locked the whole per-user
// allowance, so an immediate retry answered 429.
func TestAsyncImageFailedTaskReleasesQuotaWithinWindow(t *testing.T) {
	quota := &asyncImageQuotaStore{}
	store := &asyncImageMemoryStore{tasks: make(map[string]*service.ImageTaskRecord)}
	h := newAsyncImageQuotaTestHandler(t, quota, store)
	h.execute = func(_ string, c *gin.Context) {
		c.JSON(http.StatusBadGateway, gin.H{"error": gin.H{"message": "isolated upstream failure"}})
	}
	owner := service.ImageTaskOwner{UserID: 7, APIKeyID: 9}

	taskID := submitAsyncImageQuotaTask(t, h, owner.UserID, owner.APIKeyID)
	require.Eventually(t, func() bool { return quota.releaseCount() == 1 }, 2*time.Second, time.Millisecond)

	record := waitAsyncImageQuotaTerminal(t, h, owner, taskID)
	require.Equal(t, service.ImageTaskStatusFailed, record.Status)
	require.Zero(t, quota.usedUnits(), "a failed task cannot keep its reserved units")

	retry, err := h.rateLimiter.Reserve(context.Background(), owner.UserID, asyncImageQuotaTestLimit)
	require.NoError(t, err, "the same n=4 request must be admitted immediately after a failure")
	require.NotNil(t, retry)
	require.NoError(t, retry.Release(context.Background()))
}

// A completed task keeps the window charged, so the limit still caps real
// output rather than submission attempts.
func TestAsyncImageCompletedTaskKeepsQuota(t *testing.T) {
	quota := &asyncImageQuotaStore{}
	store := &asyncImageMemoryStore{tasks: make(map[string]*service.ImageTaskRecord)}
	h := newAsyncImageQuotaTestHandler(t, quota, store)
	h.execute = func(_ string, c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"data": []gin.H{{"url": "https://example.test/image.png"}}})
	}
	owner := service.ImageTaskOwner{UserID: 11, APIKeyID: 13}

	taskID := submitAsyncImageQuotaTask(t, h, owner.UserID, owner.APIKeyID)
	record := waitAsyncImageQuotaTerminal(t, h, owner, taskID)

	require.Equal(t, service.ImageTaskStatusCompleted, record.Status)
	require.Zero(t, quota.releaseCount(), "successful output must consume the reserved units")
	require.Equal(t, asyncImageQuotaTestLimit, quota.usedUnits())
	_, err := h.rateLimiter.Reserve(context.Background(), owner.UserID, 1)
	var exceeded *service.AsyncImageRateLimitExceeded
	require.ErrorAs(t, err, &exceeded)
}

func TestAsyncImageTimeoutReleasesQuota(t *testing.T) {
	quota := &asyncImageQuotaStore{}
	store := &asyncImageMemoryStore{tasks: make(map[string]*service.ImageTaskRecord)}
	h := newAsyncImageQuotaTestHandler(t, quota, store)
	h.execute = func(_ string, c *gin.Context) {
		ctx, cancel := context.WithCancel(c.Request.Context())
		cancel()
		c.Request = c.Request.WithContext(ctx)
	}
	owner := service.ImageTaskOwner{UserID: 17, APIKeyID: 19}

	taskID := submitAsyncImageQuotaTask(t, h, owner.UserID, owner.APIKeyID)
	record := waitAsyncImageQuotaTerminal(t, h, owner, taskID)

	require.Equal(t, service.ImageTaskStatusFailed, record.Status)
	require.Equal(t, http.StatusGatewayTimeout, record.HTTPStatus)
	require.Equal(t, 1, quota.releaseCount(), "a cancelled execution context must not block the release")
}

func TestAsyncImagePanicReleasesQuota(t *testing.T) {
	quota := &asyncImageQuotaStore{}
	store := &asyncImageMemoryStore{tasks: make(map[string]*service.ImageTaskRecord)}
	h := newAsyncImageQuotaTestHandler(t, quota, store)
	h.execute = func(_ string, _ *gin.Context) { panic("isolated worker panic") }
	owner := service.ImageTaskOwner{UserID: 23, APIKeyID: 29}

	taskID := submitAsyncImageQuotaTask(t, h, owner.UserID, owner.APIKeyID)
	require.Eventually(t, func() bool { return quota.releaseCount() == 1 }, 2*time.Second, time.Millisecond)

	record := waitAsyncImageQuotaTerminal(t, h, owner, taskID)
	require.Equal(t, service.ImageTaskStatusFailed, record.Status)
	require.Equal(t, http.StatusInternalServerError, record.HTTPStatus)
}

// Complete can turn a persisted task into failed without passing through
// failTask; that terminal path must release too.
func TestAsyncImageStorageFailureReleasesQuota(t *testing.T) {
	quota := &asyncImageQuotaStore{}
	store := &asyncImageMemoryStore{tasks: make(map[string]*service.ImageTaskRecord)}
	h := newAsyncImageQuotaTestHandler(t, quota, store)
	storage := &asyncImageCapacityFailStorage{}
	h.tasks = service.NewImageTaskServiceWithUploader(store, service.NewImageResultUploader(storage, "test/", false, 0, nil), time.Hour, time.Minute)
	h.execute = func(_ string, c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"data": []gin.H{{"b64_json": base64.StdEncoding.EncodeToString(asyncImageTestPNG)}}})
	}
	owner := service.ImageTaskOwner{UserID: 31, APIKeyID: 37}

	taskID := submitAsyncImageQuotaTask(t, h, owner.UserID, owner.APIKeyID)
	require.Eventually(t, func() bool { return quota.releaseCount() == 1 }, 2*time.Second, time.Millisecond)

	record := waitAsyncImageQuotaTerminal(t, h, owner, taskID)
	require.Equal(t, service.ImageTaskStatusFailed, record.Status)
	require.EqualValues(t, 1, storage.calls.Load())
	require.Zero(t, quota.usedUnits())
}

// A Redis failure during release must keep the task response intact; the
// window then expires on its own.
func TestAsyncImageQuotaReleaseFailureKeepsFailedTask(t *testing.T) {
	quota := &asyncImageQuotaStore{releaseErr: context.DeadlineExceeded}
	store := &asyncImageMemoryStore{tasks: make(map[string]*service.ImageTaskRecord)}
	h := newAsyncImageQuotaTestHandler(t, quota, store)
	h.execute = func(_ string, c *gin.Context) {
		c.JSON(http.StatusBadGateway, gin.H{"error": gin.H{"message": "isolated upstream failure"}})
	}
	owner := service.ImageTaskOwner{UserID: 41, APIKeyID: 43}

	taskID := submitAsyncImageQuotaTask(t, h, owner.UserID, owner.APIKeyID)
	require.Eventually(t, func() bool { return quota.attemptCount() == 1 }, 2*time.Second, time.Millisecond)
	require.Zero(t, quota.releaseCount(), "a store error must surface as a warn, not a silent success")

	record := waitAsyncImageQuotaTerminal(t, h, owner, taskID)
	require.Equal(t, service.ImageTaskStatusFailed, record.Status, "the task response must survive a failed release")
}
