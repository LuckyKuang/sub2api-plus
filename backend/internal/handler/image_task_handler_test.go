//go:build unit || !integration

package handler

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"image"
	"image/png"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	pkghttputil "github.com/LuckyKuang/sub2api-plus/internal/pkg/httputil"
	middleware2 "github.com/LuckyKuang/sub2api-plus/internal/server/middleware"
	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

type asyncImageDownloadStorage struct {
	objects map[string][]byte
	openErr error
}

type asyncImageOpsCaptureRepo struct {
	service.OpsRepository
	entry *service.OpsInsertErrorLogInput
}

func (r *asyncImageOpsCaptureRepo) InsertErrorLog(_ context.Context, entry *service.OpsInsertErrorLogInput) (int64, error) {
	r.entry = entry
	return 1, nil
}

func (r *asyncImageOpsCaptureRepo) BatchInsertErrorLogs(ctx context.Context, entries []*service.OpsInsertErrorLogInput) (int64, error) {
	var inserted int64
	for _, entry := range entries {
		if entry == nil {
			continue
		}
		if _, err := r.InsertErrorLog(ctx, entry); err != nil {
			return inserted, err
		}
		inserted++
	}
	return inserted, nil
}

func (s *asyncImageDownloadStorage) Save(_ context.Context, key, _ string, data []byte) (string, error) {
	if s.objects == nil {
		s.objects = make(map[string][]byte)
	}
	s.objects[key] = append([]byte(nil), data...)
	return "https://cdn.example.test/" + key, nil
}

func (s *asyncImageDownloadStorage) Sign(_ context.Context, key string) (string, error) {
	return "https://cdn.example.test/" + key + "?fresh=true", nil
}

func (s *asyncImageDownloadStorage) Open(_ context.Context, key string) (*service.ImageStorageObject, error) {
	if s.openErr != nil {
		return nil, s.openErr
	}
	data, ok := s.objects[key]
	if !ok {
		return nil, service.ErrImageTaskNotFound
	}
	return &service.ImageStorageObject{
		Body:        io.NopCloser(bytes.NewReader(data)),
		ContentType: "image/png",
		Size:        int64(len(data)),
	}, nil
}

var asyncImageTestPNG = []byte{
	0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
	0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
	0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
	0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
	0x89, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x44, 0x41,
	0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0xf0,
	0x1f, 0x00, 0x05, 0x80, 0x02, 0x3f, 0x49, 0xc2,
	0xfb, 0x58, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45,
	0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
}

type asyncImageMemoryHistory struct {
	mu    sync.RWMutex
	tasks map[string]*service.ImageTaskRecord
	order []string
}

func (h *asyncImageMemoryHistory) ListConsole(ctx context.Context, owner service.ImageTaskOwner, filter service.ImageTaskHistoryFilter) ([]*service.ImageTaskRecord, bool, error) {
	return h.List(ctx, owner, filter)
}

func (h *asyncImageMemoryHistory) GetConsole(ctx context.Context, owner service.ImageTaskOwner, id string) (*service.ImageTaskRecord, error) {
	return h.Get(ctx, owner, id)
}

func (h *asyncImageMemoryHistory) Save(_ context.Context, task *service.ImageTaskRecord) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.tasks == nil {
		h.tasks = make(map[string]*service.ImageTaskRecord)
	}
	if _, exists := h.tasks[task.ID]; !exists {
		h.order = append(h.order, task.ID)
	}
	copy := *task
	copy.Result = append(json.RawMessage(nil), task.Result...)
	copy.Error = append(json.RawMessage(nil), task.Error...)
	h.tasks[task.ID] = &copy
	return nil
}

func (h *asyncImageMemoryHistory) List(_ context.Context, owner service.ImageTaskOwner, filter service.ImageTaskHistoryFilter) ([]*service.ImageTaskRecord, bool, error) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	if filter.Limit <= 0 {
		filter.Limit = 20
	}
	matched := make([]*service.ImageTaskRecord, 0, len(h.order))
	for i := len(h.order) - 1; i >= 0; i-- {
		task := h.tasks[h.order[i]]
		if task == nil {
			continue
		}
		if !owner.Matches(task) || (filter.Status != "" && task.Status != filter.Status) ||
			(filter.Platform != "" && task.Platform != filter.Platform) ||
			(filter.Model != "" && task.Model != filter.Model) {
			continue
		}
		copy := *task
		copy.Result = append(json.RawMessage(nil), task.Result...)
		copy.Error = append(json.RawMessage(nil), task.Error...)
		matched = append(matched, &copy)
	}
	if filter.Offset >= len(matched) {
		return nil, false, nil
	}
	matched = matched[filter.Offset:]
	hasMore := len(matched) > filter.Limit
	if hasMore {
		matched = matched[:filter.Limit]
	}
	return matched, hasMore, nil
}

func (h *asyncImageMemoryHistory) Get(_ context.Context, owner service.ImageTaskOwner, id string) (*service.ImageTaskRecord, error) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	task := h.tasks[id]
	if task == nil || !owner.Matches(task) {
		return nil, service.ErrImageTaskNotFound
	}
	copy := *task
	return &copy, nil
}

