//go:build unit

package handler

import (
	"context"
	"net/http"
	"testing"

	"github.com/LuckyKuang/sub2api-plus/internal/server/middleware"
	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/stretchr/testify/require"
)

func TestUpstream026AnthropicURLImageAuditsBeforeBridgeSideEffects(t *testing.T) {
	const directImage = "https://example.test/direct-image.png"
	const toolImage = "https://example.test/tool-image.png"
	for _, kind := range []string{service.AccountTypeOAuth, service.AccountTypeAPIKey} {
		for _, engine := range []string{"moderation", "prompt"} {
			t.Run(kind+"/"+engine, func(t *testing.T) {
				coordinator, supplier := newCountTokensAuditCoordinator(t, engine, true, 1)
				account := service.Account{ID: 101, Platform: service.PlatformOpenAI, Type: kind, Status: service.StatusActive, Schedulable: true, Concurrency: 1}
				h, boundary := newCodexCLIIngressHandler(t, coordinator, []service.Account{account}, false)
				body := `{"model":"gpt-6.1-sol","max_tokens":16,"messages":[
					{"role":"assistant","content":[{"type":"tool_use","id":"toolu_lookup","name":"lookup","input":{}}]},
					{"role":"user","content":[
						{"type":"tool_result","tool_use_id":"toolu_lookup","content":[{"type":"image","source":{"type":"url","url":"` + toolImage + `"}}]},
						{"type":"image","source":{"type":"url","url":"` + directImage + `"},"unknown_sibling":true},
						{"type":"text","text":"inspect the current attachment"},
						{"type":"future_part","opaque":true}
					]}
				]}`
				c, w := codexCLIIngressContext(body, true)
				key, ok := middleware.GetAPIKeyFromContext(c)
				require.True(t, ok)
				key.Group.AllowMessagesDispatch = true
				c.Request.URL.Path = "/v1/messages"
				h.Messages(c)
				require.Equal(t, http.StatusForbidden, w.Code, w.Body.String())
				scans := supplier.snapshot()
				require.Len(t, scans, 1)
				require.NotContains(t, scans[0], toolImage)
				if engine == "moderation" {
					require.Contains(t, scans[0], directImage)
				} else {
					require.Contains(t, scans[0], "inspect the current attachment")
					require.NotContains(t, scans[0], directImage)
				}
				assertCodexCLIIngressNoSideEffects(t, boundary)
			})

			t.Run(kind+"/"+engine+"/opaque", func(t *testing.T) {
				coordinator, supplier := newCountTokensAuditCoordinator(t, engine, true, 0)
				account := service.Account{ID: 101, Platform: service.PlatformOpenAI, Type: kind, Status: service.StatusActive, Schedulable: true, Concurrency: 1}
				h, boundary := newCodexCLIIngressHandler(t, coordinator, []service.Account{account}, false)
				boundary.slots.acquireUserSlotFn = func(context.Context, int64, int, string) (bool, error) {
					boundary.userSlots.Add(1)
					return false, nil
				}
				c, w := codexCLIIngressContext(`{"model":"gpt-6.1-sol","max_tokens":16,"messages":[{"role":"user","content":[{"type":"future_part","opaque":true}]}]}`, true)
				key, ok := middleware.GetAPIKeyFromContext(c)
				require.True(t, ok)
				key.Group.AllowMessagesDispatch = true
				c.Request.URL.Path = "/v1/messages"
				h.Messages(c)
				require.Equal(t, http.StatusTooManyRequests, w.Code, w.Body.String())
				require.Empty(t, supplier.snapshot())
				require.Equal(t, int32(1), boundary.userSlots.Load())
				require.Zero(t, boundary.accountSlots.Load())
				require.Zero(t, boundary.repositoryReads.Load())
				require.Empty(t, boundary.wire.calls())
			})
		}
	}
}

func TestUpstream026ResponsesObjectArgumentsKeepCurrentUserAuditable(t *testing.T) {
	body := []byte(`{"model":"gpt-5.1","input":[
		{"type":"function_call","name":"lookup","call_id":"call_release","arguments":{"q":"Updated tool definition"}},
		{"type":"message","role":"user","content":[{"type":"input_text","text":"look up the latest release"}]},
		{"type":"future_item","opaque":true}
	]}`)
	testCodexCallLessContextRealAuditsBeforeSideEffects(t, body, 1, "look up the latest release")
}
