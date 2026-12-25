package handler

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	pkghttputil "github.com/LuckyKuang/sub2api-plus/internal/pkg/httputil"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/ip"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/logger"
	middleware2 "github.com/LuckyKuang/sub2api-plus/internal/server/middleware"
	"github.com/LuckyKuang/sub2api-plus/internal/service"
	coderws "github.com/coder/websocket"
	"github.com/gin-gonic/gin"
	"go.uber.org/zap"
)

// GrokRealtime exposes xAI's native Voice Realtime WebSocket.
// Grok and Composite groups may use this endpoint; the API fixes the supplier.
func (h *OpenAIGatewayHandler) GrokRealtime(c *gin.Context) {
	if c == nil || c.Request == nil || !isOpenAIWSUpgradeRequest(c.Request) {
		h.errorResponse(c, http.StatusUpgradeRequired, "invalid_request_error", "WebSocket upgrade required (Upgrade: websocket)")
		return
	}
	apiKey, ok := middleware2.GetAPIKeyFromContext(c)
	if !ok || !bindGrokNativeProvider(c, apiKey) {
		h.errorResponse(c, http.StatusNotFound, "not_found_error", "Realtime API is not supported for this platform")
		return
	}
	if !h.ensureResponsesDependencies(c, nil) {
		return
	}
	subject, ok := middleware2.GetAuthSubjectFromContext(c)
	if !ok {
		h.errorResponse(c, http.StatusInternalServerError, "api_error", "User context not found")
		return
	}
	role, _ := middleware2.GetUserRoleFromContext(c)
	subscription, _ := middleware2.GetSubscriptionFromContext(c)
	reqLog := requestLogger(c, "handler.openai_gateway.grok_realtime")
	model := c.Query("model")
	if strings.TrimSpace(model) == "" {
		model = "grok-voice-latest"
	}
	if decision := h.checkSecurityAudit(c, reqLog, apiKey, subject, service.ContentModerationProtocolOpenAILive, model, []byte(`{}`)); decision != nil && !decision.AllowNextStage {
		h.openAISecurityAuditError(c, decision)
		return
	}

	userRelease, admitted := acquireGatewayUserRequest(c, h.concurrencyHelper, h.errorResponse)
	if !admitted {
		return
	}
	defer userRelease()
	if err := h.billingCacheService.CheckBillingEligibility(c.Request.Context(), apiKey.User, apiKey, apiKey.Group, subscription, service.QuotaPlatform(c.Request.Context(), apiKey)); err != nil {
		status, code, message, retryAfter := billingErrorDetails(err)
		if retryAfter > 0 {
			c.Header("Retry-After", strconv.Itoa(retryAfter))
		}
		h.errorResponse(c, status, code, message)
		return
	}

	// Keep the HTTP response uncommitted while selecting and probing an account.
	// Realtime is not an HTTP streaming response; using reqStream=true here would
	// let the wait queue flush an SSE ping before the WebSocket handshake succeeds.
	failed := map[int64]struct{}{}
	var selection *service.AccountSelectionResult
	var release func()
	var upstream *service.GrokRealtimeUpstream
	var candidateSeen bool
	for attempts := 0; attempts < 4; attempts++ {
		// Realtime's voice model is not a text-model capability. Passing a
		// concrete text model here would reject accounts mapped only to an
		// older/default text model before the upstream handshake can decide.
		// An empty requested model keeps account selection capability-based;
		// the actual voice model remains in the upstream WS query below.
		candidate, _, selectErr := h.gatewayService.SelectAccountWithSchedulerForCapability(
			c.Request.Context(), apiKey.GroupID, "", "", "", failed,
			service.OpenAIUpstreamTransportHTTPSSE,
			service.OpenAIEndpointCapabilityChatCompletions,
			false, false, false, service.PlatformGrok,
		)
		if selectErr != nil || candidate == nil || candidate.Account == nil {
			break
		}
		candidateSeen = true
		account := candidate.Account
		var streamStarted bool
		var slotStatus openAISlotAcquireResult
		release, slotStatus = h.acquireResponsesAccountSlot(c, apiKey.GroupID, "", candidate, false, &streamStarted, reqLog)
		if slotStatus != openAISlotAcquireOK {
			if slotStatus == openAISlotAcquireFailed {
				return
			}
			failed[account.ID] = struct{}{}
			continue
		}
		probeCtx, cancelProbe := context.WithTimeout(c.Request.Context(), service.DefaultGrokRealtimeDialTimeout)
		candidateUpstream, openErr := h.gatewayService.OpenGrokRealtimeForRequest(probeCtx, c, account, model)
		cancelProbe()
		if openErr != nil {
			var preparationErr *service.GrokRealtimePreparationError
			if errors.As(openErr, &preparationErr) {
				release()
				release = nil
				failed[account.ID] = struct{}{}
				continue
			}
			reqLog.Warn("grok_realtime.pre_accept_failed", zap.Int64("account_id", account.ID), zap.Error(openErr))
			h.gatewayService.HandleGrokRealtimeUpstreamError(c.Request.Context(), openErr)
			release()
			release = nil
			failed[account.ID] = struct{}{}
			continue
		}
		selection, upstream = candidate, candidateUpstream
		break
	}
	if selection == nil || selection.Account == nil || release == nil || upstream == nil {
		if !candidateSeen {
			h.errorResponse(c, http.StatusServiceUnavailable, "api_error", "No available Grok accounts")
		} else {
			h.errorResponse(c, http.StatusBadGateway, "upstream_error", "Grok realtime upstream unavailable")
		}
		return
	}
	defer release()
	defer func() { _ = upstream.Close() }()

	conn, err := coderws.Accept(c.Writer, c.Request, &coderws.AcceptOptions{CompressionMode: coderws.CompressionContextTakeover})
	if err != nil {
		return
	}
	defer func() { _ = conn.CloseNow() }()

	started := time.Now()
	turns := newGrokRealtimeTurnTracker(
		h.clientDisconnectRisk, subject.UserID, apiKey.ID, role,
		trustedClientRequestID(c), service.ExtractClientSessionID(c),
	)
	turnObserver := turns.observer(c.Request.Context())
	turnObserver.BeforeClient = h.grokRealtimeClientAudit(c, reqLog, apiKey, subject, model, conn)
	audioObserved, proxyErr := h.gatewayService.ProxyGrokRealtimeConnWithObserver(
		c.Request.Context(), c, conn, upstream, turnObserver,
	)
	turns.disconnectOutstanding(c.Request.Context())
	elapsed := time.Since(started)
	if proxyErr != nil {
		reqLog.Info("grok_realtime.proxy_failed", zap.Error(proxyErr))
		var admissionErr *service.GrokRealtimeAdmissionError
		if errors.As(proxyErr, &admissionErr) {
			_ = conn.Close(coderws.StatusPolicyViolation, "realtime request rejected")
		} else if !isExpectedGrokRealtimeClose(proxyErr) {
			_ = conn.Close(coderws.StatusInternalError, "upstream realtime websocket failed")
			return
		}
	}
	if result := grokRealtimeBillingResult(model, elapsed, audioObserved); result != nil {
		result.Outbound = upstream.Outbound.Clone()
		h.recordGrokVoiceUsage(c, apiKey, selection.Account, subscription, "realtime", nil, result)
	}
}