func (h *asyncImageMemoryHistory) HasAnyTaskForUser(_ context.Context, userID int64) (bool, error) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	for _, task := range h.tasks {
		if task != nil && task.UserID == userID {
			return true, nil
		}
	}
	return false, nil
}

func (h *asyncImageMemoryHistory) DeleteFailed(_ context.Context, owner service.ImageTaskOwner, id string) (bool, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	task := h.tasks[id]
	if task == nil || !owner.Matches(task) || task.Status != service.ImageTaskStatusFailed {
		return false, nil
	}
	delete(h.tasks, id)
	return true, nil
}

func TestAsyncImageHandlerSubmitAndPoll(t *testing.T) {
	gin.SetMode(gin.TestMode)
	store := &asyncImageMemoryStore{tasks: make(map[string]*service.ImageTaskRecord)}
	storage := &asyncImageDownloadStorage{}
	tasks := service.NewImageTaskServiceWithUploader(store, service.NewImageResultUploader(storage, "images/", false, 0, nil), time.Hour, time.Minute)
	tasks.SetHistoryRepository(&asyncImageMemoryHistory{})
	release := make(chan struct{})
	h := &AsyncImageHandler{openAI: newGatewayAdmissionForTest(), tasks: tasks}
	h.execute = func(_ string, c *gin.Context) {
		<-release
		c.JSON(http.StatusOK, gin.H{"created": 123, "data": []gin.H{{"b64_json": base64.StdEncoding.EncodeToString(asyncImageTestPNG)}}})
	}

	router := gin.New()
	router.Use(func(c *gin.Context) {
		groupID := int64(3)
		c.Set(string(middleware2.ContextKeyAPIKey), &service.APIKey{
			ID:      9,
			UserID:  7,
			GroupID: &groupID,
			Group:   &service.Group{ID: groupID, Platform: service.PlatformOpenAI, AllowImageGeneration: true},
		})
		c.Set(string(middleware2.ContextKeyUser), middleware2.AuthSubject{UserID: 7, Concurrency: 3})
		c.Next()
	})
	router.POST("/v1/images/generations/async", h.Submit)
	router.GET("/v1/images/tasks", h.List)
	router.GET("/v1/images/tasks/:task_id", h.Get)

	requestCtx, cancelRequest := context.WithCancel(context.Background())
	req := httptest.NewRequest(http.MethodPost, "/v1/images/generations/async", strings.NewReader(`{"model":"gpt-image-1","prompt":"cat"}`)).WithContext(requestCtx)
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	require.Equal(t, http.StatusAccepted, w.Code)
	require.Equal(t, "no-store", w.Header().Get("Cache-Control"))
	require.Equal(t, "3", w.Header().Get("Retry-After"))

	var accepted struct {
		TaskID  string `json:"task_id"`
		Status  string `json:"status"`
		PollURL string `json:"poll_url"`
	}
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &accepted))
	require.Equal(t, service.ImageTaskStatusProcessing, accepted.Status)
	require.Equal(t, "/v1/images/tasks/"+accepted.TaskID, accepted.PollURL)
	require.Equal(t, accepted.PollURL, w.Header().Get("Location"))

	// The detached background request must survive completion of/cancellation
	// from the short submission request.
	cancelRequest()
	close(release)
	require.Eventually(t, func() bool {
		got, err := tasks.Get(context.Background(), service.ImageTaskOwner{UserID: 7, APIKeyID: 9}, accepted.TaskID)
		return err == nil && got.Status == service.ImageTaskStatusCompleted
	}, time.Second, 10*time.Millisecond)

	pollReq := httptest.NewRequest(http.MethodGet, accepted.PollURL, nil)
	pollWriter := httptest.NewRecorder()
	router.ServeHTTP(pollWriter, pollReq)
	require.Equal(t, http.StatusOK, pollWriter.Code)
	require.Equal(t, "no-store", pollWriter.Header().Get("Cache-Control"))
	require.Empty(t, pollWriter.Header().Get("Retry-After"))
	// R6: successful polling returns a fresh link for the archived exact key,
	// rather than replaying the URL captured when the object was uploaded.
	var polled service.ImageTask
	require.NoError(t, json.Unmarshal(pollWriter.Body.Bytes(), &polled))
	require.Equal(t, "https://cdn.example.test/images/"+accepted.TaskID+"-0.png?fresh=true", polled.ImageURL)
	require.Equal(t, "readable", polled.ReadStatus)
	require.NotContains(t, pollWriter.Body.String(), "b64_json")

	listReq := httptest.NewRequest(http.MethodGet, "/v1/images/tasks?status=completed&limit=20", nil)
	listWriter := httptest.NewRecorder()
	router.ServeHTTP(listWriter, listReq)
	require.Equal(t, http.StatusOK, listWriter.Code)
	require.Equal(t, "no-store", listWriter.Header().Get("Cache-Control"))
	var list struct {
		Object  string              `json:"object"`
		Data    []service.ImageTask `json:"data"`
		HasMore bool                `json:"has_more"`
	}
	require.NoError(t, json.Unmarshal(listWriter.Body.Bytes(), &list))
	require.Equal(t, "list", list.Object)
	require.False(t, list.HasMore)
	require.Len(t, list.Data, 1)
	require.Equal(t, accepted.TaskID, list.Data[0].TaskID)
	require.Equal(t, service.ImageTaskStatusCompleted, list.Data[0].Status)
}

