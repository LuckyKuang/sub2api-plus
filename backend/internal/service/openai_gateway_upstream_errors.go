package service

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/logger"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/openai"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
	"go.uber.org/zap"
)

func logOpenAIInstructionsRequiredDebug(
	ctx context.Context,
	c *gin.Context,
	account *Account,
	upstreamStatusCode int,
	upstreamMsg string,
	requestBody []byte,
	upstreamBody []byte,
) {
	msg := strings.TrimSpace(upstreamMsg)
	if !isOpenAIInstructionsRequiredError(upstreamStatusCode, msg, upstreamBody) {
		return
	}
	if ctx == nil {
		ctx = context.Background()
	}

	accountID := int64(0)
	accountName := ""
	if account != nil {
		accountID = account.ID
		accountName = strings.TrimSpace(account.Name)
	}

	userAgent := ""
	originator := ""
	if c != nil {
		userAgent = strings.TrimSpace(c.GetHeader("User-Agent"))
		originator = strings.TrimSpace(c.GetHeader("originator"))
	}

	fields := []zap.Field{
		zap.String("component", "service.openai_gateway"),
		zap.Int64("account_id", accountID),
		zap.String("account_name", accountName),
		zap.Int("upstream_status_code", upstreamStatusCode),
		zap.String("upstream_error_message", msg),
		zap.String("request_user_agent", userAgent),
		zap.Bool("codex_official_client_match", openai.IsCodexOfficialClientByHeaders(userAgent, originator)),
	}
	fields = appendCodexCLIOnlyRejectedRequestFields(fields, c, requestBody)

	logger.FromContext(ctx).With(fields...).Warn("OpenAI 上游返回 Instructions are required，已记录请求详情用于排查")
}

func isOpenAIInstructionsRequiredError(upstreamStatusCode int, upstreamMsg string, upstreamBody []byte) bool {
	if upstreamStatusCode != http.StatusBadRequest {
		return false
	}

	hasInstructionRequired := func(text string) bool {
		lower := strings.ToLower(strings.TrimSpace(text))
		if lower == "" {
			return false
		}
		if strings.Contains(lower, "instructions are required") {
			return true
		}
		if strings.Contains(lower, "required parameter: 'instructions'") {
			return true
		}
		if strings.Contains(lower, "required parameter: instructions") {
			return true
		}
		if strings.Contains(lower, "missing required parameter") && strings.Contains(lower, "instructions") {
			return true
		}
		return strings.Contains(lower, "instruction") && strings.Contains(lower, "required")
	}

	if hasInstructionRequired(upstreamMsg) {
		return true
	}
	if len(upstreamBody) == 0 {
		return false
	}

	errMsg := gjson.GetBytes(upstreamBody, "error.message").String()
	errMsgLower := strings.ToLower(strings.TrimSpace(errMsg))
	errCode := strings.ToLower(strings.TrimSpace(gjson.GetBytes(upstreamBody, "error.code").String()))
	errParam := strings.ToLower(strings.TrimSpace(gjson.GetBytes(upstreamBody, "error.param").String()))
	errType := strings.ToLower(strings.TrimSpace(gjson.GetBytes(upstreamBody, "error.type").String()))

	if errParam == "instructions" {
		return true
	}
	if hasInstructionRequired(errMsg) {
		return true
	}
	if strings.Contains(errCode, "missing_required_parameter") && strings.Contains(errMsgLower, "instructions") {
		return true
	}
	if strings.Contains(errType, "invalid_request") && strings.Contains(errMsgLower, "instructions") && strings.Contains(errMsgLower, "required") {
		return true
	}

	return false
}

func isOpenAITransientProcessingError(upstreamStatusCode int, upstreamMsg string, upstreamBody []byte) bool {
	if openAIInputTerminalCode(upstreamStatusCode, upstreamBody) != "" {
		return false
	}
	if upstreamStatusCode < http.StatusBadRequest {
		return false
	}
	if IsOpenAIPolicyCapacityUnavailable(upstreamBody) {
		return upstreamStatusCode == http.StatusServiceUnavailable
	}

	hasOpenAIServerOverloadedCode := func(payload []byte) bool {
		code := strings.ToLower(strings.TrimSpace(gjson.GetBytes(payload, "error.code").String()))
		if code == "" {
			code = strings.ToLower(strings.TrimSpace(gjson.GetBytes(payload, "response.error.code").String()))
		}
		return code == "server_is_overloaded" || code == "slow_down"
	}

	if len(upstreamBody) > 0 && hasOpenAIServerOverloadedCode(upstreamBody) {
		return true
	}
	if isOpenAICapacityShedMessage(upstreamMsg) ||
		isOpenAICapacityShedMessage(gjson.GetBytes(upstreamBody, "error.message").String()) ||
		isOpenAICapacityShedMessage(gjson.GetBytes(upstreamBody, "response.error.message").String()) ||
		(!gjson.ValidBytes(upstreamBody) && isOpenAICapacityShedMessage(string(upstreamBody))) {
		return true
	}
	if upstreamStatusCode != http.StatusBadRequest && upstreamStatusCode != http.StatusServiceUnavailable {
		return false
	}

	match := func(text string) bool {
		lower := strings.ToLower(strings.TrimSpace(text))
		if lower == "" {
			return false
		}
		if strings.Contains(lower, "an error occurred while processing your request") {
			return true
		}
		if strings.Contains(lower, "selected model is at capacity") {
			return true
		}
		return strings.Contains(lower, "you can retry your request") &&
			strings.Contains(lower, "help.openai.com") &&
			strings.Contains(lower, "request id")
	}

	if match(upstreamMsg) {
		return true
	}
	if len(upstreamBody) == 0 {
		return false
	}
	if match(gjson.GetBytes(upstreamBody, "error.message").String()) {
		return true
	}
	if match(gjson.GetBytes(upstreamBody, "response.error.message").String()) ||
		match(gjson.GetBytes(upstreamBody, "message").String()) {
		return true
	}
	return !gjson.ValidBytes(upstreamBody) && match(string(upstreamBody))
}

const openAIRequestScopedRetryMaxDelay = 8 * time.Second

func openAIRequestScopedRetryDelay(responseHeaders http.Header, responseBody []byte) time.Duration {
	if IsOpenAIPolicyCapacityUnavailable(responseBody) {
		responseHeaders = openAIPolicyCapacityRetryHeaders(responseHeaders, responseBody)
	}
	type retryAfterValue struct {
		raw          string
		milliseconds bool
	}
	for _, value := range []retryAfterValue{
		{raw: responseHeaders.Get("Retry-After")},
		{raw: responseHeaders.Get("Retry-After-Ms"), milliseconds: true},
		{raw: gjson.GetBytes(responseBody, "error.headers.retry-after").String()},
		{raw: gjson.GetBytes(responseBody, "response.error.headers.retry-after").String()},
		{raw: gjson.GetBytes(responseBody, "error.headers.retry-after-ms").String(), milliseconds: true},
		{raw: gjson.GetBytes(responseBody, "response.error.headers.retry-after-ms").String(), milliseconds: true},
	} {
		raw := strings.TrimSpace(value.raw)
		if raw == "" {
			continue
		}
		var delay time.Duration
		var ok bool
		if value.milliseconds {
			delay, ok = parseOpenAIRequestScopedRetryDelayMilliseconds(raw)
		} else {
			delay, ok = parseOpenAIRequestScopedRetryDelay(raw)
		}
		if !ok || delay <= 0 {
			continue
		}
		if delay > openAIRequestScopedRetryMaxDelay {
			return openAIRequestScopedRetryMaxDelay
		}
		return delay
	}
	return 0
}

