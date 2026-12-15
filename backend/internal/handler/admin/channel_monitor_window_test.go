//go:build unit

package admin

import (
	"context"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/timezone"
	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

type windowMonitorRepo struct {
	duplicateChannelMonitorHandlerRepoStub
	updates int
}

func (r *windowMonitorRepo) List(context.Context, service.ChannelMonitorListParams) ([]*service.ChannelMonitor, int64, error) {
	return nil, 0, nil
}

func (r *windowMonitorRepo) Update(_ context.Context, m *service.ChannelMonitor) error {
	r.updates++
	r.source = m
	return nil
}

func (r *windowMonitorRepo) GetChannelMonitorRuntime(context.Context) service.ChannelMonitorRuntime {
	return service.ChannelMonitorRuntime{Enabled: true, Mode: service.ChannelMonitorModeV1}
}

// docs/CHANNEL_MONITOR.md: show the time zone even on an empty page, reject
// invalid writes, enforce the window on direct runs, and support explicit clearing.
func TestChannelMonitorWindowAPI(t *testing.T) {
	repo := &windowMonitorRepo{}
	svc := service.NewChannelMonitorService(repo, duplicateChannelMonitorHandlerEncryptor{})
	svc.SetRuntimeReader(repo)
	handler := NewChannelMonitorHandler(svc)
	router := gin.New()
	router.GET("/", handler.List)
	router.PUT("/:id", handler.Update)
	router.POST("/:id/run", handler.Run)
	request := func(method, path, body string, status int) string {
		t.Helper()
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest(method, path, strings.NewReader(body)))
		require.Equal(t, status, w.Code, w.Body.String())
		return w.Body.String()
	}
	page := request("GET", "/", "", 200)
	require.Contains(t, page, `"timezone":"`+timezone.Name()+`"`)
	require.Contains(t, page, `"pages":1`)
	repo.source = &service.ChannelMonitor{ID: 1, Provider: "openai", Endpoint: "https://example.test", APIKey: "ENC:test"}
	require.Contains(t, request("PUT", "/1", `{"daily_window":"08:00-08:00"}`, 400), "CHANNEL_MONITOR_INVALID_WINDOW")
	require.Zero(t, repo.updates)
	now := time.Now()
	window := now.Add(3*time.Hour).Format("15:04") + "-" + now.Add(4*time.Hour).Format("15:04")
	require.Contains(t, request("PUT", "/1", `{"daily_window":"`+window+`"}`, 200), window)
	require.Contains(t, request("POST", "/1/run", "", 409), "CHANNEL_MONITOR_OUTSIDE_WINDOW")
	require.Contains(t, request("PUT", "/1", `{"daily_window":""}`, 200), `"daily_window":""`)
	require.Equal(t, 2, repo.updates)
}
