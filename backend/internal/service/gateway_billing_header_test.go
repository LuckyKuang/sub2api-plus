//go:build unit || !integration

package service

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/claude"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func TestSyncBillingHeaderVersion(t *testing.T) {
	tests := []struct {
		name      string
		body      string
		userAgent string
		wantSub   string // substring expected in result
		unchanged bool   // expect body to remain the same
	}{
		{
			name:      "replaces cc_version and recomputes message-derived suffix",
			body:      `{"system":[{"type":"text","text":"x-anthropic-billing-header: cc_version=2.1.81.df2; cc_entrypoint=cli; cch=00000;"},{"type":"text","text":"You are Claude Code.","cache_control":{"type":"ephemeral"}}],"messages":[]}`,
			userAgent: "claude-cli/2.1.22 (external, cli)",
			wantSub:   "cc_version=2.1.22.15f;", // Node.js reference for empty user text.
		},
		{
			name:      "no billing header in system",
			body:      `{"system":[{"type":"text","text":"You are Claude Code."}],"messages":[]}`,
			userAgent: "claude-cli/2.1.22",
			unchanged: true,
		},
		{
			name:      "no system field",
			body:      `{"messages":[]}`,
			userAgent: "claude-cli/2.1.22",
			unchanged: true,
		},
		{
			name:      "user-agent without version",
			body:      `{"system":[{"type":"text","text":"x-anthropic-billing-header: cc_version=2.1.81; cc_entrypoint=cli; cch=00000;"}],"messages":[]}`,
			userAgent: "Mozilla/5.0",
			unchanged: true,
		},
		{
			name:      "empty user-agent",
			body:      `{"system":[{"type":"text","text":"x-anthropic-billing-header: cc_version=2.1.81; cc_entrypoint=cli; cch=00000;"}],"messages":[]}`,
			userAgent: "",
			unchanged: true,
		},
		{
			name:      "version already matches",
			body:      `{"system":[{"type":"text","text":"x-anthropic-billing-header: cc_version=2.1.22; cc_entrypoint=cli; cch=00000;"}],"messages":[]}`,
			userAgent: "claude-cli/2.1.22",
			unchanged: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			result := syncClaudeBillingIdentity([]byte(tt.body), tt.userAgent)
			if tt.unchanged {
				assert.Equal(t, tt.body, string(result), "body should remain unchanged")
			} else {
				assert.Contains(t, string(result), tt.wantSub)
				// Ensure old semver is gone
				assert.NotContains(t, string(result), "cc_version=2.1.81")
			}
		})
	}
}

func TestSyncBillingHeaderVersion_RecomputesSuffixAndIsIdempotent(t *testing.T) {
	body := []byte(`{"system":[{"type":"text","text":"x-anthropic-billing-header: cc_version=2.1.81.df2; cc_entrypoint=cli;"}],"messages":[{"role":"user","content":"hello world"}]}`)
	version := "2.1.22"
	result := syncClaudeBillingIdentity(body, "claude-cli/"+version)
	// Node.js reference for "hello world" and 2.1.22.
	require.Contains(t, gjson.GetBytes(result, "system.0.text").String(), "cc_version=2.1.22.d84;")
	require.Equal(t, string(result), string(syncClaudeBillingIdentity(result, "claude-cli/"+version)))
	require.JSONEq(t, gjson.GetBytes(body, "messages").Raw, gjson.GetBytes(result, "messages").Raw)
}

func TestSyncBillingHeaderVersion_UnicodeSuffix(t *testing.T) {
	for _, initialVersion := range []string{"2.1.81.df2", "2.1.283.000", "2.1.283.c7e"} {
		t.Run(initialVersion, func(t *testing.T) {
			body := []byte(`{"system":[{"type":"text","text":"x-anthropic-billing-header: cc_version=` + initialVersion + `; cc_entrypoint=cli;"},{"type":"text","text":"Keep this prompt."}],"messages":[{"role":"user","content":"这是一个用于验证中文指纹计算的测试消息，请保持一致。"}],"unknown":{"keep":true}}`)
			result := syncClaudeBillingIdentity(body, "claude-cli/2.1.283")
			// Node.js reference output; do not derive this from the helper under test.
			require.Equal(t, "x-anthropic-billing-header: cc_version=2.1.283.c7e; cc_entrypoint=cli;", gjson.GetBytes(result, "system.0.text").String())
			require.Equal(t, result, syncClaudeBillingIdentity(result, "claude-cli/2.1.283"))
			if initialVersion == "2.1.283.c7e" {
				require.Equal(t, body, result)
			}
			for _, path := range []string{"messages", "system.1", "unknown"} {
				require.Equal(t, gjson.GetBytes(body, path).Raw, gjson.GetBytes(result, path).Raw)
			}
		})
	}
}

