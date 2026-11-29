//go:build unit

package handler

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func TestUpstream026ResponsesToolCapabilityFailover(t *testing.T) {
	for _, model := range []string{"gpt-6.1-sol", "gpt-6.1-terra"} {
		for _, tc := range []struct {
			name            string
			secondResponses bool
			invalidEffort   bool
			streamStarted   bool
			wantAttempts    []int64
		}{
			{name: "switch", secondResponses: true, wantAttempts: []int64{1, 2}},
			{name: "exhausted", wantAttempts: []int64{1, 2}},
			{name: "exhausted_after_keepalive", streamStarted: true, wantAttempts: []int64{1, 2}},
			{name: "invalid_effort", secondResponses: true, invalidEffort: true, wantAttempts: []int64{1}},
		} {
			t.Run(model+"/"+tc.name, func(t *testing.T) {
				accounts := []service.Account{
					{ID: 1, Platform: service.PlatformOpenAI, Type: service.AccountTypeAPIKey, Status: service.StatusActive, Schedulable: true, Concurrency: 1, Priority: 1},
					{ID: 2, Platform: service.PlatformOpenAI, Type: service.AccountTypeAPIKey, Status: service.StatusActive, Schedulable: true, Concurrency: 1, Priority: 2},
				}
				for i := range accounts {
					accounts[i].Credentials = map[string]any{
						"api_key": "test-key", "base_url": "https://upstream.example",
						"model_mapping": map[string]any{"public-alias": model},
					}
					accounts[i].Extra = map[string]any{"openai_responses_supported": i == 1 && tc.secondResponses}
				}
				upstream := newAstraProCapturedUpstream(&http.Response{
					StatusCode: http.StatusOK,
					Header:     http.Header{"Content-Type": []string{"application/json"}},
					Body:       io.NopCloser(strings.NewReader(`{"id":"resp_tools","object":"response","status":"completed","output":[{"id":"fc_lookup","type":"function_call","call_id":"call_lookup","name":"lookup","arguments":"{}","status":"completed"}],"usage":{"input_tokens":1,"output_tokens":1}}`)),
				})
				var attempts []int64
				slots := &concurrencyCacheMock{
					acquireUserSlotFn: func(context.Context, int64, int, string) (bool, error) { return true, nil },
					acquireAccountSlotFn: func(_ context.Context, id int64, _ int, _ string) (bool, error) {
						attempts = append(attempts, id)
						return true, nil
					},
				}
				concurrency := service.NewConcurrencyService(slots)
				cfg := &config.Config{RunMode: config.RunModeSimple}
				gateway := service.NewOpenAIGatewayService(
					openAIImagesFailoverAccountRepo{accounts: accounts}, nil, nil, nil, nil, nil, nil, cfg,
					nil, concurrency, nil, nil, nil, upstream, nil, nil, nil, nil, nil, nil, nil, nil, nil,
				)
				billing := service.NewBillingCacheService(nil, nil, nil, nil, nil, nil, cfg, nil)
				t.Cleanup(billing.Stop)
				h := NewOpenAIGatewayHandler(
					gateway, concurrency, billing,
					service.NewAPIKeyService(nil, nil, nil, nil, nil, nil, cfg),
					nil, nil, nil, nil, cfg,
				)
				h.maxAccountSwitches = 10

				effort := "low"
				if tc.invalidEffort {
					effort = "minimal"
				}
				body := fmt.Sprintf(`{"model":"public-alias","input":"hello","stream":%t,"reasoning":{"effort":%q},"tools":[{"type":"function","name":"lookup","parameters":{"type":"object"}}]}`, tc.streamStarted, effort)
				c, rec := newAstraProFailoverContext(t, body)
				if tc.streamStarted {
					_, err := c.Writer.WriteString(": keepalive\n\n")
					require.NoError(t, err)
					c.Writer.Flush()
				}

				h.Responses(c)

				urls, accountIDs, bodies := upstream.snapshot()
				require.Equal(t, tc.wantAttempts, attempts, "HTTP %d: %s", rec.Code, rec.Body.String())
				if tc.secondResponses && !tc.invalidEffort {
					require.Equal(t, []int64{2}, accountIDs)
					require.Equal(t, []string{"https://upstream.example/v1/responses"}, urls)
					require.Equal(t, model, gjson.GetBytes(bodies[0], "model").String())
					require.JSONEq(t, gjson.Get(body, "tools").Raw, gjson.GetBytes(bodies[0], "tools").Raw)
					require.Equal(t, http.StatusOK, rec.Code)
					require.Contains(t, rec.Body.String(), "function_call")
					return
				}

				require.Empty(t, accountIDs)
				_, hasUpstreamError := c.Get(service.OpsUpstreamStatusCodeKey)
				require.False(t, hasUpstreamError)
				if tc.streamStarted {
					require.Equal(t, 1, strings.Count(rec.Body.String(), "event: response.failed\n"))
					require.True(t, strings.HasPrefix(rec.Body.String(), ": keepalive\n\nevent: response.failed\n"))
				} else {
					require.Equal(t, http.StatusBadRequest, rec.Code, rec.Body.String())
					require.Equal(t, "invalid_request_error", gjson.GetBytes(rec.Body.Bytes(), "error.type").String())
				}
				if tc.invalidEffort {
					require.Contains(t, rec.Body.String(), `does not support reasoning effort`)
				} else {
					require.Contains(t, rec.Body.String(), model)
				}
			})
		}
	}
}
