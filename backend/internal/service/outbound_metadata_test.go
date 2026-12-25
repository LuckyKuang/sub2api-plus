//go:build unit

package service

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/codexcli"
	"github.com/LuckyKuang/sub2api-plus/internal/config"
	coderws "github.com/coder/websocket"
	"github.com/stretchr/testify/require"
)

// Exercise the production builder, policy and dispatcher: the response default
// must not erase a sent priority, and inbound Codex UA is never outbound proof.
func TestOutboundMetadataFinalFastRequestAcrossNativeAndCLIBridge(t *testing.T) {
	for _, bridge := range []bool{false, true} {
		t.Run(map[bool]string{false: "native", true: "bridge"}[bridge], func(t *testing.T) {
			owner := codexBridgeAPIKeyFixture()
			owner.Credentials[CodexCLIConfigCredentialKey].(map[string]any)["enabled"] = bridge
			status := codexCLIBridgeReadyFixture()
			status.InstalledVersion = "0.165.0"
			sends := 0
			svc := &OpenAIGatewayService{cfg: &config.Config{Gateway: config.GatewayConfig{MaxLineSize: defaultMaxLineSize}}, settingService: enabledCodexCLIBridgeTestSettings(), cache: &stubGatewayCache{}, toolCorrector: NewCodexToolCorrector()}
			svc.httpUpstream = &codexModelsHTTPUpstreamStub{do: func(req *http.Request, _ string, _ int64, _ int) (*http.Response, error) {
				sends++
				body, err := io.ReadAll(req.Body)
				require.NoError(t, err)
				require.Contains(t, string(body), `"service_tier":"priority"`)
				require.Equal(t, "codex_cli_rs/0.180.0 (Ubuntu 24.04; x86_64) xterm-256color", req.Header.Get("User-Agent"))
				return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": {"application/json"}}, Body: io.NopCloser(strings.NewReader(`{"id":"resp_fast","model":"gpt-6.1-sol","service_tier":"default","status":"completed","output":[],"usage":{"input_tokens":10,"output_tokens":2}}`))}, nil
			}}
			svc.codexCLIBridgeRuntime = codexCLIBridgeTransportStub{status: status, bridge: func(ctx context.Context, _ codexcli.Status, req *http.Request, send func(context.Context, *http.Request) (*http.Response, error)) (*http.Response, error) {
				return send(ctx, req)
			}}
			body := []byte(`{"model":"gpt-6.1-sol","input":"hello","service_tier":"fast","stream":false}`)
			c := newOpenAIRejectedFieldTestContext(body)
			c.Request.Header.Set("User-Agent", "codex-tui/0.166.0 forged-inbound")
			result, err := svc.Forward(context.Background(), c, owner, body)
			require.NoError(t, err)
			require.NotNil(t, result)
			require.Equal(t, 1, sends)
			require.Equal(t, "priority", optionalStringValue(result.ServiceTier))
			require.Equal(t, "default", result.ResponseServiceTier)
			require.NotNil(t, result.Outbound)
			expected := OutboundNative
			if bridge {
				expected = OutboundCodexCLIBridge
			}
			require.Equal(t, expected, result.Outbound.Transport)
			require.Equal(t, "gateway_send", result.Outbound.Evidence)
			require.True(t, result.Outbound.TierKnown)
			require.Equal(t, "priority", result.Outbound.ServiceTier)
			require.NotContains(t, result.Outbound.UserAgent, "forged-inbound")
			if bridge {
				require.Equal(t, "0.165.0", result.Outbound.CLIVersion)
			} else {
				require.Empty(t, result.Outbound.CLIVersion)
			}
			resolution := ApplyOpenAIServiceTierBillingResolution(owner, result)
			require.Equal(t, "priority", resolution.Billing, "the final outbound Fast tier stays billable when the response echoes default")
		})
	}
}

func TestOutboundMetadataCannotClaimAnUnexecutedBridge(t *testing.T) {
	owner := codexBridgeAPIKeyFixture()
	svc := &OpenAIGatewayService{settingService: enabledCodexCLIBridgeTestSettings(), codexCLIBridgeRuntime: codexCLIBridgeTransportStub{status: codexCLIBridgeReadyFixture(), bridge: func(context.Context, codexcli.Status, *http.Request, func(context.Context, *http.Request) (*http.Response, error)) (*http.Response, error) {
		return nil, errors.New("failed before relay")
	}}}
	ctx, observation := beginOutboundObservation(WithOutboundIdentityScope(t.Context(), nil))
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://compatible.example/v1/responses", strings.NewReader(`{"service_tier":"priority"}`))
	require.NoError(t, err)
	_, err = svc.doOpenAIUpstream(req, "", owner)
	require.Error(t, err)
	require.Nil(t, observation.snapshot())
}

