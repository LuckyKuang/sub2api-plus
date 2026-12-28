//go:build unit || !integration

package service

import (
	"net/http"
	"testing"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/openai"
	"github.com/stretchr/testify/require"
)

const testCodexCLIUserAgent = "codex_cli_rs/0.144.1 (Ubuntu 22.4.0; x86_64) xterm-256color"

func TestResolveOpenAIOutboundIdentityCandidates(t *testing.T) {
	accountUA := "codex-tui/0.150.0 (Ubuntu 22.4.0; x86_64) xterm-256color (codex-tui; 0.150.0)"

	tests := []struct {
		name           string
		accountUA      string
		systemUA       string
		wantUserAgent  string
		wantOriginator string
		wantVersion    string
		wantSource     string
	}{
		{
			name:           "合法账号 UA 优先于系统设置",
			accountUA:      accountUA,
			systemUA:       testCodexCLIUserAgent,
			wantUserAgent:  accountUA,
			wantOriginator: "codex-tui",
			wantVersion:    "0.150.0",
			wantSource:     openAIOutboundIdentitySourceAccount,
		},
		{
			name:           "合法账号 UA 不受无效系统设置影响",
			accountUA:      accountUA,
			systemUA:       "not-a-codex-client/1.0",
			wantUserAgent:  accountUA,
			wantOriginator: "codex-tui",
			wantVersion:    "0.150.0",
			wantSource:     openAIOutboundIdentitySourceAccount,
		},
		{
			name:           "账号 UA 为空时使用系统设置",
			systemUA:       testCodexCLIUserAgent,
			wantUserAgent:  testCodexCLIUserAgent,
			wantOriginator: "codex_cli_rs",
			wantVersion:    "0.144.1",
			wantSource:     openAIOutboundIdentitySourceGlobal,
		},
		{
			name:           "无效账号 UA 回退到系统设置",
			accountUA:      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
			systemUA:       testCodexCLIUserAgent,
			wantUserAgent:  testCodexCLIUserAgent,
			wantOriginator: "codex_cli_rs",
			wantVersion:    "0.144.1",
			wantSource:     openAIOutboundIdentitySourceGlobal,
		},
		{
			name:           "无效账号与系统 UA 回退内置默认",
			accountUA:      "curl/8.7.1",
			systemUA:       "not-a-codex-client/1.0",
			wantUserAgent:  DefaultOpenAICodexUserAgent,
			wantOriginator: openai.CodexDefaultOriginator,
			wantVersion:    codexCLIVersion,
			wantSource:     openAIOutboundIdentitySourceDefault,
		},
		{
			name:           "账号与系统 UA 均为空时使用内置默认",
			wantUserAgent:  DefaultOpenAICodexUserAgent,
			wantOriginator: openai.CodexDefaultOriginator,
			wantVersion:    codexCLIVersion,
			wantSource:     openAIOutboundIdentitySourceDefault,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			identity := resolveOpenAIOutboundIdentityCandidates(tt.accountUA, tt.systemUA)
			require.Equal(t, tt.wantUserAgent, identity.UserAgent)
			require.Equal(t, tt.wantOriginator, identity.Originator)
			require.Equal(t, tt.wantVersion, identity.Version)
			require.Equal(t, tt.wantSource, identity.Source)
		})
	}
}

func TestResolveOpenAIOutboundIdentityCandidatesWithCompatibility(t *testing.T) {
	legacyUA := "codex_app/0.150.0 (Ubuntu 22.4.0; x86_64) xterm-256color"
	strict := resolveOpenAIOutboundIdentityCandidatesWithCompatibility(legacyUA, "", false)
	require.Equal(t, DefaultOpenAICodexUserAgent, strict.UserAgent)

	compatible := resolveOpenAIOutboundIdentityCandidatesWithCompatibility(legacyUA, "", true)
	require.Equal(t, legacyUA, compatible.UserAgent)
	require.Equal(t, "codex_app", compatible.Originator)
	require.Equal(t, openAIOutboundIdentitySourceAccount, compatible.Source)

	caseVariant := resolveOpenAIOutboundIdentityCandidatesWithCompatibility("CODEX_APP/0.150.0", "", true)
	require.Equal(t, DefaultOpenAICodexUserAgent, caseVariant.UserAgent)
}

func TestApplyResolvedOpenAIOutboundIdentity(t *testing.T) {
	identity := resolveOpenAIOutboundIdentityCandidates("", testCodexCLIUserAgent)

	t.Run("OAuth 请求设置配套身份", func(t *testing.T) {
		headers := http.Header{
			"User-Agent": {"Mozilla/5.0"},
			"Originator": {"client-controlled"},
		}
		applyResolvedOpenAIOutboundIdentity(headers, identity, true)
		require.Equal(t, testCodexCLIUserAgent, headers.Get("User-Agent"))
		require.Equal(t, "codex_cli_rs", headers.Get("Originator"))
		require.Equal(t, "0.144.1", headers.Get("Version"))
	})

	t.Run("辅助用量接口仅声明 UA", func(t *testing.T) {
		headers := http.Header{
			"User-Agent": {"Mozilla/5.0"},
			"Originator": {"client-controlled"},
		}
		applyResolvedOpenAIOutboundIdentity(headers, identity, false)
		require.Equal(t, testCodexCLIUserAgent, headers.Get("User-Agent"))
		require.Empty(t, headers.Get("Originator"))
		require.Empty(t, headers.Get("Version"))
	})

	t.Run("辅助用量接口清除陈旧声明", func(t *testing.T) {
		headers := http.Header{"Version": {"0.1.0"}, "Accept": {"application/json"}}
		applyResolvedOpenAIOutboundIdentity(headers, identity, false)
		require.Equal(t, testCodexCLIUserAgent, headers.Get("User-Agent"))
		require.Empty(t, headers.Get("Version"))
		require.Empty(t, headers.Get("Originator"))
		require.Equal(t, "application/json", headers.Get("Accept"))
	})
}

func TestOpenAIProtectedHeaderOverrides(t *testing.T) {
	for _, name := range []string{
		"User-Agent",
		"Originator",
		"Version",
		"OpenAI-Beta",
		"X-Codex-Turn-Metadata",
		"Session_ID",
		"Conversation_ID",
	} {
		require.Truef(t, isOpenAIProtectedHeaderOverrideName(name), "%s must be protected", name)
	}
	require.False(t, isOpenAIProtectedHeaderOverrideName("X-Route"))
}

func requireOpenAIAPIKeyProbeHeaders(t *testing.T, headers http.Header) {
	t.Helper()
	require.Equal(t, DefaultOpenAICodexUserAgent, headers.Get("User-Agent"))
	require.Equal(t, "codex_cli_rs", headers.Get("Originator"))
	require.Equal(t, "0.180.0", headers.Get("Version"))
}

// Official API-key probes use the SDK preset, never synthetic Codex headers.
// Shared by unit and untagged lint compilation of the probe regressions.
func requireNoOpenAICodexProbeHeaders(t *testing.T, h http.Header) {
	t.Helper()
	require.Empty(t, h.Get("X-Codex-Window-ID"))
	require.Empty(t, h.Get("Originator"))
	require.Empty(t, h.Get("Version"))
	require.Empty(t, h.Get("OpenAI-Beta"))
	require.NotEqual(t, codexCLIUserAgent, h.Get("User-Agent"))
}
