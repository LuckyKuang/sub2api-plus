//go:build unit

package service

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/apicompat"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

func waitStreamIdleContract(t *testing.T, fn func()) {
	t.Helper()
	done := make(chan struct{})
	go func() { defer close(done); fn() }()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("stream did not observe its idle deadline")
	}
}

func hangingStreamIdleBody(t *testing.T, frames string) io.ReadCloser {
	t.Helper()
	pr, pw := io.Pipe()
	t.Cleanup(func() { _ = pw.Close() })
	if frames != "" {
		go func() { _, _ = io.WriteString(pw, frames) }()
	}
	return pr
}

func streamIdleConfig(seconds int) *config.Config {
	cfg := rawChatCompletionsTestConfig()
	cfg.Gateway.StreamDataIntervalTimeout = seconds
	return cfg
}

const idleChatContent = `data: {"id":"chatcmpl_idle","object":"chat.completion.chunk","model":"gpt-5.4","choices":[{"index":0,"delta":{"content":"he"},"finish_reason":null}]}` + "\n\n"
const idleChatUsage = `data: {"id":"chatcmpl_idle","object":"chat.completion.chunk","model":"gpt-5.4","choices":[],"usage":{"prompt_tokens":4,"completion_tokens":1,"total_tokens":5}}` + "\n\n"

func TestChatIdleContractCCFallbackRetainsUsageAndSkipsSyntheticTerminal(t *testing.T) {
	gin.SetMode(gin.TestMode)
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/responses", nil)
	resp := &http.Response{StatusCode: http.StatusOK, Header: http.Header{}, Body: hangingStreamIdleBody(t, idleChatContent+idleChatUsage)}
	svc := &OpenAIGatewayService{cfg: streamIdleConfig(1)}
	var st ccStreamScanState
	emitted := 0
	waitStreamIdleContract(t, func() {
		st = svc.scanCCStream(c, resp, rawChatCompletionsTestAccount(), "gpt-5.4", "idle contract", "rid_idle", time.Now(), new(bool), func(*apicompat.ChatCompletionsChunk) { emitted++ })
	})
	require.ErrorIs(t, st.Err, errAnthropicNativeStreamIdle)
	require.False(t, st.SawDone)
	require.Equal(t, 2, emitted)
	require.Equal(t, 4, st.Usage.InputTokens)
	require.Equal(t, 1, st.Usage.OutputTokens)
	require.True(t, st.usageIncomplete())
}

func TestChatIdleContractResponsesFallbackDoesNotInventCompleted(t *testing.T) {
	gin.SetMode(gin.TestMode)
	body := []byte(`{"model":"gpt-5.4","input":"hello","stream":true}`)
	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/responses", bytes.NewReader(body))
	upstream := &httpUpstreamRecorder{resp: &http.Response{StatusCode: http.StatusOK,
		Header: http.Header{"Content-Type": {"text/event-stream"}}, Body: hangingStreamIdleBody(t, idleChatContent+idleChatUsage)}}
	svc := &OpenAIGatewayService{cfg: streamIdleConfig(1), httpUpstream: upstream}
	var result *OpenAIForwardResult
	var err error
	waitStreamIdleContract(t, func() { result, err = svc.Forward(context.Background(), c, forceChatResponsesFallbackAccount(), body) })
	require.Error(t, err)
	require.ErrorIs(t, err, errAnthropicNativeStreamIdle)
	require.NotNil(t, result)
	require.Equal(t, 4, result.Usage.InputTokens)
	require.Equal(t, 1, result.Usage.OutputTokens)
	require.Contains(t, rec.Body.String(), `"delta":"he"`)
	require.NotContains(t, rec.Body.String(), "event: response.completed")
}

func TestRawChatIdleContractBeforeOutputFailsOverAndAfterOutputDoesNot(t *testing.T) {
	for _, tc := range []struct {
		name   string
		frames string
	}{
		{"before_output", ""},
		{"after_output", idleChatContent},
	} {
		t.Run(tc.name, func(t *testing.T) {
			gin.SetMode(gin.TestMode)
			rec := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(rec)
			c.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
			resp := &http.Response{StatusCode: http.StatusOK, Header: http.Header{}, Body: hangingStreamIdleBody(t, tc.frames)}
			svc := &OpenAIGatewayService{cfg: streamIdleConfig(1)}
			result, err := svc.streamRawChatCompletions(c, resp, rawChatCompletionsTestAccount(), "gpt-5.4", "gpt-5.4", "gpt-5.4", nil, nil, time.Now(), 1)
			require.Error(t, err)
			if tc.name == "before_output" {
				var failover *UpstreamFailoverError
				require.ErrorAs(t, err, &failover)
				require.False(t, c.Writer.Written())
			} else {
				require.ErrorIs(t, err, errAnthropicNativeStreamIdle)
				require.NotNil(t, result)
				require.True(t, result.UsageIncomplete)
				require.Contains(t, rec.Body.String(), `"content":"he"`)
				require.NotContains(t, rec.Body.String(), "data: [DONE]")
			}
			require.Zero(t, resultUsageInput(result), "no usage was observed in this interrupted stream")
		})
	}
}

