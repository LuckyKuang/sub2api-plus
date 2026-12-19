package service

import (
	"net/http"
	"strings"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/logger"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
	"go.uber.org/zap"
)

const (
	upstreamResponseModelObserverContextKey = "upstream_response_model_observer"
	upstreamResponseModelMaxLength          = 200
)

// upstreamResponseModelObserver tracks one forwarding attempt (or one WS turn).
// A terminal declaration wins over an earlier declaration; otherwise the first
// declaration is retained. Observation never affects the forwarding path.
//
// Billing normally ignores the observed model as well; the only exception is a
// channel explicitly configured with billing_model_source = response_model,
// where a conflict flag makes billing fall back to the baseline model
// (see responseModelBillingDeclaration).
//
// The same observer also records the service tier the upstream reports having
// used (OpenAI service_tier, Anthropic usage.speed). The observed tier stays
// separate from the final outbound request tier until usage recording resolves
// the billable tier for the selected credential protocol.
type upstreamResponseModelObserver struct {
	first    string
	terminal string
	conflict bool

	// firstTier holds the first non-terminal tier declaration; it is discarded
	// when later non-terminal declarations disagree. terminalTier comes from a
	// terminal event and always wins.
	firstTier            string
	firstTierConflict    bool
	terminalTier         string
	firstDeclaredTier    string
	terminalDeclaredTier string
	declaredTierConflict bool
}

func (o *upstreamResponseModelObserver) Observe(model string, terminal bool) {
	model = normalizeObservedUpstreamResponseModel(model)
	if model == "" {
		return
	}
	current := o.Model()
	if current != "" && !strings.EqualFold(current, model) {
		o.conflict = true
	}
	if terminal {
		o.terminal = model
		return
	}
	if o.first == "" {
		o.first = model
	}
}

func normalizeObservedUpstreamResponseModel(model string) string {
	model = strings.TrimSpace(model)
	if model == "" {
		return ""
	}
	runes := []rune(model)
	if len(runes) > upstreamResponseModelMaxLength {
		model = string(runes[:upstreamResponseModelMaxLength])
	}
	return model
}

// openAIInBandServerModelHeader 对齐官方 response_model() 的优先级：
// 1. response.headers（标准 Responses 流事件）
// 2. 顶层 headers（WebSocket response.metadata 事件）
// 大小写不敏感地匹配 openai-model / x-openai-model。带内 headers 才是官方认定
// 的服务端模型信号——上游做流中重路由时只写在那里；只看 response.model 会漏掉
// 这次改名。
func openAIInBandServerModelHeader(payload []byte) string {
	if model := openAIJSONHeaderModel(gjson.GetBytes(payload, "response.headers")); model != "" {
		return model
	}
	return openAIJSONHeaderModel(gjson.GetBytes(payload, "headers"))
}

func openAIJSONHeaderModel(headers gjson.Result) string {
	if !headers.IsObject() {
		return ""
	}
	found := ""
	headers.ForEach(func(key, value gjson.Result) bool {
		name := strings.ToLower(strings.TrimSpace(key.String()))
		if name != "openai-model" && name != "x-openai-model" {
			return true
		}
		if model := openAIJSONHeaderModelValue(value); model != "" {
			found = model
			return false
		}
		return true
	})
	return normalizeObservedUpstreamResponseModel(found)
}

// openAIJSONHeaderModelValue mirrors official json_value_as_string: a JSON
// string, or the first element of a JSON array (recursively). Numbers, bools,
// and objects are not server-model declarations.
func openAIJSONHeaderModelValue(value gjson.Result) string {
	switch {
	case value.Type == gjson.String:
		return strings.TrimSpace(value.String())
	case value.IsArray():
		items := value.Array()
		if len(items) == 0 {
			return ""
		}
		return openAIJSONHeaderModelValue(items[0])
	default:
		return ""
	}
}