// Preserve the provider's case-insensitive retry headers across an SSE-to-HTTP
// or HTTP-to-WebSocket boundary. Only retry advice is eligible for promotion.
func openAIPolicyCapacityRetryHeaders(headers http.Header, body []byte) http.Header {
	result := headers.Clone()
	if result == nil {
		result = make(http.Header)
	}
	errorObject := gjson.GetBytes(body, "response.error")
	if !errorObject.IsObject() {
		errorObject = gjson.GetBytes(body, "error")
	}
	errorObject.Get("headers").ForEach(func(name, value gjson.Result) bool {
		if !strings.EqualFold(name.String(), "Retry-After") && !strings.EqualFold(name.String(), "Retry-After-Ms") {
			return true
		}
		if value.IsObject() || value.IsArray() || value.Type == gjson.Null {
			return true
		}
		raw := value.String()
		if result.Get(name.String()) == "" && len(raw) <= 128 && !strings.ContainsAny(raw, "\r\n") {
			result.Set(name.String(), raw)
		}
		return true
	})
	return result
}

func parseOpenAIRequestScopedRetryDelay(raw string) (time.Duration, bool) {
	if seconds, err := strconv.ParseFloat(raw, 64); err == nil && seconds > 0 {
		return time.Duration(seconds * float64(time.Second)), true
	}
	if resetAt, err := http.ParseTime(raw); err == nil {
		delay := time.Until(resetAt)
		if delay > 0 {
			return delay, true
		}
	}
	return 0, false
}

func isOpenAIContextWindowError(upstreamMsg string, upstreamBody []byte) bool {
	match := func(text string) bool {
		lower := strings.ToLower(strings.TrimSpace(text))
		if lower == "" {
			return false
		}
		if strings.Contains(lower, "context_too_large") || strings.Contains(lower, "context_length_exceeded") {
			return true
		}
		if strings.Contains(lower, "maximum context length") || strings.Contains(lower, "max context length") {
			return true
		}
		hasExceeded := strings.Contains(lower, "exceed") || strings.Contains(lower, "too large") || strings.Contains(lower, "too long")
		if strings.Contains(lower, "context window") && hasExceeded {
			return true
		}
		if strings.Contains(lower, "context length") && hasExceeded {
			return true
		}
		return strings.Contains(lower, "token limit") &&
			strings.Contains(lower, "context") &&
			hasExceeded
	}

	if match(upstreamMsg) {
		return true
	}
	if len(upstreamBody) == 0 {
		return false
	}
	for _, path := range []string{
		"error.message",
		"response.error.message",
		"message",
		"error.code",
		"response.error.code",
		"code",
	} {
		if match(gjson.GetBytes(upstreamBody, path).String()) {
			return true
		}
	}
	return !gjson.ValidBytes(upstreamBody) && match(string(upstreamBody))
}

// Only an explicit provider code can opt in. Status fallbacks also cover
// unknown errors and must never turn a local or policy denial into a retry.
func (s *OpenAIGatewayService) codexAutoSwitch(account *Account, status int, body []byte) bool {
	if s == nil || s.settingService == nil || account == nil || account.Platform != PlatformOpenAI {
		return false
	}
	switches := s.settingService.codexPublicErrorSettings(context.Background()).autoSwitch
	if len(switches) == 0 {
		return false
	}
	key, ok := codexPublicErrorKeyFromCode(openAIErrorMessageCode(body))
	if !ok || !switches[key] {
		return false
	}
	if status == 0 {
		status = openAIErrorEventStatus(body)
	}
	if status == http.StatusUnauthorized && !account.ShouldHandleErrorCode(status) {
		return false
	}
	if (codexPublicErrorCodeConflicts(key, status) && codexPublicErrorFallbackKey(status) != key) ||
		gjson.GetBytes(body, "response.output.#").Int() > 0 || gjson.GetBytes(body, "response.usage.output_tokens").Int() > 0 ||
		openAIInputTerminalCode(status, body) != "" || isOpenAIContextWindowError("", body) ||
		IsOpenAIPolicyCapacityUnavailable(body) || isOpenAIProxyRetryBufferLimitError(status, "", body) {
		return false
	}
	if hit, _, _ := detectOpenAICyberPolicy(body); hit {
		return false
	}
	return true
}

func (s *OpenAIGatewayService) shouldFailoverUpstreamError(statusCode int) bool {
	switch statusCode {
	case 401, 402, 403, 405, http.StatusRequestTimeout, 429, 529:
		return true
	default:
		return statusCode >= 500
	}
}

func (s *OpenAIGatewayService) shouldFailoverOpenAIUpstreamResponse(account *Account, statusCode int, upstreamMsg string, upstreamBody []byte) bool {
	if openAIInputTerminalCode(statusCode, upstreamBody) != "" {
		return false
	}
	// cyber_policy is request-scoped even when an intermediary wraps the
	// provider response in a retryable 5xx status. Never punish or rotate the
	// selected credential for it.
	if hit, _, _ := detectOpenAICyberPolicy(upstreamBody); hit {
		return false
	}
	if isClaudeSafeguardForAccount(account, statusCode, upstreamBody) {
		return false
	}
	if isOpenAIUpstreamSafetyRefusal(statusCode, upstreamBody) {
		return false
	}
	if isOpenAIContextWindowError(upstreamMsg, upstreamBody) {
		return false
	}
	if s.codexAutoSwitch(account, statusCode, upstreamBody) || isOpenAIHTTPUpstreamAccessStateError(statusCode, upstreamMsg, upstreamBody) {
		return true
	}
	if isOpenAIRequestBodyTooLargeError(statusCode, upstreamMsg, upstreamBody) {
		return true
	}
	// A missing model is account/provider availability, not a malformed client
	// request. Keep this unconditional exception inside the OpenAI-compatible
	// gateway and require an eligible account so Anthropic/Gemini paths retain
	// their existing opt-in 400 behavior.
	// A bare forwarding service has no account-selection owner to consume a
	// failover sentinel. In that mode (used by direct/single-account callers),
	// preserve the deterministic upstream 400 instead of returning an unwritten
	// retry signal. Managed gateway instances always have an account repository;
	// their handler can exclude this account and actually select another one.
	if s != nil && s.accountRepo != nil && account != nil && account.IsOpenAICompatible() &&
		(isOpenAIModelNotFoundError(statusCode, upstreamBody) || statusCode == http.StatusBadRequest && isOpenAICompatibleModelNotFound400(upstreamBody)) {
		return true
	}
	if isOpenAIModelNotFoundError(statusCode, upstreamBody) {
		return false
	}
	if s.shouldFailoverUpstreamError(statusCode) {
		return true
	}
	return isOpenAITransientProcessingError(statusCode, upstreamMsg, upstreamBody)
}

func isOpenAICompatibleModelNotFound400(respBody []byte) bool {
	return isOpenAICompatibleModelNotFoundBody(respBody)
}

func isOpenAICompatibleModelNotFoundBody(respBody []byte) bool {
	code := strings.TrimSpace(extractUpstreamErrorCode(respBody))
	if code != "" {
		return strings.EqualFold(code, "model_not_found")
	}

	msg := strings.ToLower(strings.TrimSpace(extractUpstreamErrorMessage(respBody)))
	if msg == "" && !gjson.ValidBytes(respBody) {
		msg = strings.ToLower(strings.TrimSpace(string(respBody)))
	}
	return strings.Contains(msg, "unknown provider for model") ||
		strings.Contains(msg, "unknown model") ||
		strings.Contains(msg, "model not found") ||
		strings.Contains(msg, "model is not supported")
}

