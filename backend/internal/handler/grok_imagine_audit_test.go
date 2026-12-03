//go:build unit

package handler

import (
	"net/http"
	"testing"

	"github.com/LuckyKuang/sub2api-plus/internal/securityaudit"
	middleware2 "github.com/LuckyKuang/sub2api-plus/internal/server/middleware"
	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/stretchr/testify/require"
)

func TestGrokImagineQualityRemainsOutsideCanonicalAuditContent(t *testing.T) {
	// A prompt stays auditable alongside image controls. Controls alone leave
	// both engines without text, even when using a retired model alias.
	for _, prompt := range []string{"retain audit prompt", ""} {
		body := []byte(`{"model":"grok-imagine-image-quality","prompt":"` + prompt + `","quality":"low","resolution":"1.5k"}`)
		parsed := service.ParseGrokMediaRequest("application/json", body)
		auditBody := parsed.ModerationBody()
		moderation := service.ExtractContentModerationInput(service.ContentModerationProtocolOpenAIImages, auditBody)
		require.Equal(t, prompt, moderation.Text)
		snapshot, err := securityaudit.ExtractPromptSnapshot(securityaudit.Request{Protocol: service.ContentModerationProtocolOpenAIImages, Body: auditBody})
		if prompt == "" {
			require.ErrorIs(t, err, securityaudit.ErrNoPromptText)
		} else {
			require.NoError(t, err)
		}
		require.Equal(t, prompt, snapshot.ScanText)
	}
}

func TestGrokImagineBothAuditsPrecedeOutboundMigration(t *testing.T) {
	// A denial from either engine must stop before any billing, account or
	// provider side effects, for both native credential types.
	for _, accountType := range []string{service.AccountTypeOAuth, service.AccountTypeAPIKey} {
		for _, engine := range []string{"moderation", "prompt"} {
			t.Run(accountType+"/"+engine, func(t *testing.T) {
				coordinator, supplier := newCountTokensAuditCoordinator(t, engine, true, 1)
				account := service.Account{ID: 101, Platform: service.PlatformGrok, Type: accountType, Status: service.StatusActive, Schedulable: true, Concurrency: 1}
				h, boundary := newCodexCLIIngressHandler(t, coordinator, []service.Account{account}, false)
				c, w := codexCLIIngressContext(`{"model":"grok-imagine-image-quality","prompt":"audit Grok image","quality":"low","resolution":"1k"}`, true)
				c.Request.URL.Path = "/v1/images/generations"
				c.Request.Header.Set("Content-Type", "application/json")
				key, _ := middleware2.GetAPIKeyFromContext(c)
				key.Group.Platform = service.PlatformGrok
				key.Group.AllowImageGeneration = true
				h.GrokImages(c)
				require.Equal(t, http.StatusForbidden, w.Code, w.Body.String())
				scans := supplier.snapshot()
				require.Len(t, scans, 1)
				require.Contains(t, scans[0], "audit Grok image")
				assertCodexCLIIngressNoSideEffects(t, boundary)
			})
		}
	}
}