func (o *upstreamResponseModelObserver) ObserveOpenAI(payload []byte, eventType string) {
	model := openAIInBandServerModelHeader(payload)
	if model == "" {
		model = firstValidTrimmedGJSONString(payload, "response.model", "model")
	}
	terminal := isUpstreamResponseModelTerminalEvent(eventType)
	o.Observe(model, terminal)
	if terminal || strings.TrimSpace(eventType) == "" {
		o.observeDeclaredServiceTier(firstValidTrimmedGJSONString(payload, "response.service_tier", "service_tier"), terminal)
	}
	// Retain the existing billing observation requirement for a model.
	// Administrator diagnostics above also accept model-free declarations.
	if model == "" {
		return
	}
	// Non-terminal Responses API events echo the requested tier rather than the
	// tier actually used. Only terminal events and untyped payloads (chat
	// completions chunks, non-streaming bodies) report the processing tier.
	if !terminal && strings.TrimSpace(eventType) != "" {
		return
	}
	tier := normalizeObservedOpenAIServiceTier(firstValidTrimmedGJSONString(payload, "response.service_tier", "service_tier"))
	o.ObserveServiceTier(tier, terminal)
}

func (o *upstreamResponseModelObserver) ObserveAnthropic(payload []byte) {
	model := firstValidTrimmedGJSONString(payload, "message.model", "model")
	o.Observe(model, false)
	o.observeDeclaredServiceTier(firstValidTrimmedGJSONString(payload, "message.usage.speed", "usage.speed"), false)
	// usage.speed travels with the message object (message_start in streams,
	// the top-level body otherwise), i.e. only in payloads that declare a model.
	if model == "" {
		return
	}
	tier := normalizeObservedAnthropicSpeed(firstValidTrimmedGJSONString(payload, "message.usage.speed", "usage.speed"))
	o.ObserveServiceTier(tier, false)
}

// ObserveServiceTier records a tier declared by the upstream response. A
// terminal declaration always wins; non-terminal declarations are only trusted
// when they agree with each other.
func (o *upstreamResponseModelObserver) ObserveServiceTier(tier string, terminal bool) {
	if o == nil || tier == "" {
		return
	}
	if terminal {
		o.terminalTier = tier
		return
	}
	if o.firstTier == "" {
		o.firstTier = tier
		return
	}
	if o.firstTier != tier {
		o.firstTierConflict = true
	}
}

// ServiceTier returns the tier the upstream reports having used, or "" when the
// response never declared one unambiguously.
func (o *upstreamResponseModelObserver) ServiceTier() string {
	if o == nil {
		return ""
	}
	if o.terminalTier != "" {
		return o.terminalTier
	}
	if o.firstTierConflict {
		return ""
	}
	return o.firstTier
}

// Diagnostic declarations never feed billing. Retain unknown provider values,
// bounded to 64 runes, and do not require a model in the same payload.
func (o *upstreamResponseModelObserver) observeDeclaredServiceTier(tier string, terminal bool) {
	if o == nil || tier == "" {
		return
	}
	tier = boundedDeclaredServiceTier(tier)
	if terminal {
		o.terminalDeclaredTier = tier
		return
	}
	if o.firstDeclaredTier == "" {
		o.firstDeclaredTier = tier
		return
	}
	if o.firstDeclaredTier != tier {
		o.declaredTierConflict = true
	}
}

func boundedDeclaredServiceTier(tier string) string {
	runes := []rune(strings.TrimSpace(tier))
	if len(runes) > 64 {
		runes = runes[:64]
	}
	return string(runes)
}

func (o *upstreamResponseModelObserver) DeclaredServiceTier() string {
	if o == nil {
		return ""
	}
	if o.terminalDeclaredTier != "" {
		return o.terminalDeclaredTier
	}
	if o.declaredTierConflict {
		return ""
	}
	return o.firstDeclaredTier
}

func observedDeclaredServiceTier(c *gin.Context) string {
	return upstreamResponseModelObserverFromContext(c).DeclaredServiceTier()
}