// IsOpenAICompatibleModelNotFound400 reports whether an OpenAI-compatible 400
// is an account-specific missing-model response eligible for failover.
func IsOpenAICompatibleModelNotFound400(respBody []byte) bool {
	return isOpenAICompatibleModelNotFound400(respBody)
}

// OpenAIRequestBodyTooLargeClientMessage is the fixed downstream message used
// after all account-specific request body limit failovers are exhausted.
const OpenAIRequestBodyTooLargeClientMessage = "Request payload is too large"

const openAIRequestBodyTooLargeReason = GatewayFailureReason("openai_request_body_too_large")

// OpenAIProxyRetryBufferLimitClientMessage is returned when the local proxy
// cannot safely retain the request body required for another upstream attempt.
// The request must be reduced or retried by the client; replaying it through a
// different account would reproduce the same unsafe buffering condition.
const OpenAIProxyRetryBufferLimitClientMessage = "Request payload is too large to retry safely"

const openAIProxyRetryBufferLimitReason = GatewayFailureReason("openai_proxy_retry_buffer_limit")

type openAIUpstreamConnectivityFailure struct {
	Reason           GatewayFailureReason
	TransportFailure string
	TimeoutPhase     string
}

func classifyOpenAIUpstreamConnectivityFailure(statusCode int, upstreamMsg string, upstreamBody []byte) *openAIUpstreamConnectivityFailure {
	text := strings.ToLower(strings.TrimSpace(upstreamMsg + "\n" + string(upstreamBody)))
	if statusCode == http.StatusGatewayTimeout {
		phase := "gateway_timeout"
		if strings.Contains(text, "upstream request timeout") || strings.Contains(text, "response header timeout") {
			phase = "edge_gateway_timeout"
		}
		return &openAIUpstreamConnectivityFailure{
			Reason:       GatewayFailureReason("openai_gateway_timeout"),
			TimeoutPhase: phase,
		}
	}
	if strings.Contains(text, "connection refused") {
		return &openAIUpstreamConnectivityFailure{
			Reason:           GatewayFailureReason("openai_transport_connection_refused"),
			TransportFailure: "connection_refused",
		}
	}
	if strings.Contains(text, "connection termination") ||
		strings.Contains(text, "remote connection failure") ||
		strings.Contains(text, "reset before headers") ||
		strings.Contains(text, "disconnect/reset") {
		return &openAIUpstreamConnectivityFailure{
			Reason:           GatewayFailureReason("openai_transport_connection_reset"),
			TransportFailure: "connection_reset",
		}
	}
	return nil
}

func isOpenAIRequestBodyTooLargeError(statusCode int, upstreamMsg string, upstreamBody []byte) bool {
	return statusCode == http.StatusRequestEntityTooLarge && !isOpenAIContextWindowError(upstreamMsg, upstreamBody)
}

func isOpenAIProxyRetryBufferLimitError(statusCode int, upstreamMsg string, upstreamBody []byte) bool {
	if statusCode != http.StatusInsufficientStorage {
		return false
	}
	match := func(value string) bool {
		return strings.Contains(
			strings.ToLower(strings.TrimSpace(value)),
			"exceeded request buffer limit while retrying upstream",
		)
	}
	return match(upstreamMsg) || match(string(upstreamBody))
}

func newOpenAIUpstreamFailoverError(
	statusCode int,
	responseHeaders http.Header,
	responseBody []byte,
	upstreamMsg string,
	retryableOnSameAccount bool,
) *UpstreamFailoverError {
	if statusCode == http.StatusServiceUnavailable && IsOpenAIPolicyCapacityUnavailable(responseBody) {
		responseHeaders = openAIPolicyCapacityRetryHeaders(responseHeaders, responseBody)
	}
	requestScopedCapacity := isOpenAIHTTPCapacityShed(statusCode, upstreamMsg, responseBody)
	var upstreamRetryAfter time.Duration
	if requestScopedCapacity {
		upstreamRetryAfter, _ = parseUpstreamRetryAfterDelay(responseHeaders, responseBody)
	}
	failoverErr := &UpstreamFailoverError{
		StatusCode:             statusCode,
		ResponseBody:           responseBody,
		ResponseHeaders:        responseHeaders.Clone(),
		RetryableOnSameAccount: retryableOnSameAccount && !requestScopedCapacity,
		RequestScopedTransient: requestScopedCapacity,
		UpstreamRetryAfter:     upstreamRetryAfter,
	}
	if openAIInputTerminalCode(statusCode, responseBody) != "" {
		failoverErr.RetryableOnSameAccount = false
		failoverErr.RequestScopedTransient = false
		failoverErr.Scope = GatewayFailureScopeRequest
		failoverErr.NextAccountAction = NextAccountStop
		return failoverErr
	}
	// The exact policy code takes precedence over free-form message heuristics.
	if statusCode == http.StatusServiceUnavailable && IsOpenAIPolicyCapacityUnavailable(responseBody) {
		failoverErr.Scope = GatewayFailureScopeRequest
		failoverErr.Reason = openAICapacityShedReason
		failoverErr.NextAccountAction = NextAccountStop
		failoverErr.SameAccountRetryDelay = openAIRequestScopedRetryDelay(responseHeaders, responseBody)
		failoverErr.ClientStatusCode = http.StatusServiceUnavailable
		failoverErr.ClientMessage = openAICapacityShedClientMessage(upstreamMsg, responseBody)
		return failoverErr
	}
	if isOpenAIModelNotFoundError(statusCode, responseBody) {
		failoverErr.RetryableOnSameAccount = false
		failoverErr.RequestScopedTransient = false
		// A model rejection says nothing about the credential owner's health.
		// The gateway may still try a different owner's model entitlement once.
		failoverErr.Scope = GatewayFailureScopeRequest
		failoverErr.NextAccountAction = NextAccountRetry
		return failoverErr
	}
	if requestScopedCapacity {
		failoverErr.SameAccountRetryDelay = openAIRequestScopedRetryDelay(responseHeaders, responseBody)
	}
	if isOpenAIRequestBodyTooLargeError(statusCode, upstreamMsg, responseBody) {
		failoverErr.RetryableOnSameAccount = false
		failoverErr.RequestScopedTransient = false
		failoverErr.Scope = GatewayFailureScopeAccount
		failoverErr.Reason = openAIRequestBodyTooLargeReason
		failoverErr.NextAccountAction = NextAccountRetry
		failoverErr.ClientStatusCode = http.StatusRequestEntityTooLarge
		failoverErr.ClientMessage = OpenAIRequestBodyTooLargeClientMessage
	}
	if isOpenAIHTTPUpstreamAccessStateError(statusCode, upstreamMsg, responseBody) {
		failoverErr.RetryableOnSameAccount = false
		failoverErr.RequestScopedTransient = false
		failoverErr.Stage = GatewayFailureStageAccountAuth
		failoverErr.Scope = GatewayFailureScopeAccount
		failoverErr.Reason = OpenAIUpstreamAccessStateReason
		failoverErr.NextAccountAction = NextAccountRetry
		failoverErr.ClientStatusCode = http.StatusBadGateway
		failoverErr.ClientMessage = openAIUpstreamAccessUnavailableClientMessage
	} else if requestScopedCapacity {
		failoverErr.RetryableOnSameAccount = false
		failoverErr.Scope = GatewayFailureScopeRequest
		failoverErr.Reason = openAICapacityShedReason
		failoverErr.NextAccountAction = NextAccountStop
		failoverErr.ClientStatusCode = http.StatusServiceUnavailable
		failoverErr.ClientMessage = openAICapacityShedClientMessage(upstreamMsg, responseBody)
	}
	if isOpenAIProxyRetryBufferLimitError(statusCode, upstreamMsg, responseBody) {
		failoverErr.RetryableOnSameAccount = false
		failoverErr.RequestScopedTransient = false
		failoverErr.Scope = GatewayFailureScopeRequest
		failoverErr.Reason = openAIProxyRetryBufferLimitReason
		failoverErr.NextAccountAction = NextAccountStop
		failoverErr.ClientStatusCode = http.StatusRequestEntityTooLarge
		failoverErr.ClientMessage = OpenAIProxyRetryBufferLimitClientMessage
	}
	if connectivity := classifyOpenAIUpstreamConnectivityFailure(statusCode, upstreamMsg, responseBody); connectivity != nil {
		failoverErr.RetryableOnSameAccount = false
		failoverErr.RequestScopedTransient = true
		failoverErr.Scope = GatewayFailureScopeProvider
		failoverErr.Reason = connectivity.Reason
		failoverErr.NextAccountAction = NextAccountRetry
	}
	return failoverErr
}

