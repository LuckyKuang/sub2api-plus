//go:build unit

package handler

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	middleware2 "github.com/LuckyKuang/sub2api-plus/internal/server/middleware"
	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

type openAIImageAdmissionCache struct {
	metadataConcurrencyCache
	acquisitions int
}

// Cover first-turn group and pool refusal, passive text, and a later image
// operation on a text-only connection. Rejected frames must not be sent upstream.
func TestOpenAIAccountImageRoutingWebSocket(t *testing.T) {
	const text = `{"type":"response.create","model":"gpt-5.4","stream":false,"input":"hello","tools":[{"type":"namespace","name":"image_gen","tools":[{"type":"function","name":"imagegen","parameters":{"type":"object"}}]}]}`
	const image = `{"type":"response.create","model":"gpt-5.4","stream":false,"input":"draw a cat","tools":[{"type":"image_generation"}]}`
	for _, mode := range []string{service.OpenAIWSIngressModePassthrough, service.OpenAIWSIngressModeDedicated} {
		t.Run(mode, func(t *testing.T) {
			openGroup := wsAllowlistGroup(false)
			openGroup.AllowImageGeneration = true
			closedGroup := wsAllowlistGroup(false)
			t.Run("text_with_passive_tool_in_closed_group", func(t *testing.T) {
				got := runOpenAIResponsesWebSocketUsageLogCase(t, openAIResponsesWSUsageLogCase{
					firstPayload: text, group: closedGroup, ingressMode: mode,
				})
				require.Len(t, got.upstreamPayloads, 1)
			})
			t.Run("initial_image_closed_group", func(t *testing.T) {
				runOpenAIResponsesWebSocketUsageLogCase(t, openAIResponsesWSUsageLogCase{
					firstPayload: image, group: closedGroup, ingressMode: mode, firstFrameCloseExpected: true,
					closeReason: "Image generation is not enabled for this group",
				})
			})
			t.Run("initial_image_closed_pool", func(t *testing.T) {
				runOpenAIResponsesWebSocketUsageLogCase(t, openAIResponsesWSUsageLogCase{
					firstPayload: image, group: openGroup, ingressMode: mode, firstFrameCloseExpected: true,
					accountImageDisabled: true, closeReason: "No account in this group supports this image generation request",
				})
			})
			t.Run("later_image_on_text_only_connection", func(t *testing.T) {
				runOpenAIResponsesWebSocketUsageLogCase(t, openAIResponsesWSUsageLogCase{
					firstPayload: text, secondPayload: image, group: openGroup, ingressMode: mode,
					accountImageDisabled: true, secondTurnCloseExpected: true, collectCompletedUsageOnRejection: true,
					closeReason: "Reconnect to use an image-capable account",
				})
			})
		})
	}
}

func (c *openAIImageAdmissionCache) AcquireUserSlot(context.Context, int64, int, string) (bool, error) {
	c.acquisitions++
	return true, nil
}

// Account image policy must preserve text, route both image transports to B,
// and reject a closed group or an all-disabled pool before queueing or traffic.
func TestOpenAIAccountImageRoutingHTTP(t *testing.T) {
	gin.SetMode(gin.TestMode)
	const image = `{"model":"gpt-image-1","prompt":"draw a cat"}`
	const hosted = `{"model":"gpt-5.4","input":"draw a cat","tools":[{"type":"image_generation"}]}`
	const passive = `{"model":"gpt-5.4","input":"hello","tools":[{"type":"namespace","name":"image_gen","tools":[{"type":"function","name":"imagegen","parameters":{"type":"object"}}]}]}`
	for _, tc := range []struct {
		name, path, body string
		groupAllows      bool
		addImageAccount  bool
		wantAccount      int64
		wantMessage      string
	}{
		{name: "text_with_codex_tool", path: "/v1/responses", body: passive, addImageAccount: true, wantAccount: 1},
		{name: "direct_image", path: "/v1/images/generations", body: image, groupAllows: true, addImageAccount: true, wantAccount: 2},
		{name: "hosted_image", path: "/v1/responses", body: hosted, groupAllows: true, addImageAccount: true, wantAccount: 2},
		{name: "closed_group_even_with_B", path: "/v1/images/generations", body: image, addImageAccount: true, wantMessage: "Image generation is not enabled for this group"},
		{name: "closed_pool_direct", path: "/v1/images/generations", body: image, groupAllows: true, wantMessage: "No account in this group supports this image generation request"},
		{name: "closed_pool_hosted", path: "/v1/responses", body: hosted, groupAllows: true, wantMessage: "No account in this group supports this image generation request"},
		{name: "closed_pool_async", path: "/v1/images/generations/async", body: image, groupAllows: true, wantMessage: "No account in this group supports this image generation request"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			account := newOpenAIImagesSizeRoutingAccount(1)
			account.Extra["openai_image_generation_enabled"] = false
			accounts := []service.Account{account}
			if tc.addImageAccount {
				accounts = append(accounts, newOpenAIImagesSizeRoutingAccount(2))
			}
			upstream := &openAIImagesFailoverHTTPUpstream{}
			gateway := newOpenAIImagesSizeRoutingTestHandler(t, accounts, upstream)
			admission := &openAIImageAdmissionCache{}
			gateway.concurrencyHelper = NewConcurrencyHelper(service.NewConcurrencyService(admission), SSEPingFormatNone, 0)
			store := &asyncImageMemoryStore{tasks: map[string]*service.ImageTaskRecord{}}
			tasks := service.NewImageTaskServiceWithUploader(store, service.NewImageResultUploader(&asyncImageDownloadStorage{}, "images/", false, 0, nil), time.Hour, time.Minute)
			async := NewAsyncImageHandler(tasks, gateway)
			rec := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(rec)
			c.Request = httptest.NewRequest(http.MethodPost, tc.path, strings.NewReader(tc.body))
			c.Request.Header.Set("Content-Type", "application/json")
			groupID := int64(3144)
			c.Set(string(middleware2.ContextKeyAPIKey), &service.APIKey{
				ID: 99, UserID: 100, User: &service.User{ID: 100}, GroupID: &groupID,
				Group: &service.Group{ID: groupID, Platform: service.PlatformOpenAI, AllowImageGeneration: tc.groupAllows},
			})
			c.Set(string(middleware2.ContextKeyUser), middleware2.AuthSubject{UserID: 100, Concurrency: 1})
			switch tc.path {
			case "/v1/responses":
				gateway.Responses(c)
			case "/v1/images/generations/async":
				async.Submit(c)
			default:
				gateway.Images(c)
			}
			if tc.wantMessage != "" {
				require.Equal(t, http.StatusForbidden, rec.Code, rec.Body.String())
				require.Equal(t, "permission_error", gjson.GetBytes(rec.Body.Bytes(), "error.type").String())
				require.Equal(t, tc.wantMessage, gjson.GetBytes(rec.Body.Bytes(), "error.message").String())
				require.Zero(t, admission.acquisitions)
				require.Empty(t, store.tasks)
				require.Empty(t, upstream.calls())
				return
			}
			calls := upstream.calls()
			require.NotEmpty(t, calls, rec.Body.String())
			require.Equal(t, tc.wantAccount, calls[0])
			if tc.wantAccount == 2 {
				require.NotContains(t, calls, int64(1))
			}
		})
	}
}