func TestOutboundMetadataAttemptAndTurnIsolation(t *testing.T) {
	parent := context.Background()
	headers := http.Header{"User-Agent": {"codex_cli_rs/0.170.0"}, "Originator": {"codex_cli_rs"}, "Version": {"0.170.0"}, "Authorization": {"secret"}, "Cookie": {"private"}}
	first, one := beginOutboundObservation(parent)
	second, two := beginOutboundObservation(parent)
	first = withOutboundDispatchTarget(first, &Account{Platform: PlatformOpenAI})
	second = withOutboundDispatchTarget(second, &Account{Platform: PlatformOpenAI})
	target := outboundDispatchTarget{platform: PlatformOpenAI, preset: "codex", openAI: true}
	observeOutboundWSWithTarget(first, target, headers, []byte(`{"type":"response.create","service_tier":"priority"}`))
	observeOutboundWSWithTarget(second, target, headers, []byte(`{"type":"response.create","generate":false,"service_tier":"priority"}`))
	require.Nil(t, two.snapshot(), "prewarm cannot prove a generation")
	observeOutboundWSWithTarget(second, target, headers, []byte(`{"type":"response.create"}`))
	require.Equal(t, "priority", one.snapshot().ServiceTier)
	require.True(t, two.snapshot().TierKnown)
	require.Empty(t, two.snapshot().ServiceTier)
	snapshot := one.snapshot()
	snapshot.ServiceTier = "changed"
	require.Equal(t, "priority", one.snapshot().ServiceTier, "results are immutable copies")
}

func TestOutboundMetadataWebSocketSuccessfulGenerationWrites(t *testing.T) {
	// This exercises the actual concrete dialer/write path rather than deriving
	// expected identity from the production resolver or connection settings.
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := coderws.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer func() { _ = conn.CloseNow() }()
		for {
			if _, _, err := conn.Read(r.Context()); err != nil {
				return
			}
		}
	}))
	defer server.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	ctx = withOutboundDispatchTarget(ctx, &Account{Platform: PlatformOpenAI})
	headers := http.Header{"User-Agent": {"codex_cli_rs/0.164.0 (Ubuntu 24.04; x86_64) tmux"}, "Originator": {"codex_cli_rs"}, "Version": {"0.164.0"}}
	conn, _, _, err := newDefaultOpenAIWSClientDialer().Dial(ctx, "ws"+strings.TrimPrefix(server.URL, "http"), headers, "")
	require.NoError(t, err)
	defer func() { _ = conn.Close() }()
	headers.Set("User-Agent", "changed-after-handshake")
	first, one := beginOutboundObservation(ctx)
	require.NoError(t, conn.WriteJSON(first, json.RawMessage(`{"type":"response.create","service_tier":"priority"}`)))
	require.Equal(t, "codex_cli_rs/0.164.0 (Ubuntu 24.04; x86_64) tmux", one.snapshot().UserAgent)
	require.Equal(t, "0.164.0", one.snapshot().ClientVersion)
	require.Equal(t, "priority", one.snapshot().ServiceTier)
	next, two := beginOutboundObservation(ctx)
	require.NoError(t, conn.WriteJSON(next, json.RawMessage(`{"type":"response.create","generate":false}`)))
	require.Nil(t, two.snapshot())
	require.NoError(t, conn.WriteJSON(next, json.RawMessage(`{"type":"response.create"}`)))
	require.True(t, two.snapshot().TierKnown)
	require.Empty(t, two.snapshot().ServiceTier)
	require.Equal(t, "priority", one.snapshot().ServiceTier)
}

func TestOutboundMetadataDoesNotClearAdapterOrMediaTier(t *testing.T) {
	for _, test := range []struct{ platform, path, body string }{
		{PlatformAnthropic, "/v1/messages", `{"speed":"fast"}`},
		{PlatformOpenAI, "/v1/messages", `{"speed":"fast"}`},
		{PlatformOpenAI, "/v1/images/generations", `{"model":"gpt-image-2"}`},
	} {
		ctx, observation := beginOutboundObservation(t.Context())
		account := &Account{Platform: test.platform, Type: AccountTypeAPIKey}
		ctx = WithOutboundIdentityScope(ctx, nil)
		ctx = WithAccountOutboundIdentity(ctx, account)
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://provider.example"+test.path, strings.NewReader(test.body))
		require.NoError(t, err)
		req = prepareAccountOutboundRequest(req, account)
		ObserveOutboundDispatch(req)
		require.NotNil(t, observation.snapshot())
		require.False(t, observation.snapshot().TierKnown, "other protocol fields must not be treated as a missing OpenAI service_tier")
	}
}