func (s *OpenAIGatewayService) newOpenAIAccountFailoverError(
	account *Account,
	statusCode int,
	responseHeaders http.Header,
	responseBody []byte,
	upstreamMsg string,
	shouldDisable bool,
	retryableOnSameAccount bool,
) *UpstreamFailoverError {
	return s.newOpenAIAccountFailoverErrorWithClassificationHeaders(account, statusCode, responseHeaders, responseHeaders, responseBody, upstreamMsg, shouldDisable, retryableOnSameAccount)
}

func (s *OpenAIGatewayService) newOpenAIAccountFailoverErrorWithClassificationHeaders(
	account *Account,
	statusCode int,
	responseHeaders http.Header,
	classificationHeaders http.Header,
	responseBody []byte,
	upstreamMsg string,
	shouldDisable bool,
	retryableOnSameAccount bool,
) *UpstreamFailoverError {
	oauth429Retry := s.shouldRetryOpenAIOAuth429OnSameAccountWithResponse(account, statusCode, shouldDisable, classificationHeaders, responseBody)
	if isOpenAIRequestScopedCapacityShed(upstreamMsg, responseBody) {
		oauth429Retry = false
	}
	failoverErr := newOpenAIUpstreamFailoverError(
		statusCode,
		responseHeaders,
		responseBody,
		upstreamMsg,
		retryableOnSameAccount || oauth429Retry,
	)
	if (failoverErr.NextAccountAction != NextAccountStop || failoverErr.Reason == openAICapacityShedReason) &&
		s.codexAutoSwitch(account, statusCode, responseBody) {
		// Owner selection and account health are independent. In particular,
		// overload stays request-scoped even when another owner may be tried.
		failoverErr.NextAccountAction = NextAccountRetry
		failoverErr.RetryableOnSameAccount = false
	} else if oauth429Retry {
		failoverErr.SameAccountRetryDeadline = s.openAIOAuth429RetryDeadline(account)
		failoverErr.SameAccountRetryDelay = openAIOAuth429SameAccountRetryDelay(responseHeaders, failoverErr.SameAccountRetryDeadline)
	}
	return failoverErr
}

// IsOpenAIRequestBodyTooLarge reports whether another account may accept the
// same request even though the selected account rejected its serialized size.
func (e *UpstreamFailoverError) IsOpenAIRequestBodyTooLarge() bool {
	return e != nil && e.Reason == openAIRequestBodyTooLargeReason
}

// IsOpenAIProxyRetryBufferLimit reports a local replay-safety rejection. It is
// deliberately distinct from account-specific upstream body limits.
func (e *UpstreamFailoverError) IsOpenAIProxyRetryBufferLimit() bool {
	return e != nil && e.Reason == openAIProxyRetryBufferLimitReason
}

func (s *OpenAIGatewayService) handleOpenAIUpstreamConnectivityHTTPError(
	c *gin.Context,
	account *Account,
	resp *http.Response,
	body []byte,
	upstreamMsg string,
	upstreamDetail string,
	passthrough bool,
) *UpstreamFailoverError {
	if resp == nil {
		return nil
	}
	connectivity := classifyOpenAIUpstreamConnectivityFailure(resp.StatusCode, upstreamMsg, body)
	if connectivity == nil {
		return nil
	}
	SetOpsRoutingDiagnostics(c, &OpsRoutingDiagnostics{
		TransportFailure: connectivity.TransportFailure,
		TimeoutPhase:     connectivity.TimeoutPhase,
	})
	if account != nil && connectivity.TransportFailure != "" {
		s.recordOpenAIProxyTransportFailure(account, connectivity.TransportFailure)
	}
	event := OpsUpstreamErrorEvent{
		UpstreamStatusCode: resp.StatusCode,
		UpstreamRequestID:  resp.Header.Get("x-request-id"),
		Passthrough:        passthrough,
		Kind:               "transport_error",
		Scope:              string(GatewayFailureScopeProvider),
		Reason:             string(connectivity.Reason),
		Message:            upstreamMsg,
		Detail:             upstreamDetail,
	}
	if account != nil {
		event.Platform = account.Platform
		event.AccountID = account.ID
		event.AccountName = account.Name
	}
	appendOpsUpstreamError(c, event)
	return newOpenAIUpstreamFailoverError(resp.StatusCode, resp.Header, body, upstreamMsg, false)
}

func marshalOpenAIUpstreamJSON(v any) ([]byte, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	out := buf.Bytes()
	if len(out) > 0 && out[len(out)-1] == '\n' {
		out = out[:len(out)-1]
	}
	return out, nil
}

func openAIUpstreamErrorBodyReadLimitForConfig(cfg *config.Config) int64 {
	limit := openAIUpstreamErrorBodyReadLimit
	if cfg != nil && cfg.Gateway.LogUpstreamErrorBody && cfg.Gateway.LogUpstreamErrorBodyMaxBytes > int(limit) {
		limit = int64(cfg.Gateway.LogUpstreamErrorBodyMaxBytes)
	}
	return limit
}

func (s *OpenAIGatewayService) readUpstreamErrorBody(resp *http.Response) []byte {
	body, _ := s.readUpstreamErrorBodyWithError(resp)
	return body
}

func (s *OpenAIGatewayService) readUpstreamErrorBodyWithError(resp *http.Response) ([]byte, error) {
	if resp == nil || resp.Body == nil {
		return nil, io.ErrUnexpectedEOF
	}
	cfg := (*config.Config)(nil)
	if s != nil {
		cfg = s.cfg
	}
	return readUpstreamErrorResponseBody(resp, openAIUpstreamErrorBodyReadLimitForConfig(cfg), UpstreamErrorBodyReadTimeout)
}

func (s *OpenAIGatewayService) handleFailoverSideEffects(ctx context.Context, resp *http.Response, account *Account, responseBody []byte, canonicalModel ...string) bool {
	if len(canonicalModel) > 0 {
		return s.handleOpenAIAccountUpstreamError(ctx, account, resp.StatusCode, resp.Header, responseBody, canonicalModel[0])
	}
	return s.handleOpenAIAccountUpstreamError(ctx, account, resp.StatusCode, resp.Header, responseBody)
}