// Every client frame enters canonical extraction before the relay can write it
// upstream. Reusing the HTTP completion cache would skip all later turns.
func (h *OpenAIGatewayHandler) grokRealtimeClientAudit(c *gin.Context, reqLog *zap.Logger, apiKey *service.APIKey, subject middleware2.AuthSubject, model string, conn *coderws.Conn) func(context.Context, []byte) error {
	return func(ctx context.Context, payload []byte) error {
		decision := h.checkSecurityAuditStage(c, reqLog, apiKey, subject, service.ContentModerationProtocolOpenAILive, model, payload, "grok_realtime")
		if decision == nil || decision.AllowNextStage {
			return nil
		}
		if conn != nil {
			writeSecurityAuditWSError(ctx, conn, decision)
		}
		return service.NewOpenAIWSClientCloseError(securityAuditWSCloseStatus(decision), securityAuditWSCloseReason(decision), nil)
	}
}

type grokRealtimeTurnTracker struct {
	mu        sync.Mutex
	risk      *service.ClientDisconnectRiskService
	userID    int64
	apiKeyID  int64
	role      string
	requestID string
	sessionID string
	next      int64
	pending   []grokRealtimePendingTurn
}

type grokRealtimePendingTurn struct {
	responseID string
	lifecycle  *service.ClientDisconnectLifecycle
}

