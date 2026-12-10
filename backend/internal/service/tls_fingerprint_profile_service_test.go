//go:build unit

package service

import (
	"testing"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/tlsfingerprint"
)

func TestResolveTLSProfileDefaultsByPlatform(t *testing.T) {
	svc := &TLSFingerprintProfileService{}
	const anthropicDefault = "Built-in Default (Node.js 24.x)"

	cases := []struct {
		name    string
		account *Account
		wantNil bool
		want    string
	}{
		{
			name:    "openai oauth defaults to the codex compatible profile",
			account: &Account{Platform: PlatformOpenAI, Type: AccountTypeOAuth},
			want:    tlsfingerprint.CodexCLIProfileName,
		},
		{
			name:    "openai setup token defaults to the codex compatible profile",
			account: &Account{Platform: PlatformOpenAI, Type: AccountTypeSetupToken},
			want:    tlsfingerprint.CodexCLIProfileName,
		},
		{
			name:    "openai api key defaults to the codex compatible profile",
			account: &Account{Platform: PlatformOpenAI, Type: AccountTypeAPIKey},
			want:    tlsfingerprint.CodexCLIProfileName,
		},
		{
			name: "openai explicit opt-out disables the compatible handshake",
			account: &Account{Platform: PlatformOpenAI, Type: AccountTypeOAuth, Extra: map[string]any{
				"enable_tls_fingerprint": false,
			}},
			wantNil: true,
		},
		{
			name:    "anthropic stays off by default",
			account: &Account{Platform: PlatformAnthropic, Type: AccountTypeOAuth},
			wantNil: true,
		},
		{
			name: "anthropic explicit opt-in keeps the node default profile",
			account: &Account{Platform: PlatformAnthropic, Type: AccountTypeOAuth, Extra: map[string]any{
				"enable_tls_fingerprint": true,
			}},
			want: anthropicDefault,
		},
		{
			name:    "other platforms stay out of scope",
			account: &Account{Platform: PlatformGemini, Type: AccountTypeOAuth},
			wantNil: true,
		},
		{
			name:    "openai service account stays out of scope",
			account: &Account{Platform: PlatformOpenAI, Type: AccountTypeServiceAccount},
			wantNil: true,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := svc.ResolveTLSProfile(tc.account)
			if tc.wantNil {
				if got != nil {
					t.Fatalf("ResolveTLSProfile() = %q, want nil", got.Name)
				}
				return
			}
			if got == nil {
				t.Fatalf("ResolveTLSProfile() = nil, want %q", tc.want)
			}
			if got.Name != tc.want {
				t.Fatalf("ResolveTLSProfile() = %q, want %q", got.Name, tc.want)
			}
		})
	}
}

func TestIsTLSFingerprintEnabledTriState(t *testing.T) {
	cases := []struct {
		name    string
		account *Account
		want    bool
	}{
		{
			name:    "openai oauth is enabled by default",
			account: &Account{Platform: PlatformOpenAI, Type: AccountTypeOAuth},
			want:    true,
		},
		{
			name: "openai explicit value wins over the platform default",
			account: &Account{Platform: PlatformOpenAI, Type: AccountTypeOAuth, Extra: map[string]any{
				"enable_tls_fingerprint": false,
			}},
			want: false,
		},
		{
			name:    "anthropic is disabled by default",
			account: &Account{Platform: PlatformAnthropic, Type: AccountTypeOAuth},
			want:    false,
		},
		{
			name: "anthropic explicit enable wins over the platform default",
			account: &Account{Platform: PlatformAnthropic, Type: AccountTypeSetupToken, Extra: map[string]any{
				"enable_tls_fingerprint": true,
			}},
			want: true,
		},
		{
			name:    "nil account never enables the handshake",
			account: nil,
			want:    false,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := tc.account.IsTLSFingerprintEnabled(); got != tc.want {
				t.Fatalf("IsTLSFingerprintEnabled() = %v, want %v", got, tc.want)
			}
		})
	}
}