func (s *OpenAIGatewayService) handleErrorResponse(
	ctx context.Context,
	resp *http.Response,
	c *gin.Context,
	account *Account,
	requestBody []byte,
	requestedModel ...string,
) (*OpenAIForwardResult, error) {
	body := s.readUpstreamErrorBody(resp)
	body = s.redactAgentIdentitySensitiveBody(ctx, account, body)

	// cyber_policy 硬阻断：透传上游原始错误体给客户端（不重包成通用 502），不冷却账号。
	// 当前请求恒透传（需求1）；标记供 handler 事后写风控/邮件。400 cyber 不可 failover
	// （shouldFailoverUpstreamError(400)=false），故走到此处即可安全早返回。
	if hit, code, cyberMsg := detectOpenAICyberPolicy(body); hit {
		MarkOpsCyberPolicy(c, CyberPolicyMark{
			Code:           code,
			Message:        cyberMsg,
			Body:           truncateString(string(body), 4096),
			UpstreamStatus: resp.StatusCode,
		})
		setOpsUpstreamError(c, resp.StatusCode, cyberMsg, truncateString(string(body), 2048))
		if isOpenAISSEStreamCommitted(c) {
			MarkResponseCommitted(c)
			writeOpenAICompactSSEFailureWithCode(c, resp.StatusCode, code, firstNonEmpty(cyberMsg, "Upstream request failed"))
		} else {
			s.writeOpenAIPassthroughResponseHeaders(c, resp.Header, account)
			contentType := resp.Header.Get("Content-Type")
			if contentType == "" {
				contentType = "application/json"
			}
			c.Data(resp.StatusCode, contentType, body)
			s.noteStagedOpenAICodexTurnStateCommitted(c, account, resp.Header)
		}
		if cyberMsg == "" {
			return nil, fmt.Errorf("openai cyber_policy: %d", resp.StatusCode)
		}
		return nil, fmt.Errorf("openai cyber_policy: %s", cyberMsg)
	}
	if account != nil && account.Platform == PlatformGrok && isGrokContentPolicyRejection(resp.StatusCode, body) {
		clientMsg := grokContentPolicyClientMessage(body)
		MarkOpsOpenAISafety(c, OpenAISafetyMark{
			UpstreamStatus:    resp.StatusCode,
			ErrorType:         "invalid_request_error",
			Code:              "content_policy_violation",
			Category:          ContentModerationActionOpenAISafety + ":content_policy",
			Message:           clientMsg,
			Body:              truncateString(string(body), 4096),
			UpstreamRequestID: resp.Header.Get("x-request-id"),
		})
		setOpsUpstreamError(c, resp.StatusCode, clientMsg, truncateString(string(body), 2048))
		MarkResponseCommitted(c)
		if isOpenAISSEStreamCommitted(c) {
			writeOpenAICompactSSERequestScopedFailureEvent(c, http.StatusForbidden, "invalid_request_error", "content_policy_violation", clientMsg)
		} else {
			s.writeOpenAIPassthroughResponseHeaders(c, resp.Header, account)
			c.JSON(http.StatusForbidden, gin.H{
				"error": gin.H{
					"type":    "invalid_request_error",
					"message": clientMsg,
				},
			})
			s.noteStagedOpenAICodexTurnStateCommitted(c, account, resp.Header)
		}
		return nil, fmt.Errorf("grok content policy rejection: %s", clientMsg)
	}

	var markModels []string
	markModels = append(markModels, requestedModel...)
	if bodyModel, _, _ := extractOpenAIRequestMetaFromBody(requestBody); strings.TrimSpace(bodyModel) != "" {
		markModels = append(markModels, strings.TrimSpace(bodyModel))
	}
	safeguardHit := MarkClaudeSafeguardErrorForAccount(c, account, resp.StatusCode, body, nil, markModels...)
	openAISafetyHit := false
	if !safeguardHit {
		openAISafetyHit = MarkOpenAIUpstreamSafetyEvent(c, resp.StatusCode, body, resp.Header.Get("x-request-id"))
	}

	upstreamMsg := strings.TrimSpace(extractUpstreamErrorMessage(body))
	upstreamMsg = sanitizeUpstreamErrorMessage(upstreamMsg)
	upstreamDetail := ""
	if s.cfg != nil && s.cfg.Gateway.LogUpstreamErrorBody {
		maxBytes := s.cfg.Gateway.LogUpstreamErrorBodyMaxBytes
		if maxBytes <= 0 {
			maxBytes = 2048
		}
		upstreamDetail = truncateString(string(body), maxBytes)
	}
	setOpsUpstreamError(c, resp.StatusCode, upstreamMsg, upstreamDetail)
	logOpenAIInstructionsRequiredDebug(ctx, c, account, resp.StatusCode, upstreamMsg, requestBody, body)
	if isOpenAIProxyRetryBufferLimitError(resp.StatusCode, upstreamMsg, body) {
		appendOpsUpstreamError(c, OpsUpstreamErrorEvent{
			Platform:           account.Platform,
			AccountID:          account.ID,
			AccountName:        account.Name,
			UpstreamStatusCode: resp.StatusCode,
			UpstreamRequestID:  resp.Header.Get("x-request-id"),
			Kind:               "request_rejected",
			Message:            OpenAIProxyRetryBufferLimitClientMessage,
			Detail:             upstreamDetail,
		})
		return nil, newOpenAIUpstreamFailoverError(resp.StatusCode, resp.Header, body, upstreamMsg, false)
	}
	if connectivityErr := s.handleOpenAIUpstreamConnectivityHTTPError(c, account, resp, body, upstreamMsg, upstreamDetail, false); connectivityErr != nil {
		return nil, connectivityErr
	}

	if s.cfg != nil && s.cfg.Gateway.LogUpstreamErrorBody {
		logger.LegacyPrintf("service.openai_gateway",
			"OpenAI upstream error %d (account=%d platform=%s type=%s): %s",
			resp.StatusCode,
			account.ID,
			account.Platform,
			account.Type,
			truncateForLog(body, s.cfg.Gateway.LogUpstreamErrorBodyMaxBytes),
		)
	}

	if isOpenAIRequestBodyTooLargeError(resp.StatusCode, upstreamMsg, body) {
		appendOpsUpstreamError(c, OpsUpstreamErrorEvent{
			ProxyID:            opsUpstreamProxyID(account),
			ProxyName:          opsUpstreamProxyName(account),
			Platform:           account.Platform,
			AccountID:          account.ID,
			AccountName:        account.Name,
			UpstreamStatusCode: resp.StatusCode,
			UpstreamRequestID:  resp.Header.Get("x-request-id"),
			Kind:               "failover",
			Message:            upstreamMsg,
			Detail:             upstreamDetail,
		})
		s.handleOpenAIAccountUpstreamError(ctx, account, resp.StatusCode, resp.Header, body, requestedModel...)
		return nil, newOpenAIUpstreamFailoverError(
			resp.StatusCode,
			resp.Header,
			body,
			upstreamMsg,
			false,
		)
	}

	if status, errType, errMsg, matched := applyErrorPassthroughRule(
		c,
		PlatformOpenAI,
		resp.StatusCode,
		body,
		http.StatusBadGateway,
		"upstream_error",
		"Upstream request failed",
	); matched {
		SetOpenAIErrorMessageSource(c, resp.StatusCode, body)
		MarkResponseCommitted(c)
		writeOpenAIJSONOrCommittedSSEError(c, status, errType, errMsg)
		if upstreamMsg == "" {
			upstreamMsg = errMsg
		}
		if upstreamMsg == "" {
			return nil, fmt.Errorf("upstream error: %d (passthrough rule matched)", resp.StatusCode)
		}
		return nil, fmt.Errorf("upstream error: %d (passthrough rule matched) message=%s", resp.StatusCode, upstreamMsg)
	}

	// Check custom error codes
	if !account.ShouldHandleErrorCode(resp.StatusCode) {
		appendOpsUpstreamError(c, OpsUpstreamErrorEvent{
			ProxyID:            opsUpstreamProxyID(account),
			ProxyName:          opsUpstreamProxyName(account),
			Platform:           account.Platform,
			AccountID:          account.ID,
			AccountName:        account.Name,
			UpstreamStatusCode: resp.StatusCode,
			UpstreamRequestID:  resp.Header.Get("x-request-id"),
			Kind:               "http_error",
			Message:            upstreamMsg,
			Detail:             upstreamDetail,
		})
		MarkResponseCommitted(c)
		MarkLocalOpenAIError(c)
		writeOpenAIJSONOrCommittedSSEError(c, http.StatusInternalServerError, "upstream_error", "Upstream gateway error")
		if upstreamMsg == "" {
			return nil, fmt.Errorf("upstream error: %d (not in custom error codes)", resp.StatusCode)
		}
		return nil, fmt.Errorf("upstream error: %d (not in custom error codes) message=%s", resp.StatusCode, upstreamMsg)
	}

	// Handle upstream error (mark account status)
	var reqModel string
	if len(requestedModel) > 0 {
		reqModel = strings.TrimSpace(requestedModel[0])
	}
	if reqModel == "" {
		reqModel, _, _ = extractOpenAIRequestMetaFromBody(requestBody)
		reqModel = canonicalOpenAIAccountSchedulingModel(account, reqModel)
	}
	shouldDisable := false
	if !safeguardHit && !openAISafetyHit {
		shouldDisable = s.handleOpenAIAccountUpstreamError(ctx, account, resp.StatusCode, resp.Header, body, reqModel)
	}
	kind := "http_error"
	if shouldDisable {
		kind = "failover"
	}
	appendOpsUpstreamError(c, OpsUpstreamErrorEvent{
		ProxyID:            opsUpstreamProxyID(account),
		ProxyName:          opsUpstreamProxyName(account),
		Platform:           account.Platform,
		AccountID:          account.ID,
		AccountName:        account.Name,
		UpstreamStatusCode: resp.StatusCode,
		UpstreamRequestID:  resp.Header.Get("x-request-id"),
		Kind:               kind,
		Message:            upstreamMsg,
		Detail:             upstreamDetail,
	})
	if shouldDisable && (s.accountRepo != nil || !isOpenAIModelNotFoundError(resp.StatusCode, body)) {
		return nil, &UpstreamFailoverError{
			StatusCode:             resp.StatusCode,
			ResponseBody:           body,
			ResponseHeaders:        resp.Header.Clone(),
			RetryableOnSameAccount: false,
		}
	}

	MarkResponseCommitted(c)

	// 上游 400 是确定性的请求错误：同一份请求体换账号、重试多少次都会失败。归一成
	// 502 upstream_error 会让下游网关把它当成可重试的上游故障反复重放（#5479 实测
	// 30 个失败请求被放大成 60 次上游调用），同时抹掉客户端定位问题所需的 code/param。
	//
	// 走到这里说明 shouldFailoverOpenAIUpstreamResponse 已判定该 400 不可 failover，
	// 即 server_is_overloaded / at capacity 这类可重试的 400 不会到达此处。
	//
	// 兄弟路径早已这么做：handleCompatErrorResponse（ChatCompletions / Anthropic）
	// 回真实状态码 + invalid_request_error + 真实 message；/v1/images 还额外透传
	// code/param。原生 Responses 是唯一漏掉的一条。
	if isOpenAIDeterministicClientError(resp.StatusCode) || isOpenAIModelNotFoundError(resp.StatusCode, body) {
		MarkOpsRequestScopedError(c, openAIUpstreamClientErrorFallbackType)
		// xAI reports an oversized prompt as a flat invalid-argument body that the
		// shared extractor cannot read; keep the explicit reason as the OpenAI code
		// and the context window Grok Build needs to compact and resend.
		if account != nil && account.Platform == PlatformGrok {
			if exceeded, ok := detectGrokContextLengthExceeded(resp.StatusCode, body); ok {
				setOpsUpstreamError(c, resp.StatusCode, exceeded.Message, upstreamDetail)
				if window := grokContextWindowForClient(resp.Header, exceeded.Window); window > 0 {
					c.Header(grokContextWindowHeader, strconv.FormatInt(window, 10))
				}
				writeOpenAIContextLengthExceededError(c, resp.StatusCode, exceeded.Message)
				return nil, fmt.Errorf("upstream error: %d context_length_exceeded message=%s", resp.StatusCode, exceeded.Message)
			}
		}
		writeOpenAIUpstreamClientError(c, resp.StatusCode, body, upstreamMsg)
		if isOpenAIModelNotFoundError(resp.StatusCode, body) || openAIInputTerminalCode(resp.StatusCode, body) != "" {
			return nil, &openAIRequestTerminalError{cause: fmt.Errorf("upstream error: %d message=%s", resp.StatusCode, upstreamMsg)}
		}
		if upstreamMsg == "" {
			return nil, fmt.Errorf("upstream error: %d", resp.StatusCode)
		}
		return nil, fmt.Errorf("upstream error: %d message=%s", resp.StatusCode, upstreamMsg)
	}
	if safeguardHit {
		MarkOpsRequestScopedError(c, openAIUpstreamClientErrorFallbackType)
		clientStatus := http.StatusBadRequest
		if resp.StatusCode == http.StatusForbidden {
			clientStatus = http.StatusForbidden
		}
		writeOpenAIUpstreamClientError(c, clientStatus, body, upstreamMsg)
		if upstreamMsg == "" {
			return nil, fmt.Errorf("upstream error: %d", resp.StatusCode)
		}
		return nil, fmt.Errorf("upstream error: %d message=%s", resp.StatusCode, upstreamMsg)
	}

	// Return appropriate error response
	var errType, errMsg string
	var statusCode int

	switch resp.StatusCode {
	case 401:
		statusCode = http.StatusBadGateway
		errType = "upstream_error"
		errMsg = "Upstream authentication failed, please contact administrator"
	case 402:
		statusCode = http.StatusBadGateway
		errType = "upstream_error"
		errMsg = "Upstream payment required: insufficient balance or billing issue"
	case 403:
		statusCode = http.StatusBadGateway
		errType = "upstream_error"
		errMsg = "Upstream access forbidden, please contact administrator"
	case 429:
		statusCode = http.StatusTooManyRequests
		errType = "rate_limit_error"
		errMsg = "Upstream rate limit exceeded, please retry later"
	default:
		statusCode = http.StatusBadGateway
		errType = "upstream_error"
		errMsg = "Upstream request failed"
	}
	if isOpenAIContextWindowError(upstreamMsg, body) && upstreamMsg != "" {
		errMsg = upstreamMsg
	}
	if key, publicStatus, ok := classifyOpenAIFinalFailure(account, resp.StatusCode, upstreamMsg, body); ok {
		statusCode = publicStatus
		SetCodexPublicErrorFinal(c, key, publicStatus)
		if definition, ok := codexPublicErrorByKey(key); ok {
			errType = definition.ErrorType
			errMsg = definition.DefaultMessage
		}
	}
	// Explicit upstream rate limits are the only status where the provider's
	// own cooldown hint is safe to forward (see UpstreamRateLimitRetryAfterSeconds).
	SetUpstreamRateLimitRetryAfter(c, resp.StatusCode, resp.Header, body, s.cfg)

	writeOpenAIJSONOrCommittedSSEError(c, statusCode, errType, errMsg)

	if upstreamMsg == "" {
		return nil, fmt.Errorf("upstream error: %d", resp.StatusCode)
	}
	return nil, fmt.Errorf("upstream error: %d message=%s", resp.StatusCode, upstreamMsg)
}

