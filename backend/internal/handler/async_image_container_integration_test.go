//go:build integration

package handler

import (
	"archive/zip"
	"bytes"
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
	"github.com/LuckyKuang/sub2api-plus/internal/repository"
	middleware2 "github.com/LuckyKuang/sub2api-plus/internal/server/middleware"
	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/LuckyKuang/sub2api-plus/internal/testutil"
	"github.com/aws/aws-sdk-go-v2/aws"
	awsconfig "github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/gin-gonic/gin"
	_ "github.com/lib/pq"
	"github.com/stretchr/testify/require"
)

const asyncImageContainerTestBucket = "sub2api-async-integration"

// TestAsyncImageContainerWorkflowWithMinIO runs against isolated local
// PostgreSQL and MinIO containers. The application container applies the
// migrations before this test starts; this test then covers the real async HTTP
// flow, database-backed task list, S3 permission check, object upload and
// presigned result download without depending on an external image provider.
func TestAsyncImageContainerWorkflowWithMinIO(t *testing.T) {
	dsn := os.Getenv("SUB2API_ASYNC_TEST_DATABASE_URL")
	endpoint := os.Getenv("SUB2API_ASYNC_TEST_S3_ENDPOINT")
	if dsn == "" || endpoint == "" {
		t.Skip("set SUB2API_ASYNC_TEST_DATABASE_URL and SUB2API_ASYNC_TEST_S3_ENDPOINT to run the container workflow")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	db, err := sql.Open("postgres", dsn)
	require.NoError(t, err)
	t.Cleanup(func() { _ = db.Close() })
	require.NoError(t, db.PingContext(ctx))

	var historyTable sql.NullString
	require.NoError(t, db.QueryRowContext(ctx, "SELECT to_regclass('public.async_image_tasks')").Scan(&historyTable))
	require.True(t, historyTable.Valid, "the application container must apply migration 187 before this workflow runs")

	awsCfg, err := awsconfig.LoadDefaultConfig(ctx,
		awsconfig.WithRegion("us-east-1"),
		awsconfig.WithCredentialsProvider(credentials.NewStaticCredentialsProvider("minio", "minio-test-secret", "")),
	)
	require.NoError(t, err)
	s3Client := s3.NewFromConfig(awsCfg, func(options *s3.Options) {
		options.BaseEndpoint = aws.String(endpoint)
		options.UsePathStyle = true
	})
	if _, err := s3Client.HeadBucket(ctx, &s3.HeadBucketInput{Bucket: aws.String(asyncImageContainerTestBucket)}); err != nil {
		_, err = s3Client.CreateBucket(ctx, &s3.CreateBucketInput{Bucket: aws.String(asyncImageContainerTestBucket)})
		require.NoError(t, err)
	}
	t.Cleanup(func() {
		_, _ = s3Client.DeleteBucket(context.Background(), &s3.DeleteBucketInput{Bucket: aws.String(asyncImageContainerTestBucket)})
	})

	storage, err := repository.NewS3ImageStorage(ctx, &config.ImageStorageConfig{
		Enabled: true, Endpoint: endpoint, Region: "us-east-1", Bucket: asyncImageContainerTestBucket,
		AccessKeyID: "minio", SecretAccessKey: "minio-test-secret", Prefix: "images/", ForcePathStyle: true,
		PresignExpiry: 1,
	})
	require.NoError(t, err)
	require.NoError(t, storage.Check(ctx), "the administrator connection check must validate bucket read/write/delete permissions")

	probes, err := s3Client.ListObjectsV2(ctx, &s3.ListObjectsV2Input{
		Bucket: aws.String(asyncImageContainerTestBucket), Prefix: aws.String("images/.healthcheck/"),
	})
	require.NoError(t, err)
	require.Empty(t, probes.Contents, "connection health checks must remove their probe objects")

	gin.SetMode(gin.TestMode)
	store := &asyncImageMemoryStore{tasks: make(map[string]*service.ImageTaskRecord)}
	tasks := service.NewImageTaskServiceWithUploader(store, service.NewImageResultUploader(storage, "images/", false, 0, nil), time.Hour, time.Minute)
	tasks.SetHistoryRepository(repository.NewImageTaskHistoryRepository(db))
	handler := &AsyncImageHandler{openAI: &OpenAIGatewayHandler{unfinishedTasks: service.NewGatewayUnfinishedTaskService(&testutil.StubGatewayUnfinishedTaskRepo{}, nil), concurrencyHelper: NewConcurrencyHelper(service.NewConcurrencyService(asyncImageIntegrationConcurrencyCache{}), SSEPingFormatNone, 0)}, tasks: tasks}
	var source bytes.Buffer
	require.NoError(t, png.Encode(&source, image.NewGray(image.Rect(0, 0, 1536, 768))))
	encodedSource := base64.StdEncoding.EncodeToString(source.Bytes())
	handler.execute = func(_ string, c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"created": 123, "data": []gin.H{{"b64_json": encodedSource}}})
	}

	router := gin.New()
	router.Use(func(c *gin.Context) {
		groupID := int64(3)
		c.Set(string(middleware2.ContextKeyAPIKey), &service.APIKey{
			ID: 9, UserID: 7, GroupID: &groupID,
			Group: &service.Group{ID: groupID, Platform: service.PlatformOpenAI, AllowImageGeneration: true},
		})
		c.Set(string(middleware2.ContextKeyUser), middleware2.AuthSubject{UserID: 7, Concurrency: 3})
		c.Next()
	})
	router.POST("/v1/images/generations/async", handler.Submit)
	router.GET("/v1/images/tasks", handler.List)
	console := NewImageTaskUserHandler(tasks, nil, nil, nil)
	router.GET("/image-tasks", console.List)
	router.GET("/image-tasks/:task_id", console.Get)
	router.GET("/image-tasks/:task_id/download", console.Download)

	submitRequest := httptest.NewRequest(http.MethodPost, "/v1/images/generations/async", strings.NewReader(`{"model":"gpt-image-1","prompt":"A bright integration test image"}`))
	submitRequest.Header.Set("Content-Type", "application/json")
	submitWriter := httptest.NewRecorder()
	router.ServeHTTP(submitWriter, submitRequest)
	require.Equal(t, http.StatusAccepted, submitWriter.Code, submitWriter.Body.String())

	var accepted struct {
		TaskID string `json:"task_id"`
	}
	require.NoError(t, json.Unmarshal(submitWriter.Body.Bytes(), &accepted))
	require.NotEmpty(t, accepted.TaskID)
	t.Cleanup(func() {
		_, _ = db.ExecContext(context.Background(), "DELETE FROM async_image_tasks WHERE task_id = $1", accepted.TaskID)
	})

	var completed service.ImageTask
	require.Eventually(t, func() bool {
		listRequest := httptest.NewRequest(http.MethodGet, "/v1/images/tasks?status=completed", nil)
		listWriter := httptest.NewRecorder()
		router.ServeHTTP(listWriter, listRequest)
		if listWriter.Code != http.StatusOK {
			return false
		}
		var response struct {
			Data []service.ImageTask `json:"data"`
		}
		if json.Unmarshal(listWriter.Body.Bytes(), &response) != nil || len(response.Data) != 1 || response.Data[0].TaskID != accepted.TaskID {
			return false
		}
		completed = response.Data[0]
		return completed.Status == service.ImageTaskStatusCompleted && completed.ImageURL != ""
	}, 15*time.Second, 100*time.Millisecond)

	imageResponse, err := http.Get(completed.ImageURL) //nolint:gosec // test reads the application-generated presigned URL.
	require.NoError(t, err)
	defer func() { _ = imageResponse.Body.Close() }()
	require.Equal(t, http.StatusOK, imageResponse.StatusCode)
	imageBytes, err := io.ReadAll(imageResponse.Body)
	require.NoError(t, err)
	require.NotEmpty(t, imageBytes)

	objects, err := s3Client.ListObjectsV2(ctx, &s3.ListObjectsV2Input{
		Bucket: aws.String(asyncImageContainerTestBucket), Prefix: aws.String("images/" + accepted.TaskID),
	})
	require.NoError(t, err)
	require.Len(t, objects.Contents, 1, "the generated image must be offloaded to MinIO")
	t.Cleanup(func() {
		stored, err := s3Client.ListObjectsV2(context.Background(), &s3.ListObjectsV2Input{
			Bucket: aws.String(asyncImageContainerTestBucket), Prefix: aws.String("images/" + accepted.TaskID),
		})
		if err == nil {
			for _, object := range stored.Contents {
				_, _ = s3Client.DeleteObject(context.Background(), &s3.DeleteObjectInput{
					Bucket: aws.String(asyncImageContainerTestBucket), Key: object.Key,
				})
			}
		}
	})

	var storedStatus string
	require.NoError(t, db.QueryRowContext(ctx, "SELECT status FROM async_image_tasks WHERE task_id = $1", accepted.TaskID).Scan(&storedStatus))
	require.Equal(t, service.ImageTaskStatusCompleted, storedStatus)

	// Model a historical archived row carrying a large nested inline payload
	// after the execution cache expires. Only the metadata should leave SQL.
	providerResult := `{"gemini_response":{"candidates":[{"content":{"parts":[{"inlineData":{"mimeType":"image/png","data":"` +
		strings.Repeat("A", 11*1024*1024) + `"}}]}}]}}`
	_, err = db.ExecContext(ctx, `
UPDATE async_image_tasks
SET created_at = now() - interval '30 days', result = result || $2::jsonb
WHERE task_id = $1`, accepted.TaskID, providerResult)
	require.NoError(t, err)
	store.mu.Lock()
	delete(store.tasks, accepted.TaskID)
	store.mu.Unlock()

	get := func(path string) *httptest.ResponseRecorder {
		response := httptest.NewRecorder()
		router.ServeHTTP(response, httptest.NewRequest(http.MethodGet, path, nil))
		return response
	}
	detailPath := "/image-tasks/" + accepted.TaskID
	pending := get(detailPath)
	require.Equal(t, http.StatusOK, pending.Code, pending.Body.String())
	require.Less(t, pending.Body.Len(), 2048)
	var preview service.ImageTaskConsole
	require.NoError(t, json.Unmarshal(pending.Body.Bytes(), &preview))
	require.True(t, preview.ThumbnailPending)
	require.True(t, preview.DownloadAvailable)
	require.Equal(t, []string{""}, preview.ThumbnailURLs)
	require.NotContains(t, pending.Body.String(), `"result"`)
	require.NotContains(t, pending.Body.String(), `"image_url"`)

	// Missing previews leave the original ZIP available.
	download := get(detailPath + "/download")
	require.Equal(t, http.StatusOK, download.Code)
	archive, err := zip.NewReader(bytes.NewReader(download.Body.Bytes()), int64(download.Body.Len()))
	require.NoError(t, err)
	require.Len(t, archive.File, 1)
	original, err := archive.File[0].Open()
	require.NoError(t, err)
	downloaded, err := io.ReadAll(original)
	require.NoError(t, err)
	require.NoError(t, original.Close())
	require.Equal(t, imageBytes, downloaded)

	tasks.StartThumbnailWorker()
	defer tasks.StopThumbnailWorker()
	require.Eventually(t, func() bool {
		response := get(detailPath)
		return response.Code == http.StatusOK &&
			json.Unmarshal(response.Body.Bytes(), &preview) == nil &&
			len(preview.ThumbnailURLs) == 1 && strings.Contains(preview.ThumbnailURLs[0], ".thumbnail-v1-1024.")
	}, 10*time.Second, 100*time.Millisecond)
	large := preview.ThumbnailURLs[0]
	response := get("/image-tasks?status=completed")
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	require.Less(t, response.Body.Len(), 2048)
	require.NotContains(t, response.Body.String(), `"result"`)
	require.NotContains(t, response.Body.String(), `"image_url"`)
	var history service.ImageTaskConsoleList
	require.NoError(t, json.Unmarshal(response.Body.Bytes(), &history))
	require.Len(t, history.Data, 1)
	require.Len(t, history.Data[0].ThumbnailURLs, 1)
	small := history.Data[0].ThumbnailURLs[0]
	require.Contains(t, small, ".thumbnail-v1-256.")
	require.NotContains(t, response.Body.String(), ".thumbnail-v1-1024.")
	for _, variant := range []struct {
		url           string
		width, height int
	}{
		{small, 256, 128},
		{large, 1024, 512},
	} {
		request, err := http.NewRequestWithContext(ctx, http.MethodGet, variant.url, nil)
		require.NoError(t, err)
		res, err := http.DefaultClient.Do(request)
		require.NoError(t, err)
		require.Equal(t, http.StatusOK, res.StatusCode)
		dimensions, format, decodeErr := image.DecodeConfig(res.Body)
		require.NoError(t, res.Body.Close())
		require.NoError(t, decodeErr)
		require.Equal(t, "jpeg", format)
		require.Equal(t, variant.width, dimensions.Width)
		require.Equal(t, variant.height, dimensions.Height)
	}
}

// This storage integration isolates provider execution while still explicitly
// admitting the external request and detached worker through the user pool.
type asyncImageIntegrationConcurrencyCache struct{ service.ConcurrencyCache }

func (asyncImageIntegrationConcurrencyCache) AcquireUserSlot(context.Context, int64, int, string) (bool, error) {
	return true, nil
}
func (asyncImageIntegrationConcurrencyCache) ReleaseUserSlot(context.Context, int64, string) error {
	return nil
}