// normalizeObservedOpenAIServiceTier maps a tier reported by an OpenAI response
// onto the billing vocabulary. "auto" never describes a processing tier and
// unknown values are ignored rather than guessed at.
func normalizeObservedOpenAIServiceTier(raw string) string {
	switch value := strings.ToLower(strings.TrimSpace(raw)); value {
	case "priority", "fast":
		return OpenAIFastTierPriority
	case "default", "flex", "scale":
		return value
	default:
		return ""
	}
}

// normalizeObservedAnthropicSpeed maps Anthropic usage.speed onto the billing
// vocabulary: "fast" is the billable fast-mode tier, "standard" the base rate.
func normalizeObservedAnthropicSpeed(raw string) string {
	switch value := strings.ToLower(strings.TrimSpace(raw)); value {
	case "fast", "standard":
		return value
	default:
		return ""
	}
}

func (o *upstreamResponseModelObserver) ObserveGemini(payload []byte) {
	model := firstValidTrimmedGJSONString(
		payload,
		"modelVersion",
		"response.modelVersion",
		"response.response.modelVersion",
	)
	// Gemini streaming has no universal terminal event carrying modelVersion;
	// treating each declaration as terminal retains the latest chunk.
	o.Observe(model, true)
}

func (o *upstreamResponseModelObserver) Model() string {
	if o == nil {
		return ""
	}
	if o.terminal != "" {
		return o.terminal
	}
	return o.first
}

func (o *upstreamResponseModelObserver) Conflict() bool {
	return o != nil && o.conflict
}

func beginUpstreamResponseModelObservation(c *gin.Context) *upstreamResponseModelObserver {
	observer := &upstreamResponseModelObserver{}
	if c != nil {
		c.Set(upstreamResponseModelObserverContextKey, observer)
	}
	return observer
}

func upstreamResponseModelObserverFromContext(c *gin.Context) *upstreamResponseModelObserver {
	if c == nil {
		return nil
	}
	value, ok := c.Get(upstreamResponseModelObserverContextKey)
	if !ok {
		return nil
	}
	observer, _ := value.(*upstreamResponseModelObserver)
	return observer
}

func observedUpstreamResponseModel(c *gin.Context) string {
	return upstreamResponseModelObserverFromContext(c).Model()
}

func observedUpstreamResponseModelConflict(c *gin.Context) bool {
	return upstreamResponseModelObserverFromContext(c).Conflict()
}

func observedUpstreamResponseServiceTier(c *gin.Context) string {
	return upstreamResponseModelObserverFromContext(c).ServiceTier()
}

// resolvedOpenAIUpstreamServiceTierFromObserver preserves the final outbound
// request tier. The observed response tier remains separate on
// OpenAIForwardResult.UpstreamResponseServiceTier and is reconciled once, at
// usage time, where the account protocol is available. In particular, the
// private ChatGPT Codex backend commonly reports default even for effective
// Fast turns, while public API response tiers remain authoritative.
func resolvedOpenAIUpstreamServiceTierFromObserver(_ *upstreamResponseModelObserver, outboundBodyTier *string) *string {
	return outboundBodyTier
}

func resolvedOpenAIUpstreamServiceTier(c *gin.Context, outboundBodyTier *string) *string {
	return resolvedOpenAIUpstreamServiceTierFromObserver(upstreamResponseModelObserverFromContext(c), outboundBodyTier)
}

func observeOpenAISSEBody(observer *upstreamResponseModelObserver, body string) {
	if observer == nil || strings.TrimSpace(body) == "" {
		return
	}
	forEachOpenAISSEFrame(body, func(eventType string, payload []byte) {
		observer.ObserveOpenAI(payload, eventType)
	})
}