func writeOpenAIJSONOrCommittedSSEError(c *gin.Context, statusCode int, errType, message string) {
	if isOpenAISSEStreamCommitted(c) {
		writeOpenAICompactSSEFailureMessage(c, statusCode, errType, message)
		return
	}
	c.Writer.Header().Set("Content-Type", "application/json; charset=utf-8")
	c.JSON(statusCode, gin.H{
		"error": gin.H{
			"type":    errType,
			"message": message,
		},
	})
}

// writeOpenAIPassthroughRuleError writes the outcome of an admin error
// passthrough rule. A committed SSE stream keeps the rule's custom message,
// while the public error catalog still supplies the wire code and type.
func writeOpenAIPassthroughRuleError(c *gin.Context, statusCode int, errType, message string) {
	if isOpenAISSEStreamCommitted(c) {
		publicCode, publicType, opsType := errType, errType, errType
		if definition, ok := codexPublicErrorByKey(getOpenAIErrorMessageSource(c).key); ok {
			publicCode = definition.PublicCode
			publicType = definition.ErrorType
			opsType = definition.ErrorType
		}
		writeOpenAICompactSSEFailurePayload(c, statusCode, opsType, publicCode, publicType, message, false)
		return
	}
	c.Writer.Header().Set("Content-Type", "application/json; charset=utf-8")
	c.JSON(statusCode, gin.H{
		"error": gin.H{
			"type":    errType,
			"message": message,
		},
	})
}