func TestAsyncImageHandlerSupportUsesSameKeyScopedRead(t *testing.T) {
	gin.SetMode(gin.TestMode)
	history := &asyncImageMemoryHistory{tasks: map[string]*service.ImageTaskRecord{
		"target": {ID: "target", UserID: 7, APIKeyID: 99, Status: service.ImageTaskStatusCompleted, Result: json.RawMessage(`{"data":[{"url":"https://expired.test/target.png"}]}`), StorageKeys: []string{"original/target.png"}, CreatedAt: 10},
		"other":  {ID: "other", UserID: 8, APIKeyID: 100, Status: service.ImageTaskStatusCompleted, CreatedAt: 20},
	}, order: []string{"target", "other"}}
	tasks := service.NewImageTaskServiceWithUploader(&asyncImageMemoryStore{tasks: history.tasks}, service.NewImageResultUploader(&asyncImageDownloadStorage{}, "new-prefix/", false, 0, nil), time.Hour, time.Minute)
	tasks.SetHistoryRepository(history)
	h := &AsyncImageHandler{openAI: newGatewayAdmissionForTest(), tasks: tasks}
	router := gin.New()
	router.Use(func(c *gin.Context) {
		c.Set(string(middleware2.ContextKeyAPIKey), &service.APIKey{ID: 99, UserID: 7})
		c.Set(string(middleware2.ContextKeyUser), middleware2.AuthSubject{UserID: 7, Concurrency: 3})
	})
	router.GET("/support/images/tasks", h.List)
	router.GET("/support/images/tasks/:task_id", h.Get)
	list := httptest.NewRecorder()
	router.ServeHTTP(list, httptest.NewRequest(http.MethodGet, "/support/images/tasks", nil))
	require.Equal(t, http.StatusOK, list.Code)
	require.Contains(t, list.Body.String(), "https://cdn.example.test/original/target.png?fresh=true")
	require.NotContains(t, list.Body.String(), "expired.test")
	require.NotContains(t, list.Body.String(), "other")
	require.NotContains(t, list.Body.String(), "storage_keys")
	forbidden := httptest.NewRecorder()
	router.ServeHTTP(forbidden, httptest.NewRequest(http.MethodGet, "/support/images/tasks/other", nil))
	require.Equal(t, http.StatusNotFound, forbidden.Code)
	require.Len(t, history.tasks, 2)
}

func TestAsyncImageHandlerSubmitEditPreservesMultipartRequestAndTaskType(t *testing.T) {
	gin.SetMode(gin.TestMode)
	store := &asyncImageMemoryStore{tasks: make(map[string]*service.ImageTaskRecord)}
	tasks := service.NewImageTaskServiceWithUploader(store, nil, time.Hour, time.Minute)
	var executedPath string
	var executedContentType string
	var executedBody []byte
	h := &AsyncImageHandler{openAI: newGatewayAdmissionForTest(), tasks: tasks}
	h.execute = func(_ string, c *gin.Context) {
		executedPath = c.Request.URL.Path
		executedContentType = c.GetHeader("Content-Type")
		executedBody, _ = io.ReadAll(c.Request.Body)
		c.JSON(http.StatusOK, gin.H{"created": 123, "data": []gin.H{{"url": "https://example.test/edited.png"}}})
	}

	router := gin.New()
	router.Use(asyncImageTestAPIKeyMiddleware)
	router.POST("/v1/images/edits/async", h.Submit)

	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	require.NoError(t, writer.WriteField("model", "gpt-image-2"))
	require.NoError(t, writer.WriteField("prompt", "replace the background"))
	require.NoError(t, writer.WriteField("n", "2"))
	image, err := writer.CreateFormFile("image[]", "source.png")
	require.NoError(t, err)
	_, err = image.Write(asyncImageTestPNG)
	require.NoError(t, err)
	mask, err := writer.CreateFormFile("mask", "mask.png")
	require.NoError(t, err)
	_, err = mask.Write(asyncImageTestPNG)
	require.NoError(t, err)
	require.NoError(t, writer.Close())

	req := httptest.NewRequest(http.MethodPost, "/v1/images/edits/async", bytes.NewReader(body.Bytes()))
	req.Header.Set("Content-Type", writer.FormDataContentType())
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, req)
	require.Equal(t, http.StatusAccepted, recorder.Code)

	var accepted struct {
		TaskID string `json:"task_id"`
	}
	require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &accepted))
	require.Eventually(t, func() bool {
		task, getErr := tasks.Get(context.Background(), service.ImageTaskOwner{UserID: 7, APIKeyID: 9}, accepted.TaskID)
		return getErr == nil && task.Status == service.ImageTaskStatusCompleted
	}, time.Second, 10*time.Millisecond)

	task, err := tasks.Get(context.Background(), service.ImageTaskOwner{UserID: 7, APIKeyID: 9}, accepted.TaskID)
	require.NoError(t, err)
	require.Equal(t, "edit", task.RequestType)
	require.Equal(t, "/v1/images/edits", executedPath)
	require.Contains(t, executedContentType, "multipart/form-data")
	require.Contains(t, string(executedBody), `name="image[]"`)
	require.Contains(t, string(executedBody), `name="mask"`)
}