// observeOpenAICodexServerResponseHeaders records the server declarations that
// arrive as response headers before any body event: `openai-model` (and the
// `x-openai-model` spelling) names the model that actually served the request
// (server-side model override signal), and `x-models-etag` marks the upstream
// model-catalog revision. The model joins the regular observer precedence
// (terminal body events still win and a disagreement raises the conflict flag);
// the etag is logged as a catalog invalidation signal for the future
// pinned-models integration.
func observeOpenAICodexServerResponseHeaders(observer *upstreamResponseModelObserver, headers http.Header) {
	if observer == nil || headers == nil {
		return
	}
	model := strings.TrimSpace(headers.Get("openai-model"))
	if model == "" {
		// Official codex-api accepts both spellings of the server-model header.
		model = strings.TrimSpace(headers.Get("x-openai-model"))
	}
	if model != "" {
		observer.Observe(model, false)
	}
	if etag := strings.TrimSpace(headers.Get("x-models-etag")); etag != "" {
		logger.L().Debug("codex_models_etag_observed", zap.String("component", "service.openai_gateway"), zap.String("etag", etag))
	}
}

func firstValidTrimmedGJSONString(payload []byte, paths ...string) string {
	if len(payload) == 0 {
		return ""
	}
	for _, path := range paths {
		value := gjson.GetBytes(payload, path)
		if !value.Exists() || value.Type != gjson.String {
			continue
		}
		if text := strings.TrimSpace(value.String()); text != "" {
			// Validate only after finding a candidate. This avoids a full validation
			// pass on the common model-free delta path while still rejecting malformed
			// payloads that appear to declare a value.
			if !gjson.ValidBytes(payload) {
				return ""
			}
			return text
		}
	}
	return ""
}

func isUpstreamResponseModelTerminalEvent(eventType string) bool {
	switch strings.TrimSpace(eventType) {
	case "response.completed", "response.done", "response.failed", "response.incomplete", "response.cancelled", "response.canceled":
		return true
	default:
		return false
	}
}

func upstreamModelMismatch(sentModel, responseModel string) *bool {
	responseModel = strings.TrimSpace(responseModel)
	if responseModel == "" {
		return nil
	}
	sentModel = strings.TrimSpace(sentModel)
	mismatch := sentModel == "" || !upstreamModelsMatchForAudit(sentModel, responseModel)
	return &mismatch
}

func upstreamModelsMatchForAudit(sentModel, responseModel string) bool {
	if strings.EqualFold(sentModel, responseModel) {
		return true
	}

	// Antigravity may report the exact base model for a Gemini tier variant.
	// This equivalence is audit-only: raw declarations and response-model
	// billing safeguards continue to use the unmodified names.
	if isGeminiThinkingTierBaseResponse(sentModel, responseModel) {
		return true
	}

	// xAI reports the runtime build ID for these supported public aliases.
	// Canonicalize only for mismatch auditing; keep the raw response model for
	// observability and for the separate response-model billing safeguards.
	sentGrokModel := canonicalGrokBuildRuntimeModel(sentModel)
	return sentGrokModel != "" && sentGrokModel == canonicalGrokBuildRuntimeModel(responseModel)
}

func isGeminiThinkingTierBaseResponse(sentModel, responseModel string) bool {
	sent := strings.TrimPrefix(strings.ToLower(strings.TrimSpace(sentModel)), "models/")
	if !strings.HasPrefix(sent, "gemini-") {
		return false
	}
	base, ok := trimGeminiThinkingTierSuffix(sent)
	if !ok || base == "gemini" {
		return false
	}
	response := strings.TrimPrefix(strings.ToLower(strings.TrimSpace(responseModel)), "models/")
	return response == base
}

func canonicalGrokBuildRuntimeModel(model string) string {
	switch strings.ToLower(strings.TrimSpace(model)) {
	case "grok-4.5", "grok-4.5-latest", "grok-4.5-build":
		return "grok-4.5-build"
	case "grok-4.6", "grok-4.6-latest", "grok-4.6-build":
		return "grok-4.6-build"
	case "grok-4.7", "grok-4.7-latest", "grok-4.7-build":
		return "grok-4.7-build"
	default:
		return ""
	}
}

func upstreamSentModel(requestedModel, upstreamModel string) string {
	sentModel := strings.TrimSpace(upstreamModel)
	if sentModel == "" {
		sentModel = strings.TrimSpace(requestedModel)
	}
	return sentModel
}