// compatErrorWriter is the signature for format-specific error writers used by
// the compat paths (Chat Completions and Anthropic Messages).
type compatErrorWriter func(c *gin.Context, statusCode int, errType, message string)

// handleCompatErrorResponse is the shared non-failover error handler for the
// Chat Completions and Anthropic Messages compat paths. It mirrors the logic of
// handleErrorResponse (passthrough rules, ShouldHandleErrorCode, rate-limit
// tracking, secondary failover) but delegates the final error write to the
// format-specific writer function.
func (s *OpenAIGatewayService) handleCompatErrorResponse(
	resp *http.Response,
	c *gin.Context,
	account *Account,
	writeError compatErrorWriter,
	requestedModel ...string,
) (*OpenAIForwardResult, error) {
	body := s.readUpstreamErrorBody(resp)
	body = s.redactAgentIdentitySensitiveBody(context.Background(), account, body)

	// cyber_policy：兼容路径（Chat Completions / Anthropic）以各自格式回写错误，
	// 不原样透传 responses 格式的 cyber body（否则对下游格式不合法）。cyber 是上游网络
	// 安全策略拦截，不冷却账号，故标记后直接以兼容格式回写错误并返回，跳过下方
	// handleOpenAIAccountUpstreamError（避免自定义 temp-unschedulable 规则误冷却）。
	if hit, code, cyberMsg := detectOpenAICyberPolicy(body); hit {
		MarkOpsCyberPolicy(c, CyberPolicyMark{
			Code:           code,
			Message:        cyberMsg,
			Body:           truncateString(string(body), 4096),
			UpstreamStatus: resp.StatusCode,
		})
		setOpsUpstreamError(c, resp.StatusCode, cyberMsg, truncateString(string(body), 2048))
		clientMsg := cyberMsg
		if clientMsg == "" {
			clientMsg = "Request blocked by upstream cyber-security policy"
		}
		writeError(c, resp.StatusCode, "invalid_request_error", clientMsg)
		if cyberMsg == "" {
			return nil, fmt.Errorf("openai cyber_policy: %d", resp.StatusCode)
		}
		return nil, fmt.Errorf("openai cyber_policy: %s", cyberMsg)
	}
	if account != nil && account.Platform == PlatformGrok && isGrokContentPolicyRejection(resp.StatusCode, body) {
		clientMsg := grokContentPolicyClientMessage(body)
		MarkOpsOpenAISafety(c, OpenAISafetyMark{
			UpstreamStatus:    resp.StatusCode,
			ErrorType:         "invalid_request_error",
			Code:              "content_policy_violation",
			Category:          ContentModerationActionOpenAISafety + ":content_policy",
			Message:           clientMsg,
			Body:              truncateString(string(body), 4096),
			UpstreamRequestID: resp.Header.Get("x-request-id"),
		})
		setOpsUpstreamError(c, resp.StatusCode, clientMsg, truncateString(string(body), 2048))
		MarkResponseCommitted(c)
		writeError(c, http.StatusForbidden, "invalid_request_error", clientMsg)
		return nil, fmt.Errorf("grok content policy rejection: %s", clientMsg)
	}

	safeguardHit := MarkClaudeSafeguardErrorForAccount(c, account, resp.StatusCode, body, nil, requestedModel...)
	openAISafetyHit := false
	if !safeguardHit {
		openAISafetyHit = MarkOpenAIUpstreamSafetyEvent(c, resp.StatusCode, body, resp.Header.Get("x-request-id"))
	}

	upstreamMsg := strings.TrimSpace(extractUpstreamErrorMessage(body))
	if upstreamMsg == "" {
		upstreamMsg = fmt.Sprintf("Upstream error: %d", resp.StatusCode)
	}
	upstreamMsg = sanitizeUpstreamErrorMessage(upstreamMsg)

	upstreamDetail := ""
	if s.cfg != nil && s.cfg.Gateway.LogUpstreamErrorBody {
		maxBytes := s.cfg.Gateway.LogUpstreamErrorBodyMaxBytes
		if maxBytes <= 0 {
			maxBytes = 2048
		}
		upstreamDetail = truncateString(string(body), maxBytes)
	}
	setOpsUpstreamError(c, resp.StatusCode, upstreamMsg, upstreamDetail)
	if connectivityErr := s.handleOpenAIUpstreamConnectivityHTTPError(c, account, resp, body, upstreamMsg, upstreamDetail, false); connectivityErr != nil {
		return nil, connectivityErr
	}

	// Apply error passthrough rules
	if status, errType, errMsg, matched := applyErrorPassthroughRule(
		c, account.Platform, resp.StatusCode, body,
		http.StatusBadGateway, "api_error", "Upstream request failed",
	); matched {
		MarkResponseCommitted(c)
		writeError(c, status, errType, errMsg)
		if upstreamMsg == "" {
			upstreamMsg = errMsg
		}
		if upstreamMsg == "" {
			return nil, fmt.Errorf("upstream error: %d (passthrough rule matched)", resp.StatusCode)
		}
		return nil, fmt.Errorf("upstream error: %d (passthrough rule matched) message=%s", resp.StatusCode, upstreamMsg)
	}

	// Check custom error codes — if the account does not handle this status,
	// return a generic error without exposing upstream details.
	if !account.ShouldHandleErrorCode(resp.StatusCode) {
		appendOpsUpstreamError(c, OpsUpstreamErrorEvent{
			ProxyID:            opsUpstreamProxyID(account),
			ProxyName:          opsUpstreamProxyName(account),
			Platform:           account.Platform,
			AccountID:          account.ID,
			AccountName:        account.Name,
			UpstreamStatusCode: resp.StatusCode,
			UpstreamRequestID:  resp.Header.Get("x-request-id"),
			Kind:               "http_error",
			Message:            upstreamMsg,
			Detail:             upstreamDetail,
		})
		MarkResponseCommitted(c)
		MarkLocalOpenAIError(c)
		writeError(c, http.StatusInternalServerError, "api_error", "Upstream gateway error")
		if upstreamMsg == "" {
			return nil, fmt.Errorf("upstream error: %d (not in custom error codes)", resp.StatusCode)
		}
		return nil, fmt.Errorf("upstream error: %d (not in custom error codes) message=%s", resp.StatusCode, upstreamMsg)
	}

	// Track rate limits and decide whether to trigger secondary failover.
	var modelForCooldown string
	if len(requestedModel) > 0 {
		modelForCooldown = requestedModel[0]
	}
	shouldDisable := false
	if !safeguardHit && !openAISafetyHit {
		reqCtx := context.Background()
		if c != nil && c.Request != nil {
			reqCtx = c.Request.Context()
		}
		shouldDisable = s.handleOpenAIAccountUpstreamError(
			reqCtx, account, resp.StatusCode, resp.Header, body, modelForCooldown,
		)
	}
	kind := "http_error"
	if shouldDisable {
		kind = "failover"
	}
	appendOpsUpstreamError(c, OpsUpstreamErrorEvent{
		ProxyID:            opsUpstreamProxyID(account),
		ProxyName:          opsUpstreamProxyName(account),
		Platform:           account.Platform,
		AccountID:          account.ID,
		AccountName:        account.Name,
		UpstreamStatusCode: resp.StatusCode,
		UpstreamRequestID:  resp.Header.Get("x-request-id"),
		Kind:               kind,
		Message:            upstreamMsg,
		Detail:             upstreamDetail,
	})
	if shouldDisable {
		return nil, &UpstreamFailoverError{
			StatusCode:             resp.StatusCode,
			ResponseBody:           body,
			ResponseHeaders:        resp.Header.Clone(),
			RetryableOnSameAccount: false,
		}
	}

	MarkResponseCommitted(c)

	// Map status code to error type and write response
	clientStatus := resp.StatusCode
	errType := "api_error"
	statusCode := clientStatus
	if safeguardHit && isBedrockContentFilterError(resp.StatusCode, body) {
		clientStatus = http.StatusBadRequest
		statusCode = clientStatus
		errType = "invalid_request_error"
		MarkOpsRequestScopedError(c, errType)
	} else {
		switch {
		case clientStatus == 400:
			errType = "invalid_request_error"
			MarkOpsRequestScopedError(c, errType)
		case clientStatus == http.StatusForbidden && safeguardHit:
			errType = "invalid_request_error"
			MarkOpsRequestScopedError(c, errType)
		case clientStatus == 404:
			errType = "not_found_error"
		case clientStatus == 429:
			errType = "rate_limit_error"
		case clientStatus >= 500:
			errType = "api_error"
		}
	}
	if account != nil && account.Platform == PlatformOpenAI {
		key, publicStatus := ClassifyCodexPublicFailure(resp.StatusCode, body)
		statusCode = publicStatus
		SetCodexPublicErrorFinal(c, key, publicStatus)
		if definition, ok := codexPublicErrorByKey(key); ok {
			errType = definition.ErrorType
			upstreamMsg = definition.DefaultMessage
		}
	}

	SetUpstreamRateLimitRetryAfter(c, resp.StatusCode, resp.Header, body, s.cfg)
	writeError(c, statusCode, errType, upstreamMsg)
	return nil, fmt.Errorf("upstream error: %d %s", resp.StatusCode, upstreamMsg)
}