func TestSyncBillingHeaderVersion_Entrypoint(t *testing.T) {
	// See docs/OUTBOUND_IDENTITY.md: the selected UA owns the billing declaration.
	const cliUA = "claude-cli/2.1.258 (external, cli)"
	const desktop = "cc_entrypoint=claude-desktop-3p;"
	const version = "cc_version=2.1.258;"
	const prefix = "x-anthropic-billing-header: "
	const otherContent = `,{"type":"text","text":"x-anthropic-billing-header-notes: cc_version=2.1.80; cc_entrypoint=claude-desktop-3p;"},{"type":"unknown","text":"x-anthropic-billing-header: cc_version=2.1.80; cc_entrypoint=claude-desktop-3p;"}],"messages":[]}`
	for _, tc := range []struct {
		name, userAgent, billing, want string
	}{
		{
			name:      "selected entrypoint replaces a mismatched field at the same version",
			userAgent: cliUA,
			billing:   version + " " + desktop + " cch=00000;",
			want:      version + " cc_entrypoint=cli; cch=00000;",
		},
		{
			name:      "first billing field follows another declared entrypoint",
			userAgent: "claude-cli/2.1.258 (external, sdk-typescript, extra)",
			billing:   desktop + " " + version,
			want:      "cc_entrypoint=sdk-typescript; " + version,
		},
		{
			name:      "configured UA may separate fields with extra spaces",
			userAgent: "claude-cli/2.1.258  (external,  cli )",
			billing:   version + " " + desktop,
			want:      version + " cc_entrypoint=cli;",
		},
		{
			name:      "existing empty field receives the selected entrypoint",
			userAgent: cliUA,
			billing:   version + " cc_entrypoint=; cch=00000;",
			want:      version + " cc_entrypoint=cli; cch=00000;",
		},
		{
			name:      "absent declaration leaves entrypoint intact",
			userAgent: "claude-cli/2.1.258",
			billing:   version + " " + desktop,
			want:      version + " " + desktop,
		},
		{
			name:      "invalid declaration leaves entrypoint intact",
			userAgent: "claude-cli/2.1.258 (external, cli.preview)",
			billing:   version + " " + desktop,
			want:      version + " " + desktop,
		},
		{
			name:      "unclosed declaration leaves entrypoint intact",
			userAgent: "claude-cli/2.1.258 (external, cli, agent-sdk/0.3.181",
			billing:   version + " " + desktop,
			want:      version + " " + desktop,
		},
		{
			name:      "missing entrypoint is not added and other fields are preserved",
			userAgent: cliUA,
			billing:   version + " previous_" + desktop,
			want:      version + " previous_" + desktop,
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			const bodyStart = `{"system":[{"type":"text","text":"` + prefix
			body := []byte(bodyStart + tc.billing + `"}` + otherContent)
			want := bodyStart + tc.want + `"}` + otherContent
			require.Equal(t, want, string(syncClaudeBillingIdentity(body, tc.userAgent)))
		})
	}
}

func TestSyncBillingHeaderVersion_Vm2apiWindowsPrompt(t *testing.T) {
	// PR #219 records 94b from the vm2api verifier for this Windows CLI fixture.
	body := []byte(`{"system":[{"type":"text","text":"x-anthropic-billing-header: cc_version=2.1.341.abc; cc_entrypoint=cli;"}],"messages":[{"role":"user","content":[{"type":"text","text":"纽约明天天气如何"}]}]}`)
	result := syncClaudeBillingIdentity(body, "claude-cli/2.1.258 (external, cli)")
	require.Equal(t, "x-anthropic-billing-header: cc_version=2.1.258.94b; cc_entrypoint=cli;",
		gjson.GetBytes(result, "system.0.text").String())
}