func newGrokRealtimeTurnTracker(risk *service.ClientDisconnectRiskService, userID, apiKeyID int64, role, requestID, sessionID string) *grokRealtimeTurnTracker {
	return &grokRealtimeTurnTracker{
		risk: risk, userID: userID, apiKeyID: apiKeyID, role: role,
		requestID: requestID, sessionID: sessionID,
	}
}

func (t *grokRealtimeTurnTracker) observer(ctx context.Context) *service.GrokRealtimeTurnObserver {
	return &service.GrokRealtimeTurnObserver{
		Accepted:  func(responseID string) { t.accept(ctx, responseID) },
		Completed: func(responseID string) { t.finalize(ctx, responseID, true) },
		Failed:    func(responseID string) { t.finalize(ctx, responseID, false) },
	}
}

func (t *grokRealtimeTurnTracker) accept(ctx context.Context, responseID string) {
	if t == nil || t.risk == nil || strings.TrimSpace(t.role) == "" {
		return
	}
	t.mu.Lock()
	responseID = strings.TrimSpace(responseID)
	if responseID != "" {
		for _, turn := range t.pending {
			if turn.responseID == responseID {
				t.mu.Unlock()
				return
			}
		}
	}
	t.next++
	lifecycle := t.risk.NewLifecycle(t.userID, t.apiKeyID, t.role,
		fmt.Sprintf("%s:grok-turn:%d", t.requestID, t.next), t.sessionID, "grok_realtime")
	if lifecycle != nil {
		lifecycle.Accepted(ctx)
		t.pending = append(t.pending, grokRealtimePendingTurn{responseID: responseID, lifecycle: lifecycle})
	}
	t.mu.Unlock()
}

func (t *grokRealtimeTurnTracker) finalize(ctx context.Context, responseID string, completed bool) {
	if t == nil {
		return
	}
	t.mu.Lock()
	if len(t.pending) == 0 {
		t.mu.Unlock()
		return
	}
	index := 0
	responseID = strings.TrimSpace(responseID)
	if responseID != "" {
		index = -1
		for i, turn := range t.pending {
			if turn.responseID == responseID {
				index = i
				break
			}
		}
		if index < 0 {
			t.mu.Unlock()
			return
		}
	}
	lifecycle := t.pending[index].lifecycle
	t.pending = append(t.pending[:index], t.pending[index+1:]...)
	t.mu.Unlock()
	if completed {
		lifecycle.Completed(ctx)
	} else {
		lifecycle.Neutral(ctx)
	}
}

func (t *grokRealtimeTurnTracker) disconnectOutstanding(ctx context.Context) {
	if t == nil {
		return
	}
	t.mu.Lock()
	pending := append([]grokRealtimePendingTurn(nil), t.pending...)
	t.pending = nil
	t.mu.Unlock()
	for _, turn := range pending {
		turn.lifecycle.Disconnected(ctx)
	}
}

