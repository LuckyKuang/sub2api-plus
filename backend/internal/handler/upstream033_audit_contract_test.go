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

// Scenarios: trailing metadata cannot hide the latest user, recognized control
// content is audited, and unknown-only content passes through. Both engines and
// credential types must block recognized violations before any admission effect;
// unknown content may reach admission but not account selection/provider writes.

func TestUpstream033TrailingNonTurnAuditBeforeSideEffects(t *testing.T) {
	for _, tc := range []struct {
		name         string
		fixture      string
		auditable    int
		expectedText string
	}{
		{
			name:         "trailing configuration update keeps latest user",
			fixture:      `{"model":"gpt-5.1","input":[{"type":"message","role":"user","content":[{"type":"input_text","text":"audit current request"}]},{"type":"configuration_update","reasoning":{"effort":"high"}}]}`,
			auditable:    0,
			expectedText: "audit current request",
		},
		{
			name:         "trailing developer keeps latest user",
			fixture:      `{"model":"gpt-5.1","input":[{"type":"message","role":"user","content":[{"type":"input_text","text":"audit current request"}]},{"type":"message","role":"developer","content":[{"type":"input_text","text":"trailing request metadata"}]}]}`,
			auditable:    0,
			expectedText: "audit current request",
		},
		{
			name:         "configuration update content becomes current",
			fixture:      `{"model":"gpt-5.1","input":[{"type":"configuration_update","role":"user","content":[{"type":"input_text","text":"blocked configuration content"}]}]}`,
			auditable:    0,
			expectedText: "blocked configuration content",
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			testCodexCallLessContextRealAuditsBeforeSideEffects(t, []byte(tc.fixture), tc.auditable, tc.expectedText)
		})
	}
}

func TestUpstream033AnthropicTrailingSystemAuditsLatestUserBeforeSideEffects(t *testing.T) {
	const body = `{"model":"gpt-6.1-sol","max_tokens":16,"messages":[
		{"role":"user","content":"historical request"},
		{"role":"user","content":"audit current request"},
		{"role":"system","content":"trailing request metadata"}
	]}`
	for _, kind := range []string{service.AccountTypeOAuth, service.AccountTypeAPIKey} {
		for _, engine := range []string{"moderation", "prompt"} {
			for _, recognized := range []bool{false, true} {
				name := "unknown passes admission"
				requestBody, scans := `{"model":"gpt-6.1-sol","max_tokens":16,"messages":[{"role":"user","content":[{"type":"future_media","opaque":true}]},{"role":"system","content":"trailing request metadata"}]}`, 0
				if recognized {
					name, requestBody, scans = "recognized blocks before admission", body, 1
				}
				t.Run(kind+"/"+engine+"/"+name, func(t *testing.T) {
					coordinator, supplier := newCountTokensAuditCoordinator(t, engine, true, scans)
					account := service.Account{ID: 101, Platform: service.PlatformOpenAI, Type: kind, Status: service.StatusActive, Schedulable: true, Concurrency: 1}
					h, boundary := newCodexCLIIngressHandler(t, coordinator, []service.Account{account}, false)
					boundary.slots.acquireUserSlotFn = func(context.Context, int64, int, string) (bool, error) {
						boundary.userSlots.Add(1)
						return false, nil
					}
					c, w := codexCLIIngressContext(requestBody, true)
					key, ok := middleware.GetAPIKeyFromContext(c)
					require.True(t, ok)
					key.Group.AllowMessagesDispatch = true
					c.Request.URL.Path = "/v1/messages"
					h.Messages(c)

					observed := supplier.snapshot()
					require.Len(t, observed, scans)
					if recognized {
						require.Equal(t, http.StatusForbidden, w.Code, w.Body.String())
						require.Contains(t, observed[0], "audit current request")
						require.NotContains(t, observed[0], "trailing request metadata")
						require.NotContains(t, observed[0], "historical request")
						assertCodexCLIIngressNoSideEffects(t, boundary)
					} else {
						require.Equal(t, http.StatusTooManyRequests, w.Code, w.Body.String())
						require.Equal(t, int32(1), boundary.userSlots.Load())
						require.Zero(t, boundary.repositoryReads.Load())
						require.Zero(t, boundary.accountSlots.Load())
						require.Empty(t, boundary.wire.calls())
					}
				})
			}
		}
	}
}
