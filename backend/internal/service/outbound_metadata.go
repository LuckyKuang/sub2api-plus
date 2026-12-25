package service

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/outboundidentity"
	"github.com/gin-gonic/gin"
)

const (
	OutboundNative         = "native"
	OutboundCodexCLIBridge = "codex_cli_bridge"
	OutboundCodexCLITask   = "codex_cli_task"

	outboundEvidenceGatewaySend = "gateway_send"
	outboundEvidenceCLIProcess  = "cli_process"

	outboundUserAgentLimit     = 512
	outboundOriginatorLimit    = 128
	outboundClientVersionLimit = 64
	outboundTierMaxBodyBytes   = 16 << 20
)

// OutboundMetadata is an allowlisted observation at the gateway dispatch
// boundary. It proves dispatch, not provider receipt or execution of a tier.
// cli_process proves only a verified exec process started; no wire identity or
// tier is claimed for that transport. Historical/unobserved rows remain nil.
type OutboundMetadata struct {
	Transport     string `json:"transport"`
	Evidence      string `json:"evidence"`
	CLIVersion    string `json:"cli_version,omitempty"`
	UserAgent     string `json:"user_agent,omitempty"`
	Originator    string `json:"originator,omitempty"`
	ClientVersion string `json:"client_version,omitempty"`
	TierKnown     bool   `json:"tier_known"`
	ServiceTier   string `json:"service_tier,omitempty"`
}

func (m *OutboundMetadata) Clone() *OutboundMetadata {
	if m == nil {
		return nil
	}
	copy := *m
	return &copy
}

func (m *OutboundMetadata) TransportName() string {
	if m == nil {
		return "unknown"
	}
	switch m.Transport {
	case OutboundNative, OutboundCodexCLIBridge, OutboundCodexCLITask:
		return m.Transport
	}
	return "unknown"
}

type outboundObservation struct {
	mu    sync.Mutex
	value *OutboundMetadata
}

func (o *outboundObservation) snapshot() *OutboundMetadata {
	if o == nil {
		return nil
	}
	o.mu.Lock()
	defer o.mu.Unlock()
	return o.value.Clone()
}

func (o *outboundObservation) set(metadata *OutboundMetadata) {
	if o == nil {
		return
	}
	o.mu.Lock()
	o.value = metadata.Clone()
	o.mu.Unlock()
}

type outboundObservationKey struct{}
type outboundFrozenKey struct{}
type outboundCLIExecutionKey struct{}
type outboundDispatchCandidateKey struct{}
type outboundDispatchTargetKey struct{}
type outboundWSHandshakeCaptureKey struct{}

// outboundWSHandshakeCapture keeps the final handshake request headers of one
// dial attempt, after per-hop identity application and final header filtering.
type outboundWSHandshakeCapture struct {
	mu      sync.Mutex
	headers http.Header
}

func (c *outboundWSHandshakeCapture) record(headers http.Header) {
	if c == nil {
		return
	}
	c.mu.Lock()
	c.headers = headers.Clone()
	c.mu.Unlock()
}