func grokRealtimeBillingResult(model string, elapsed time.Duration, audioObserved bool) *service.OpenAIForwardResult {
	if !audioObserved || elapsed <= 0 {
		return nil
	}
	return &service.OpenAIForwardResult{
		RequestID:  service.StableGrokRealtimeBillingRequestID(""),
		Model:      model,
		Duration:   elapsed,
		AudioUsage: &service.AudioUsage{Mode: "realtime", DurationOrUnits: elapsed.Minutes()},
	}
}

func isExpectedGrokRealtimeClose(err error) bool {
	if err == nil {
		return true
	}
	switch coderws.CloseStatus(err) {
	case coderws.StatusNormalClosure, coderws.StatusGoingAway,
		coderws.StatusNoStatusRcvd, coderws.StatusAbnormalClosure:
		return true
	default:
		return false
	}
}

// GrokVoice handles xAI Voice HTTP endpoints. endpoint is "tts", "stt", or "custom-voices".
func (h *OpenAIGatewayHandler) GrokVoice(c *gin.Context, endpoint string) {
	beginGatewayOutboundObservation(c)
	apiKey, ok := middleware2.GetAPIKeyFromContext(c)
	if !ok || !bindGrokNativeProvider(c, apiKey) {
		h.errorResponse(c, http.StatusNotFound, "not_found_error", "Voice API is not supported for this platform")
		return
	}
	if !h.ensureResponsesDependencies(c, nil) {
		return
	}
	subject, ok := middleware2.GetAuthSubjectFromContext(c)
	if !ok {
		h.errorResponse(c, http.StatusInternalServerError, "api_error", "User context not found")
		return
	}
	disconnectLifecycle := startClientDisconnectRiskLifecycle(c, h.clientDisconnectRisk, subject.UserID, apiKey.ID, "grok_voice")
	defer disconnectLifecycle.Neutral(c.Request.Context())
	subscription, _ := middleware2.GetSubscriptionFromContext(c)
	body, err := readGrokVoiceGatewayBody(c)
	if err != nil {
		if errors.Is(err, errGrokVoiceBodyRequired) {
			h.errorResponse(c, http.StatusBadRequest, "invalid_request_error", err.Error())
			return
		}
		bodyLog := requestLogger(c, "handler.openai_gateway.grok_voice", zap.String("endpoint", endpoint))
		if handleRequestBodyReadError(c, bodyLog, err) {
			return
		}
		status, message := requestBodyReadFailure(bodyLog, c.Request, err)
		h.errorResponse(c, status, "invalid_request_error", message)
		return
	}
	reqLog := requestLogger(c, "handler.openai_gateway.grok_voice", zap.String("endpoint", endpoint))
	auditBody := []byte(`{}`)
	if endpoint == "tts" {
		// TTS bodies use {"input":"..."} (and variants). Normalize to chat messages so
		// content moderation extractors see the spoken text.
		auditBody = body
		if input := extractGrokTTSInputText(body); input != "" {
			if b, err := json.Marshal(map[string]any{
				"messages": []map[string]any{{"role": "user", "content": input}},
			}); err == nil {
				auditBody = b
			}
		}
	}
	// Audio bytes and voice metadata have no directly extractable user text;
	// they still enter the common gate before billing or provider access.
	billingModel := strings.SplitN(strings.Trim(endpoint, "/"), "/", 2)[0]
	if decision := h.checkSecurityAudit(c, reqLog, apiKey, subject, service.ContentModerationProtocolOpenAIChat, billingModel, auditBody); decision != nil && !decision.AllowNextStage {
		h.openAISecurityAuditError(c, decision)
		return
	}

	userRelease, admitted := acquireGatewayUserRequest(c, h.concurrencyHelper, h.errorResponse)
	if !admitted {
		return
	}
	defer userRelease()
	if err := h.billingCacheService.CheckBillingEligibility(c.Request.Context(), apiKey.User, apiKey, apiKey.Group, subscription, service.QuotaPlatform(c.Request.Context(), apiKey)); err != nil {
		status, code, message, retryAfter := billingErrorDetails(err)
		if retryAfter > 0 {
			c.Header("Retry-After", strconv.Itoa(retryAfter))
		}
		h.errorResponse(c, status, code, message)
		return
	}

	// 余额模式在途预留（与计费同口径估算；计费任务扣减余额缓存后才释放）。
	inflightDone, inflightErr := reserveInflightBalance(c, h.billingCacheService, h.gatewayService, apiKey, subscription, grokVoiceInflightEstimate(endpoint, body))
	if inflightErr != nil {
		status, code, message, retryAfter := billingErrorDetails(inflightErr)
		if retryAfter > 0 {
			c.Header("Retry-After", strconv.Itoa(retryAfter))
		}
		h.errorResponse(c, status, code, message)
		return
	}
	defer inflightDone()

	contentType := c.GetHeader("Content-Type")
	if strings.TrimSpace(contentType) == "" {
		contentType = "application/json"
	}

	failed := map[int64]struct{}{}
	var last *service.UpstreamFailoverError
	selectionModel := "grok-4.5"

	for attempts := 0; attempts < 4; attempts++ {
		selection, _, selectErr := h.gatewayService.SelectAccountWithSchedulerForCapability(
			c.Request.Context(),
			apiKey.GroupID,
			"",
			"",
			selectionModel,
			failed,
			service.OpenAIUpstreamTransportHTTPSSE,
			service.OpenAIEndpointCapabilityChatCompletions,
			false,
			false,
			false,
			service.PlatformGrok,
		)
		if selectErr != nil || selection == nil || selection.Account == nil {
			if last != nil {
				h.handleFailoverExhausted(c, last, false)
			} else {
				h.errorResponse(c, http.StatusServiceUnavailable, "api_error", "No available Grok accounts")
			}
			return
		}
		account := selection.Account
		var started bool
		release, status := h.acquireResponsesAccountSlot(c, apiKey.GroupID, "", selection, false, &started, reqLog)
		if status == openAISlotAcquireProfitVetoed {
			failed[account.ID] = struct{}{}
			continue
		}
		if status != openAISlotAcquireOK {
			// Failed already wrote error response (or transient reject).
			if status == openAISlotAcquireFailed && len(failed) == 0 {
				// Slot path wrote the response; stop.
				return
			}
			failed[account.ID] = struct{}{}
			continue
		}
		result, forwardErr := func() (*service.OpenAIForwardResult, error) {
			defer release()
			return h.gatewayService.ForwardGrokVoice(c.Request.Context(), c, account, endpoint, body, contentType)
		}()
		if forwardErr == nil {
			h.recordGrokVoiceUsage(c, apiKey, account, subscription, endpoint, body, result)
			return
		}
		var failoverErr *service.UpstreamFailoverError
		if errors.As(forwardErr, &failoverErr) && failoverErr.ShouldRetryNextAccount() {
			failed[account.ID] = struct{}{}
			last = failoverErr
			continue
		}
		// Non-failover errors: handleGrokMediaErrorResponse / transport already wrote response.
		return
	}
	if last != nil {
		h.handleFailoverExhausted(c, last, false)
	}
}