func TestAsyncImageHandlerDeleteFailedTask(t *testing.T) {
	gin.SetMode(gin.TestMode)
	task := &service.ImageTaskRecord{ID: "imgtask_failed", UserID: 7, APIKeyID: 9, Status: service.ImageTaskStatusFailed}
	store := &asyncImageMemoryStore{tasks: map[string]*service.ImageTaskRecord{task.ID: task}}
	history := &asyncImageMemoryHistory{tasks: map[string]*service.ImageTaskRecord{task.ID: task}, order: []string{task.ID}}
	tasks := service.NewImageTaskServiceWithOptions(store, time.Hour, time.Minute)
	tasks.SetHistoryRepository(history)
	h := &AsyncImageHandler{openAI: newGatewayAdmissionForTest(), tasks: tasks}

	router := gin.New()
	router.Use(asyncImageTestAPIKeyMiddleware)
	router.DELETE("/v1/images/tasks/:task_id", h.Delete)
	req := httptest.NewRequest(http.MethodDelete, "/v1/images/tasks/"+task.ID, nil)
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)

	require.Equal(t, http.StatusNoContent, w.Code)
	require.Equal(t, "no-store", w.Header().Get("Cache-Control"))
	_, getErr := store.Get(context.Background(), task.ID)
	require.ErrorIs(t, getErr, service.ErrImageTaskNotFound)
	_, getErr = history.Get(context.Background(), service.ImageTaskOwner{UserID: 7, APIKeyID: 9}, task.ID)
	require.ErrorIs(t, getErr, service.ErrImageTaskNotFound)
}

func TestAsyncImageHandlerDeleteRejectsProcessingTask(t *testing.T) {
	gin.SetMode(gin.TestMode)
	task := &service.ImageTaskRecord{ID: "imgtask_processing", UserID: 7, APIKeyID: 9, Status: service.ImageTaskStatusProcessing}
	store := &asyncImageMemoryStore{tasks: map[string]*service.ImageTaskRecord{task.ID: task}}
	history := &asyncImageMemoryHistory{tasks: map[string]*service.ImageTaskRecord{task.ID: task}}
	tasks := service.NewImageTaskServiceWithOptions(store, time.Hour, time.Minute)
	tasks.SetHistoryRepository(history)
	h := &AsyncImageHandler{openAI: newGatewayAdmissionForTest(), tasks: tasks}

	router := gin.New()
	router.Use(asyncImageTestAPIKeyMiddleware)
	router.DELETE("/v1/images/tasks/:task_id", h.Delete)
	req := httptest.NewRequest(http.MethodDelete, "/v1/images/tasks/"+task.ID, nil)
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)

	require.Equal(t, http.StatusConflict, w.Code)
	require.Contains(t, w.Body.String(), "IMAGE_TASK_DELETE_NOT_ALLOWED")
	_, getErr := store.Get(context.Background(), task.ID)
	require.NoError(t, getErr)
}

func TestAsyncImageHandlerFailedTaskEnqueuesOneSanitizedCorrelatedOpsError(t *testing.T) {
	setupOpsErrorLogTestQueue(t, 2)
	t.Cleanup(func() { resetOpsErrorLoggerStateForTest(t) })
	gin.SetMode(gin.TestMode)

	store := &asyncImageMemoryStore{tasks: make(map[string]*service.ImageTaskRecord)}
	tasks := service.NewImageTaskServiceWithUploader(store, nil, time.Hour, time.Minute)
	opsRepo := &asyncImageOpsCaptureRepo{}
	h := &AsyncImageHandler{
		openAI: newGatewayAdmissionForTest(),
		tasks:  tasks,
		ops:    service.NewOpsService(opsRepo, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil),
	}
	h.execute = func(_ string, c *gin.Context) {
		upstreamStatus := http.StatusServiceUnavailable
		upstreamMessage := "upstream rejected request: https://provider.example/v1/images?access_token=secret-value"
		upstreamDetail := `{"authorization":"Bearer top-secret","message":"provider unavailable"}`
		c.Set(service.OpsUpstreamStatusCodeKey, upstreamStatus)
		c.Set(service.OpsUpstreamErrorMessageKey, upstreamMessage)
		c.Set(service.OpsUpstreamErrorDetailKey, upstreamDetail)
		c.Set(service.OpsUpstreamErrorsKey, []*service.OpsUpstreamErrorEvent{{
			Platform:           service.PlatformOpenAI,
			AccountID:          22,
			UpstreamStatusCode: upstreamStatus,
			Message:            upstreamMessage,
			Detail:             upstreamDetail,
		}})
		c.JSON(http.StatusBadGateway, gin.H{"error": gin.H{
			"type":    "upstream_error",
			"message": upstreamMessage,
		}})
	}

	router := gin.New()
	router.Use(asyncImageTestAPIKeyMiddleware)
	router.POST("/v1/images/edits/async", h.Submit)

	req := httptest.NewRequest(http.MethodPost, "/v1/images/edits/async", strings.NewReader(`{"model":"gpt-image-2","prompt":"replace background"}`))
	req.Header.Set("Content-Type", "application/json")
	writer := httptest.NewRecorder()
	router.ServeHTTP(writer, req)
	require.Equal(t, http.StatusAccepted, writer.Code)

	var accepted struct {
		TaskID string `json:"task_id"`
	}
	require.NoError(t, json.Unmarshal(writer.Body.Bytes(), &accepted))

	var job opsErrorLogJob
	select {
	case job = <-opsErrorLogQueue:
	case <-time.After(time.Second):
		t.Fatal("expected failed async image task to enqueue an Ops error")
	}
	require.NotNil(t, job.entry)
	entry := job.entry
	require.Equal(t, accepted.TaskID, entry.AsyncTaskID)
	require.Equal(t, "upstream", entry.ErrorPhase)
	require.Equal(t, "upstream_error", entry.ErrorType)
	require.Equal(t, http.StatusBadGateway, entry.StatusCode)
	require.NotNil(t, entry.AccountID)
	require.EqualValues(t, 22, *entry.AccountID)
	require.Equal(t, EndpointImagesEdits, entry.InboundEndpoint)
	require.NotContains(t, entry.ErrorBody, "secret-value")
	require.NotContains(t, entry.ErrorBody, "top-secret")
	require.NotNil(t, entry.UpstreamErrorsJSON)
	require.NotContains(t, *entry.UpstreamErrorsJSON, "secret-value")
	require.NotContains(t, *entry.UpstreamErrorsJSON, "top-secret")
	require.NoError(t, job.ops.RecordError(context.Background(), entry))
	require.NotNil(t, opsRepo.entry)
	require.Equal(t, accepted.TaskID, opsRepo.entry.AsyncTaskID)
	require.NotNil(t, opsRepo.entry.UpstreamErrorMessage)
	require.NotContains(t, *opsRepo.entry.UpstreamErrorMessage, "secret-value")
	require.NotNil(t, opsRepo.entry.UpstreamErrorDetail)
	require.NotContains(t, *opsRepo.entry.UpstreamErrorDetail, "top-secret")

	task, err := tasks.Get(context.Background(), service.ImageTaskOwner{UserID: 7, APIKeyID: 9}, accepted.TaskID)
	require.NoError(t, err)
	require.Equal(t, service.ImageTaskStatusFailed, task.Status)
}

