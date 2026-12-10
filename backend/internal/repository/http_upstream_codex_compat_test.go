//go:build unit

package repository

import (
	"net/http"
	"net/url"
	"testing"

	http2compat "github.com/LuckyKuang/sub2api-plus/internal/h2compat"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/tlsfingerprint"
	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/stretchr/testify/require"
)

// unwrapRoundTripper walks firstbyte's wrappers down to the transport that will
// speak on the wire.
func unwrapRoundTripper(rt http.RoundTripper) http.RoundTripper {
	for {
		unwrapper, ok := rt.(interface{ Unwrap() http.RoundTripper })
		if !ok {
			return rt
		}
		next := unwrapper.Unwrap()
		if next == nil || next == rt {
			return rt
		}
		rt = next
	}
}

// Every OpenAI account type that can reach the Codex backend must dial the
// captured HTTP/2 client, not the HTTP/1.1 fingerprint transport. Setup-token and
// API-key accounts share the official client's hello, only the SNI differs.
func TestCodexCompatibleProfileUsesCapturedHTTP2TransportForEveryOpenAIType(t *testing.T) {
	cases := []struct {
		name    string
		account *service.Account
	}{
		{"oauth", &service.Account{Platform: service.PlatformOpenAI, Type: service.AccountTypeOAuth}},
		{"setup-token", &service.Account{Platform: service.PlatformOpenAI, Type: service.AccountTypeSetupToken}},
		{"apikey", &service.Account{Platform: service.PlatformOpenAI, Type: service.AccountTypeAPIKey}},
	}
	profiles := &service.TLSFingerprintProfileService{}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			profile := profiles.ResolveTLSProfile(tc.account)
			require.NotNil(t, profile, "the OpenAI %s account must resolve a compatibility profile", tc.name)
			require.True(t, tlsfingerprint.IsCodexCLIProfile(profile), "profile = %q", profile.Name)

			rt, err := buildUpstreamRoundTripperWithTLSFingerprint(poolSettings{}, nil, profile)
			require.NoError(t, err)
			require.IsType(t, &http2compat.Transport{}, rt, "Codex compatibility must speak the captured HTTP/2 client")
			h2 := rt.(*http2compat.Transport)
			require.NotEmpty(t, h2.HeaderOrder, "the captured request header order must be wired into the transport")
			require.Equal(t, []string{":method", ":scheme", ":authority", ":path"}, h2.HeaderOrder[:4])
		})
	}
}

// A SOCKS5/HTTP-CONNECT proxy only forwards bytes, so the captured client must
// still be used inside the tunnel. An HTTPS proxy is the one documented fallback:
// the tunnel itself is TLS, so the fingerprint handshake cannot be replayed.
func TestCodexCompatibleProxyBranches(t *testing.T) {
	profile := tlsfingerprint.CodexCLIProfile
	cases := []struct {
		name        string
		proxyRaw    string
		wantHTTP2   bool
	}{
		{name: "direct", proxyRaw: "", wantHTTP2: true},
		{name: "socks5", proxyRaw: "socks5://127.0.0.1:1080", wantHTTP2: true},
		{name: "socks5h", proxyRaw: "socks5h://127.0.0.1:1080", wantHTTP2: true},
		{name: "http-connect", proxyRaw: "http://127.0.0.1:8080", wantHTTP2: true},
		{name: "https-proxy-falls-back", proxyRaw: "https://127.0.0.1:8443", wantHTTP2: false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var proxyURL *url.URL
			if tc.proxyRaw != "" {
				parsed, err := url.Parse(tc.proxyRaw)
				require.NoError(t, err)
				proxyURL = parsed
			}
			rt, err := buildUpstreamRoundTripperWithTLSFingerprint(poolSettings{}, proxyURL, profile)
			require.NoError(t, err)
			if !tc.wantHTTP2 {
				inner := unwrapRoundTripper(rt)
				require.IsType(t, &http.Transport{}, inner, "an HTTPS proxy must fall back to the plain transport")
				require.Nil(t, inner.(*http.Transport).DialTLSContext,
					"the fallback must not keep a fingerprint dialer pointed at an HTTPS proxy")
				return
			}
			h2, ok := rt.(*http2compat.Transport)
			require.True(t, ok, "got %T, want *http2compat.Transport", rt)
			require.NotNil(t, h2.DialTLSContext)
			require.Equal(t, tlsfingerprint.CodexHeaderOrder, h2.HeaderOrder)
		})
	}
}

// Non-Codex profiles keep the HTTP/1.1 fingerprint transport: switching one
// platform must not silently move Anthropic traffic onto the captured h2 client.
func TestNonCodexProfileKeepsHTTP1FingerprintTransport(t *testing.T) {
	rt, err := buildUpstreamRoundTripperWithTLSFingerprint(
		poolSettings{}, nil, &tlsfingerprint.Profile{Name: "Built-in Default (Node.js 24.x)"})
	require.NoError(t, err)
	inner := unwrapRoundTripper(rt)
	h1, ok := inner.(*http.Transport)
	require.True(t, ok, "got %T, want *http.Transport", inner)
	require.False(t, h1.ForceAttemptHTTP2)
	require.NotNil(t, h1.DialTLSContext)
}

// A sticky session keeps reusing the same account, so it must keep reusing the
// same connection pool. Changing the profile or the account must not reuse a
// connection that already negotiated a different handshake.
func TestCodexCompatibleCacheKeySeparatesAccountsAndProfiles(t *testing.T) {
	s, ok := NewHTTPUpstream(nil).(*httpUpstreamService)
	require.True(t, ok)
	profiles := &service.TLSFingerprintProfileService{}
	oauth := &service.Account{ID: 11, Platform: service.PlatformOpenAI, Type: service.AccountTypeOAuth}
	apikey := &service.Account{ID: 12, Platform: service.PlatformOpenAI, Type: service.AccountTypeAPIKey}
	oauthProfile := profiles.ResolveTLSProfile(oauth)
	apikeyProfile := profiles.ResolveTLSProfile(apikey)
	custom := &tlsfingerprint.Profile{Name: "custom-template"}

	acquire := func(accountID int64, profile *tlsfingerprint.Profile) *upstreamClientEntry {
		t.Helper()
		entry, err := s.getClientEntryWithTLS("", accountID, 2, profile, service.HTTPUpstreamProfileOpenAI, false, true)
		require.NoError(t, err)
		return entry
	}

	first := acquire(oauth.ID, oauthProfile)
	require.Same(t, first, acquire(oauth.ID, oauthProfile), "a sticky session on the same account must reuse its pool")
	require.NotSame(t, first, acquire(apikey.ID, apikeyProfile), "a different account must never reuse another account's connection")
	require.NotSame(t, first, acquire(oauth.ID, custom), "changing the profile must rebuild the connection")

	// The cached entries must be the transports this change introduced, so the
	// assertion above cannot pass on the shared default client.
	require.IsType(t, &http2compat.Transport{}, unwrapRoundTripper(first.client.Transport))
	require.IsType(t, &http.Transport{}, unwrapRoundTripper(acquire(oauth.ID, custom).client.Transport))

	// Failover: the second account's pool must be independently closable.
	s.mu.RLock()
	entryCount := len(s.clients)
	s.mu.RUnlock()
	require.Equal(t, 3, entryCount)
}