// recordGrokVoiceUsage bills TTS/STT/realtime via group audio prices when AudioUsage is set.
func (h *OpenAIGatewayHandler) recordGrokVoiceUsage(
	c *gin.Context,
	apiKey *service.APIKey,
	account *service.Account,
	subscription *service.UserSubscription,
	endpoint string,
	body []byte,
	result *service.OpenAIForwardResult,
) {
	if h == nil || c == nil || apiKey == nil || account == nil || result == nil {
		return
	}
	if result.AudioUsage == nil {
		return
	}
	// Ensure forced durable request ids even if callers forget (realtime/tts/stt money path).
	if mode := strings.TrimSpace(result.AudioUsage.Mode); mode == "realtime" {
		result.RequestID = service.StableGrokRealtimeBillingRequestID(result.RequestID)
	} else {
		result.RequestID = service.StableGrokAudioBillingRequestID(result.RequestID)
	}
	userAgent := c.GetHeader("User-Agent")
	clientIP := ip.GetClientIP(c)
	sessionID := service.ExtractClientSessionID(c)
	requestPayloadHash := service.HashUsageRequestPayload(body)
	if requestPayloadHash == "" {
		requestPayloadHash = service.HashUsageRequestPayload([]byte(endpoint))
	}
	inboundEndpoint := GetInboundEndpoint(c)
	upstreamEndpoint := GetUpstreamEndpoint(c, account.Platform)
	quotaPlatform := service.QuotaPlatform(c.Request.Context(), apiKey)
	model := strings.TrimSpace(result.Model)
	if model == "" {
		model = endpoint
	}
	usageFields := clientRequestedUsageFields(c, service.ChannelMappingResult{}, model, result.UpstreamModel)

	h.submitMandatoryUsageRecordTask(c.Request.Context(), func(ctx context.Context) {
		if err := h.gatewayService.RecordUsage(ctx, &service.OpenAIRecordUsageInput{
			PricingSnapshot:    service.BillingPricingSnapshotFromContext(ctx),
			Result:             result,
			APIKey:             apiKey,
			User:               apiKey.User,
			Account:            account,
			Subscription:       subscription,
			InboundEndpoint:    inboundEndpoint,
			UpstreamEndpoint:   upstreamEndpoint,
			UserAgent:          userAgent,
			IPAddress:          clientIP,
			RequestPayloadHash: requestPayloadHash,
			APIKeyService:      h.apiKeyService,
			QuotaPlatform:      quotaPlatform,
			SessionID:          sessionID,
			ChannelUsageFields: usageFields,
		}); err != nil {
			logger.L().With(
				zap.String("component", "handler.openai_gateway.grok_voice"),
				zap.Int64("user_id", apiKey.User.ID),
				zap.Int64("api_key_id", apiKey.ID),
				zap.Any("group_id", apiKey.GroupID),
				zap.String("endpoint", endpoint),
				zap.Int64("account_id", account.ID),
			).Error("grok_voice.record_usage_failed", zap.Error(err))
		}
	})
}