func TestAsyncImageHandlerRoutingFailureDoesNotInventUpstreamStatus(t *testing.T) {
	setupOpsErrorLogTestQueue(t, 1)
	t.Cleanup(func() { resetOpsErrorLoggerStateForTest(t) })
	gin.SetMode(gin.TestMode)

	store := &asyncImageMemoryStore{tasks: make(map[string]*service.ImageTaskRecord)}
	tasks := service.NewImageTaskServiceWithUploader(store, nil, time.Hour, time.Minute)
	h := &AsyncImageHandler{
		openAI: newGatewayAdmissionForTest(),
		tasks:  tasks,
		ops:    service.NewOpsService(nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil),
	}
	h.execute = func(_ string, c *gin.Context) {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": gin.H{
			"type":    "api_error",
			"message": "No available compatible accounts",
		}})
	}

	router := gin.New()
	router.Use(asyncImageTestAPIKeyMiddleware)
	router.POST("/v1/images/generations/async", h.Submit)
	writer := httptest.NewRecorder()
	router.ServeHTTP(writer, httptest.NewRequest(http.MethodPost, "/v1/images/generations/async", strings.NewReader(`{"model":"gpt-image-2","prompt":"cat"}`)))
	require.Equal(t, http.StatusAccepted, writer.Code)

	select {
	case job := <-opsErrorLogQueue:
		require.Equal(t, "routing", job.entry.ErrorPhase)
		require.Nil(t, job.entry.UpstreamStatusCode)
		require.Equal(t, "No available compatible accounts", job.entry.ErrorMessage)
	case <-time.After(time.Second):
		t.Fatal("expected routing failure to enqueue an Ops error")
	}
}

func TestAsyncImageHandlerSuccessfulTaskDoesNotEnqueueOpsError(t *testing.T) {
	setupOpsErrorLogTestQueue(t, 1)
	t.Cleanup(func() { resetOpsErrorLoggerStateForTest(t) })
	gin.SetMode(gin.TestMode)

	store := &asyncImageMemoryStore{tasks: make(map[string]*service.ImageTaskRecord)}
	tasks := service.NewImageTaskServiceWithUploader(store, nil, time.Hour, time.Minute)
	h := &AsyncImageHandler{
		openAI: newGatewayAdmissionForTest(),
		tasks:  tasks,
		ops:    service.NewOpsService(nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil),
	}
	h.execute = func(_ string, c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"created": 123, "data": []gin.H{{"url": "https://example.test/image.png"}}})
	}

	router := gin.New()
	router.Use(asyncImageTestAPIKeyMiddleware)
	router.POST("/v1/images/generations/async", h.Submit)
	writer := httptest.NewRecorder()
	router.ServeHTTP(writer, httptest.NewRequest(http.MethodPost, "/v1/images/generations/async", strings.NewReader(`{"model":"gpt-image-2","prompt":"cat"}`)))
	require.Equal(t, http.StatusAccepted, writer.Code)

	var accepted struct {
		TaskID string `json:"task_id"`
	}
	require.NoError(t, json.Unmarshal(writer.Body.Bytes(), &accepted))
	require.Eventually(t, func() bool {
		task, err := tasks.Get(context.Background(), service.ImageTaskOwner{UserID: 7, APIKeyID: 9}, accepted.TaskID)
		return err == nil && task.Status == service.ImageTaskStatusCompleted
	}, time.Second, 10*time.Millisecond)

	select {
	case job := <-opsErrorLogQueue:
		t.Fatalf("successful async image task unexpectedly enqueued Ops error: %+v", job.entry)
	default:
	}
}