func TestOutboundMetadataMapsVendorCompanionHeaders(t *testing.T) {
	headers := http.Header{
		"User-Agent":               {"agent/1.2.3"},
		"Originator":               {"codex_cli_rs"},
		"Version":                  {"0.180.0"},
		"x-grok-client-identifier": {"grok-shell"},
		"x-grok-client-version":    {"1.0.100"},
		"X-Msh-Version":            {"1.2.3"},
		"X-ZCode-App-Version":      {"2.3.4"},
	}
	knownTier := outboundTierCandidate{known: true, serviceTier: "priority"}
	for _, tc := range []struct {
		name     string
		target   outboundDispatchTarget
		wantOrig string
		wantVer  string
		wantTier bool
	}{
		{"codex", outboundDispatchTarget{platform: PlatformOpenAI, preset: "codex", openAI: true}, "codex_cli_rs", "0.180.0", true},
		{"grok", outboundDispatchTarget{platform: PlatformGrok, preset: "grok"}, "grok-shell", "1.0.100", false},
		{"kimi", outboundDispatchTarget{platform: PlatformKimi, preset: "kimi"}, "", "1.2.3", false},
		{"zcode", outboundDispatchTarget{platform: PlatformZhipu, preset: "zcode"}, "", "2.3.4", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			metadata := outboundMetadataForDispatch(headers, tc.target, knownTier, OutboundNative, "")
			require.Equal(t, "agent/1.2.3", metadata.UserAgent)
			require.Equal(t, tc.wantOrig, metadata.Originator)
			require.Equal(t, tc.wantVer, metadata.ClientVersion)
			require.Equal(t, tc.wantTier, metadata.TierKnown)
			if tc.wantTier {
				require.Equal(t, "priority", metadata.ServiceTier)
			} else {
				require.Empty(t, metadata.ServiceTier)
			}
		})
	}
}

func TestOutboundMetadataDeclarationBoundsAndConflicts(t *testing.T) {
	target := outboundDispatchTarget{platform: PlatformOpenAI, preset: "codex", openAI: true}
	require.Equal(t, "agent", outboundMetadataForDispatch(http.Header{
		"User-Agent": {"agent"}, "user-agent": {"agent"},
	}, target, outboundTierCandidate{}, OutboundNative, "").UserAgent)
	require.Empty(t, outboundMetadataForDispatch(http.Header{
		"User-Agent": {"agent"}, "user-agent": {"other"},
	}, target, outboundTierCandidate{}, OutboundNative, "").UserAgent)
	require.Empty(t, outboundMetadataForDispatch(http.Header{
		"User-Agent": {strings.Repeat("a", 513)},
	}, target, outboundTierCandidate{}, OutboundNative, "").UserAgent)
	require.Empty(t, outboundMetadataForDispatch(http.Header{
		"Originator": {"codex\r\nInjected: 1"},
	}, target, outboundTierCandidate{}, OutboundNative, "").Originator)
	require.Empty(t, outboundMetadataForDispatch(http.Header{
		"Version": {strings.Repeat("1", 65)},
	}, target, outboundTierCandidate{}, OutboundNative, "").ClientVersion)
	require.Empty(t, outboundMetadataForDispatch(http.Header{
		"X-Msh-Version": {"1.0.0"},
	}, target, outboundTierCandidate{}, OutboundNative, "").ClientVersion,
		"an OpenAI/Codex request must not borrow Kimi's version header")
}

