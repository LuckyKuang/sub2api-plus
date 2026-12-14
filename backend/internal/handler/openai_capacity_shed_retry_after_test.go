//go:build unit

package handler

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func capacityShedSSEOverloadResponse(retryAfterSec string) *http.Response {
	stream := fmt.Sprintf(
		"event: response.created\n"+
			"data: {\"type\":\"response.created\",\"response\":{\"id\":\"resp_shed\"}}\n\n"+
			"event: error\n"+
			"data: {\"type\":\"error\",\"error\":{\"type\":\"service_unavailable_error\",\"code\":\"server_is_overloaded\",\"message\":\"Our servers are currently overloaded. Please try again later.\",\"headers\":{\"retry-after\":%q}}}\n\n",
		retryAfterSec,
	)
	return &http.Response{
		StatusCode: http.StatusOK,
		Header:     http.Header{"Content-Type": []string{"text/event-stream"}},
		Body:       io.NopCloser(bytes.NewBufferString(stream)),
	}
}

func capacityShedHTTPOverloadResponse(retryAfterMs string) *http.Response {
	h := http.Header{"Content-Type": []string{"application/json"}}
	if retryAfterMs != "" {
		h.Set("Retry-After-Ms", retryAfterMs)
	}
	return &http.Response{
		StatusCode: http.StatusServiceUnavailable,
		Header:     h,
		Body: io.NopCloser(bytes.NewBufferString(
			`{"error":{"type":"service_unavailable_error","code":"server_is_overloaded","message":"Our servers are currently overloaded. Please try again later."}}`,
		)),
	}
}

// Shared capacity is request-scoped. A short hint, a long hint, and a
// second overloaded owner must all stop at the first 503 without replay.
func TestOpenAIResponsesCapacityHintsDoNotReplayOrChangeOwner(t *testing.T) {
	gin.SetMode(gin.TestMode)
	for _, tc := range []struct {
		name          string
		first, second *http.Response
	}{
		{"short HTTP", capacityShedHTTPOverloadResponse("10"), astra200()},
		{"long SSE", capacityShedSSEOverloadResponse("315"), astra200()},
		{"all overloaded", capacityShedSSEOverloadResponse("315"), capacityShedSSEOverloadResponse("335")},
	} {
		t.Run(tc.name, func(t *testing.T) {
			upstream := newAstraProCapturedUpstream(tc.first, tc.second)
			handler := newOpenAIResponsesFailoverTestHandler(t, upstream)
			c, rec := newAstraProFailoverContext(t, astraProRequestBody)
			handler.Responses(c)
			_, accountIDs, _ := upstream.snapshot()
			require.Equal(t, []int64{1}, accountIDs)
			require.Equal(t, http.StatusServiceUnavailable, rec.Code)
			require.Contains(t, gjson.GetBytes(rec.Body.Bytes(), "error.message").String(), "servers are currently overloaded")
		})
	}
}

func TestCodexAutoSwitchResponses(t *testing.T) {
	for _, tc := range []struct {
		name, owner   string
		first, second *http.Response
		wantStatus    int
	}{
		{"HTTP", service.AccountTypeOAuth, capacityShedHTTPOverloadResponse("10"), astra200(), 200},
		{"buffered SSE", service.AccountTypeOAuth, capacityShedSSEOverloadResponse("10"), astra200(), 200},
		{"compatible API key", service.AccountTypeAPIKey, capacityShedHTTPOverloadResponse("10"), astra200(), 200},
		{"no more owners", service.AccountTypeOAuth, capacityShedHTTPOverloadResponse("10"), capacityShedHTTPOverloadResponse("10"), 503},
	} {
		t.Run(tc.name, func(t *testing.T) {
			settings := service.NewSettingService(&oauthCaptchaSettingRepo{values: map[string]string{
				service.SettingKeyOpenAIErrorAutoSwitch: `{"model_overloaded":true}`,
			}}, nil)
			upstream := newAstraProCapturedUpstream(tc.first, tc.second)
			handler := newOpenAIResponsesFailoverHandlerWithSettings(t, upstream, tc.owner, settings)
			c, rec := newAstraProFailoverContext(t, astraProRequestBody)
			handler.Responses(c)
			_, accountIDs, _ := upstream.snapshot()
			require.Equal(t, []int64{1, 2}, accountIDs)
			require.Equal(t, tc.wantStatus, rec.Code)
			if tc.wantStatus == 200 {
				require.Contains(t, rec.Body.String(), "resp_astra")
				require.NotContains(t, rec.Body.String(), "overloaded")
				require.NotContains(t, rec.Body.String(), "resp_shed")
			}
		})
	}
}