func TestAsyncImageHandlerDownloadReturnsCompletedZIP(t *testing.T) {
	storage := &asyncImageDownloadStorage{}
	tasks, task := completedAsyncImageDownloadTask(t, storage)
	h := &AsyncImageHandler{openAI: newGatewayAdmissionForTest(), tasks: tasks}
	router := gin.New()
	router.Use(asyncImageTestAPIKeyMiddleware)
	router.GET("/v1/images/tasks/:task_id/download", h.Download)

	writer := httptest.NewRecorder()
	router.ServeHTTP(writer, httptest.NewRequest(http.MethodGet, "/v1/images/tasks/"+task.TaskID+"/download", nil))

	require.Equal(t, http.StatusOK, writer.Code)
	require.Equal(t, "application/zip", writer.Header().Get("Content-Type"))
	require.Contains(t, writer.Header().Get("Content-Disposition"), task.TaskID+".zip")
	reader, err := zip.NewReader(bytes.NewReader(writer.Body.Bytes()), int64(writer.Body.Len()))
	require.NoError(t, err)
	require.Len(t, reader.File, 1)
	require.Equal(t, "image-1.png", reader.File[0].Name)
}

func TestAsyncImageHandlerDownloadReturnsJSONWhenObjectStorageReadFails(t *testing.T) {
	storage := &asyncImageDownloadStorage{}
	tasks, task := completedAsyncImageDownloadTask(t, storage)
	storage.openErr = errors.New("object storage read denied")
	h := &AsyncImageHandler{openAI: newGatewayAdmissionForTest(), tasks: tasks}
	router := gin.New()
	router.Use(asyncImageTestAPIKeyMiddleware)
	router.GET("/v1/images/tasks/:task_id/download", h.Download)

	writer := httptest.NewRecorder()
	router.ServeHTTP(writer, httptest.NewRequest(http.MethodGet, "/v1/images/tasks/"+task.TaskID+"/download", nil))

	require.Equal(t, http.StatusServiceUnavailable, writer.Code)
	require.Contains(t, writer.Header().Get("Content-Type"), "application/json")
	require.Empty(t, writer.Header().Get("Content-Disposition"))
	require.Contains(t, writer.Body.String(), "IMAGE_TASK_DOWNLOAD_UNAVAILABLE")
	require.NotEqual(t, "PK", writer.Body.String()[:2])
}

func completedAsyncImageDownloadTask(t *testing.T, storage *asyncImageDownloadStorage) (*service.ImageTaskService, *service.ImageTask) {
	t.Helper()
	store := &asyncImageMemoryStore{tasks: make(map[string]*service.ImageTaskRecord)}
	tasks := service.NewImageTaskServiceWithUploader(store, service.NewImageResultUploader(storage, "images/", false, 0, nil), time.Hour, time.Minute)
	owner := service.ImageTaskOwner{UserID: 7, APIKeyID: 9}
	task, err := tasks.Create(context.Background(), owner)
	require.NoError(t, err)
	result := []byte(`{"data":[{"b64_json":"` + base64.StdEncoding.EncodeToString(asyncImageTestPNG) + `"}]}`)
	require.NoError(t, tasks.Complete(context.Background(), task.ID, http.StatusOK, result))
	return tasks, task
}

func TestValidateAsyncImageEditUploadLimits(t *testing.T) {
	makeMultipart := func(t *testing.T, files int, fileData []byte) (string, []byte) {
		t.Helper()
		var body bytes.Buffer
		writer := multipart.NewWriter(&body)
		for index := 0; index < files; index++ {
			part, err := writer.CreateFormFile("image[]", "source.png")
			require.NoError(t, err)
			_, err = part.Write(fileData)
			require.NoError(t, err)
		}
		require.NoError(t, writer.Close())
		return writer.FormDataContentType(), body.Bytes()
	}

	contentType, body := makeMultipart(t, asyncImageEditMaxInputImages+1, asyncImageTestPNG)
	err := validateAsyncImageEditUploadLimits("/v1/images/edits/async", contentType, service.PlatformOpenAI, body)
	require.ErrorIs(t, err, errAsyncImageEditTooManyInputImages)

	contentType, body = makeMultipart(t, 1, bytes.Repeat([]byte("a"), int(service.OpenAIImageMaxUploadPartBytes)+1))
	err = validateAsyncImageEditUploadLimits("/v1/images/edits/async", contentType, service.PlatformOpenAI, body)
	var tooLarge *service.OpenAIImageUploadTooLargeError
	require.True(t, errors.As(err, &tooLarge))
	require.Equal(t, service.OpenAIImageMaxUploadPartBytes, tooLarge.Limit)

	var mismatchedMask bytes.Buffer
	writer := multipart.NewWriter(&mismatchedMask)
	input, createErr := writer.CreateFormFile("image[]", "source.png")
	require.NoError(t, createErr)
	_, createErr = input.Write(asyncImageTestPNG)
	require.NoError(t, createErr)
	mask, createErr := writer.CreateFormFile("mask", "mask.png")
	require.NoError(t, createErr)
	_, createErr = mask.Write(asyncImageTestPNGWithDimensions(t, 2, 1))
	require.NoError(t, createErr)
	require.NoError(t, writer.Close())
	err = validateAsyncImageEditUploadLimits("/v1/images/edits/async", writer.FormDataContentType(), service.PlatformOpenAI, mismatchedMask.Bytes())
	require.ErrorIs(t, err, errAsyncImageEditMaskSizeMismatch)
}

