package service

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"sync/atomic"
	"time"

	coderws "github.com/coder/websocket"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

// DefaultGrokRealtimeDialTimeout bounds the pre-accept upstream handshake.
// The timeout only covers dialing; an established session is not interrupted.
const DefaultGrokRealtimeDialTimeout = 12 * time.Second

// supportedGrokVoiceHTTPEndpoints are xAI Voice HTTP paths we forward as-is.
var supportedGrokVoiceHTTPEndpoints = map[string]struct{}{
	"tts":           {},
	"stt":           {},
	"custom-voices": {},
}

// ForwardGrokVoice forwards the official xAI Voice HTTP APIs (/tts, /stt, and
// the custom-voices CRUD/audio subresources).
// The response is intentionally passed through because TTS returns audio bytes
// while STT returns JSON and xAI may add format-specific headers.
func (s *OpenAIGatewayService) ForwardGrokVoice(ctx context.Context, c *gin.Context, account *Account, endpoint string, body []byte, contentType string) (result *OpenAIForwardResult, err error) {
	ctx = WithOutboundObservation(ctx, c)
	ctx = WithAccountOutboundIdentity(ctx, account)
	defer func() { finalizeClientDisconnectForwardResult(ctx, c, result, err) }()
	if s == nil || account == nil {
		return nil, fmt.Errorf("grok voice service/account is required")
	}
	if account.Platform != PlatformGrok {
		return nil, fmt.Errorf("account platform %s is not supported for grok voice", account.Platform)
	}
	endpoint = strings.Trim(strings.TrimSpace(endpoint), "/")
	parts := strings.Split(endpoint, "/")
	baseEndpoint := parts[0]
	if _, ok := supportedGrokVoiceHTTPEndpoints[baseEndpoint]; !ok {
		return nil, fmt.Errorf("unsupported grok voice endpoint: %s", endpoint)
	}
	if len(parts) > 1 && baseEndpoint != "custom-voices" {
		return nil, fmt.Errorf("unsupported grok voice endpoint: %s", endpoint)
	}
	if baseEndpoint == "custom-voices" {
		if len(parts) > 3 || (len(parts) == 3 && parts[2] != "audio") {
			return nil, fmt.Errorf("unsupported grok voice endpoint: %s", endpoint)
		}
	}
	for _, part := range parts[1:] {
		if part == "" || part == "." || part == ".." || strings.ContainsAny(part, "?#\\") {
			return nil, fmt.Errorf("invalid grok voice endpoint path")
		}
	}
	ctx = WithOutboundIdentityScope(ctx, c)
	token, _, err := s.getRequestCredential(ctx, c, account)
	if err != nil {
		return nil, err
	}
	ctx = withRequestCredentialOwner(ctx, account, token)
	selectedAccount := account
	account, err = requestCredentialAccount(ctx, account)
	if err != nil {
		return nil, err
	}
	ctx, account, proxyURL, err := captureGrokRequestOwner(ctx, account)
	if err != nil {
		return nil, err
	}
	targetURL, err := buildGrokVoiceURL(account, s.cfg, endpoint)
	if err != nil {
		return nil, err
	}
	upstreamCtx, release := detachUpstreamContext(ctx)
	defer release()
	method := http.MethodPost
	if c != nil && c.Request != nil && strings.TrimSpace(c.Request.Method) != "" {
		method = c.Request.Method
	}
	req, err := http.NewRequestWithContext(upstreamCtx, method, targetURL, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", "application/json, audio/*")
	if strings.TrimSpace(contentType) == "" {
		contentType = "application/json"
	}
	req.Header.Set("Content-Type", contentType)
	// Match media path: CLI identity headers only on the CLI chat proxy.
	// Official api.x.ai voice rejects or mistreats OAuth when CLI headers are stamped.
	if account.IsGrokOAuth() && isGrokCLIProxyTarget(targetURL) {
		applyGrokCLIHeaders(req.Header)
	}
	account.ApplyHeaderOverrides(req.Context(), req.Header)

	started := time.Now()
	byteCtx, byteTiming := beginFirstByteTiming(req.Context(), started)
	req = req.WithContext(byteCtx)
	defer func() {
		if result != nil {
			result.FirstByteMs = byteTiming.Milliseconds()
		}
	}()
	resp, err := s.httpUpstream.Do(prepareAccountOutboundRequest(req, account), proxyURL, selectedAccount.ID, selectedAccount.Concurrency)
	SetOpsLatencyMs(c, OpsUpstreamLatencyMsKey, time.Since(started).Milliseconds())
	if err != nil {
		return nil, s.handleOpenAIUpstreamTransportError(ctx, c, account, err, false)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode >= 400 {
		return s.handleGrokMediaErrorResponse(ctx, resp, c, account, resp.Header.Get("x-request-id"), endpoint)
	}
	s.updateGrokUsageFromResponse(ctx, account, resp.Header, resp.StatusCode)
	MarkClientDisconnectUpstreamAccepted(ctx)
	data, err := ReadUpstreamResponseBody(resp.Body, s.cfg, c, openAITooLargeError)
	if err != nil {
		return nil, err
	}
	writeGrokMediaResponse(c, resp, data, s.responseHeaderFilter)
	audioUsage := estimateGrokVoiceAudioUsage(baseEndpoint, body, contentType, data, time.Since(started))
	upstreamID := firstNonEmpty(resp.Header.Get("x-request-id"), resp.Header.Get("xai-request-id"))
	return &OpenAIForwardResult{
		// Forced durable money-event id so usage_billing_dedup cannot collapse under a reused client id.
		RequestID:       StableGrokAudioBillingRequestID(upstreamID),
		UpstreamHeaders: resp.Header,
		Model:           baseEndpoint,
		UpstreamModel:   baseEndpoint,
		Duration:        time.Since(started),
		AudioUsage:      audioUsage,
	}, nil
}

// ProxyGrokRealtime relays JSON Realtime events to xAI's native Voice WS.
// Audio is carried as base64 inside JSON events, so preserving the JSON bytes
// is sufficient and avoids translating protocol event types.
func (s *OpenAIGatewayService) ProxyGrokRealtime(ctx context.Context, c *gin.Context, client *coderws.Conn, account *Account, token, model string) (bool, error) {
	if s == nil || client == nil || account == nil {
		return false, fmt.Errorf("realtime service, client, and account are required")
	}
	if account.Platform != PlatformGrok {
		return false, fmt.Errorf("account platform %s is not supported for grok realtime", account.Platform)
	}
	upstream, err := s.OpenGrokRealtime(ctx, account, token, model)
	if err != nil {
		return false, err
	}
	defer func() { _ = upstream.Close() }()
	return s.ProxyGrokRealtimeConn(ctx, c, client, upstream)
}

type GrokRealtimeUpstream struct {
	conn     openAIWSClientConn
	Outbound *OutboundMetadata
}

type GrokRealtimeTurnObserver struct {
	// BeforeClient performs per-frame admission after JSON validation and before
	// any upstream write or audio usage observation. Unknown valid events remain
	// the audit layer's forward-compatible pass-through responsibility.
	BeforeClient func(context.Context, []byte) error
	Accepted     func(responseID string)
	Completed    func(responseID string)
	Failed       func(responseID string)
}

type GrokRealtimeAdmissionError struct{ Err error }

func (e *GrokRealtimeAdmissionError) Error() string { return "grok realtime admission rejected" }
func (e *GrokRealtimeAdmissionError) Unwrap() error { return e.Err }

// GrokRealtimeDialError preserves an HTTP status returned before WebSocket
// upgrade so handlers can apply the normal Grok account policy.
type GrokRealtimeDialError struct {
	StatusCode int
	Err        error
	owner      *Account
}

func (e *GrokRealtimeDialError) Error() string { return e.Err.Error() }
func (e *GrokRealtimeDialError) Unwrap() error { return e.Err }

// GrokRealtimePreparationError identifies local admission or credential failures.
// These failures must not be handled as an upstream account rejection.
type GrokRealtimePreparationError struct{ Err error }

func (e *GrokRealtimePreparationError) Error() string { return e.Err.Error() }
func (e *GrokRealtimePreparationError) Unwrap() error { return e.Err }

func (u *GrokRealtimeUpstream) Close() error {
	if u == nil || u.conn == nil {
		return nil
	}
	return u.conn.Close()
}

// OpenGrokRealtimeForRequest captures the credential owner and its route before
// token lookup so a concurrent account edit cannot retarget this handshake.
func (s *OpenAIGatewayService) OpenGrokRealtimeForRequest(ctx context.Context, c *gin.Context, account *Account, model string) (*GrokRealtimeUpstream, error) {
	if s == nil || account == nil || account.Platform != PlatformGrok {
		return nil, &GrokRealtimePreparationError{Err: fmt.Errorf("grok realtime account is required")}
	}
	ctx, owner, _, err := captureGrokRequestOwner(ctx, account)
	if err != nil {
		return nil, &GrokRealtimePreparationError{Err: err}
	}
	ctx = WithAccountOutboundIdentity(ctx, owner)
	token, _, err := s.getRequestCredential(ctx, c, owner)
	if err != nil {
		return nil, &GrokRealtimePreparationError{Err: err}
	}
	return s.OpenGrokRealtime(ctx, owner, token, model)
}

func (s *OpenAIGatewayService) OpenGrokRealtime(ctx context.Context, account *Account, token, model string) (*GrokRealtimeUpstream, error) {
	ctx = WithAccountOutboundIdentity(ctx, account)
	if s == nil || account == nil || account.Platform != PlatformGrok {
		return nil, fmt.Errorf("grok realtime account is required")
	}
	ctx = withRequestCredentialOwner(ctx, account, token)
	account, err := requestCredentialAccount(ctx, account)
	if err != nil {
		return nil, err
	}
	if _, err := requestCredentialOwnerProxyURL(ctx, account); err != nil {
		return nil, err
	}
	ctx, account, proxyURL, err := captureGrokRequestOwner(ctx, account)
	if err != nil {
		return nil, err
	}
	base, err := buildGrokVoiceURL(account, s.cfg, "realtime")
	if err != nil {
		return nil, err
	}
	u, err := url.Parse(base)
	if err != nil {
		return nil, err
	}
	u.Scheme = "wss"
	q := u.Query()
	q.Set("model", firstNonEmpty(model, "grok-voice-latest"))
	u.RawQuery = q.Encode()
	headers := http.Header{"Authorization": []string{"Bearer " + token}}
	if account.IsGrokOAuth() && isGrokCLIProxyTarget(u.String()) {
		applyGrokCLIHeaders(headers)
	}
	account.ApplyHeaderOverrides(ctx, headers)
	ApplyAccountOutboundIdentity(ctx, account, &http.Request{URL: u, Header: headers})
	target := outboundDispatchTargetFor(ctx, account)
	capture := &outboundWSHandshakeCapture{}
	ctx = withOutboundDispatchTarget(ctx, account)
	ctx = context.WithValue(ctx, outboundWSHandshakeCaptureKey{}, capture)
	conn, status, _, err := s.getOpenAIWSPassthroughDialer().Dial(ctx, u.String(), headers, proxyURL)
	if err != nil {
		// Failed handshake candidates are discarded.
		return nil, &GrokRealtimeDialError{StatusCode: status, Err: err, owner: account}
	}
	handshakeHeaders := capture.snapshot()
	if handshakeHeaders == nil {
		handshakeHeaders = cloneHeader(headers)
	}
	outbound := outboundMetadataForDispatch(handshakeHeaders, target, outboundTierCandidate{}, OutboundNative, "")
	return &GrokRealtimeUpstream{conn: conn, Outbound: outbound}, nil
}

// HandleGrokRealtimeUpstreamError applies the shared Grok account policy to a
// failed pre-accept WebSocket handshake.
func (s *OpenAIGatewayService) HandleGrokRealtimeUpstreamError(ctx context.Context, failure error) {
	var dialError *GrokRealtimeDialError
	if !errors.As(failure, &dialError) || dialError.owner == nil {
		return
	}
	statusCode := dialError.StatusCode
	if statusCode <= 0 {
		statusCode = http.StatusBadGateway
	}
	s.handleGrokAccountUpstreamError(ctx, dialError.owner, statusCode, nil, []byte(failure.Error()))
}

func (s *OpenAIGatewayService) ProxyGrokRealtimeConn(ctx context.Context, c *gin.Context, client *coderws.Conn, upstream *GrokRealtimeUpstream) (bool, error) {
	return s.ProxyGrokRealtimeConnWithObserver(ctx, c, client, upstream, nil)
}

func (s *OpenAIGatewayService) ProxyGrokRealtimeConnWithObserver(ctx context.Context, c *gin.Context, client *coderws.Conn, upstream *GrokRealtimeUpstream, observer *GrokRealtimeTurnObserver) (bool, error) {
	if s == nil || client == nil || upstream == nil || upstream.conn == nil {
		return false, fmt.Errorf("realtime connection is required")
	}
	conn := upstream.conn

	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	errCh := make(chan error, 2)
	var audioObserved atomic.Bool

	// Upstream → client
	go func() {
		for {
			msg, readErr := conn.ReadMessage(ctx)
			if readErr != nil {
				errCh <- readErr
				return
			}
			if grokRealtimeEventHasAudio(msg) {
				audioObserved.Store(true)
			}
			observeGrokRealtimeUpstreamTurn(msg, observer)
			if writeErr := client.Write(ctx, coderws.MessageText, msg); writeErr != nil {
				errCh <- writeErr
				return
			}
		}
	}()

	// Client → upstream (JSON events only)
	go func() {
		for {
			kind, msg, readErr := client.Read(ctx)
			if readErr != nil {
				errCh <- readErr
				return
			}
			if kind != coderws.MessageText && kind != coderws.MessageBinary {
				continue
			}
			var raw json.RawMessage
			if unmarshalErr := json.Unmarshal(msg, &raw); unmarshalErr != nil {
				errCh <- fmt.Errorf("invalid realtime event: %w", unmarshalErr)
				return
			}
			if observer != nil && observer.BeforeClient != nil {
				if admissionErr := observer.BeforeClient(ctx, msg); admissionErr != nil {
					errCh <- &GrokRealtimeAdmissionError{Err: admissionErr}
					return
				}
			}
			if writeErr := conn.WriteJSON(ctx, raw); writeErr != nil {
				errCh <- writeErr
				return
			}
			if grokRealtimeEventHasAudio(msg) {
				audioObserved.Store(true)
			}
		}
	}()

	return awaitGrokRealtimeAudioObserved(errCh, &audioObserved)
}

func observeGrokRealtimeUpstreamTurn(msg []byte, observer *GrokRealtimeTurnObserver) {
	if observer == nil || !gjson.ValidBytes(msg) {
		return
	}
	eventType := strings.ToLower(strings.TrimSpace(gjson.GetBytes(msg, "type").String()))
	responseID := strings.TrimSpace(gjson.GetBytes(msg, "response.id").String())
	if responseID == "" {
		responseID = strings.TrimSpace(gjson.GetBytes(msg, "response_id").String())
	}
	switch eventType {
	case "response.created":
		if observer.Accepted != nil {
			observer.Accepted(responseID)
		}
	case "response.completed":
		if observer.Completed != nil {
			observer.Completed(responseID)
		}
	case "response.done":
		status := strings.ToLower(strings.TrimSpace(gjson.GetBytes(msg, "response.status").String()))
		if status == "" || status == "completed" {
			if observer.Completed != nil {
				observer.Completed(responseID)
			}
		} else if observer.Failed != nil {
			observer.Failed(responseID)
		}
	case "response.failed", "response.cancelled", "response.canceled":
		if observer.Failed != nil {
			observer.Failed(responseID)
		}
	}
}

// ProbeGrokRealtime performs the upstream WebSocket handshake without sending
// any client-visible events. Handlers use it before accepting the downstream
// upgrade so authentication and endpoint failures remain ordinary HTTP errors.
func (s *OpenAIGatewayService) ProbeGrokRealtime(ctx context.Context, account *Account, token, model string) error {
	ctx = WithAccountOutboundIdentity(ctx, account)
	if s == nil || account == nil {
		return fmt.Errorf("realtime service and account are required")
	}
	if account.Platform != PlatformGrok {
		return fmt.Errorf("account platform %s is not supported for grok realtime", account.Platform)
	}
	ctx = withRequestCredentialOwner(ctx, account, token)
	account, err := requestCredentialAccount(ctx, account)
	if err != nil {
		return err
	}
	if _, err := requestCredentialOwnerProxyURL(ctx, account); err != nil {
		return err
	}
	ctx, account, proxyURL, err := captureGrokRequestOwner(ctx, account)
	if err != nil {
		return err
	}
	base, err := buildGrokVoiceURL(account, s.cfg, "realtime")
	if err != nil {
		return err
	}
	u, err := url.Parse(base)
	if err != nil {
		return err
	}
	u.Scheme = "wss"
	q := u.Query()
	q.Set("model", firstNonEmpty(model, "grok-voice-latest"))
	u.RawQuery = q.Encode()
	headers := http.Header{"Authorization": []string{"Bearer " + token}}
	if account.IsGrokOAuth() && isGrokCLIProxyTarget(u.String()) {
		applyGrokCLIHeaders(headers)
	}
	account.ApplyHeaderOverrides(ctx, headers)
	ApplyAccountOutboundIdentity(ctx, account, &http.Request{URL: u, Header: headers})
	dialer := s.getOpenAIWSPassthroughDialer()
	conn, _, _, err := dialer.Dial(ctx, u.String(), headers, proxyURL)
	if err != nil {
		return err
	}
	return conn.Close()
}

func awaitGrokRealtimeAudioObserved(errCh <-chan error, audioObserved *atomic.Bool) (bool, error) {
	err := <-errCh
	if audioObserved == nil {
		return false, err
	}
	return audioObserved.Load(), err
}

func grokRealtimeEventHasAudio(msg []byte) bool {
	if !gjson.ValidBytes(msg) {
		return false
	}
	eventType := strings.ToLower(strings.TrimSpace(gjson.GetBytes(msg, "type").String()))
	if !strings.Contains(eventType, "audio") || strings.Contains(eventType, "transcript") {
		return false
	}
	for _, path := range []string{"audio", "delta", "data"} {
		value := gjson.GetBytes(msg, path)
		if value.Type == gjson.String && strings.TrimSpace(value.String()) != "" {
			return true
		}
	}
	return false
}

// estimateGrokVoiceAudioUsage derives billing units from the request/response.
// TTS: million characters of input text; STT: hours approximated from request body size
// when duration is unknown; custom-voices: no units (nil).
func estimateGrokVoiceAudioUsage(endpoint string, reqBody []byte, contentType string, respBody []byte, elapsed time.Duration) *AudioUsage {
	switch strings.TrimSpace(endpoint) {
	case "tts":
		// Prefer JSON "input" / "text" fields; fallback to raw body length.
		chars := 0
		if gjson.ValidBytes(reqBody) {
			for _, key := range []string{"input", "text", "prompt"} {
				if s := strings.TrimSpace(gjson.GetBytes(reqBody, key).String()); s != "" {
					chars = len([]rune(s))
					break
				}
			}
		}
		if chars <= 0 {
			chars = len(reqBody)
		}
		if chars <= 0 {
			return nil
		}
		return &AudioUsage{Mode: "tts", DurationOrUnits: float64(chars) / 1_000_000.0}
	case "stt":
		// Prefer response duration when present; do not trust client duration_seconds alone
		// (under-report would underbill). Floor against body-size heuristic and elapsed.
		secs := 0.0
		if gjson.ValidBytes(respBody) {
			for _, path := range []string{"duration", "duration_seconds", "audio_duration", "usage.seconds"} {
				if v := gjson.GetBytes(respBody, path); v.Exists() && v.Type == gjson.Number && v.Float() > 0 {
					secs = v.Float()
					break
				}
			}
		}
		// Multipart / body size heuristic: ~16KB/s for compressed speech (lower bound).
		sizeFloor := 0.0
		if len(reqBody) > 0 {
			sizeFloor = float64(len(reqBody)) / 16000.0
		}
		clientSecs := 0.0
		if gjson.ValidBytes(reqBody) {
			if v := gjson.GetBytes(reqBody, "duration_seconds"); v.Exists() && v.Type == gjson.Number {
				clientSecs = v.Float()
			}
		}
		if secs <= 0 {
			secs = elapsed.Seconds()
		}
		if secs <= 0 {
			secs = clientSecs
		}
		if secs <= 0 {
			secs = sizeFloor
		}
		// Cap untrusted client under-report: if client duration is much smaller than
		// size/elapsed floors, bill the larger of floors (anti underbill).
		if clientSecs > 0 && secs == clientSecs {
			floor := sizeFloor
			if elapsed.Seconds() > floor {
				floor = elapsed.Seconds()
			}
			if floor > 0 && clientSecs < floor*0.5 {
				secs = floor
			}
		}
		if secs <= 0 {
			return nil
		}
		return &AudioUsage{Mode: "stt", DurationOrUnits: secs / 3600.0}
	case "realtime":
		mins := elapsed.Minutes()
		if mins <= 0 {
			return nil
		}
		return &AudioUsage{Mode: "realtime", DurationOrUnits: mins}
	default:
		return nil
	}
}