// classifyOpenAIFinalFailure applies the public catalog to a final failure for
// an OpenAI-owned account. A context-window message is trusted evidence even
// when the provider omitted a code.
func classifyOpenAIFinalFailure(account *Account, status int, message string, body []byte) (string, int, bool) {
	if account == nil || account.Platform != PlatformOpenAI {
		return "", status, false
	}
	if isOpenAIContextWindowError(message, body) && strings.TrimSpace(message) != "" {
		key, publicStatus := ClassifyCodexPublicFailureKey(status, "context_length_exceeded")
		return key, publicStatus, true
	}
	key, publicStatus := ClassifyCodexPublicFailure(status, body)
	return key, publicStatus, true
}

func isOpenAICapacityShedMessage(text string) bool {
	lower := strings.ToLower(strings.TrimSpace(text))
	return strings.Contains(lower, "server is overloaded") ||
		strings.Contains(lower, "servers are overloaded") ||
		strings.Contains(lower, "servers are currently overloaded") ||
		strings.Contains(lower, "selected model is at capacity")
}

func isOpenAIRequestScopedCapacityShed(upstreamMsg string, upstreamBody []byte) bool {
	return isOpenAIUpstreamCapacityShedEvent(upstreamBody) ||
		isOpenAICapacityShedMessage(upstreamMsg) ||
		(!gjson.ValidBytes(upstreamBody) && isOpenAICapacityShedMessage(string(upstreamBody)))
}

// Native HTTP policy capacity is defined only for 503. In particular, the same
// code inside a 401/403 must not suppress a real credential/access failure.
// Streaming events have no HTTP rejection status and use the code directly.
func isOpenAIHTTPCapacityShed(status int, upstreamMsg string, body []byte) bool {
	if openAIInputTerminalCode(status, body) != "" {
		return false
	}
	if IsOpenAIPolicyCapacityUnavailable(body) {
		return status == http.StatusServiceUnavailable
	}
	return isOpenAIRequestScopedCapacityShed(upstreamMsg, body)
}

func isOpenAIUpstreamAccessStateError(_ string, body []byte) bool {
	if len(body) == 0 || !gjson.ValidBytes(body) {
		return false
	}
	for _, path := range []string{"error.code", "response.error.code", "detail.code", "code"} {
		if isOpenAIUpstreamAccessStateCode(gjson.GetBytes(body, path).String()) {
			return true
		}
	}
	return false
}

func isOpenAIUpstreamAccessStateCode(value string) bool {
	value = strings.ToLower(strings.TrimSpace(value))
	if value == "deactivated_workspace" {
		return true
	}
	for _, subject := range []string{"workspace", "account", "organization", "org"} {
		for _, state := range []string{"deactivated", "disabled", "suspended"} {
			if value == subject+"_"+state || value == state+"_"+subject {
				return true
			}
		}
	}
	return false
}

func isOpenAIHTTPUpstreamAccessStateError(_ int, _ string, body []byte) bool {
	return isOpenAIUpstreamAccessStateError("", body)
}

func openAICapacityShedClientMessage(upstreamMsg string, body []byte) string {
	if IsOpenAIPolicyCapacityUnavailable(body) {
		return "Policy-restricted capacity is unavailable. Please try again later."
	}
	for _, candidate := range []string{
		upstreamMsg,
		gjson.GetBytes(body, "error.message").String(),
		gjson.GetBytes(body, "response.error.message").String(),
		gjson.GetBytes(body, "message").String(),
	} {
		candidate = sanitizeUpstreamErrorMessage(strings.TrimSpace(candidate))
		if candidate != "" && isOpenAICapacityShedMessage(candidate) {
			return candidate
		}
	}
	return "Upstream service is temporarily overloaded, please retry later"
}

func (e *UpstreamFailoverError) IsOpenAICapacityShed() bool {
	return e != nil && e.RequestScopedTransient && isOpenAIRequestScopedCapacityShed("", e.ResponseBody)
}

const (
	openAIUpstreamAccessUnavailableClientMessage = "Upstream access is temporarily unavailable, please retry later"
	OpenAIUpstreamAccessStateReason              = GatewayFailureReason("openai_upstream_access_state")
	OpenAIHTTPContinuationUnsupportedReason      = GatewayFailureReason("openai_http_continuation_unsupported")
	openAICapacityShedReason                     = GatewayFailureReason("openai_capacity_shed")
)

func parseOpenAIRequestScopedRetryDelayMilliseconds(raw string) (time.Duration, bool) {
	if millis, err := strconv.ParseFloat(raw, 64); err == nil && millis > 0 {
		return time.Duration(millis * float64(time.Millisecond)), true
	}
	return 0, false
}