func asyncImageTestPNGWithDimensions(t *testing.T, width, height int) []byte {
	t.Helper()
	var body bytes.Buffer
	require.NoError(t, png.Encode(&body, image.NewRGBA(image.Rect(0, 0, width, height))))
	return body.Bytes()
}

func asyncImageTestAPIKeyMiddleware(c *gin.Context) {
	groupID := int64(3)
	c.Set(string(middleware2.ContextKeyAPIKey), &service.APIKey{
		ID:      9,
		UserID:  7,
		GroupID: &groupID,
		Group:   &service.Group{ID: groupID, Platform: service.PlatformOpenAI, AllowImageGeneration: true},
	})
	c.Set(string(middleware2.ContextKeyUser), middleware2.AuthSubject{UserID: 7, Concurrency: 3})
	c.Next()
}

// The background task runs after Submit has released the ingress reservation;
// it must still read its body and buffer under the shared budget, then return
// every byte it held.
func TestAsyncImageHandlerTaskUsesOwnBodyReservation(t *testing.T) {
	gin.SetMode(gin.TestMode)
	const budgetLimit = 1 << 20
	budget := pkghttputil.NewBodyMemoryBudget(budgetLimit)
	store := &asyncImageMemoryStore{tasks: make(map[string]*service.ImageTaskRecord)}
	tasks := service.NewImageTaskServiceWithUploader(store, nil, time.Hour, time.Minute)
	requestBody := `{"model":"gpt-image-1","prompt":"cat"}`
	submitted := make(chan struct{})
	h := &AsyncImageHandler{openAI: newGatewayAdmissionForTest(), tasks: tasks}
	h.execute = func(_ string, c *gin.Context) {
		<-submitted
		body, err := pkghttputil.ReadRequestBodyWithPrealloc(c.Request)
		if err != nil || string(body) != requestBody {
			c.JSON(http.StatusServiceUnavailable, gin.H{"error": gin.H{"message": "read body failed"}})
			return
		}
		if err := pkghttputil.ReserveRequestBodyMemory(c.Request.Context(), 4096); err != nil {
			c.JSON(http.StatusServiceUnavailable, gin.H{"error": gin.H{"message": err.Error()}})
			return
		}
		c.JSON(http.StatusOK, gin.H{"created": 123, "data": []gin.H{{"url": "https://example.test/image.png"}}})
	}

	router := gin.New()
	router.Use(middleware2.RequestBodyLimit(1<<20, budget))
	router.Use(func(c *gin.Context) {
		groupID := int64(3)
		c.Set(string(middleware2.ContextKeyAPIKey), &service.APIKey{
			ID:      9,
			UserID:  7,
			GroupID: &groupID,
			Group:   &service.Group{ID: groupID, Platform: service.PlatformOpenAI, AllowImageGeneration: true},
		})
		c.Set(string(middleware2.ContextKeyUser), middleware2.AuthSubject{UserID: 7, Concurrency: 3})
		c.Next()
	})
	router.POST("/v1/images/generations/async", h.Submit)

	req := httptest.NewRequest(http.MethodPost, "/v1/images/generations/async", strings.NewReader(requestBody))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	require.Equal(t, http.StatusAccepted, w.Code)
	var accepted struct {
		TaskID string `json:"task_id"`
	}
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &accepted))
	close(submitted) // Submit and its ingress release have completed.

	owner := service.ImageTaskOwner{UserID: 7, APIKeyID: 9}
	require.Eventually(t, func() bool {
		got, err := tasks.Get(context.Background(), owner, accepted.TaskID)
		return err == nil && got.Status != service.ImageTaskStatusProcessing
	}, time.Second, 10*time.Millisecond)
	got, err := tasks.Get(context.Background(), owner, accepted.TaskID)
	require.NoError(t, err)
	require.Equal(t, service.ImageTaskStatusCompleted, got.Status, "task error: %s", string(got.Error))

	require.Eventually(t, func() bool {
		ctx, release := pkghttputil.WithRequestBodyMemoryBudget(context.Background(), budget)
		defer release()
		return pkghttputil.ReserveRequestBodyMemory(ctx, budgetLimit) == nil
	}, time.Second, 10*time.Millisecond, "task must release its reservation")
}