var errGrokVoiceBodyRequired = errors.New("request body is required")

// readGrokVoiceGatewayBody returns errGrokVoiceBodyRequired for a missing body;
// any other error comes from reading the body and goes through the shared
// read-failure classification.
func readGrokVoiceGatewayBody(c *gin.Context) ([]byte, error) {
	if c == nil || c.Request == nil {
		return nil, errGrokVoiceBodyRequired
	}
	if c.Request.Body == nil {
		if c.Request.Method == http.MethodGet || c.Request.Method == http.MethodDelete {
			return nil, nil
		}
		return nil, errGrokVoiceBodyRequired
	}
	return pkghttputil.ReadRequestBodyWithPrealloc(c.Request)
}

// extractGrokTTSInputText pulls the primary spoken text from a TTS JSON body.
func extractGrokTTSInputText(body []byte) string {
	if len(body) == 0 {
		return ""
	}
	var payload map[string]any
	if err := json.Unmarshal(body, &payload); err != nil {
		return ""
	}
	for _, key := range []string{"input", "text", "prompt"} {
		if v, ok := payload[key]; ok {
			if s, ok := v.(string); ok {
				return strings.TrimSpace(s)
			}
		}
	}
	return ""
}

// Native Voice/Search endpoints select their supplier by API contract, not by
// a model prefix. Preserve the Composite group for membership and customer
// billing while restricting every scheduler, quota and audit read to Grok.
func bindGrokNativeProvider(c *gin.Context, key *service.APIKey) bool {
	if c == nil || c.Request == nil || key == nil || key.Group == nil || (key.Group.Platform != service.PlatformGrok && key.Group.Platform != service.PlatformComposite) {
		return false
	}
	c.Request = c.Request.WithContext(service.WithResolvedTargetPlatform(c.Request.Context(), service.PlatformGrok))
	return true
}