func resultUsageInput(result *OpenAIForwardResult) int {
	if result == nil {
		return 0
	}
	return result.Usage.InputTokens
}

func TestChatIdleContractDisabledPassesThroughAndTerminalWins(t *testing.T) {
	for _, tc := range []struct {
		name      string
		interval  int
		frames    string
		wantInput int
	}{
		{"disabled_passes_through", 0, idleChatContent + "data: [DONE]\n\n", 0},
		{"terminal_before_idle", 1, idleChatContent + idleChatUsage + "data: [DONE]\n\n", 4},
	} {
		t.Run(tc.name, func(t *testing.T) {
			gin.SetMode(gin.TestMode)
			rec := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(rec)
			c.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
			var body io.ReadCloser = io.NopCloser(strings.NewReader(tc.frames))
			if tc.interval > 0 {
				body = hangingStreamIdleBody(t, tc.frames)
			}
			resp := &http.Response{StatusCode: http.StatusOK, Header: http.Header{}, Body: body}
			svc := &OpenAIGatewayService{cfg: streamIdleConfig(tc.interval)}
			result, err := svc.streamRawChatCompletions(c, resp, rawChatCompletionsTestAccount(), "gpt-5.4", "gpt-5.4", "gpt-5.4", nil, nil, time.Now(), 1)
			require.NoError(t, err)
			require.NotNil(t, result)
			require.False(t, result.UsageIncomplete)
			require.True(t, strings.Contains(rec.Body.String(), "data: [DONE]"))
			require.Equal(t, tc.wantInput, result.Usage.InputTokens)
		})
	}
}

// After acceptance a client can leave before the next write. All three
// adapters must drain late usage without sending output, applying an upstream
// timeout penalty or asking for replay. A connected idle peer still times out.
func TestChatIdleDisconnectDrainsWithoutUpstreamPenalty(t *testing.T) {
	original := anthropicCompatDisconnectDrainInterval
	anthropicCompatDisconnectDrainInterval = 200 * time.Millisecond
	t.Cleanup(func() { anthropicCompatDisconnectDrainInterval = original })
	for _, path := range []string{"/v1/chat/completions", "/v1/messages", "/v1/responses"} {
		for _, tc := range []struct {
			name      string
			interval  int
			frames    string
			connected bool
		}{
			{"disconnected_before_output", 1, "", false},
			{"disconnected_late_usage", 1, idleChatContent + idleChatUsage, false},
			{"disabled_idle_disconnected_stall", 0, idleChatUsage, false},
			{"disabled_idle_late_done", 0, idleChatContent + idleChatUsage + "data: [DONE]\n\n", false},
			{"connected_timeout", 1, "", true},
		} {
			t.Run(strings.TrimPrefix(path, "/v1/")+"/"+tc.name, func(t *testing.T) {
				rec := httptest.NewRecorder()
				c, _ := gin.CreateTestContext(rec)
				ctx, cancel := context.WithCancel(context.Background())
				defer cancel()
				c.Request = httptest.NewRequestWithContext(ctx, http.MethodPost, path, nil)
				repo := &inbandRuleRepo{}
				settings := NewSettingService(&settingRepoStub{values: map[string]string{
					SettingKeyStreamTimeoutSettings: `{"enabled":true,"action":"temp_unsched","temp_unsched_minutes":1,"threshold_count":1,"threshold_window_minutes":1}`,
				}}, nil)
				svc := &OpenAIGatewayService{cfg: streamIdleConfig(tc.interval), rateLimitService: &RateLimitService{accountRepo: repo, settingService: settings}}
				account := rawChatCompletionsTestAccount()
				resp := &http.Response{StatusCode: http.StatusOK, Header: http.Header{}, Body: hangingStreamIdleBody(t, tc.frames)}
				defer resp.Body.Close()
				if !tc.connected {
					cancel()
				}
				var result *OpenAIForwardResult
				var err error
				const model = "gpt-5.4"
				waitStreamIdleContract(t, func() {
					switch path {
					case "/v1/chat/completions":
						result, err = svc.streamRawChatCompletions(c, resp, account, model, model, model, nil, nil, time.Now(), 1)
					case "/v1/messages":
						result, err = svc.streamChatCompletionsAsAnthropic(c, resp, account, model, model, model, nil, nil, time.Now())
					case "/v1/responses":
						result, err = svc.streamChatCompletionsAsResponses(c, resp, account, model, nil, nil, false, nil, model, model, nil, nil, time.Now())
					}
				})
				if tc.connected {
					require.Error(t, err)
					require.Equal(t, 1, repo.tempCalls)
					return
				}
				require.NoError(t, err)
				require.NotNil(t, result)
				require.True(t, result.ClientDisconnect)
				require.Empty(t, rec.Body.String())
				require.Zero(t, repo.tempCalls)
				if tc.frames != "" {
					require.Equal(t, 4, result.Usage.InputTokens)
					require.Equal(t, 1, result.Usage.OutputTokens)
					require.Equal(t, UsageSourcePartial, result.UsageSource)
				} else {
					require.Equal(t, UsageSourceUnknown, result.UsageSource)
				}
			})
		}
	}
}