// The retained body is charged before a task is created, so exhaustion is
// reported as retryable overload instead of an accepted task that cannot run.
// A body the request already holds moves to the task instead of being charged
// twice.
func TestAsyncImageHandlerSubmitRejectsWhenBodyCannotBeRetained(t *testing.T) {
	requestBody := `{"model":"gpt-image-1","prompt":"cat"}`
	for _, tt := range []struct {
		name          string
		chargeRequest bool
		want          int
	}{
		{name: "budget held by other requests", want: http.StatusServiceUnavailable},
		{name: "body already charged to the request", chargeRequest: true, want: http.StatusAccepted},
	} {
		t.Run(tt.name, func(t *testing.T) {
			gin.SetMode(gin.TestMode)
			store := &asyncImageMemoryStore{tasks: make(map[string]*service.ImageTaskRecord)}
			tasks := service.NewImageTaskServiceWithUploader(store, nil, time.Hour, time.Minute)
			h := &AsyncImageHandler{openAI: newGatewayAdmissionForTest(), tasks: tasks}
			ran := make(chan struct{})
			h.execute = func(_ string, c *gin.Context) {
				if !tt.chargeRequest {
					t.Error("task must not run")
				}
				close(ran)
			}

			budget := pkghttputil.NewBodyMemoryBudget(int64(len(requestBody)))
			router := gin.New()
			router.Use(func(c *gin.Context) {
				groupID := int64(3)
				c.Set(string(middleware2.ContextKeyAPIKey), &service.APIKey{
					ID:      9,
					UserID:  7,
					GroupID: &groupID,
					Group:   &service.Group{ID: groupID, Platform: service.PlatformOpenAI, AllowImageGeneration: true},
				})
				ctx, release := pkghttputil.WithRequestBodyMemoryBudget(c.Request.Context(), budget)
				defer release()
				c.Request = c.Request.WithContext(ctx)
				c.Request.Body = pkghttputil.NewPrereadBody([]byte(requestBody))
				if tt.chargeRequest {
					require.NoError(t, pkghttputil.ReserveRequestBodyMemory(ctx, int64(len(requestBody))))
				} else {
					// Another in-flight request holds all remaining capacity.
					other, releaseOther := pkghttputil.WithRequestBodyMemoryBudget(context.Background(), budget)
					defer releaseOther()
					require.NoError(t, pkghttputil.ReserveRequestBodyMemory(other, int64(len(requestBody))))
				}
				c.Set(string(middleware2.ContextKeyUser), middleware2.AuthSubject{UserID: 7, Concurrency: 3})
				c.Next()
			})
			router.POST("/v1/images/generations/async", h.Submit)

			req := httptest.NewRequest(http.MethodPost, "/v1/images/generations/async", strings.NewReader(requestBody))
			req.Header.Set("Content-Type", "application/json")
			w := httptest.NewRecorder()
			router.ServeHTTP(w, req)
			require.Equal(t, tt.want, w.Code)
			if !tt.chargeRequest {
				require.Equal(t, "1", w.Header().Get("Retry-After"))
				require.Empty(t, store.tasks)
				return
			}
			select {
			case <-ran:
			case <-time.After(time.Second):
				t.Fatal("accepted task did not run")
			}
			require.Eventually(t, func() bool {
				ctx, release := pkghttputil.WithRequestBodyMemoryBudget(context.Background(), budget)
				defer release()
				return pkghttputil.ReserveRequestBodyMemory(ctx, int64(len(requestBody))) == nil
			}, time.Second, 10*time.Millisecond, "task must release the body it took over")
		})
	}
}

// When object storage is not configured the feature is fully disabled: the
// endpoints must return 404 without creating a task or writing to Redis.
func TestAsyncImageHandlerDisabledReturns404(t *testing.T) {
	gin.SetMode(gin.TestMode)
	store := &asyncImageMemoryStore{tasks: make(map[string]*service.ImageTaskRecord)}
	tasks := service.NewImageTaskServiceWithOptions(store, time.Hour, time.Minute) // enabled == false
	h := &AsyncImageHandler{openAI: newGatewayAdmissionForTest(), tasks: tasks}

	router := gin.New()
	router.Use(func(c *gin.Context) {
		groupID := int64(3)
		c.Set(string(middleware2.ContextKeyAPIKey), &service.APIKey{
			ID:      9,
			UserID:  7,
			GroupID: &groupID,
			Group:   &service.Group{ID: groupID, Platform: service.PlatformOpenAI, AllowImageGeneration: true},
		})
		c.Set(string(middleware2.ContextKeyUser), middleware2.AuthSubject{UserID: 7, Concurrency: 3})
		c.Next()
	})
	router.POST("/v1/images/generations/async", h.Submit)
	router.GET("/v1/images/tasks/:task_id", h.Get)

	req := httptest.NewRequest(http.MethodPost, "/v1/images/generations/async", strings.NewReader(`{"model":"gpt-image-1","prompt":"cat"}`))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	require.Equal(t, http.StatusNotFound, w.Code)
	require.Contains(t, w.Body.String(), "not enabled")

	pollReq := httptest.NewRequest(http.MethodGet, "/v1/images/tasks/imgtask_missing", nil)
	pollWriter := httptest.NewRecorder()
	router.ServeHTTP(pollWriter, pollReq)
	require.Equal(t, http.StatusNotFound, pollWriter.Code)

	// No task was created / persisted.
	require.Empty(t, store.tasks)
}