func TestCodexAutoSwitchOnlyPublishesFinalAttempt(t *testing.T) {
	settings := service.NewSettingService(&oauthCaptchaSettingRepo{values: map[string]string{
		service.SettingKeyOpenAIErrorAutoSwitch:         `{"model_overloaded":true,"model_not_found":true}`,
		service.SettingKeyOpenAIErrorMessagesNormalized: "true",
		service.SettingKeyOpenAIErrorMessageOverrides:   `{"model_overloaded":"custom busy","server_error":"custom failure"}`,
	}}, nil)
	sse := func(body string) *http.Response {
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": {"text/event-stream"}}, Body: io.NopCloser(bytes.NewBufferString(body))}
	}
	const stream = `{"model":"gpt-6-astra","stream":true,"input":"hello"}`
	const busy = "data: " + `{"type":"response.failed","response":{"status":"failed","error":{"code":"server_is_overloaded","message":"busy"}}}` + "\n\n"
	const delta = "data: " + `{"type":"response.output_text.delta","delta":"partial"}` + "\n\n"
	const success = "data: " + `{"type":"response.output_text.delta","delta":"answer"}` + "\n\n" +
		"data: " + `{"type":"response.completed","response":{"id":"resp_ok","status":"completed","output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"answer"}]}],"usage":{"input_tokens":1,"output_tokens":1}}}` + "\n\n"
	const missing = "data: " + `{"type":"response.failed","response":{"status":"failed","error":{"code":"model_not_found","message":"missing"}}}` + "\n\n"
	for _, tc := range []struct {
		name, body    string
		first, second *http.Response
		owners        []int64
		want, absent  string
	}{
		{"stream recovered", stream, sse(busy), sse(success), []int64{1, 2}, "resp_ok", "custom busy"},
		{"output already sent", stream, sse(delta + busy), sse(success), []int64{1}, "partial", "resp_ok"},
		{"buffered model rejection", astraProRequestBody, sse(missing), astra200(), []int64{1, 2}, "resp_astra", "missing"},
		{"exhausted", astraProRequestBody, capacityShedHTTPOverloadResponse("10"), capacityShedHTTPOverloadResponse("10"), []int64{1, 2}, "custom busy", "custom failure"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			upstream := newAstraProCapturedUpstream(tc.first, tc.second)
			handler := newOpenAIResponsesFailoverHandlerWithSettings(t, upstream, service.AccountTypeOAuth, settings)
			base, _ := newAstraProFailoverContext(t, tc.body)
			router := gin.New()
			router.Use(GatewayOpsErrorLoggerMiddleware(nil, settings))
			router.POST("/v1/responses", func(c *gin.Context) {
				for key, value := range base.Keys {
					c.Set(key, value)
				}
				handler.Responses(c)
			})
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, base.Request)
			_, owners, _ := upstream.snapshot()
			require.Equal(t, tc.owners, owners)
			require.Contains(t, rec.Body.String(), tc.want)
			require.NotContains(t, rec.Body.String(), tc.absent)
		})
	}
}

func TestCodexAutoSwitchWSExhaustionUsesOriginalCode(t *testing.T) {
	settings := service.NewSettingService(&oauthCaptchaSettingRepo{values: map[string]string{
		service.SettingKeyOpenAIErrorAutoSwitch:         `{"feature_unavailable":true}`,
		service.SettingKeyOpenAIErrorMessagesNormalized: "true",
		service.SettingKeyOpenAIErrorMessageOverrides:   `{"feature_unavailable":"custom feature"}`,
	}}, nil)
	handler := newOpenAIResponsesFailoverHandlerWithSettings(t, newAstraProCapturedUpstream(), service.AccountTypeOAuth, settings)
	c, _ := newAstraProFailoverContext(t, astraProRequestBody)
	handler.closeOpenAIWSFailoverExhausted(c, nil, &service.UpstreamFailoverError{
		StatusCode:   502,
		ResponseBody: []byte(`{"error":{"type":"upstream_error","message":"sanitized"}}`),
		StreamFailedFrame: &service.OpenAIStreamFailedFrame{
			Platform: service.PlatformOpenAI,
			Payload:  []byte(`{"type":"response.failed","response":{"status":"failed","error":{"code":"usage_not_included","message":"private"}}}`),
		},
	})
	final, ok := service.GetOpsStreamError(c)
	require.True(t, ok)
	require.Equal(t, "feature_unavailable", final.Code)
	require.Equal(t, "custom feature", final.Message)
	require.Equal(t, 503, final.IntendedStatus)
}