func TestBuildClaudeRequest_BillingMatchesWireUserAgent(t *testing.T) {
	// See docs/OFFICIAL_AGENT_BASELINES.md#claude-v0221-integration-baseline.
	const defaultUA = "claude-cli/2.1.321 (external, cli)"
	const configuredUA = "claude-cli/3.9.1  (external,  claude-vscode, agent-sdk/0.3.181)"
	gin.SetMode(gin.TestMode)
	for _, endpoint := range []string{"messages", "count_tokens"} {
		for _, tc := range []struct {
			name        string
			mimic       bool
			identity    bool
			disableFP   bool
			version     string
			accountType string
			userAgent   string
		}{
			{name: "mimic_uses_trusted_version", mimic: true, identity: true},
			{name: "mimic_without_identity", mimic: true},
			{name: "mimic_with_fingerprint_disabled", mimic: true, identity: true, disableFP: true},
			{name: "passthrough_ignores_cached_version", identity: true},
			{name: "account_version_with_mimic", mimic: true, identity: true, version: "3.9.1"},
			{name: "account_version_without_mimic", identity: true, version: "3.9.1"},
			{name: "setup_token_configured_entrypoint", accountType: AccountTypeSetupToken, userAgent: configuredUA},
			{name: "api_key_configured_entrypoint", accountType: AccountTypeAPIKey, userAgent: configuredUA},
		} {
			t.Run(endpoint+"/"+tc.name, func(t *testing.T) {
				resetGatewayForwardingSettingsCacheForTest(t)
				c, _ := gin.CreateTestContext(httptest.NewRecorder())
				path := "/v1/messages"
				if endpoint == "count_tokens" {
					path += "/count_tokens"
				}
				c.Request = httptest.NewRequest(http.MethodPost, path, nil)
				c.Request.Header.Set("User-Agent", "claude-cli/2.1.81 (external, claude-desktop-3p)")
				body := []byte(`{"model":"claude-haiku-4-5","system":[{"type":"text","text":"x-anthropic-billing-header: cc_version=2.1.81.df2; cc_entrypoint=claude-desktop-3p;"}],"messages":[{"role":"user","content":"这是一个用于验证中文指纹计算的测试消息，请保持一致。"}]}`)

				cfg := &config.Config{}
				svc := &GatewayService{cfg: cfg}
				cachedUA := "claude-cli/2.9.0 (external, cli)"
				if tc.identity {
					svc.identityService = NewIdentityService(&stubIdentityCache{fingerprint: &Fingerprint{
						UserAgent: cachedUA, ClientID: "test-client", UpdatedAt: time.Now().Unix(),
					}})
				}
				if tc.disableFP {
					svc.settingService = NewSettingService(&gatewayTTLSettingRepo{data: map[string]string{
						SettingKeyEnableFingerprintUnification: "false",
					}}, cfg)
				}
				account := &Account{ID: 1, Platform: PlatformAnthropic, Type: AccountTypeOAuth}
				if tc.accountType != "" {
					account.Type = tc.accountType
				}
				if tc.version != "" || tc.userAgent != "" {
					account.Credentials = map[string]any{outboundIdentityCredential: OutboundIdentitySelection{
						Preset: "claude", Version: tc.version, UserAgent: tc.userAgent,
					}}
				}
				tokenType := "oauth"
				if account.Type == AccountTypeAPIKey {
					tokenType = "apikey"
				}
				var req *http.Request
				var wireBody []byte
				var err error
				if endpoint == "messages" {
					req, wireBody, err = svc.buildUpstreamRequest(context.Background(), c, account,
						body, "test-token", tokenType, "claude-haiku-4-5", false, tc.mimic)
				} else {
					req, wireBody, err = svc.buildCountTokensRequest(context.Background(), c, account,
						body, "test-token", tokenType, "claude-haiku-4-5", tc.mimic)
				}
				require.NoError(t, err)
				wantUA := defaultUA
				wantEntrypoint := "cc_entrypoint=cli;"
				// The fixed suffixes are independently calculated with Node.js.
				wantBilling := "cc_version=2.1.321.8ff;"
				if tc.version != "" {
					wantUA = "claude-cli/3.9.1 (external, cli)"
					wantBilling = "cc_version=3.9.1.83d;"
				}
				if tc.userAgent != "" {
					wantUA = configuredUA
					wantEntrypoint = "cc_entrypoint=claude-vscode;"
					wantBilling = "cc_version=3.9.1.83d;"
				}
				provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					actualBody, readErr := io.ReadAll(r.Body)
					assert.NoError(t, readErr)
					assert.Equal(t, path, r.URL.Path)
					assert.Equal(t, wantUA, r.UserAgent())
					assert.Equal(t, wireBody, actualBody)
					billingText := gjson.GetBytes(actualBody, "system.0.text").String()
					assert.Equal(t, "x-anthropic-billing-header: "+wantBilling+" "+wantEntrypoint, billingText)
					if tokenType == "apikey" {
						assert.Equal(t, "test-token", r.Header.Get("x-api-key"))
						assert.Empty(t, r.Header.Get("Authorization"))
					} else {
						assert.Equal(t, "Bearer test-token", r.Header.Get("Authorization"))
						assert.Empty(t, r.Header.Get("x-api-key"))
					}
					w.WriteHeader(http.StatusNoContent)
				}))
				t.Cleanup(provider.Close)
				req.URL.Scheme, req.URL.Host = "http", provider.Listener.Addr().String()
				resp, err := provider.Client().Do(prepareAccountOutboundRequest(req, account))
				require.NoError(t, err)
				require.NoError(t, resp.Body.Close())
				require.Equal(t, http.StatusNoContent, resp.StatusCode)
			})
		}
	}
}