func (c *outboundWSHandshakeCapture) snapshot() http.Header {
	if c == nil {
		return nil
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.headers.Clone()
}

type outboundWSCaptureTransport struct {
	base    http.RoundTripper
	capture *outboundWSHandshakeCapture
}

func (t *outboundWSCaptureTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	t.capture.record(req.Header)
	base := t.base
	if base == nil {
		base = http.DefaultTransport
	}
	return base.RoundTrip(req)
}

func (t *outboundWSCaptureTransport) CloseIdleConnections() {
	if closer, ok := t.base.(interface{ CloseIdleConnections() }); ok {
		closer.CloseIdleConnections()
	}
}

type outboundFrozenSnapshot struct {
	value *OutboundMetadata
}

// outboundDispatchTarget identifies the trusted credential owner's platform and
// resolved preset for one attempt/connection. It selects which companion
// declarations may be read; it is never inferred from inbound headers.
type outboundDispatchTarget struct {
	platform string
	preset   string
	openAI   bool
}

func (t outboundDispatchTarget) valid() bool {
	return t.platform != "" || t.preset != "" || t.openAI
}

type outboundTierCandidate struct {
	known       bool
	serviceTier string
	compression string
	digest      [sha256.Size]byte
	encodedLen  int64
}

type outboundDispatchCandidate struct {
	observation *outboundObservation
	target      outboundDispatchTarget
	tier        *outboundTierCandidate
}

type outboundIsolatedContext struct {
	context.Context
}

func (c outboundIsolatedContext) Value(key any) any {
	switch key.(type) {
	case outboundObservationKey, outboundFrozenKey, outboundDispatchCandidateKey, outboundDispatchTargetKey:
		return nil
	}
	return c.Context.Value(key)
}

// withoutOutboundObservation hides request-scoped dispatch evidence from
// auxiliary calls (tokens, probes, discovery, backfills, capability fetches)
// that may reuse the inference request context.
func withoutOutboundObservation(ctx context.Context) context.Context {
	if ctx == nil {
		return nil
	}
	if _, ok := ctx.(outboundIsolatedContext); ok {
		return ctx
	}
	return outboundIsolatedContext{Context: ctx}
}

func prepareIsolatedOutboundRequest(req *http.Request, account *Account) *http.Request {
	if req == nil {
		return req
	}
	*req = *req.WithContext(withoutOutboundObservation(req.Context()))
	return prepareAccountOutboundRequest(req, account)
}

func observationFromContext(ctx context.Context) *outboundObservation {
	if ctx == nil {
		return nil
	}
	observation, _ := ctx.Value(outboundObservationKey{}).(*outboundObservation)
	return observation
}

// beginOutboundObservation starts an independent scope. Used for one WS turn,
// one independent settlement or a fresh attempt; request-level scopes use
// WithOutboundObservation so retries share them.
func beginOutboundObservation(ctx context.Context) (context.Context, *outboundObservation) {
	if ctx == nil {
		ctx = context.Background()
	}
	observation := &outboundObservation{}
	return context.WithValue(ctx, outboundObservationKey{}, observation), observation
}

// WithOutboundObservation establishes or reuses the request-scoped observation
// after ingress validation/audit. Retaining it on Gin lets handler-level retries
// and service re-entry share one scope without overwriting an outer one.
func WithOutboundObservation(ctx context.Context, c *gin.Context) context.Context {
	if ctx == nil {
		// Preserve a nil context so request construction still rejects it.
		return nil
	}
	observation := observationFromContext(ctx)
	if observation == nil && c != nil {
		if stored, ok := c.Get("trusted_outbound_observation"); ok {
			observation, _ = stored.(*outboundObservation)
		}
	}
	if observation == nil {
		observation = &outboundObservation{}
	}
	if c != nil {
		c.Set("trusted_outbound_observation", observation)
	}
	if observationFromContext(ctx) == observation {
		return ctx
	}
	return context.WithValue(ctx, outboundObservationKey{}, observation)
}

// OutboundObservationSnapshot returns the committed dispatch evidence for this
// request or round, or nil when nothing was dispatched.
func OutboundObservationSnapshot(ctx context.Context) *OutboundMetadata {
	return observationFromContext(ctx).snapshot()
}

// WithUsageOutboundSnapshot freezes the committed snapshot of src into dst,
// including an observed nil. An already frozen src is carried as-is so workers
// never re-read a live observation.
func WithUsageOutboundSnapshot(dst, src context.Context) context.Context {
	if dst == nil {
		dst = context.Background()
	}
	if src == nil {
		return dst
	}
	if frozen, ok := src.Value(outboundFrozenKey{}).(outboundFrozenSnapshot); ok {
		return context.WithValue(dst, outboundFrozenKey{}, frozen)
	}
	var value *OutboundMetadata
	if observation := observationFromContext(src); observation != nil {
		value = observation.snapshot()
	}
	return context.WithValue(dst, outboundFrozenKey{}, outboundFrozenSnapshot{value: value})
}

// WithUsageOutboundMetadata freezes an explicit snapshot (including nil) into
// dst for a detached usage or cyber task.
func WithUsageOutboundMetadata(ctx context.Context, metadata *OutboundMetadata) context.Context {
	if ctx == nil {
		ctx = context.Background()
	}
	return context.WithValue(ctx, outboundFrozenKey{}, outboundFrozenSnapshot{value: metadata.Clone()})
}

func resolveUsageLogOutbound(ctx context.Context, explicit *OutboundMetadata) *OutboundMetadata {
	if explicit != nil {
		return explicit.Clone()
	}
	if ctx == nil {
		return nil
	}
	if frozen, ok := ctx.Value(outboundFrozenKey{}).(outboundFrozenSnapshot); ok {
		return frozen.value.Clone()
	}
	return OutboundObservationSnapshot(ctx)
}

func observeOutbound(ctx context.Context, metadata *OutboundMetadata) {
	if observation := observationFromContext(ctx); observation != nil {
		observation.set(metadata)
	}
}

func outboundDispatchTargetFor(ctx context.Context, account *Account) outboundDispatchTarget {
	if account == nil {
		return outboundDispatchTarget{}
	}
	preset := ""
	if identity, ok := outboundidentity.FromContext(ctx); ok {
		preset = identity.Preset
	}
	if preset == "" {
		switch account.Platform {
		case PlatformOpenAI:
			preset = "codex"
		case PlatformGrok:
			preset = "grok"
		case PlatformKimi:
			preset = "kimi"
		case PlatformZhipu:
			preset = "zcode"
		}
	}
	return outboundDispatchTarget{platform: account.Platform, preset: preset, openAI: account.IsOpenAI()}
}

// withOutboundDispatchCandidateContext binds this attempt's trusted target to
// the request scope. It never commits; only ObserveOutboundDispatch may commit.
func withOutboundDispatchCandidateContext(ctx context.Context, account *Account) context.Context {
	if ctx == nil || account == nil {
		return ctx
	}
	observation := observationFromContext(ctx)
	if observation == nil {
		return ctx
	}
	target := outboundDispatchTargetFor(ctx, account)
	if !target.valid() {
		return ctx
	}
	candidate := outboundDispatchCandidate{observation: observation, target: target}
	return context.WithValue(ctx, outboundDispatchCandidateKey{}, candidate)
}

func withOutboundDispatchCandidate(req *http.Request, account *Account) *http.Request {
	if req == nil {
		return req
	}
	return req.WithContext(withOutboundDispatchCandidateContext(req.Context(), account))
}

func withOutboundDispatchTarget(ctx context.Context, account *Account) context.Context {
	if ctx == nil {
		ctx = context.Background()
	}
	target := outboundDispatchTargetFor(ctx, account)
	if !target.valid() {
		return ctx
	}
	return context.WithValue(ctx, outboundDispatchTargetKey{}, target)
}

func outboundDispatchTargetFromContext(ctx context.Context) outboundDispatchTarget {
	if ctx == nil {
		return outboundDispatchTarget{}
	}
	if target, ok := ctx.Value(outboundDispatchTargetKey{}).(outboundDispatchTarget); ok {
		return target
	}
	if candidate, ok := ctx.Value(outboundDispatchCandidateKey{}).(outboundDispatchCandidate); ok {
		return candidate.target
	}
	return outboundDispatchTarget{}
}

func declaredOutboundHeader(headers http.Header, name string, limit int) string {
	if headers == nil {
		return ""
	}
	found := false
	value := ""
	for key, values := range headers {
		if !strings.EqualFold(key, name) {
			continue
		}
		for _, candidate := range values {
			if len(candidate) > limit || strings.ContainsAny(candidate, "\r\n\x00") {
				return ""
			}
			if !found {
				found = true
				value = candidate
				continue
			}
			if candidate != value {
				return ""
			}
		}
	}
	if !found {
		return ""
	}
	return value
}

func outboundMetadataForDispatch(headers http.Header, target outboundDispatchTarget, tier outboundTierCandidate, transport, cliVersion string) *OutboundMetadata {
	if transport == "" {
		transport = OutboundNative
	}
	metadata := &OutboundMetadata{
		Transport:  transport,
		Evidence:   outboundEvidenceGatewaySend,
		CLIVersion: cliVersion,
		UserAgent:  declaredOutboundHeader(headers, "User-Agent", outboundUserAgentLimit),
	}
	switch target.preset {
	case "grok":
		metadata.Originator = declaredOutboundHeader(headers, "x-grok-client-identifier", outboundOriginatorLimit)
		metadata.ClientVersion = declaredOutboundHeader(headers, "x-grok-client-version", outboundClientVersionLimit)
	case "kimi":
		metadata.ClientVersion = declaredOutboundHeader(headers, "X-Msh-Version", outboundClientVersionLimit)
	case "zcode":
		metadata.ClientVersion = declaredOutboundHeader(headers, "X-ZCode-App-Version", outboundClientVersionLimit)
	case "codex":
		metadata.Originator = declaredOutboundHeader(headers, "Originator", outboundOriginatorLimit)
		metadata.ClientVersion = declaredOutboundHeader(headers, "Version", outboundClientVersionLimit)
	}
	if target.openAI {
		metadata.TierKnown = tier.known
		metadata.ServiceTier = tier.serviceTier
	}
	return metadata
}

func openAIProtocolPath(req *http.Request) bool {
	if req == nil || req.URL == nil {
		return false
	}
	path := strings.TrimSuffix(req.URL.Path, "/")
	return strings.HasSuffix(path, "/responses") || strings.HasSuffix(path, "/responses/compact") || strings.HasSuffix(path, "/chat/completions")
}

func outboundTierFromJSON(payload []byte) outboundTierCandidate {
	if len(payload) > outboundTierMaxBodyBytes || !json.Valid(payload) {
		return outboundTierCandidate{}
	}
	return outboundTierCandidate{known: true, serviceTier: optionalStringValue(extractOpenAIServiceTierFromBody(payload))}
}

func outboundTierForRequest(req *http.Request, candidate outboundDispatchCandidate) outboundTierCandidate {
	if !candidate.target.openAI || !openAIProtocolPath(req) {
		return outboundTierCandidate{}
	}
	if candidate.tier != nil {
		if compressedOutboundBodyMatches(req, *candidate.tier) {
			return *candidate.tier
		}
		return outboundTierCandidate{}
	}
	return outboundTierFromRequestBody(req)
}

func outboundTierFromRequestBody(req *http.Request) outboundTierCandidate {
	if !openAIProtocolPath(req) || req.GetBody == nil {
		return outboundTierCandidate{}
	}
	body, err := req.GetBody()
	if err != nil {
		return outboundTierCandidate{}
	}
	payload, readErr := io.ReadAll(io.LimitReader(body, outboundTierMaxBodyBytes+1))
	_ = body.Close()
	if readErr != nil || len(payload) > outboundTierMaxBodyBytes {
		return outboundTierCandidate{}
	}
	return outboundTierFromJSON(payload)
}

func compressedOutboundBodyMatches(req *http.Request, tier outboundTierCandidate) bool {
	switch tier.compression {
	case "codex":
		state, _ := req.Context().Value(codexRequestCompressionKey{}).(codexRequestCompression)
		if !state.encoded || state.target != req.URL.String() {
			return false
		}
	case "gzip":
		if !strings.EqualFold(req.Header.Get("Content-Encoding"), "gzip") {
			return false
		}
	default:
		return false
	}
	if req.GetBody == nil {
		return false
	}
	body, err := req.GetBody()
	if err != nil {
		return false
	}
	hash := sha256.New()
	length, copyErr := io.Copy(hash, body)
	_ = body.Close()
	if copyErr != nil || length != tier.encodedLen {
		return false
	}
	return string(hash.Sum(nil)) == string(tier.digest[:])
}

// CaptureOutboundTierBeforeCompression stores the final-JSON tier candidate
// before an outer transport replaces GetBody with compressed bytes. The
// candidate is only committed when the compressed body still matches at send.
func CaptureOutboundTierBeforeCompression(req *http.Request, encoded []byte) {
	if req == nil {
		return
	}
	ctx := req.Context()
	candidate, ok := ctx.Value(outboundDispatchCandidateKey{}).(outboundDispatchCandidate)
	if !ok || candidate.observation == nil || !candidate.target.openAI || !openAIProtocolPath(req) {
		return
	}
	tier := outboundTierFromRequestBody(req)
	tier.compression = "gzip"
	tier.digest = sha256.Sum256(encoded)
	tier.encodedLen = int64(len(encoded))
	candidate.tier = &tier
	*req = *req.WithContext(context.WithValue(ctx, outboundDispatchCandidateKey{}, candidate))
}

// ObserveOutboundDispatch commits the allowlisted declarations of the request
// actually handed to the final transport. It is read-only on the request and
// only commits when this attempt's candidate matches this observation scope.
func ObserveOutboundDispatch(req *http.Request) {
	if req == nil {
		return
	}
	ctx := req.Context()
	candidate, ok := ctx.Value(outboundDispatchCandidateKey{}).(outboundDispatchCandidate)
	if !ok || candidate.observation == nil || observationFromContext(ctx) != candidate.observation {
		return
	}
	tier := outboundTierForRequest(req, candidate)
	metadata := outboundMetadataForDispatch(req.Header, candidate.target, tier, OutboundNative, "")
	if version, ok := ctx.Value(outboundCLIExecutionKey{}).(string); ok {
		metadata.Transport, metadata.CLIVersion = OutboundCodexCLIBridge, version
	}
	candidate.observation.set(metadata)
}

type outboundDispatchRoundTripper struct {
	base http.RoundTripper
}

func (t *outboundDispatchRoundTripper) RoundTrip(req *http.Request) (*http.Response, error) {
	ObserveOutboundDispatch(req)
	return t.base.RoundTrip(req)
}

func (t *outboundDispatchRoundTripper) CloseIdleConnections() {
	if closer, ok := t.base.(interface{ CloseIdleConnections() }); ok {
		closer.CloseIdleConnections()
	}
}

// WrapOutboundDispatchRoundTripper places dispatch observation at the innermost
// transport boundary of a direct client, after any identity or header filtering.
func WrapOutboundDispatchRoundTripper(base http.RoundTripper) http.RoundTripper {
	if base == nil {
		base = http.DefaultTransport
	}
	if _, ok := base.(*outboundDispatchRoundTripper); ok {
		return base
	}
	return &outboundDispatchRoundTripper{base: base}
}
