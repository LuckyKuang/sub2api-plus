//go:build unit

package service

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/tlsfingerprint"
)

// tlsRecordingUpstream records which transport call the gateway chose and the
// profile it carried, then answers with a minimal JSON body.
type tlsRecordingUpstream struct {
	doCalls      int
	doWithTLSCnt int
	profiles     []*tlsfingerprint.Profile
	accountIDs   []int64
}

func (u *tlsRecordingUpstream) Do(_ *http.Request, _ string, accountID int64, _ int) (*http.Response, error) {
	u.doCalls++
	u.accountIDs = append(u.accountIDs, accountID)
	return tlsRecordingResponse(), nil
}

func (u *tlsRecordingUpstream) DoWithTLS(_ *http.Request, _ string, accountID int64, _ int, profile *tlsfingerprint.Profile) (*http.Response, error) {
	u.doWithTLSCnt++
	u.profiles = append(u.profiles, profile)
	u.accountIDs = append(u.accountIDs, accountID)
	return tlsRecordingResponse(), nil
}

func tlsRecordingResponse() *http.Response {
	return &http.Response{
		StatusCode: http.StatusOK,
		Header:     http.Header{"Content-Type": []string{"application/json"}},
		Body:       http.NoBody,
	}
}

// newTLSRecordingGateway builds the smallest gateway that reaches
// doOpenAIPreparedTransport: no plugin manager, no bridge runtime.
func newTLSRecordingGateway(upstream *tlsRecordingUpstream, tlsService *TLSFingerprintProfileService) *OpenAIGatewayService {
	return &OpenAIGatewayService{httpUpstream: upstream, tlsFPProfileService: tlsService}
}

func tlsTestRequest(t *testing.T) *http.Request {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "https://chatgpt.com/backend-api/codex/responses", strings.NewReader("{}"))
	return req.WithContext(context.Background())
}

// Every OpenAI account type that resolves a compatible profile must send it on
// the main forwarding path. This is the path /v1/responses uses, so a gateway
// that skips the profile here ships standard-library handshakes for real traffic
// even though the account is configured for the compatible client.
func TestOpenAIMainForwardCarriesResolvedTLSProfile(t *testing.T) {
	tlsService := &TLSFingerprintProfileService{}
	cases := []struct {
		name    string
		account *Account
		want    string
	}{
		{name: "oauth", account: &Account{ID: 11, Platform: PlatformOpenAI, Type: AccountTypeOAuth}, want: tlsfingerprint.CodexCLIProfileName},
		{name: "setup-token", account: &Account{ID: 12, Platform: PlatformOpenAI, Type: AccountTypeSetupToken}, want: tlsfingerprint.CodexCLIProfileName},
		{name: "api-key", account: &Account{ID: 13, Platform: PlatformOpenAI, Type: AccountTypeAPIKey}, want: tlsfingerprint.CodexCLIProfileName},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			upstream := &tlsRecordingUpstream{}
			gateway := newTLSRecordingGateway(upstream, tlsService)

			if _, err := gateway.doOpenAIPreparedTransport(tlsTestRequest(t), "", tc.account, tc.account); err != nil {
				t.Fatalf("doOpenAIPreparedTransport: %v", err)
			}
			if upstream.doWithTLSCnt != 1 || upstream.doCalls != 0 {
				t.Fatalf("transport calls = Do %d / DoWithTLS %d, want every send to carry a profile", upstream.doCalls, upstream.doWithTLSCnt)
			}
			profile := upstream.profiles[0]
			if profile == nil {
				t.Fatalf("openai %s account sent a nil profile on the main forwarding path", tc.name)
			}
			if profile.Name != tc.want {
				t.Fatalf("profile = %q, want %q", profile.Name, tc.want)
			}
		})
	}
}

// An account that opted out keeps the plain transport, so its traffic is
// byte-identical to the behaviour before the compatible handshake existed.
func TestOpenAIMainForwardWithoutProfileUsesPlainTransport(t *testing.T) {
	upstream := &tlsRecordingUpstream{}
	gateway := newTLSRecordingGateway(upstream, &TLSFingerprintProfileService{})
	account := &Account{
		ID:       21,
		Platform: PlatformOpenAI,
		Type:     AccountTypeOAuth,
		Extra:    map[string]any{"enable_tls_fingerprint": false},
	}

	if _, err := gateway.doOpenAIPreparedTransport(tlsTestRequest(t), "", account, account); err != nil {
		t.Fatalf("doOpenAIPreparedTransport: %v", err)
	}
	if upstream.doCalls != 1 || upstream.doWithTLSCnt != 0 {
		t.Fatalf("transport calls = Do %d / DoWithTLS %d, want the plain transport only", upstream.doCalls, upstream.doWithTLSCnt)
	}
	if upstream.accountIDs[0] != account.ID {
		t.Fatalf("account id = %d, want the selected account %d", upstream.accountIDs[0], account.ID)
	}
}

// A gateway built without the handshake service (older wiring, tests) must not
// fabricate a profile; it must fall back to the plain transport.
func TestOpenAIMainForwardWithoutTLSServiceResolvesNil(t *testing.T) {
	upstream := &tlsRecordingUpstream{}
	gateway := newTLSRecordingGateway(upstream, nil)
	account := &Account{ID: 31, Platform: PlatformOpenAI, Type: AccountTypeOAuth}

	if _, err := gateway.doOpenAIPreparedTransport(tlsTestRequest(t), "", account, account); err != nil {
		t.Fatalf("doOpenAIPreparedTransport: %v", err)
	}
	if upstream.doCalls != 1 || upstream.doWithTLSCnt != 0 {
		t.Fatalf("transport calls = Do %d / DoWithTLS %d, want the plain transport when the service is not wired", upstream.doCalls, upstream.doWithTLSCnt)
	}
	if upstream.accountIDs[0] != account.ID {
		t.Fatalf("account id = %d, want the selected account %d", upstream.accountIDs[0], account.ID)
	}
}

// The profile follows the credential owner, not the logically selected account:
// a shadow account sends with the owner's handshake and the selected account's
// concurrency accounting.
func TestOpenAIMainForwardResolvesProfileFromCredentialOwner(t *testing.T) {
	upstream := &tlsRecordingUpstream{}
	gateway := newTLSRecordingGateway(upstream, &TLSFingerprintProfileService{})

	owner := &Account{ID: 41, Platform: PlatformOpenAI, Type: AccountTypeOAuth}
	shadow := &Account{ID: 42, Platform: PlatformOpenAI, Type: AccountTypeAPIKey}

	if _, err := gateway.doOpenAIPreparedTransport(tlsTestRequest(t), "", owner, shadow); err != nil {
		t.Fatalf("doOpenAIPreparedTransport: %v", err)
	}
	if upstream.profiles[0] == nil || upstream.profiles[0].Name != tlsfingerprint.CodexCLIProfileName {
		t.Fatalf("profile = %v, want the owner's compatible profile", upstream.profiles[0])
	}
	if upstream.accountIDs[0] != shadow.ID {
		t.Fatalf("account id = %d, want the selected account %d", upstream.accountIDs[0], shadow.ID)
	}
}