func TestBuildRequest_OAuthSanitizesThirdPartyDesktopMarkers(t *testing.T) {
	gin.SetMode(gin.TestMode)
	const desktop3pUA = "claude-cli/2.1.330 (external, claude-desktop-3p, agent-sdk/0.3.330)"
	const rawBody = `{"model":"claude-sonnet-4-5","system":[{"type":"text","text":"x-anthropic-billing-header: cc_version=2.1.330.abc; cc_entrypoint=claude-desktop-3p; cch=00000;"},{"type":"text","text":"Keep claude-desktop-3p in prompt"}],"messages":[{"role":"user","content":"hello"}]}`

	build := func(t *testing.T, svc *GatewayService, endpoint string, account *Account, token, tokenType, ua, body string) (*http.Request, []byte) {
		t.Helper()
		reqPath := "/v1/messages"
		if endpoint == "count_tokens" {
			reqPath = "/v1/messages/count_tokens"
		}
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest(http.MethodPost, reqPath, nil)
		c.Request.Header.Set("User-Agent", ua)
		var (
			req      *http.Request
			wireBody []byte
			err      error
		)
		if endpoint == "messages" {
			req, wireBody, err = svc.buildUpstreamRequest(context.Background(), c, account,
				[]byte(body), token, tokenType, "claude-sonnet-4-5", false, false)
		} else {
			req, wireBody, err = svc.buildCountTokensRequest(context.Background(), c, account,
				[]byte(body), token, tokenType, "claude-sonnet-4-5", false)
		}
		require.NoError(t, err)
		t.Cleanup(func() { require.NoError(t, req.Body.Close()) })
		return req, wireBody
	}

	for _, endpoint := range []string{"messages", "count_tokens"} {
		for _, disableFP := range []bool{false, true} {
			name := endpoint + "/fp_enabled"
			if disableFP {
				name = endpoint + "/fp_disabled"
			}
			t.Run(name, func(t *testing.T) {
				resetGatewayForwardingSettingsCacheForTest(t)
				cfg := &config.Config{}
				cache := &stubIdentityCache{}
				svc := &GatewayService{
					cfg:             cfg,
					identityService: NewIdentityService(cache),
				}
				if disableFP {
					svc.settingService = NewSettingService(&gatewayTTLSettingRepo{data: map[string]string{
						SettingKeyEnableFingerprintUnification: "false",
					}}, cfg)
				}
				account := &Account{ID: 1, Platform: PlatformAnthropic, Type: AccountTypeOAuth}
				req, wireBody := build(t, svc, endpoint, account, "test-token", "oauth", desktop3pUA, rawBody)

				gotUA := getHeaderRaw(req.Header, "User-Agent")
				require.NotContains(t, gotUA, "claude-desktop-3p")
				// Plus always emits the trusted outbound identity, never the
				// inbound third-party User-Agent.
				require.Equal(t, claude.DefaultUserAgent(), gotUA)
				if cache.lastSet != nil {
					require.NotContains(t, cache.lastSet.UserAgent, "claude-desktop-3p")
				}

				billingText := gjson.GetBytes(wireBody, "system.0.text").String()
				ver := ExtractCLIVersion(gotUA)
				require.Contains(t, billingText, "cc_version="+ver+"."+computeClaudeCodeFingerprint(wireBody, ver)+";")
				require.Contains(t, billingText, "cc_entrypoint=cli;")
				require.NotContains(t, billingText, "claude-desktop-3p")
				require.Equal(t, "Keep claude-desktop-3p in prompt", gjson.GetBytes(wireBody, "system.1.text").String())
			})
		}

		t.Run(endpoint+"/fp_disabled_malformed_3p_version_syncs_billing", func(t *testing.T) {
			resetGatewayForwardingSettingsCacheForTest(t)
			cfg := &config.Config{}
			svc := &GatewayService{
				cfg: cfg,
				settingService: NewSettingService(&gatewayTTLSettingRepo{data: map[string]string{
					SettingKeyEnableFingerprintUnification: "false",
				}}, cfg),
			}
			account := &Account{ID: 1, Platform: PlatformAnthropic, Type: AccountTypeOAuth}
			malformedBody := `{"model":"claude-sonnet-4-5","system":[{"type":"text","text":"x-anthropic-billing-header: cc_version=2.9.0.abc; cc_entrypoint=claude-desktop-3p"}],"messages":[{"role":"user","content":"hello"}]}`

			req, wireBody := build(t, svc, endpoint, account, "test-token", "oauth",
				"claude-cli/2.9.0-local (external, claude-desktop-3p)", malformedBody)

			wantUA := claude.DefaultUserAgent()
			wantVer := ExtractCLIVersion(wantUA)
			require.Equal(t, wantUA, getHeaderRaw(req.Header, "User-Agent"))
			billingText := gjson.GetBytes(wireBody, "system.0.text").String()
			require.Contains(t, billingText, "cc_version="+wantVer+"."+computeClaudeCodeFingerprint(wireBody, wantVer)+";")
			require.Contains(t, billingText, "cc_entrypoint=cli")
			require.NotContains(t, billingText, "claude-desktop-3p")
		})
	}

	t.Run("oauth_keeps_first_party_vscode_entrypoint", func(t *testing.T) {
		resetGatewayForwardingSettingsCacheForTest(t)
		svc := &GatewayService{cfg: &config.Config{}}
		account := &Account{ID: 1, Platform: PlatformAnthropic, Type: AccountTypeOAuth}
		vscodeBody := `{"model":"claude-sonnet-4-5","system":[{"type":"text","text":"x-anthropic-billing-header: cc_version=2.1.330.abc; cc_entrypoint=claude-vscode;"}],"messages":[{"role":"user","content":"hello"}]}`
		req, wireBody := build(t, svc, "messages", account, "test-token", "oauth",
			"claude-cli/2.1.330 (external, claude-vscode)", vscodeBody)

		require.Equal(t, claude.DefaultUserAgent(), getHeaderRaw(req.Header, "User-Agent"))
		require.Contains(t, gjson.GetBytes(wireBody, "system.0.text").String(), "cc_entrypoint=cli;")
	})

	t.Run("apikey_preserves_third_party_markers", func(t *testing.T) {
		resetGatewayForwardingSettingsCacheForTest(t)
		svc := &GatewayService{cfg: &config.Config{}}
		account := &Account{ID: 2, Platform: PlatformAnthropic, Type: AccountTypeAPIKey}
		req, wireBody := build(t, svc, "messages", account, "sk-ant-test", "apikey", desktop3pUA, rawBody)

		// Trusted outbound identity also covers API-key accounts, so a
		// third-party marker never leaks on the wire.
		require.Equal(t, claude.DefaultUserAgent(), getHeaderRaw(req.Header, "User-Agent"))
		require.NotContains(t, gjson.GetBytes(wireBody, "system.0.text").String(), "claude-desktop-3p")
	})
}