func TestOutboundMetadataCommitsOnlyAtSendWithCandidate(t *testing.T) {
	ctx, observation := beginOutboundObservation(t.Context())
	account := &Account{ID: 1, Platform: PlatformOpenAI, Type: AccountTypeAPIKey}
	ctx = WithOutboundIdentityScope(ctx, nil)
	ctx = WithAccountOutboundIdentity(ctx, account)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://api.example/v1/responses", strings.NewReader(`{"service_tier":"priority"}`))
	require.NoError(t, err)
	req = prepareAccountOutboundRequest(req, account)
	require.Nil(t, observation.snapshot(), "preparation alone must not commit evidence")
	ObserveOutboundDispatch(req)
	snapshot := observation.snapshot()
	require.NotNil(t, snapshot)
	require.Equal(t, "gateway_send", snapshot.Evidence)
	require.True(t, snapshot.TierKnown)
	require.Equal(t, "priority", snapshot.ServiceTier)

	otherCtx, otherObservation := beginOutboundObservation(t.Context())
	reqWithoutCandidate, err := http.NewRequestWithContext(otherCtx, http.MethodPost, "https://api.example/v1/responses", strings.NewReader(`{}`))
	require.NoError(t, err)
	ObserveOutboundDispatch(reqWithoutCandidate)
	require.Nil(t, otherObservation.snapshot(), "a request without this attempt's candidate cannot commit")
}

func TestOutboundTierRequestBoundaries(t *testing.T) {
	target := outboundDispatchTarget{platform: PlatformOpenAI, preset: "codex", openAI: true}
	candidate := outboundDispatchCandidate{target: target}
	requestWithBody := func(body string, getBody func() (io.ReadCloser, error)) *http.Request {
		req, err := http.NewRequest(http.MethodPost, "https://api.example/v1/responses", strings.NewReader(body))
		require.NoError(t, err)
		req.GetBody = getBody
		return req
	}
	const limit = 16 << 20
	prefix := `{"service_tier":"priority","pad":"`
	suffix := `"}`
	exact := prefix + strings.Repeat("x", limit-len(prefix)-len(suffix)) + suffix
	require.Len(t, exact, limit)
	req := requestWithBody(exact, func() (io.ReadCloser, error) { return io.NopCloser(strings.NewReader(exact)), nil })
	tier := outboundTierForRequest(req, candidate)
	require.True(t, tier.known)
	require.Equal(t, "priority", tier.serviceTier)

	overflow := exact + " "
	req = requestWithBody(overflow, func() (io.ReadCloser, error) { return io.NopCloser(strings.NewReader(overflow)), nil })
	require.False(t, outboundTierForRequest(req, candidate).known, "one byte over the limit is unknown even with a valid prefix")

	req = requestWithBody(`{"service_tier":"priority"}`, nil)
	require.False(t, outboundTierForRequest(req, candidate).known, "no replayable body keeps tier unknown")

	invalid := requestWithBody(`{"service_tier":`, func() (io.ReadCloser, error) { return io.NopCloser(strings.NewReader(`{"service_tier":`)), nil })
	require.False(t, outboundTierForRequest(invalid, candidate).known)

	readErr := requestWithBody(`{"service_tier":"priority"}`, func() (io.ReadCloser, error) {
		return io.NopCloser(errorReader{}), nil
	})
	require.False(t, outboundTierForRequest(readErr, candidate).known, "a read error is unknown even when data was returned")

	nonOpenAI := requestWithBody(`{"service_tier":"priority"}`, func() (io.ReadCloser, error) {
		return io.NopCloser(strings.NewReader(`{"service_tier":"priority"}`)), nil
	})
	require.False(t, outboundTierForRequest(nonOpenAI, outboundDispatchCandidate{target: outboundDispatchTarget{platform: PlatformGrok, preset: "grok"}}).known)
}

type errorReader struct{}

func (errorReader) Read([]byte) (int, error) { return 0, errors.New("read failed") }

func TestUsageOutboundSnapshotFreezesIncludingNil(t *testing.T) {
	ctx, _ := beginOutboundObservation(t.Context())
	frozenNil := WithUsageOutboundSnapshot(context.Background(), ctx)
	require.Nil(t, resolveUsageLogOutbound(frozenNil, nil))
	observeOutbound(ctx, &OutboundMetadata{Transport: OutboundNative, Evidence: "gateway_send", UserAgent: "live-agent"})
	require.Nil(t, resolveUsageLogOutbound(frozenNil, nil), "a frozen nil must not read the live observation")
	frozen := WithUsageOutboundSnapshot(context.Background(), ctx)
	require.Equal(t, "live-agent", resolveUsageLogOutbound(frozen, nil).UserAgent)
	explicit := &OutboundMetadata{Transport: OutboundNative, Evidence: "gateway_send", UserAgent: "explicit"}
	require.Equal(t, "explicit", resolveUsageLogOutbound(frozen, explicit).UserAgent)
}
