//go:build unit

package service

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func TestNormalizeStepFunChatCompletionsBody(t *testing.T) {
	stepfun := &Account{Platform: PlatformStepFun}
	require.JSONEq(t, `{"model":"step-5","max_tokens":256}`,
		string(normalizeStepFunChatCompletionsBody(stepfun, []byte(`{"model":"step-5","max_tokens":128,"max_completion_tokens":256}`))))
	require.JSONEq(t, `{"model":"step-5","max_tokens":256}`,
		string(normalizeStepFunChatCompletionsBody(stepfun, []byte(`{"model":"step-5","max_tokens":256}`))))
	other := []byte(`{"model":"gpt-5.5","max_completion_tokens":256}`)
	require.Equal(t, string(other), string(normalizeStepFunChatCompletionsBody(&Account{Platform: PlatformOpenAI}, other)))
	require.Equal(t, string(other), string(normalizeStepFunChatCompletionsBody(nil, other)))
}

func TestStepFunStep5EffortAndOutputBudgetAcrossProtocols(t *testing.T) {
	gin.SetMode(gin.TestMode)
	for _, kind := range []string{"oauth", "apikey"} {
		for _, protocol := range []string{"chat", "responses", "messages"} {
			for _, effort := range []string{"xhigh", "max"} {
				for _, stream := range []bool{false, true} {
					t.Run(fmt.Sprintf("%s/%s/%s/stream=%t", kind, protocol, effort, stream), func(t *testing.T) {
						response := `{"id":"chat-step","object":"chat.completion","model":"step-5","choices":[{"index":0,"message":{"role":"assistant","content":"ok"},"finish_reason":"stop"}],"usage":{"prompt_tokens":1,"completion_tokens":2,"total_tokens":3}}`
						contentType := "application/json"
						if stream {
							contentType = "text/event-stream"
							response = "data: " + `{"id":"chat-step","object":"chat.completion.chunk","model":"step-5","choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":"stop"}]}` + "\n\ndata: " + `{"id":"chat-step","object":"chat.completion.chunk","model":"step-5","choices":[],"usage":{"prompt_tokens":1,"completion_tokens":2,"total_tokens":3}}` + "\n\ndata: [DONE]\n\n"
						}
						upstream := &httpUpstreamRecorder{resp: &http.Response{StatusCode: http.StatusOK, Header: http.Header{"Content-Type": {contentType}}, Body: io.NopCloser(strings.NewReader(response))}}
						svc := &OpenAIGatewayService{cfg: rawChatCompletionsTestConfig(), httpUpstream: upstream, cnOAuthService: NewCNOAuthService(nil, nil, nil)}
						_, ctx := outboundIdentityTestSettings(t, emptyOutboundIdentitySettings())
						recorder := httptest.NewRecorder()
						c, _ := gin.CreateTestContext(recorder)
						c.Request = httptest.NewRequest(http.MethodPost, "/v1/"+protocol, nil).WithContext(ctx)
						account := stepFunTestAccount(kind, "global")
						account.Credentials["model_mapping"] = map[string]any{"public-step": "step-5"}

						var request []byte
						var result *OpenAIForwardResult
						var err error
						switch protocol {
						case "responses":
							request = []byte(fmt.Sprintf(`{"model":"public-step","input":"hello","reasoning":{"effort":%q},"max_output_tokens":256,"stream":%t,"tools":[{"type":"function","name":"weather","parameters":{"type":"object"}}]}`, effort, stream))
							result, err = svc.Forward(ctx, c, account, request)
						case "messages":
							request = []byte(fmt.Sprintf(`{"model":"public-step","max_tokens":256,"messages":[{"role":"user","content":"hello"}],"output_config":{"effort":%q},"stream":%t,"tools":[{"name":"weather","input_schema":{"type":"object"}}]}`, effort, stream))
							result, err = svc.ForwardAsAnthropic(ctx, c, account, request, "", "")
						default:
							request = []byte(fmt.Sprintf(`{"model":"public-step","messages":[{"role":"user","content":"hello"}],"reasoning_effort":%q,"max_tokens":256,"stream":%t,"tools":[{"type":"function","function":{"name":"weather","parameters":{"type":"object"}}}]}`, effort, stream))
							result, err = svc.ForwardAsChatCompletions(ctx, c, account, request, "", "")
						}

						require.NoError(t, err)
						require.NotNil(t, result)
						require.NotNil(t, upstream.lastReq)
						require.Equal(t, "step-5", gjson.GetBytes(upstream.lastBody, "model").String())
						require.Equal(t, effort, gjson.GetBytes(upstream.lastBody, "reasoning_effort").String())
						require.Equal(t, int64(256), gjson.GetBytes(upstream.lastBody, "max_tokens").Int())
						require.False(t, gjson.GetBytes(upstream.lastBody, "max_completion_tokens").Exists())
						require.Equal(t, "weather", gjson.GetBytes(upstream.lastBody, "tools.0.function.name").String())
						require.NotNil(t, result.ReasoningEffort)
						require.Equal(t, effort, *result.ReasoningEffort)
						requireStepFunWire(t, upstream.lastReq, true)
					})
				}
			}
		}
	}
}

func TestStepFunPreviewMessagesKeepsLegacyMaxConversion(t *testing.T) {
	gin.SetMode(gin.TestMode)
	upstream := &httpUpstreamRecorder{resp: &http.Response{StatusCode: http.StatusOK, Header: http.Header{"Content-Type": {"application/json"}}, Body: io.NopCloser(strings.NewReader(`{"id":"chat-step","object":"chat.completion","model":"step-5-preview","choices":[{"index":0,"message":{"role":"assistant","content":"ok"},"finish_reason":"stop"}],"usage":{"prompt_tokens":1,"completion_tokens":2,"total_tokens":3}}`))}}
	svc := &OpenAIGatewayService{cfg: rawChatCompletionsTestConfig(), httpUpstream: upstream, cnOAuthService: NewCNOAuthService(nil, nil, nil)}
	_, ctx := outboundIdentityTestSettings(t, emptyOutboundIdentitySettings())
	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/messages", nil).WithContext(ctx)
	account := stepFunTestAccount("apikey", "global")
	result, err := svc.ForwardAsAnthropic(ctx, c, account, []byte(`{"model":"step-5-preview","max_tokens":256,"messages":[{"role":"user","content":"hello"}],"output_config":{"effort":"max"},"stream":false}`), "", "")
	require.NoError(t, err)
	require.NotNil(t, result)
	require.Equal(t, "xhigh", gjson.GetBytes(upstream.lastBody, "reasoning_effort").String())
	require.NotNil(t, result.ReasoningEffort)
	require.Equal(t, "xhigh", *result.ReasoningEffort)
}
