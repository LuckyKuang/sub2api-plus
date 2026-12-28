package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"runtime/debug"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"
	"unsafe"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
	"github.com/LuckyKuang/sub2api-plus/internal/domain"
	"github.com/LuckyKuang/sub2api-plus/internal/openaiwire"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/ctxkey"
	pkghttputil "github.com/LuckyKuang/sub2api-plus/internal/pkg/httputil"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/ingress"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/ip"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/logger"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/requestmodel"
	"github.com/LuckyKuang/sub2api-plus/internal/securityaudit"
	middleware2 "github.com/LuckyKuang/sub2api-plus/internal/server/middleware"
	"github.com/LuckyKuang/sub2api-plus/internal/service"

	coderws "github.com/coder/websocket"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/tidwall/gjson"
	"go.uber.org/zap"
)

// OpenAIGatewayHandler handles OpenAI API gateway requests
type OpenAIGatewayHandler struct {
	unfinishedTasks            *service.GatewayUnfinishedTaskService
	compositeResolver          *service.CompositeRouteResolver
	gatewayService             *service.OpenAIGatewayService
	billingCacheService        *service.BillingCacheService
	apiKeyService              *service.APIKeyService
	usageRecordWorkerPool      *service.UsageRecordWorkerPool
	errorPassthroughService    *service.ErrorPassthroughService
	contentModerationService   *service.ContentModerationService
	securityAuditCoordinator   *securityaudit.Coordinator
	providerFilesService       *service.ProviderFilesService
	grokMediaEligibilityProber grokMediaEligibilityProber
	opsService                 *service.OpsService
	ipAccessControl            *service.IPAccessControlService
	concurrencyHelper          *ConcurrencyHelper
	imageLimiter               *imageConcurrencyLimiter
	alphaSearchLimiter         *alphaSearchLimiter
	maxAccountSwitches         int
	cfg                        *config.Config
	clientDisconnectRisk       *service.ClientDisconnectRiskService
}

func (h *OpenAIGatewayHandler) SetClientDisconnectRiskService(risk *service.ClientDisconnectRiskService) {
	h.clientDisconnectRisk = risk
}

type openAIWSTurnChannelMappingSnapshot struct {
	turn           int
	requestedModel string
	mapping        service.ChannelMappingResult
}

type openAIWSTurnCapabilitySnapshot struct {
	turn       int
	capability service.OpenAIEndpointCapability
	image      bool
}

func advanceOpenAIWSCyberBlockState(blocked, pending, marked bool, turnErr error) (bool, bool) {
	var failoverErr *service.UpstreamFailoverError
	isFailover := errors.As(turnErr, &failoverErr)
	if marked {
		if isFailover {
			return false, true
		}
		return true, false
	}
	if pending && !isFailover {
		return true, false
	}
	return blocked, pending
}

var errOpenAIWSUnsupportedModelSwitch = errors.New("selected account does not support websocket model switch")

func newOpenAIWSUnsupportedModelSwitchError(model string) error {
	cause := fmt.Errorf("%w: model %q", errOpenAIWSUnsupportedModelSwitch, strings.TrimSpace(model))
	return service.NewOpenAIWSClientCloseError(coderws.StatusPolicyViolation, "model switch requires reconnect", cause)
}

func shouldReportOpenAIWSProxyAccountFailure(err error) bool {
	return err != nil && !errors.Is(err, errOpenAIWSUnsupportedModelSwitch) &&
		!errors.Is(err, service.ErrResponsesWSBridgeHistoryLimit) && !service.IsOpenAIWSSessionPreemptedError(err)
}

// shouldReportOpenAIHTTPAccountFailure excludes deterministic client request
// errors and account-neutral rejections so malformed or policy-blocked requests
// do not inflate healthy accounts' scheduler error rates.
func shouldReportOpenAIHTTPAccountFailure(c *gin.Context, err error) bool {
	return err != nil && !shouldSkipOpenAIAccountFailureReport(c, err)
}

// openAIWSIngressEndedByClient reports whether a finished ingress WebSocket turn
// ended the way a healthy client ends one, rather than through an upstream or
// account fault.
//
// Three error shapes describe that same benign outcome and only the first was
// recognised:
//
//   - *service.OpenAIWSClientCloseError carrying 1000 — the gateway closing the
//     socket on its own terms, e.g. the inter-turn idle timeout.
//   - a bare coderws.CloseError{Code: 1000} — what coder/websocket returns when
//     the client closes cleanly. ReadOpenAIWSClientMessage hands conn.Read's
//     error back verbatim, so nothing ever wraps it into the type above and an
//     errors.As against that type cannot see it.
//   - context.Canceled — the client went away mid-turn. That path closes with
//     StatusGoingAway (1001) and carries the cancellation as its cause, so a
//     check for 1000 alone never matched it either.
//
// The last two fell through to shouldReportOpenAIWSProxyAccountFailure, which
// filters only model-switch and session-preemption errors. Everything else
// reaches ObserveOpenAIAPIKeyHealthFailure and scheduler.ReportResult(false), so
// a client that merely disconnected counted against the upstream account's
// health and could trip it out of scheduling.
//
// failoverClientGone already states the rule this restores for the HTTP failover
// path — a cancelled client context "被误报成账号耗尽" is a bug, not a signal —
// and summarizeWSCloseErrorForLog already reads the close code the correct way,
// which is why the resulting WARN printed close_status=1000(StatusNormalClosure)
// for an error that was, in the same breath, being charged to the account.
//
// Deliberately narrow. StatusGoingAway is not matched on its own: the gateway
// emits 1001 when it tears a session down for its own reasons too, and the
// client-cancellation case is already covered by context.Canceled.
// context.DeadlineExceeded is left out as well — the idle-timeout path wraps it
// in a 1000 close error and stays benign through the first check, while any
// other deadline is a genuine stall worth reporting.
func openAIWSIngressEndedByClient(err error) bool {
	if err == nil {
		return true
	}
	var closeErr *service.OpenAIWSClientCloseError
	if errors.As(err, &closeErr) && closeErr.StatusCode() == coderws.StatusNormalClosure {
		return true
	}
	if coderws.CloseStatus(err) == coderws.StatusNormalClosure {
		return true
	}
	return errors.Is(err, context.Canceled)
}

func openAIWSTurnBillingModel(result *service.OpenAIForwardResult, mapping service.ChannelMappingResult, requestedModel, upstreamModel string) string {
	billingModel := ""
	if result != nil {
		billingModel = strings.TrimSpace(result.BillingModel)
	}
	if billingModel == "" {
		billingModel = strings.TrimSpace(upstreamModel)
	}
	if billingModel == "" {
		billingModel = strings.TrimSpace(requestedModel)
	}

	requestedModel = strings.TrimSpace(requestedModel)
	switch mapping.BillingModelSource {
	case service.BillingModelSourceRequested:
		if requestedModel != "" {
			billingModel = requestedModel
		}
	case service.BillingModelSourceChannelMapped:
		mappedModel := strings.TrimSpace(mapping.MappedModel)
		if mappedModel != "" && mappedModel != requestedModel {
			billingModel = mappedModel
		}
	}
	return billingModel
}

// openAIChannelForwardModel returns the model used for upstream capability
// routing. The client-requested model remains separate for logs, billing, and
// responses.
func openAIChannelForwardModel(mapping service.ChannelMappingResult, requestedModel string) string {
	if mapping.Mapped {
		if mappedModel := strings.TrimSpace(mapping.MappedModel); mappedModel != "" {
			return mappedModel
		}
	}
	return requestedModel
}

type grokMediaEligibilityProber interface {
	ProbeMediaEligibility(ctx context.Context, accountID int64) (bool, string, error)
}

const defaultOpenAIFirstOutputTimeoutMaxSwitches = 1

const openAIWSIPBannedMessage = "Access from this IP address has been prohibited."
const openAIWSIPAccessUnavailableMessage = "IP access control is temporarily unavailable."

func openAIForwardSucceededForScheduling(forwardErr error, result *service.OpenAIForwardResult) bool {
	return forwardErr == nil && result.SucceededForScheduling()
}

func openAIAccountScheduleModel(c *gin.Context, account *service.Account, forwardModel string, requireCompact bool, result *service.OpenAIForwardResult) string {
	if result != nil {
		if actual := strings.TrimSpace(result.UpstreamModel); actual != "" {
			return actual
		}
	}
	if c != nil {
		if value, ok := c.Get(service.OpsUpstreamModelKey); ok {
			if actual, ok := value.(string); ok && strings.TrimSpace(actual) != "" {
				return strings.TrimSpace(actual)
			}
		}
	}
	return service.ResolveOpenAIAccountUpstreamModelForRequest(account, forwardModel, requireCompact)
}

func resolveOpenAIMessagesDispatchMappedModel(c *gin.Context, apiKey *service.APIKey, requestedModel string) string {
	if apiKey == nil || apiKey.Group == nil {
		return ""
	}
	// composite 解析到 grok/CN/OpenCode 目标时调度级映射不适用（Group 级映射的
	// gpt-5.x 默认值是 openai 专属,发给这些上游必错）,模型改写交给账号级 model_mapping。
	if apiKey.Group.Platform == service.PlatformComposite && c != nil && c.Request != nil {
		if platform, ok := service.ResolvedTargetPlatformFromContext(c.Request.Context()); ok &&
			(platform == service.PlatformGrok || service.IsMultiProtocolAPIKeyProvider(platform)) {
			return ""
		}
		// 账号池候选含任一 grok/CN/OpenCode Go 时同样不套 gpt-5.x 默认映射
		// （与对应单平台语义一致，否则 claude-* 别名被改写成 gpt 默认后账号
		// 声明失配）；候选全为 openai 时保留既有分组默认。
		if candidates := service.CompositeCandidatePlatformsFromContext(c.Request.Context()); len(candidates) > 0 {
			for _, platform := range candidates {
				if platform == service.PlatformGrok || service.IsMultiProtocolAPIKeyProvider(platform) {
					return ""
				}
			}
		}
	}
	return strings.TrimSpace(apiKey.Group.ResolveMessagesDispatchModel(requestedModel))
}

type openAIModelBodyReplaceFunc func([]byte, string) []byte

func openAIModelMappedBody(body []byte, mapped bool, mappedModel string, replace openAIModelBodyReplaceFunc) []byte {
	if !mapped || replace == nil {
		return body
	}
	return replace(body, mappedModel)
}

func seedOpenAIForwardImageIntentHint(c *gin.Context, channelMapped bool, imageIntent bool) {
	if channelMapped {
		// 渠道映射改变了规范请求，保持 unknown，由 Forward 按映射后的 model/body 初始化。
		return
	}
	service.SetOpenAIImageIntentHint(c, imageIntent)
}

func newOpenAIModelMappedBodyCache(body []byte, replace openAIModelBodyReplaceFunc) func(bool, string) []byte {
	replacedBodies := make(map[string][]byte)
	return func(mapped bool, mappedModel string) []byte {
		if !mapped {
			return body
		}
		if cachedBody, ok := replacedBodies[mappedModel]; ok {
			return cachedBody
		}
		replacedBody := openAIModelMappedBody(body, true, mappedModel, replace)
		replacedBodies[mappedModel] = replacedBody
		return replacedBody
	}
}

func usageRecordContext(parent context.Context, base context.Context) context.Context {
	if base == nil {
		base = context.Background()
	}
	if parent == nil {
		return base
	}
	if clientRequestID, _ := parent.Value(ctxkey.ClientRequestID).(string); strings.TrimSpace(clientRequestID) != "" {
		base = context.WithValue(base, ctxkey.ClientRequestID, strings.TrimSpace(clientRequestID))
	}
	if requestID, _ := parent.Value(ctxkey.RequestID).(string); strings.TrimSpace(requestID) != "" {
		base = context.WithValue(base, ctxkey.RequestID, strings.TrimSpace(requestID))
	}
	// 分组余额预留身份必须随计费任务传递：结算按该身份定位已确认的批次分配。
	base = service.WithGroupBalanceReservation(base, service.GroupBalanceReservationFromContext(parent))
	// 交接前同步冻结本条用量的出站快照（含缺失），后台不得回读活动 observation。
	base = service.WithUsageOutboundSnapshot(base, parent)
	return service.CopyBillingPricingSnapshot(parent, ingress.WithDomain(base, ingress.Domain(parent)))
}

// wrapUsageRecordTaskContext 包装计费任务：复制请求级 context 值，并接管请求的在途余额预留引用。
// 返回的 abandon 在任务未被执行（被丢弃）时必须调用以归还预留引用；任务执行结束时（含 panic）
// 自动归还，此时余额缓存已在计费路径中同步扣减。
func wrapUsageRecordTaskContext(parent context.Context, task service.UsageRecordTask) (service.UsageRecordTask, func()) {
	if task == nil {
		return nil, func() {}
	}
	done := func() {}
	if parent != nil {
		done = service.InflightReservationFromContext(parent).Acquire()
		groupDone := service.GroupBalanceReservationFromContext(parent).Acquire()
		inflightDone := done
		done = func() {
			inflightDone()
			groupDone()
		}
	}
	requestContext := usageRecordContext(parent, context.Background())
	return func(ctx context.Context) {
		defer done()
		task(usageRecordContext(requestContext, ctx))
	}, done
}

func openAICompatibleRequestPlatform(ctx context.Context, apiKey *service.APIKey) string {
	if platform, ok := service.ResolvedTargetPlatformFromContext(ctx); ok {
		// 保留 grok 与国产供应商原值，其他归一为 openai（与调度器精确匹配语义一致）。
		return service.NormalizeOpenAICompatiblePlatform(platform)
	}
	if apiKey != nil && apiKey.Group != nil {
		return service.NormalizeOpenAICompatiblePlatform(apiKey.Group.Platform)
	}
	return service.PlatformOpenAI
}

func openAIResponsesRequiredCapability(imageIntent bool, platform string) service.OpenAIEndpointCapability {
	if imageIntent && platform == service.PlatformOpenAI {
		return service.OpenAIEndpointCapabilityResponses
	}
	return service.OpenAIEndpointCapabilityChatCompletions
}

// openAIResponsesRequiredCapabilityForRequest returns the endpoint capability
// required by an image or Responses request. needsResponses includes both the
// legacy /responses/compact endpoint and native remote compaction v2.
func openAIResponsesRequiredCapabilityForRequest(imageIntent bool, needsResponses bool, platform string) service.OpenAIEndpointCapability {
	if needsResponses && platform == service.PlatformOpenAI {
		return service.OpenAIEndpointCapabilityResponses
	}
	return openAIResponsesRequiredCapability(imageIntent, platform)
}

func allowOpenAICompatibleMessagesDispatch(c *gin.Context, apiKey *service.APIKey) bool {
	if apiKey == nil || apiKey.Group == nil {
		return true
	}
	if c != nil && c.Request != nil && apiKey.Group.Platform == service.PlatformComposite && apiKey.DefaultEndpoint == "/v1/messages" && service.CompositeUnifiedEndpoint(c.Request.Context()) == apiKey.DefaultEndpoint {
		return true
	}
	if apiKey.Group.Platform == service.PlatformGrok {
		return true
	}
	// 国产供应商分组与 grok 同语义:/v1/messages 就是其主要服务形态(anthropic
	// 协议账号原生直通 Claude Code),无需 allow_messages_dispatch 开关授权——
	// 该开关对非 openai/composite 平台恒被 sanitizeGroupMessagesDispatchFields 置 false,
	// 若不豁免,CN 分组将永远 403。
	if service.IsMultiProtocolAPIKeyProvider(apiKey.Group.Platform) {
		return true
	}
	// composite 分组解析到 grok/CN/OpenCode Go 目标时与对应独立分组同语义豁免；
	// 解析到 openai 目标则受 composite 分组自身的可配置开关控制。
	if apiKey.Group.Platform == service.PlatformComposite && c != nil && c.Request != nil {
		if platform, ok := service.ResolvedTargetPlatformFromContext(c.Request.Context()); ok &&
			(platform == service.PlatformGrok || service.IsMultiProtocolAPIKeyProvider(platform)) {
			return true
		}
		// 账号池候选与单目标同语义：候选全部为 grok/CN/OpenCode Go 时豁免；
		// 混有 openai 候选时仍受分组开关控制，不折叠候选。
		if candidates := service.CompositeCandidatePlatformsFromContext(c.Request.Context()); len(candidates) > 0 {
			allExempt := true
			for _, platform := range candidates {
				if platform != service.PlatformGrok && !service.IsMultiProtocolAPIKeyProvider(platform) {
					allExempt = false
					break
				}
			}
			if allExempt {
				return true
			}
		}
	}
	return apiKey.Group.AllowMessagesDispatch
}

func openAICompatibleTextTargetAllowed(c *gin.Context, apiKey *service.APIKey, model string) bool {
	return compositeTargetPlatformAllowed(c, apiKey, model,
		domain.PlatformIDsWhere(func(spec domain.PlatformSpec) bool {
			return spec.Gateway == domain.PlatformGatewayOpenAI
		})...)
}

// isResponsesWebSocketCompositePlatform 限定 composite 分组在 Responses WebSocket
// 上可服务的目标平台。CN 供应商（kimi/zhipu/deepseek）刻意排除：其账号无法通过
// WSv2 ingress 的 transport 过滤，且 WS HTTP 桥没有面向 CN 的 Responses 转换，
// 放行只会把明确的策略拒绝变成误导性的 "no available account"。
func isResponsesWebSocketCompositePlatform(platform string) bool {
	switch platform {
	case service.PlatformOpenAI, service.PlatformGrok:
		return true
	default:
		return false
	}
}

// NewOpenAIGatewayHandler creates a new OpenAIGatewayHandler
func NewOpenAIGatewayHandler(
	gatewayService *service.OpenAIGatewayService,
	concurrencyService *service.ConcurrencyService,
	billingCacheService *service.BillingCacheService,
	apiKeyService *service.APIKeyService,
	usageRecordWorkerPool *service.UsageRecordWorkerPool,
	errorPassthroughService *service.ErrorPassthroughService,
	contentModerationService *service.ContentModerationService,
	opsService *service.OpsService,
	cfg *config.Config,
) *OpenAIGatewayHandler {
	pingInterval := defaultPingInterval
	maxAccountSwitches := 3
	var searchLimiter *alphaSearchLimiter
	if cfg != nil {
		searchLimiter = newAlphaSearchLimiter(cfg.Gateway.AlphaSearch)
		pingInterval = time.Duration(cfg.Concurrency.PingInterval) * time.Second
		if cfg.Gateway.MaxAccountSwitches > 0 {
			maxAccountSwitches = cfg.Gateway.MaxAccountSwitches
		}
	}
	return &OpenAIGatewayHandler{
		gatewayService:           gatewayService,
		billingCacheService:      billingCacheService,
		apiKeyService:            apiKeyService,
		usageRecordWorkerPool:    usageRecordWorkerPool,
		errorPassthroughService:  errorPassthroughService,
		contentModerationService: contentModerationService,
		opsService:               opsService,
		concurrencyHelper:        NewConcurrencyHelper(concurrencyService, SSEPingFormatComment, pingInterval).WithRPMAdmission(billingCacheService),
		imageLimiter:             &imageConcurrencyLimiter{},
		alphaSearchLimiter:       searchLimiter,
		maxAccountSwitches:       maxAccountSwitches,
		cfg:                      cfg,
	}
}

// SetIPAccessControlService injects the global IP policy without widening the
// stable constructor used by focused handler tests.
func (h *OpenAIGatewayHandler) SetIPAccessControlService(access *service.IPAccessControlService) {
	if h == nil {
		return
	}
	h.ipAccessControl = access
}

// enforceOpenAIWSIPAccess runs before every WebSocket turn. Gin middleware
// protects only the upgrade handshake, while a live Responses connection can
// carry later turns after the source has been blocked.
func (h *OpenAIGatewayHandler) enforceOpenAIWSIPAccess(ctx context.Context, identity ip.ClientIdentity) error {
	if h == nil || h.ipAccessControl == nil {
		return service.NewOpenAIWSClientCloseError(
			coderws.StatusTryAgainLater,
			openAIWSIPAccessUnavailableMessage,
			errors.New("IP access control dependency unavailable"),
		)
	}
	decision, err := h.ipAccessControl.Evaluate(ctx, identity)
	if err != nil {
		return service.NewOpenAIWSClientCloseError(
			coderws.StatusTryAgainLater,
			openAIWSIPAccessUnavailableMessage,
			err,
		)
	}
	if decision.Blocked {
		return service.NewOpenAIWSClientCloseError(
			coderws.StatusPolicyViolation,
			openAIWSIPBannedMessage,
			nil,
		)
	}
	return nil
}

const openAIWSIPPolicyCheckInterval = 5 * time.Second

// watchOpenAIWSIPAccess never writes to the WebSocket itself. It cancels the
// session context with a typed close error; the sole ingress goroutine then
// sends the close frame after its read/forward operation returns.
func (h *OpenAIGatewayHandler) watchOpenAIWSIPAccess(parent context.Context, identity ip.ClientIdentity) (context.Context, func()) {
	return h.watchOpenAIWSIPAccessWithInterval(parent, identity, openAIWSIPPolicyCheckInterval)
}

func (h *OpenAIGatewayHandler) watchOpenAIWSIPAccessWithInterval(parent context.Context, identity ip.ClientIdentity, interval time.Duration) (context.Context, func()) {
	if interval <= 0 {
		interval = openAIWSIPPolicyCheckInterval
	}
	ctx, cancel := context.WithCancelCause(parent)
	go func() {
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if err := h.enforceOpenAIWSIPAccess(ctx, identity); err != nil {
					cancel(err)
					return
				}
			}
		}
	}()
	return ctx, func() { cancel(nil) }
}

func closeOpenAIWSForIPPolicyCause(conn *coderws.Conn, ctx context.Context) bool {
	if conn == nil || ctx == nil {
		return false
	}
	cause := context.Cause(ctx)
	closeErr, ok := openAIWSClientPolicyClose(cause)
	if !ok {
		return false
	}
	closeOpenAIClientWS(conn, closeErr.StatusCode(), closeErr.Reason())
	return true
}

// openAIWSClientPolicyClose identifies errors deliberately returned to the
// downstream client. These must not affect upstream account health or
// scheduling decisions.
func openAIWSClientPolicyClose(err error) (*service.OpenAIWSClientCloseError, bool) {
	var closeErr *service.OpenAIWSClientCloseError
	if !errors.As(err, &closeErr) {
		return nil, false
	}
	return closeErr, true
}

// Responses handles OpenAI Responses API endpoint
// POST /openai/v1/responses
func (h *OpenAIGatewayHandler) Responses(c *gin.Context) {
	beginGatewayOutboundObservation(c)
	// 局部兜底：确保该 handler 内部任何 panic 都不会击穿到进程级。
	streamStarted := false
	defer h.recoverResponsesPanic(c, &streamStarted)
	compactStartedAt := time.Now()
	defer h.logOpenAIRemoteCompactOutcome(c, compactStartedAt)
	setOpenAIClientTransportHTTP(c)

	requestStart := time.Now()

	// Get apiKey and user from context (set by ApiKeyAuth middleware)
	apiKey, ok := middleware2.GetAPIKeyFromContext(c)
	if !ok {
		h.errorResponse(c, http.StatusUnauthorized, "authentication_error", "Invalid API key")
		return
	}

	subject, ok := middleware2.GetAuthSubjectFromContext(c)
	if !ok {
		h.errorResponse(c, http.StatusInternalServerError, "api_error", "User context not found")
		return
	}
	disconnectLifecycle := startClientDisconnectRiskLifecycle(c, h.clientDisconnectRisk, subject.UserID, apiKey.ID, "openai_responses")
	defer disconnectLifecycle.Neutral(c.Request.Context())
	reqLog := requestLogger(
		c,
		"handler.openai_gateway.responses",
		zap.Int64("user_id", subject.UserID),
		zap.Int64("api_key_id", apiKey.ID),
		zap.Any("group_id", apiKey.GroupID),
	)
	if !h.ensureResponsesDependencies(c, reqLog) {
		return
	}

	// Read request body
	body, err := readLenientJSONRequestBodyWithPrealloc(c.Request, h.cfg)
	if err != nil {
		if handleRequestBodyReadError(c, reqLog, err) {
			return
		}
		status, message := requestBodyReadFailure(reqLog, c.Request, err)
		h.errorResponse(c, status, "invalid_request_error", message)
		return
	}

	if len(body) == 0 {
		h.errorResponse(c, http.StatusBadRequest, "invalid_request_error", "Request body is empty")
		return
	}

	// Reject invalid UTF-8 before JSON transformation so malformed bytes do not
	// become retryable upstream errors.
	if !utf8.Valid(body) {
		h.errorResponse(c, http.StatusBadRequest, "invalid_request_error", "Request body must be valid UTF-8 JSON. Send UTF-8 encoded bytes.")
		return
	}

	setOpsRequestContext(c, "", false)
	securityAuditBody := append([]byte(nil), body...)
	// 校验请求体 JSON 合法性
	if !gjson.ValidBytes(securityAuditBody) {
		logRequestBodyParseFailure(reqLog, securityAuditBody, nil)
		h.errorResponse(c, http.StatusBadRequest, "invalid_request_error", "Failed to parse request body")
		return
	}
	service.MarkOpenAIRequestBodyJSONValidated(c)

	// 使用 gjson 只读提取字段做校验，避免完整 Unmarshal
	if service.IsCodexCLITask(c.Request.Context()) {
		if _, err := service.ParseCodexCLITaskRequest(securityAuditBody); err != nil {
			h.errorResponse(c, http.StatusBadRequest, "invalid_request_error", err.Error())
			return
		}
	}
	ingressFields := parseOpenAIResponsesIngressFields(securityAuditBody)
	modelResult := gjson.GetBytes(securityAuditBody, "model")
	if !modelResult.Exists() || modelResult.Type != gjson.String || modelResult.String() == "" {
		h.errorResponse(c, http.StatusBadRequest, "invalid_request_error", "model is required")
		return
	}
	reqModel := ingressFields.Model
	ensureCompositeTargetPlatform(c, apiKey, reqModel)
	if !openAICompatibleTextTargetAllowed(c, apiKey, reqModel) {
		h.errorResponse(c, http.StatusBadRequest, "invalid_request_error", "Model is not supported by this OpenAI-compatible endpoint for composite groups")
		return
	}
	if cappedBody, changed, err := applyOpenAIReasoningEffortPolicyForRequestWithFields(
		c, apiKey, body, reqModel,
		ingressFields.ReasoningEffort, ingressFields.ReasoningEffortTop, ingressFields.OutputConfigEffort,
		ingressFields.HasExperimentalPersistent,
	); err != nil {
		respondOpenAIReasoningEffortPolicyError(c, err, h.errorResponse)
		return
	} else if changed {
		body = cappedBody
	}
	// rawStream 取审计副本：入站审计必须看到客户端原始「stream」语义，
	// 归一化只能在其后改写请求体；请求体自身的 stream 在归一化后重新解析。
	rawStream, ok := parseOpenAICompatibleStream(securityAuditBody)
	if !ok {
		h.errorResponse(c, http.StatusBadRequest, "invalid_request_error", invalidStreamFieldTypeMessage)
		return
	}
	if _, err := service.ValidateOpenAIServiceTierField(securityAuditBody); err != nil {
		h.errorResponse(c, http.StatusBadRequest, "invalid_request_error", err.Error())
		return
	}
	reqLog = reqLog.With(zap.String("model", reqModel), zap.Bool("stream", rawStream))
	previousResponseID := strings.TrimSpace(gjson.GetBytes(securityAuditBody, "previous_response_id").String())
	if previousResponseID != "" {
		previousResponseIDKind := service.ClassifyOpenAIPreviousResponseIDKind(previousResponseID)
		reqLog = reqLog.With(
			zap.Bool("has_previous_response_id", true),
			zap.String("previous_response_id_kind", previousResponseIDKind),
			zap.Int("previous_response_id_len", len(previousResponseID)),
		)
		if previousResponseIDKind == service.OpenAIPreviousResponseIDKindMessageID {
			reqLog.Warn("openai.request_validation_failed",
				zap.String("reason", "previous_response_id_looks_like_message_id"),
			)
			h.errorResponse(c, http.StatusBadRequest, "invalid_request_error", "previous_response_id must be a response.id (resp_*), not a message id")
			return
		}
		groupID := int64(0)
		if apiKey.GroupID != nil {
			groupID = *apiKey.GroupID
		}
		owned, ownershipErr := h.gatewayService.ValidateOpenAIHTTPResponseOwner(
			c.Request.Context(),
			groupID,
			previousResponseID,
			subject.UserID,
			apiKey.ID,
		)
		if ownershipErr != nil {
			reqLog.Warn("openai.previous_response_owner_lookup_failed", zap.Error(ownershipErr))
		}
		if !owned {
			reqLog.Warn("openai.request_validation_failed", zap.String("reason", "previous_response_owner_mismatch"))
			h.errorResponse(c, http.StatusBadRequest, "invalid_request_error", "previous_response_id is not available for this user")
			return
		}
	}
	service.SetOpenAIHTTPResponseOwner(c, subject.UserID, apiKey.ID)

	setOpsRequestContext(c, reqModel, rawStream)
	setOpsEndpointContext(c, "", int16(service.RequestTypeFromLegacy(rawStream, false)))

	if decision := h.checkSecurityAudit(c, reqLog, apiKey, subject, service.ContentModerationProtocolOpenAIResponses, reqModel, securityAuditBody); decision != nil && !decision.AllowNextStage {
		h.openAISecurityAuditError(c, decision)
		return
	}
	if resolved, err := h.resolveProviderFilesForInference(c, apiKey, body, service.APIProtocolResponses); err != nil {
		h.providerFilesError(c, err)
		return
	} else {
		body = resolved
	}

	// 只有安全审核通过后才允许协议归一化改变请求体或路由语义。
	sessionHashBody := body
	body, ok = h.normalizeOpenAIResponsesCompactRequest(c, reqLog, body)
	if !ok {
		return
	}
	legacyCompact := service.IsOpenAIResponsesCompactPath(c)
	nativeV2 := isBareOpenAIResponsesPath(c) && isOpenAIRemoteCompactionV2Request(body)
	if nativeV2 {
		// 原生 v2 压缩出站前补注 x-codex-beta-features: remote_compaction_v2，
		// 与真实 Codex 线型一致（网关链剥头后本级负责恢复，#5586）。
		service.MarkOpenAINativeCompactionV2(c)
	}
	if cappedBody, changed, err := applyOpenAIReasoningEffortPolicyForRequest(c, apiKey, body); err != nil {
		respondOpenAIReasoningEffortPolicyError(c, err, h.errorResponse)
		return
	} else if changed {
		body = cappedBody
	}
	if normalizedBody, changed := normalizeCodexPageContext(body); changed {
		body = normalizedBody
		reqLog.Info("openai.codex_page_context_normalized", zap.String("normalization", "call_output_to_user_message"))
	}
	if normalizedBody, changed := normalizeCodexAutomationBootstrap(body); changed {
		body = normalizedBody
		reqLog.Info("openai.codex_automation_bootstrap_normalized",
			zap.String("normalization", "call_output_to_user_message"),
		)
	}
	if normalizedBody, changed := normalizeCodexDelegationBootstrap(body); changed {
		body = normalizedBody
		reqLog.Info("openai.codex_delegation_bootstrap_normalized",
			zap.String("normalization", "call_output_to_user_message"),
		)
	}
	reqStream, streamOK := parseOpenAICompatibleStream(body)
	if !streamOK {
		h.errorResponse(c, http.StatusBadRequest, "invalid_request_error", invalidStreamFieldTypeMessage)
		return
	}
	setOpsRequestContext(c, reqModel, reqStream)
	setOpsEndpointContext(c, "", int16(service.RequestTypeFromLegacy(reqStream, false)))

	// 使用 IsExplicitImageGenerationIntentValidated 排除被动 image_gen namespace 声明。
	// Codex 在所有请求中被动声明 image_gen namespace，宽泛检测会导致禁了生图的
	// 分组中所有 Codex 请求被 403（#4447），并误占生图并发槽位。
	imageIntent := service.IsExplicitImageGenerationIntent("/v1/responses", reqModel, body)
	channelMapping, _ := h.gatewayService.ResolveChannelMappingAndRestrict(c.Request.Context(), apiKey.GroupID, reqModel)
	if compositePoolAttemptPolicyApplies(c, apiKey) {
		channelMapping = service.ChannelMappingResult{MappedModel: reqModel}
	}
	forwardModel := openAIChannelForwardModel(channelMapping, reqModel)
	requestPlatform := openAICompatibleRequestPlatform(c.Request.Context(), apiKey)
	imageIntent = imageIntent || service.IsExplicitImageGenerationIntent("/v1/responses", forwardModel, nil)
	if imageIntent && !service.GroupAllowsImageGeneration(apiKey.Group) {
		h.errorResponse(c, http.StatusForbidden, "permission_error", service.ImageGenerationPermissionMessage())
		return
	}
	if imageIntent && requestPlatform == service.PlatformOpenAI &&
		h.gatewayService.OpenAIImageGenerationDisabledForPool(c.Request.Context(), apiKey.GroupID, forwardModel, service.OpenAIEndpointCapabilityResponses, "", legacyCompact) {
		h.errorResponse(c, http.StatusForbidden, "permission_error", service.OpenAINoImageAccountMessage)
		return
	}
	userReleaseFunc, acquired := h.acquireResponsesUserSlot(c, subject.UserID, subject.Concurrency, &streamStarted, reqLog)
	if !acquired {
		return
	}
	if userReleaseFunc != nil {
		defer userReleaseFunc()
	}
	// Keepalive starts only after audit and user admission, preserving an actual
	// HTTP 429 for a full user instead of committing a streaming 200 response.
	stopCompactKeepalive := service.StartOpenAICompactSSEKeepalive(c, h.openAICompactKeepaliveInterval())
	defer stopCompactKeepalive()
	var imageReleaseFunc func()
	if imageIntent {
		var imageAcquired bool
		imageReleaseFunc, imageAcquired = h.acquireImageGenerationSlot(c, streamStarted)
		if !imageAcquired {
			return
		}
		if imageReleaseFunc != nil {
			defer imageReleaseFunc()
		}
	}

	forwardBody := openAIModelMappedBody(body, channelMapping.Mapped, channelMapping.MappedModel, h.gatewayService.ReplaceModelInBody)
	seedOpenAIForwardImageIntentHint(c, channelMapping.Mapped, imageIntent)
	c.Request = c.Request.WithContext(service.WithOpenAIForwardModel(
		c.Request.Context(),
		forwardModel,
		legacyCompact,
	))

	// 提前校验 function_call_output 是否具备可关联上下文，避免上游 400。
	if !h.validateFunctionCallOutputRequest(c, body, reqLog) {
		return
	}

	// 绑定错误透传服务，允许 service 层在非 failover 错误场景复用规则。
	if h.errorPassthroughService != nil {
		service.BindErrorPassthroughService(c, h.errorPassthroughService)
	}

	// Get subscription info (may be nil)
	subscription, _ := middleware2.GetSubscriptionFromContext(c)

	service.SetOpsLatencyMs(c, service.OpsAuthLatencyMsKey, time.Since(requestStart).Milliseconds())
	routingStart := time.Now()

	// Check billing only after immediate user admission.
	if err := h.billingCacheService.CheckBillingEligibility(c.Request.Context(), apiKey.User, apiKey, apiKey.Group, subscription, service.QuotaPlatform(c.Request.Context(), apiKey)); err != nil {
		reqLog.Info("openai.billing_eligibility_check_failed", zap.Error(err))
		status, code, message, retryAfter := billingErrorDetails(err)
		applyBillingQuotaHeaders(c, err, retryAfter)
		h.handleStreamingAwareError(c, status, code, message, streamStarted)
		return
	}

	// 余额模式在途预留：防止并发请求在预检时看到同一份余额而集体透支。
	inflightRelease, err := reserveInflightBalance(c, h.billingCacheService, h.gatewayService, apiKey, subscription, tokenInflightEstimate(service.ContentModerationProtocolOpenAIResponses, reqModel, body))
	if err != nil {
		reqLog.Info("openai.inflight_reservation_rejected", zap.Error(err))
		status, code, message, retryAfter := billingErrorDetails(err)
		if retryAfter > 0 {
			c.Header("Retry-After", strconv.Itoa(retryAfter))
		}
		h.handleStreamingAwareError(c, status, code, message, streamStarted)
		return
	}
	defer inflightRelease()

	// Generate session hash (header first; fallback to prompt_cache_key)
	sessionHash := ""
	if !service.IsCodexCLITask(c.Request.Context()) {
		sessionHash = h.gatewayService.GenerateSessionHash(c, sessionHashBody)
	}
	if h.rejectIfCyberSessionBlocked(c, apiKey, sessionHashBody, reqModel, cyberBlockFormatResponses) {
		return
	}
	if !service.IsCodexCLITask(c.Request.Context()) {
		c.Request = c.Request.WithContext(service.WithOpenAIGuardianParentAffinity(
			c.Request.Context(), c, sessionHashBody, reqModel,
		))
	}
	requireCompact := legacyCompact

	maxAccountSwitches := h.maxAccountSwitches
	switchCount := 0
	firstOutputTimeoutSwitchCount := 0
	profitVetoCount := 0
	failedAccountIDs := make(map[int64]struct{})
	sameAccountRetryCount := make(map[int64]int)
	var lastFailoverErr *service.UpstreamFailoverError
	var oauth429FailoverState service.OpenAIOAuth429FailoverState
	var passthroughFailoverState openAIPassthroughFailoverState
	var filteredSource string
	filteredSelections := 0
	filteredEnabled := h.cfg != nil && len(h.cfg.Gateway.OpenAIRequestFilteredHosts) > 0 &&
		c.Request.URL.Path == EndpointResponses && !imageIntent && !nativeV2 && !legacyCompact &&
		requestPlatform == service.PlatformOpenAI && apiKey.GroupID != nil && apiKey.Group != nil &&
		apiKey.Group.Platform == service.PlatformOpenAI && apiKey.Group.ID == *apiKey.GroupID

	// 生图意图的 /v1/responses 请求必须调度到确实支持 Responses API 的账号，否则
	// 会在 forward 阶段被静默降级为无法生图的 Chat Completions 直转（#4417）。
	// 仅对 OpenAI 平台生效：Grok 生图走独立的 forwardGrokResponses 路径，不应被过滤。
	// 复用前置权限与并发阶段在未修改 body 上确认的显式生图意图，避免大 tools 请求重复扫描。
	// 该判断已排除 Codex 被动 image_gen namespace，避免 CC-only 账号被误过滤（#4476）。
	needsResponses := nativeV2 || legacyCompact
	requiredCapability := openAIResponsesRequiredCapabilityForRequest(imageIntent, needsResponses, requestPlatform)
	imageSizeRouted := imageIntent && requestPlatform == service.PlatformOpenAI
	imageSize := ""
	if imageSizeRouted {
		imageSize = service.OpenAIResponsesImageRequestSize(body)
		c.Request = c.Request.WithContext(service.WithOpenAIImageSizeRouting(c.Request.Context(), imageSize))
	}

	// 分组利润控制：请求级装配定价上下文——pricingAt 固定本请求的
	// D 与计费高峰因子，选号、槽位终检与全部 failover 重入共用同一门与阈值。
	// 生图意图只影响能力路由与图片计费，不关门：混合 /v1/responses 请求的
	// token 计费部分仍受利润门保护，独立图片/视频端点才在门外。
	pricingCtx, pricingAt := h.gatewayService.WithOpenAIRequestPricingContext(c.Request.Context(), apiKey.GroupID)
	if requestPlatform == service.PlatformOpenAI {
		pricingCtx = service.WithOpenAIClientRestriction(pricingCtx, c, body)
	}
	c.Request = c.Request.WithContext(pricingCtx)

	// composite 账号池 per-attempt 平台策略状态：被配额/渠道限制拒绝的平台记入
	// deniedPlatforms，重选时以 filtered candidate ctx 传 selector 做整平台 mask；
	// 原请求 ctx 的候选池 immutable，不把选中账号写回。非池请求恒不生效。
	poolDenials := newCompositePoolPlatformDenials()
	var lastPolicyFailure compositePoolAttemptPolicyFailure
	var (
		requestPayloadHashComputed bool
		requestPayloadHashValue    string
	)
	getRequestPayloadHash := func() string {
		if !requestPayloadHashComputed {
			requestPayloadHashValue = service.HashUsageRequestPayload(body)
			requestPayloadHashComputed = true
		}
		return requestPayloadHashValue
	}

	for {
		// Streaming Forward intentionally detaches the upstream request so usage can
		// be drained after a disconnect. Re-check the client context before every
		// account attempt so a canceled request never starts a failover replay.
		if !openAIRequestAllowsFailoverReplay(c) {
			return
		}
		// Select account supporting the requested model
		if filteredSource != "" {
			// Cap snapshot misses, busy candidates and admission vetoes together.
			if filteredSelections >= maxProfitVetoAttempts {
				h.handleFailoverExhausted(c, lastFailoverErr, streamStarted)
				return
			}
			filteredSelections++
		}
		reqLog.Debug("openai.account_selecting", zap.Int("excluded_account_count", len(failedAccountIDs)))
		selectionCtx, _ := compositePoolSelectionRetryContext(c.Request.Context(), poolDenials)
		selection, scheduleDecision, err := h.gatewayService.SelectAccountWithSchedulerForCapability(
			selectionCtx,
			apiKey.GroupID,
			previousResponseID,
			sessionHash,
			forwardModel,
			failedAccountIDs,
			service.OpenAIUpstreamTransportAny,
			requiredCapability,
			requireCompact,
			false,
			!imageIntent,
			requestPlatform,
		)
		if err != nil {
			if failoverClientGone(c) {
				reqLog.Info("openai.account_select_aborted_client_disconnected", zap.Error(err))
				return
			}
			if h.handleOpenAISessionRouteError(c, err, streamStarted) {
				return
			}
			var clientPolicyErr *service.CodexClientRestrictionError
			if errors.As(err, &clientPolicyErr) {
				service.MarkOpsClientBusinessLimited(c, service.OpsClientBusinessLimitedReasonLocalPolicyDenied)
				h.handleStreamingAwareError(c, http.StatusForbidden, "forbidden_error", clientPolicyErr.Error(), streamStarted)
				return
			}
			if errors.Is(err, service.ErrOpenAIOAuthSessionAccessDenied) {
				h.handleStreamingAwareError(c, http.StatusForbidden, "permission_error", "This OpenAI OAuth account is restricted to authorized API key groups.", streamStarted)
				return
			}
			reqLog.Warn("openai.account_select_failed",
				zap.Error(openAICompatibleSelectionErrorForLog(err, requestPlatform)),
				zap.Int("excluded_account_count", len(failedAccountIDs)),
			)
			if len(failedAccountIDs) == 0 {
				if legacyCompact && errors.Is(err, service.ErrNoAvailableCompactAccounts) {
					markOpsRoutingCapacityLimitedIfNoAvailable(c, err)
					h.handleStreamingAwareError(c, http.StatusServiceUnavailable, "compact_not_supported", "No available accounts support /responses/compact", streamStarted)
					return
				}
				if imageSizeRouted {
					if tier, unsupported := h.gatewayService.OpenAIImageSizeTierUnsupported(c.Request.Context(), apiKey.GroupID, forwardModel, imageSize, requiredCapability, ""); unsupported {
						service.MarkOpsClientBusinessLimited(c, service.OpsClientBusinessLimitedReasonLocalModelConfiguration)
						h.handleStreamingAwareError(c, http.StatusBadRequest, "invalid_request_error", service.OpenAIImageSizeTierUnsupportedMessage(imageSize, tier), streamStarted)
						return
					}
				}
				cls := classifyNoAccountErrorFromGin(c, h.gatewayService, apiKey, reqModel, reqModel, requestPlatform)
				cls = classifySelectionFailureError(err, cls)
				cls = customizeCompositeNoAccountResponse(c, apiKey, err, cls)
				if !cls.ModelNotFound {
					markOpsRoutingCapacityLimitedIfNoAvailable(c, err)
				}
				h.handleStreamingAwareError(c, cls.Status, cls.ErrType, cls.Message, streamStarted)
				return
			}
			if lastFailoverErr != nil {
				h.handleFailoverExhausted(c, lastFailoverErr, streamStarted)
			} else if service.IsCodexCLITask(c.Request.Context()) {
				h.handleStreamingAwareError(c, http.StatusServiceUnavailable, "cli_account_unavailable", "No available accounts have Codex CLI task mode enabled", streamStarted)
			} else if lastPolicyFailure.denied() {
				respondCompositePoolAttemptPolicyFailure(c, lastPolicyFailure, func(cc *gin.Context, status int, code, message string) {
					h.handleStreamingAwareError(cc, status, code, message, streamStarted)
				})
			} else {
				h.handleFailoverExhaustedSimple(c, 502, streamStarted)
			}
			return
		}
		if filteredSource != "" {
			// Hydration can change the account since the exclusion snapshot.
			if selection == nil || selection.Account == nil || !selection.Acquired ||
				!validFilteredAlternate(h.gatewayService, selection.Account, filteredSource, failedAccountIDs) {
				releaseCompositePoolSelection(selection)
				// Skip an ineligible hydrated candidate without waiting for
				// a slot or consuming an upstream attempt.
				if selection != nil && selection.Account != nil {
					id := selection.Account.ID
					if _, skipped := failedAccountIDs[id]; !skipped {
						failedAccountIDs[id] = struct{}{}
						continue
					}
				}
				h.handleFailoverExhausted(c, lastFailoverErr, streamStarted)
				return
			}
		}
		if selection == nil || selection.Account == nil {
			cls := classifyNoAccountErrorFromGin(c, h.gatewayService, apiKey, reqModel, reqModel, requestPlatform)
			cls = customizeCompositeNoAccountResponse(c, apiKey, nil, cls)
			if !cls.ModelNotFound {
				markOpsRoutingCapacityLimited(c)
			}
			h.handleStreamingAwareError(c, cls.Status, cls.ErrType, cls.Message, streamStarted)
			return
		}
		if previousResponseID != "" && selection != nil && selection.Account != nil {
			reqLog.Debug("openai.account_selected_with_previous_response_id", zap.Int64("account_id", selection.Account.ID))
		}
		reqLog.Debug("openai.account_schedule_decision",
			zap.String("layer", scheduleDecision.Layer),
			zap.Bool("sticky_previous_hit", scheduleDecision.StickyPreviousHit),
			zap.Bool("sticky_session_hit", scheduleDecision.StickySessionHit),
			zap.Int("candidate_count", scheduleDecision.CandidateCount),
			zap.Int("top_k", scheduleDecision.TopK),
			zap.Int64("latency_ms", scheduleDecision.LatencyMs),
			zap.Float64("load_skew", scheduleDecision.LoadSkew),
		)
		account := selection.Account
		if service.IsCodexCLITask(c.Request.Context()) && !service.CodexCLITaskAccountEnabled(account) {
			failedAccountIDs[account.ID] = struct{}{}
			if selection.ReleaseFunc != nil {
				selection.ReleaseFunc()
				selection.ReleaseFunc = nil
			}
			continue
		}
		if previousResponseID != "" && compositePoolResponseStateGuardApplies(c, apiKey) && !scheduleDecision.StickyPreviousHit {
			releaseCompositePoolSelection(selection)
			// 归属账号本次已失败被排除（如 429）：返回其可重试错误，不能变成永久性的 400。
			if lastFailoverErr != nil {
				h.handleFailoverExhausted(c, lastFailoverErr, streamStarted)
				return
			}
			// 绑定仍在但归属账号暂时不可用（限流、过载、临时不可调度等）：可重试。
			if h.gatewayService.HasPreviousResponseBinding(c.Request.Context(), apiKey.GroupID, previousResponseID) {
				markOpsRoutingCapacityLimited(c)
				h.handleStreamingAwareError(c, http.StatusServiceUnavailable, "api_error",
					"the account that owns previous_response_id is temporarily unavailable; retry later", streamStarted)
				return
			}
			h.handleStreamingAwareError(c, http.StatusBadRequest, "invalid_request_error",
				"previous_response_id belongs to a response owned by a different account; continue on the account that owns this response state or start a new response", streamStarted)
			return
		}
		if previousResponseID != "" && requestPlatform == service.PlatformOpenAI && !account.IsOpenAIApiKey() && !compositePoolResponseStateGuardApplies(c, apiKey) {
			// The public Responses HTTP API supports previous_response_id on API-key
			// accounts. OAuth/SetupToken upstreams do not, so keep searching instead
			// of silently deleting continuation state from a mixed account pool.
			failedAccountIDs[account.ID] = struct{}{}
			if selection.ReleaseFunc != nil {
				selection.ReleaseFunc()
				selection.ReleaseFunc = nil
			}
			lastFailoverErr = &service.UpstreamFailoverError{
				StatusCode:       http.StatusBadRequest,
				Stage:            service.GatewayFailureStageInference,
				Scope:            service.GatewayFailureScopeRequest,
				Reason:           service.OpenAIHTTPContinuationUnsupportedReason,
				ClientStatusCode: http.StatusBadRequest,
				ClientMessage:    "previous_response_id requires an OpenAI API-key account for HTTP requests",
			}
			reqLog.Debug("openai.account_skipped_http_continuation_unsupported",
				zap.Int64("account_id", account.ID),
				zap.String("account_type", account.Type),
			)
			continue
		}
		if filteredSource == "" {
			sessionHash = ensureOpenAIPoolModeSessionHash(sessionHash, account)
		}
		reqLog.Debug("openai.account_selected", zap.Int64("account_id", account.ID), zap.String("account_name", account.Name))
		setOpsSelectedAccount(c, account.ID, account.Platform)

		// composite 账号池请求的组 effort 策略在账号选定后按账号平台补齐；
		// 放在槽位获取前，deny/over-limit 可直接终止而不占槽。canonical
		// forwardBody 保持不可变，策略结果只用于本次尝试的派生。
		poolPolicyBody := forwardBody
		if cappedBody, changed, err := applyCompositePoolReasoningEffortPolicyForSelectedAccount(c, apiKey, account, forwardBody); err != nil {
			releaseCompositePoolSelection(selection)
			respondOpenAIReasoningEffortPolicyError(c, err, func(cc *gin.Context, status int, code, message string) {
				h.handleStreamingAwareError(cc, status, code, message, streamStarted)
			})
			return
		} else if changed {
			poolPolicyBody = cappedBody
		}

		// composite 账号池 per-attempt 平台策略：对实际选中平台补做 user×platform
		// 配额预检与渠道映射/限制（准入 CheckBillingEligibility 时池没有 resolved
		// 平台、这两个维度被跳过；不得只后扣不预检）。检查为纯读，不写 RPM/计数，
		// 不得以重复调用 CheckBillingEligibility 代替。deny 不占并发槽：
		//   - pinned（prevID 状态归属）请求：直接回原 policy 错误（配额 429+重试
		//     头 / 渠道 503），不换账号、不删 previousID、不改绑定；
		//   - 无状态请求：记 deniedPlatforms 后按 masked 候选池整平台重选，
		//     候选全部被业务限制时按原语义终止，不误报 model unsupported。
		attemptPolicy := compositePoolAttemptPolicy{AttemptCtx: c.Request.Context(), Mapping: channelMapping}
		isPoolAttempt := false
		if compositePoolAttemptPolicyApplies(c, apiKey) {
			attemptPolicy = evaluateCompositePoolAttemptPolicy(
				c.Request.Context(), h.billingCacheService, h.gatewayService, apiKey, subscription, account, reqModel, requireCompact)
			isPoolAttempt = true
			if attemptPolicy.Failure.denied() {
				releaseCompositePoolSelection(selection)
				// streaming-aware writer：并发排队心跳可能已开始流，终止时不能拼 JSON。
				streamAwareWrite := func(cc *gin.Context, status int, code, message string) {
					h.handleStreamingAwareError(cc, status, code, message, streamStarted)
				}
				if previousResponseID != "" && compositePoolResponseStateGuardApplies(c, apiKey) {
					respondCompositePoolAttemptPolicyFailure(c, attemptPolicy.Failure, streamAwareWrite)
					return
				}
				if attemptPolicy.Failure.deniesPlatform() {
					poolDenials.deny(account.Platform)
				}
				lastPolicyFailure = attemptPolicy.Failure
				// 同时排除该账号：下一轮 masked ctx 下 sticky 层对 excluded 账号
				// 提前返回（不 clear），不会把原 sticky 账号当 platform mismatch
				// 清掉粘性绑定；其它平台成功后按用户目标正常改绑。
				failedAccountIDs[account.ID] = struct{}{}
				_, ok := compositePoolSelectionRetryContext(c.Request.Context(), poolDenials)
				if !ok {
					respondCompositePoolAttemptPolicyFailure(c, attemptPolicy.Failure, streamAwareWrite)
					return
				}
				continue
			}
		}

		accountReleaseFunc, slotResult := h.acquireResponsesAccountSlot(c, apiKey.GroupID, sessionHash, selection, reqStream, &streamStarted, reqLog)
		if slotResult == openAISlotAcquireProfitVetoed {
			// 利润终检否决：排除该账号重新选号，全池耗尽由下一轮选号报错；
			// 否决次数达上限则直接终止，避免排队抢槽后才终检的延迟放大。
			if !recordOpenAIProfitVeto(failedAccountIDs, account.ID, &profitVetoCount) {
				if filteredSource != "" {
					h.handleFailoverExhausted(c, lastFailoverErr, streamStarted)
					return
				}
				h.handleOpenAIProfitVetoExhausted(c, streamStarted, reqLog, profitVetoCount)
				return
			}
			continue
		}
		if slotResult != openAISlotAcquireOK {
			return
		}

		// Forward request
		service.SetOpsLatencyMs(c, service.OpsRoutingLatencyMsKey, time.Since(routingStart).Milliseconds())
		forwardStart := time.Now()
		// 用扣除非语义心跳字节的口径快照：心跳注释不构成语义响应，
		// 不能因心跳字节变化而放弃 failover 换号（#3887）。
		writerSizeBeforeForward := service.OpenAICompactKeepaliveAdjustedWrittenSize(c)
		// 跨 passthrough 边界的 failover：从 Kiro 等透传账号切到 Bedrock 等非透传账号前，
		// 从不可变的 canonical forwardBody 派生本次尝试 body 并整块剔除上游私有的加密
		// reasoning item（含耦合的 id/summary），避免非透传上游 400 拒绝 Kiro reasoning 形态。
		// 池请求先按选中平台的渠道映射从 poolPolicyBody 派生本次 attempt 的
		// channel-mapped body，再交给账号级 model_mapping（derive 内应用一次）。
		attemptChannelBody := poolPolicyBody
		if isPoolAttempt {
			attemptChannelBody = openAIModelMappedBody(poolPolicyBody, attemptPolicy.Mapping.Mapped, attemptPolicy.Mapping.MappedModel, h.gatewayService.ReplaceModelInBody)
		}
		attemptBody := h.deriveOpenAIForwardAttemptBody(reqLog, attemptChannelBody, account, &passthroughFailoverState)
		result, err := func() (*service.OpenAIForwardResult, error) {
			defer func() {
				if accountReleaseFunc != nil {
					accountReleaseFunc()
				}
			}()
			// 池请求的 attempt 局部 ctx 携带选中平台：forward 内的渠道定价作用域
			// 与计费 QuotaPlatform 都跟随实际平台，不写回 c.Request。
			forwardCtx := c.Request.Context()
			if isPoolAttempt {
				forwardCtx = attemptPolicy.AttemptCtx
			}
			// A profit refresh can replace the admitted snapshot without
			// rechecking group, privacy or model authorization. Fail closed.
			if filteredSource != "" {
				if streamStarted || c.Writer.Written() || service.IsResponseCommitted(c) || forwardCtx.Err() != nil ||
					!h.gatewayService.CanForwardOpenAIRequestFilteredRetry(forwardCtx, apiKey.Group, account, selection.Account, forwardModel, requiredCapability) {
					return nil, lastFailoverErr
				}
				account = selection.Account
			}
			if filteredEnabled && !streamStarted {
				forwardCtx = service.WithOpenAIRequestFilteredFailover(forwardCtx, filteredSource != "")
			}
			forwardCtx = compositePoolReasoningEffortContext(forwardCtx, c, apiKey, account, forwardBody, false)
			return h.gatewayService.Forward(forwardCtx, c, account, attemptBody)
		}()
		if h.handleForwardRequestBodyMemoryOverload(c, err, streamStarted) {
			return
		}
		if service.GetOpsCyberPolicy(c) != nil {
			h.recordCyberPolicyIfMarked(c, apiKey, account, subscription, reqModel, err != nil && result == nil, sessionHashBody, clientRequestedUsageFields(c, attemptPolicy.Mapping, reqModel, ""), getRequestPayloadHash())
		} else if service.GetOpsOpenAISafety(c) != nil {
			if isUpstreamFailoverError(err) {
				service.ClearOpsOpenAISafety(c)
			} else {
				h.recordOpenAISafetyIfMarked(c, apiKey, account, reqModel, sessionHashBody)
			}
		}
		forwardDurationMs := time.Since(forwardStart).Milliseconds()
		upstreamLatencyMs, _ := getContextInt64(c, service.OpsUpstreamLatencyMsKey)
		responseLatencyMs := forwardDurationMs
		if upstreamLatencyMs > 0 && forwardDurationMs > upstreamLatencyMs {
			responseLatencyMs = forwardDurationMs - upstreamLatencyMs
		}
		service.SetOpsLatencyMs(c, service.OpsResponseLatencyMsKey, responseLatencyMs)
		if result != nil && result.FirstTokenMs != nil {
			service.SetOpsLatencyMs(c, service.OpsTimeToFirstTokenMsKey, int64(*result.FirstTokenMs))
		}
		// #5148 对齐：错误返回携带的部分 result（流中断前上游已计量的 usage）照常
		// 入账；failover 错误恒定 result=nil，不会重复计费。
		submitResponsesUsage := func(res *service.OpenAIForwardResult) {
			if res == nil {
				return
			}
			stampOpenAIRequestedReasoningEffort(res, c)
			isComplete := err == nil && res.UsageComplete()
			userAgent := c.GetHeader("User-Agent")
			clientIP := ip.GetClientIP(c)
			requestPayloadHash := getRequestPayloadHash()
			inboundEndpoint := GetInboundEndpoint(c)
			upstreamEndpoint := resolveOpenAIUpstreamEndpoint(c, account, res)
			// 池请求按选中平台计量 user×platform 配额（尝试 ctx 携带 resolved 平台）；
			// 非池保持准入语义不变。
			quotaPlatform := service.QuotaPlatform(c.Request.Context(), apiKey)
			if isPoolAttempt {
				quotaPlatform = service.QuotaPlatform(attemptPolicy.AttemptCtx, apiKey)
			}
			sessionID := service.ExtractClientSessionID(c)
			cyberBlocked := service.GetOpsCyberPolicy(c) != nil
			channelUsageFields := clientRequestedUsageFields(c, attemptPolicy.Mapping, reqModel, res.UpstreamModel)
			h.submitOpenAIUsageRecordTask(c.Request.Context(), res, func(ctx context.Context) {
				if err := h.gatewayService.RecordUsage(ctx, &service.OpenAIRecordUsageInput{
					PricingSnapshot:    service.BillingPricingSnapshotFromContext(ctx),
					Result:             res,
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
					IsComplete:         &isComplete,
					ChannelUsageFields: channelUsageFields,
					PricingAt:          pricingAt,
					CyberBlocked:       cyberBlocked,
					NativeCompactionV2: nativeV2,
				}); err != nil {
					logger.L().With(
						zap.String("component", "handler.openai_gateway.responses"),
						zap.Int64("user_id", subject.UserID),
						zap.Int64("api_key_id", apiKey.ID),
						zap.Any("group_id", apiKey.GroupID),
						zap.String("model", reqModel),
						zap.Int64("account_id", account.ID),
					).Error("openai.record_usage_failed", zap.Error(err))
				}
			})
		}
		if err != nil {
			if failoverClientGone(c) || (result != nil && result.ClientDisconnect) {
				reqLog.Info("openai.client_disconnected",
					zap.Int64("account_id", account.ID),
					zap.Error(err),
				)
				submitResponsesUsage(result)
				return
			}
			if h.handleOpenAISessionRouteError(c, err, streamStarted) {
				submitResponsesUsage(result)
				return
			}
			if result != nil && result.ImageCount > 0 {
				reqLog.Warn("openai.forward_partial_error_with_image_result",
					zap.Int64("account_id", account.ID),
					zap.Int("image_count", result.ImageCount),
					zap.Error(err),
				)
			} else {
				var failoverErr *service.UpstreamFailoverError
				if errors.As(err, &failoverErr) {
					if failoverClientGone(c) {
						reqLog.Info("openai.failover_aborted_client_disconnected",
							zap.Int64("account_id", account.ID),
							zap.Int("upstream_status", failoverErr.StatusCode),
						)
						return
					}
					if !openAIForwardMayFailover(c, writerSizeBeforeForward, failoverErr) {
						if failoverErr.Reason != service.OpenAIRequestFilteredReason {
							h.gatewayService.ObserveOpenAIAccountHealthFailure(c.Request.Context(), account, err)
						}
						h.handleFailoverExhausted(c, failoverErr, true)
						return
					}
					// openAIForwardMayFailover 已确认写出的字节不含语义输出，
					// 但重试耗尽时仍须按已提交的 SSE 响应返回流内错误。
					if c.Writer.Written() {
						streamStarted = true
					}
					if failoverErr.ShouldReportAccountScheduleFailure() {
						h.gatewayService.ReportOpenAIAccountScheduleResult(account, openAIAccountScheduleModel(c, account, forwardModel, requireCompact, nil), false, nil, err)
					}
					if filteredSource != "" {
						// No same-account retry or further rotation, even for a
						// different retryable failure on the alternate.
						h.handleFailoverExhausted(c, failoverErr, streamStarted)
						return
					}
					if failoverErr.Reason == service.OpenAIRequestFilteredReason {
						filteredSource = h.gatewayService.OpenAIRequestFilteredHost(account)
						if !failoverErr.ShouldRetryNextAccount() || switchCount >= maxAccountSwitches || filteredSource == "" || streamStarted ||
							!service.OpenAIRequestFilteredReplaySafe(c, sessionHashBody) ||
							!h.gatewayService.PrepareOpenAIRequestFilteredRetry(selectionCtx, apiKey.GroupID, filteredSource, failedAccountIDs) {
							h.handleFailoverExhausted(c, failoverErr, streamStarted)
							return
						}
					}
					if !failoverErr.ShouldRetryNextAccount() || (account.Platform == service.PlatformOpenAI && !failoverErr.AllowsOpenAIAccountSwitch()) {
						h.handleFailoverExhausted(c, failoverErr, streamStarted)
						return
					}
					if openAIFirstOutputFailoverExhausted(h.cfg, failoverErr, &firstOutputTimeoutSwitchCount) {
						h.handleFailoverExhausted(c, failoverErr, streamStarted)
						return
					}
					// 池模式：同账号重试
					if failoverErr.RetryableOnSameAccount {
						retryLimit := effectiveSameAccountRetryLimit(failoverErr, account)
						if sameAccountRetryAllowed(failoverErr, sameAccountRetryCount[account.ID], retryLimit) {
							sameAccountRetryCount[account.ID]++
							c.Request = c.Request.WithContext(service.WithOpenAISessionRecovery(c.Request.Context(), account.ID, true))
							retryDelay := sameAccountRetryDelayFor(failoverErr, sameAccountRetryCount[account.ID])
							retryFields := appendUpstreamRetryAfterField([]zap.Field{
								zap.Int64("account_id", account.ID),
								zap.Int("upstream_status", failoverErr.StatusCode),
								zap.Int("retry_limit", sameAccountRetryLogLimit(failoverErr, retryLimit)),
								zap.Int("retry_count", sameAccountRetryCount[account.ID]),
								zap.Duration("retry_delay", retryDelay),
								zap.Duration("retry_budget_remaining", sameAccountRetryBudgetRemaining(failoverErr)),
							}, failoverErr)
							reqLog.Warn("openai.pool_mode_same_account_retry", retryFields...)
							select {
							case <-c.Request.Context().Done():
								return
							case <-time.After(retryDelay):
							}
							continue
						}
					}
					h.gatewayService.RecordOpenAIAccountSwitch()
					c.Request = c.Request.WithContext(service.WithOpenAISessionRecovery(c.Request.Context(), account.ID, false))
					failedAccountIDs[account.ID] = struct{}{}
					lastFailoverErr = failoverErr
					if switchCount >= maxAccountSwitches {
						h.handleFailoverExhausted(c, failoverErr, streamStarted)
						return
					}
					switchCount++
					if filteredSource != "" {
						// Never read, refresh or replace the caller's sticky binding
						// during alternate selection or post-slot admission.
						sessionHash = ""
						continue
					}
					if h.gatewayService.ShouldStopOpenAIOAuth429Failover(account, failoverErr, switchCount, &oauth429FailoverState) {
						h.handleFailoverExhausted(c, failoverErr, streamStarted)
						return
					}
					failoverSwitchFields := []zap.Field{
						zap.Int64("account_id", account.ID),
						zap.Int("upstream_status", failoverErr.StatusCode),
						zap.Int("switch_count", switchCount),
						zap.Int("max_switches", maxAccountSwitches),
					}
					if account.Proxy != nil {
						failoverSwitchFields = append(failoverSwitchFields,
							zap.Int64("proxy_id", account.Proxy.ID),
							zap.String("proxy_name", account.Proxy.Name),
							zap.String("proxy_host", account.Proxy.Host),
							zap.Int("proxy_port", account.Proxy.Port),
						)
					} else if account.ProxyID != nil {
						failoverSwitchFields = append(failoverSwitchFields, zap.Int64p("proxy_id", account.ProxyID))
					}
					failoverSwitchFields = appendUpstreamRetryAfterField(failoverSwitchFields, failoverErr)
					reqLog.Warn("openai.upstream_failover_switching", failoverSwitchFields...)
					continue
				}
				upstreamErrorAlreadyCommunicated := openAIForwardErrorAlreadyCommunicated(c, writerSizeBeforeForward, err)
				wroteFallback := false
				if !upstreamErrorAlreadyCommunicated {
					wroteFallback = h.ensureForwardErrorResponse(c, streamStarted)
				}
				fields := []zap.Field{
					zap.Int64("account_id", account.ID),
					zap.Bool("fallback_error_response_written", wroteFallback),
					zap.Bool("upstream_error_response_already_written", upstreamErrorAlreadyCommunicated),
					zap.Error(err),
				}
				if shouldLogOpenAIForwardFailureAsWarn(c, wroteFallback) {
					reqLog.Warn("openai.forward_failed", fields...)
				} else {
					reqLog.Error("openai.forward_failed", fields...)
				}
				// Cyber policy paths already own their dedicated usage record. A
				// non-cyber partial result falls through to the single normal
				// RecordUsage submission below with IsComplete=false.
				if result == nil || service.GetOpsCyberPolicy(c) != nil {
					if shouldReportOpenAIHTTPAccountFailure(c, err) {
						h.gatewayService.ReportOpenAIAccountScheduleResult(account, openAIAccountScheduleModel(c, account, forwardModel, requireCompact, result), false, nil, err)
					}
					return
				}
			}
		}
		if err != nil && !shouldReportOpenAIHTTPAccountFailure(c, err) {
			submitResponsesUsage(result)
			return
		}
		if result != nil {
			// 排除 spark 影子:其 codex_* 仅由 QueryUsage(/wham/usage bengalfox)更新(外审第7轮 P1)。
			if account.Type == service.AccountTypeOAuth && !account.IsShadow() {
				h.gatewayService.ApplyCodexUsageSnapshotFromResult(c.Request.Context(), account, result)
			}
			h.gatewayService.ReportOpenAIAccountScheduleResult(account, openAIAccountScheduleModel(c, account, forwardModel, requireCompact, result), openAIForwardSucceededForScheduling(err, result), result.FirstTokenMs, err)
		} else {
			h.gatewayService.ReportOpenAIAccountScheduleResult(account, openAIAccountScheduleModel(c, account, forwardModel, requireCompact, result), openAIForwardSucceededForScheduling(err, result), nil, err)
		}

		submitResponsesUsage(result)
		reqLog.Debug("openai.request_completed",
			zap.Int64("account_id", account.ID),
			zap.Int("switch_count", switchCount),
		)
		return
	}
}

func shouldSkipOpenAIAccountFailureReport(c *gin.Context, err error) bool {
	if err == nil {
		return false
	}
	if service.IsOpsRequestScopedError(c) || service.HasOpsClientBusinessLimited(c) || service.IsReasoningEffortPolicyDenied(err) {
		return true
	}
	var fastBlocked *service.OpenAIFastBlockedError
	return errors.As(err, &fastBlocked)
}

func isOpenAILegacyCompactPath(c *gin.Context) bool {
	return service.IsOpenAIResponsesCompactPath(c)
}

func validFilteredAlternate(s *service.OpenAIGatewayService, account *service.Account, source string, excluded map[int64]struct{}) bool {
	if account == nil {
		return false
	}
	_, failed := excluded[account.ID]
	host := s.OpenAIRequestFilteredHost(account)
	return !failed && host != "" && host != source
}

// isBareOpenAIResponsesPath 仅匹配裸 /responses 端点（无 /compact 等子路径），
// body-signal 提升只允许发生在这里，避免误伤 /responses/{id}/... 形态的请求。
func isBareOpenAIResponsesPath(c *gin.Context) bool {
	if c == nil || c.Request == nil || c.Request.URL == nil {
		return false
	}
	normalizedPath := strings.TrimRight(c.Request.URL.Path, "/")
	switch normalizedPath {
	case EndpointResponses, "/openai/v1/responses", "/responses", "/backend-api/codex/responses":
		return true
	default:
		return false
	}
}

func isOpenAIRemoteCompactionV2Request(body []byte) bool {
	stream, valid := parseOpenAICompatibleStream(body)
	return valid && stream && service.HasCompactionTriggerInInput(body)
}

// normalizeOpenAIResponsesCompactRequest keeps Codex remote compaction v2 on
// its native streaming /responses wire and preserves the legacy body-signal
// promotion for non-streaming requests.
// 返回归一化后的 body；ok=false 表示错误响应已写出，调用方应直接 return。
func (h *OpenAIGatewayHandler) normalizeOpenAIResponsesCompactRequest(c *gin.Context, reqLog *zap.Logger, body []byte) ([]byte, bool) {
	isCompactRequest := isOpenAILegacyCompactPath(c)
	if !isCompactRequest && isBareOpenAIResponsesPath(c) && service.HasCompactionTriggerInInput(body) {
		if normalized, changed, err := service.NormalizeCompactionTriggerInputOrder(body); err != nil {
			reqLog.Warn("codex.remote_compact.trigger_order_normalization_failed", zap.Error(err))
		} else if changed {
			body = normalized
		}
		if isOpenAIRemoteCompactionV2Request(body) {
			return body, true
		}
		c.Request.URL.Path = strings.TrimRight(c.Request.URL.Path, "/") + "/compact"
		isCompactRequest = true
		clientStream := gjson.GetBytes(body, "stream").Bool()
		if clientStream {
			service.MarkOpenAICompactClientStream(c)
		}
		reqLog.Info("codex.remote_compact.detected_body_signal", zap.Bool("client_stream", clientStream))
	}
	if !isCompactRequest {
		return body, true
	}
	if compactSeed := strings.TrimSpace(gjson.GetBytes(body, "prompt_cache_key").String()); compactSeed != "" {
		c.Set(service.OpenAICompactSessionSeedKeyForTest(), compactSeed)
	}
	normalizedCompactBody, normalizedCompact, compactErr := service.NormalizeOpenAICompactRequestBodyForTest(body)
	if compactErr != nil {
		h.errorResponse(c, http.StatusBadRequest, "invalid_request_error", "Failed to normalize compact request body")
		return nil, false
	}
	if normalizedCompact {
		body = normalizedCompactBody
	}
	return body, true
}

func (h *OpenAIGatewayHandler) logOpenAIRemoteCompactOutcome(c *gin.Context, startedAt time.Time) {
	if !isOpenAILegacyCompactPath(c) {
		return
	}

	var (
		ctx    = context.Background()
		path   string
		status int
	)
	if c != nil {
		if c.Request != nil {
			ctx = c.Request.Context()
			if c.Request.URL != nil {
				path = strings.TrimSpace(c.Request.URL.Path)
			}
		}
		if c.Writer != nil {
			status = c.Writer.Status()
		}
	}

	outcome := "failed"
	if status >= 200 && status < 300 {
		outcome = "succeeded"
	}
	// compact 心跳提交后失败的 wire 状态码固化为 200，真实结局以流内错误
	// 标记为准（response.failed 降级路径会 MarkOpsStreamError）。
	if outcome == "succeeded" && c != nil {
		if _, hasStreamErr := service.GetOpsStreamError(c); hasStreamErr {
			outcome = "failed"
		}
	}
	latencyMs := time.Since(startedAt).Milliseconds()
	if latencyMs < 0 {
		latencyMs = 0
	}

	fields := []zap.Field{
		zap.String("component", "handler.openai_gateway.responses"),
		zap.Bool("remote_compact", true),
		zap.String("compact_outcome", outcome),
		zap.Int("status_code", status),
		zap.Int64("latency_ms", latencyMs),
		zap.String("path", path),
		zap.Bool("force_codex_cli", h != nil && h.cfg != nil && h.cfg.Gateway.ForceCodexCLI),
	}

	if c != nil {
		if userAgent := strings.TrimSpace(c.GetHeader("User-Agent")); userAgent != "" {
			fields = append(fields, zap.String("request_user_agent", userAgent))
		}
		if v, ok := c.Get(opsModelKey); ok {
			if model, ok := v.(string); ok && strings.TrimSpace(model) != "" {
				fields = append(fields, zap.String("request_model", strings.TrimSpace(model)))
			}
		}
		if v, ok := c.Get(opsAccountIDKey); ok {
			if accountID, ok := v.(int64); ok && accountID > 0 {
				fields = append(fields, zap.Int64("account_id", accountID))
			}
		}
		if c.Writer != nil {
			if upstreamRequestID := strings.TrimSpace(c.Writer.Header().Get("x-request-id")); upstreamRequestID != "" {
				fields = append(fields, zap.String("upstream_request_id", upstreamRequestID))
			} else if upstreamRequestID := strings.TrimSpace(c.Writer.Header().Get("X-Request-Id")); upstreamRequestID != "" {
				fields = append(fields, zap.String("upstream_request_id", upstreamRequestID))
			}
		}
	}

	log := logger.FromContext(ctx).With(fields...)
	if outcome == "succeeded" {
		log.Info("codex.remote_compact.succeeded")
		return
	}
	log.Warn("codex.remote_compact.failed")
}

// Messages handles Anthropic Messages API requests routed to OpenAI platform.
// POST /v1/messages (when group platform is OpenAI)
func (h *OpenAIGatewayHandler) Messages(c *gin.Context) {
	beginGatewayOutboundObservation(c)
	streamStarted := false
	defer h.recoverAnthropicMessagesPanic(c, &streamStarted)

	requestStart := time.Now()

	apiKey, ok := middleware2.GetAPIKeyFromContext(c)
	if !ok {
		h.anthropicErrorResponse(c, http.StatusUnauthorized, "authentication_error", "Invalid API key")
		return
	}

	subject, ok := middleware2.GetAuthSubjectFromContext(c)
	if !ok {
		h.anthropicErrorResponse(c, http.StatusInternalServerError, "api_error", "User context not found")
		return
	}
	disconnectLifecycle := startClientDisconnectRiskLifecycle(c, h.clientDisconnectRisk, subject.UserID, apiKey.ID, "openai_anthropic_messages")
	defer disconnectLifecycle.Neutral(c.Request.Context())
	reqLog := requestLogger(
		c,
		"handler.openai_gateway.messages",
		zap.Int64("user_id", subject.UserID),
		zap.Int64("api_key_id", apiKey.ID),
		zap.Any("group_id", apiKey.GroupID),
	)

	// 检查分组是否允许 /v1/messages 调度
	if !allowOpenAICompatibleMessagesDispatch(c, apiKey) {
		h.anthropicErrorResponse(c, http.StatusForbidden, "permission_error",
			"This group does not allow /v1/messages dispatch")
		return
	}

	if !h.ensureResponsesDependencies(c, reqLog) {
		return
	}

	body, err := readLenientJSONRequestBodyWithPrealloc(c.Request, h.cfg)
	if err != nil {
		if handleRequestBodyReadError(c, reqLog, err) {
			return
		}
		status, message := requestBodyReadFailure(reqLog, c.Request, err)
		h.anthropicErrorResponse(c, status, "invalid_request_error", message)
		return
	}
	if len(body) == 0 {
		h.anthropicErrorResponse(c, http.StatusBadRequest, "invalid_request_error", "Request body is empty")
		return
	}

	if !gjson.ValidBytes(body) {
		logRequestBodyParseFailure(reqLog, body, nil)
		h.anthropicErrorResponse(c, http.StatusBadRequest, "invalid_request_error", "Failed to parse request body")
		return
	}

	modelResult := gjson.GetBytes(body, "model")
	if !modelResult.Exists() || modelResult.Type != gjson.String || modelResult.String() == "" {
		h.anthropicErrorResponse(c, http.StatusBadRequest, "invalid_request_error", "model is required")
		return
	}
	reqModel := modelResult.String()
	ensureCompositeTargetPlatform(c, apiKey, reqModel)
	if !openAICompatibleTextTargetAllowed(c, apiKey, reqModel) {
		h.anthropicErrorResponse(c, http.StatusBadRequest, "invalid_request_error", "Model is not supported by this OpenAI-compatible endpoint for composite groups")
		return
	}
	bindOpenAIReasoningEffortPolicyForMessagesRequest(c, apiKey, body)
	preferredMappedModel := resolveOpenAIMessagesDispatchMappedModel(c, apiKey, reqModel)
	reqStream := gjson.GetBytes(body, "stream").Bool()

	reqLog = reqLog.With(zap.String("model", reqModel), zap.Bool("stream", reqStream))

	setOpsRequestContext(c, reqModel, reqStream)
	setOpsEndpointContext(c, "", int16(service.RequestTypeFromLegacy(reqStream, false)))

	if decision := h.checkSecurityAudit(c, reqLog, apiKey, subject, service.ContentModerationProtocolAnthropicMessages, reqModel, body); decision != nil && !decision.AllowNextStage {
		h.anthropicSecurityAuditError(c, decision)
		return
	}
	if resolved, err := h.resolveProviderFilesForInference(c, apiKey, body, service.APIProtocolAnthropic); err != nil {
		h.providerFilesError(c, err)
		return
	} else {
		body = resolved
	}

	// 解析渠道级模型映射
	channelMappingMsg, _ := h.gatewayService.ResolveChannelMappingAndRestrict(c.Request.Context(), apiKey.GroupID, reqModel)
	// composite 账号池请求：composite 作用域的渠道查找会跨平台行匹配（无 resolved
	// 平台），映射/限制不可靠。平台作用域映射/限制在账号选定后按选中平台解析，
	// 非池请求保持原语义。
	if compositePoolAttemptPolicyApplies(c, apiKey) {
		channelMappingMsg = service.ChannelMappingResult{MappedModel: reqModel}
	}
	mappedBodyForMessages := newOpenAIModelMappedBodyCache(body, h.gatewayService.ReplaceModelInBody)
	// Schedule by the channel-mapped model, as the Responses and Chat Completions
	// paths do: the forwarded body carries that model, so account model filters
	// must judge it rather than the client's alias.
	routingModel := service.NormalizeOpenAICompatRequestedModel(openAIChannelForwardModel(channelMappingMsg, reqModel))

	// 绑定错误透传服务，允许 service 层在非 failover 错误场景复用规则。
	if h.errorPassthroughService != nil {
		service.BindErrorPassthroughService(c, h.errorPassthroughService)
	}

	subscription, _ := middleware2.GetSubscriptionFromContext(c)
	requestPlatform := openAICompatibleRequestPlatform(c.Request.Context(), apiKey)

	service.SetOpsLatencyMs(c, service.OpsAuthLatencyMsKey, time.Since(requestStart).Milliseconds())
	routingStart := time.Now()

	userReleaseFunc, acquired := h.acquireResponsesUserSlot(c, subject.UserID, subject.Concurrency, &streamStarted, reqLog)
	if !acquired {
		return
	}
	if userReleaseFunc != nil {
		defer userReleaseFunc()
	}

	if err := h.billingCacheService.CheckBillingEligibility(c.Request.Context(), apiKey.User, apiKey, apiKey.Group, subscription, service.QuotaPlatform(c.Request.Context(), apiKey)); err != nil {
		reqLog.Info("openai_messages.billing_eligibility_check_failed", zap.Error(err))
		status, code, message, retryAfter := billingErrorDetails(err)
		applyBillingQuotaHeaders(c, err, retryAfter)
		h.anthropicStreamingAwareError(c, status, code, message, streamStarted)
		return
	}

	// 余额模式在途预留（与计费同口径估算；计费任务扣减余额缓存后才释放）。
	inflightDone, inflightErr := reserveInflightBalance(c, h.billingCacheService, h.gatewayService, apiKey, subscription, tokenInflightEstimate(service.ContentModerationProtocolAnthropicMessages, reqModel, body))
	if inflightErr != nil {
		status, code, message, retryAfter := billingErrorDetails(inflightErr)
		if retryAfter > 0 {
			c.Header("Retry-After", strconv.Itoa(retryAfter))
		}
		h.anthropicStreamingAwareError(c, status, code, message, streamStarted)
		return
	}
	defer inflightDone()

	sessionHash := h.gatewayService.GenerateSessionHash(c, body)
	promptCacheKey := h.gatewayService.ExtractSessionID(c, body)
	sessionHash, promptCacheKey = resolveOpenAIMessagesMetadataSession(c, sessionHash, promptCacheKey, reqModel, body)
	if h.rejectIfCyberSessionBlocked(c, apiKey, body, reqModel, cyberBlockFormatAnthropic) {
		return
	}

	maxAccountSwitches := h.maxAccountSwitches
	switchCount := 0
	profitVetoCount := 0
	failedAccountIDs := make(map[int64]struct{})
	sameAccountRetryCount := make(map[int64]int)
	var lastFailoverErr *service.UpstreamFailoverError
	var oauth429FailoverState service.OpenAIOAuth429FailoverState
	effectiveMappedModel := preferredMappedModel

	// 分组利润控制：Messages 文本入口同样请求级装门并固定 pricingAt。
	msgPricingCtx, pricingAt := h.gatewayService.WithOpenAIRequestPricingContext(c.Request.Context(), apiKey.GroupID)
	if requestPlatform == service.PlatformOpenAI {
		msgPricingCtx = service.WithOpenAIClientRestriction(msgPricingCtx, c, body)
	}
	c.Request = c.Request.WithContext(msgPricingCtx)

	// composite 账号池 per-attempt 平台策略状态：被配额/渠道限制拒绝的平台记入
	// deniedPlatforms，重选时以 filtered candidate ctx 传 selector 做整平台 mask；
	// 原请求 ctx 的候选池 immutable，不把选中账号写回。非池请求恒不生效。
	poolDenials := newCompositePoolPlatformDenials()
	var lastPolicyFailure compositePoolAttemptPolicyFailure

	for {
		if failoverClientGone(c) {
			return
		}
		currentRoutingModel := routingModel
		if effectiveMappedModel != "" {
			currentRoutingModel = effectiveMappedModel
		}
		reqLog.Debug("openai_messages.account_selecting", zap.Int("excluded_account_count", len(failedAccountIDs)))
		selectionCtx, _ := compositePoolSelectionRetryContext(c.Request.Context(), poolDenials)
		selection, scheduleDecision, err := h.gatewayService.SelectAccountWithSchedulerForCapability(
			selectionCtx,
			apiKey.GroupID,
			"", // no previous_response_id
			sessionHash,
			currentRoutingModel,
			failedAccountIDs,
			service.OpenAIUpstreamTransportAny,
			service.OpenAIEndpointCapabilityChatCompletions,
			false,
			false,
			true,
			requestPlatform,
		)
		if err != nil {
			if failoverClientGone(c) {
				reqLog.Info("openai_messages.account_select_aborted_client_disconnected", zap.Error(err))
				return
			}
			if h.handleOpenAISessionRouteError(c, err, streamStarted) {
				return
			}
			var clientPolicyErr *service.CodexClientRestrictionError
			if errors.As(err, &clientPolicyErr) {
				service.MarkOpsClientBusinessLimited(c, service.OpsClientBusinessLimitedReasonLocalPolicyDenied)
				h.anthropicStreamingAwareError(c, http.StatusForbidden, "permission_error", clientPolicyErr.Error(), streamStarted)
				return
			}
			if errors.Is(err, service.ErrOpenAIOAuthSessionAccessDenied) {
				h.anthropicStreamingAwareError(c, http.StatusForbidden, "permission_error", "This OpenAI OAuth account is restricted to authorized API key groups.", streamStarted)
				return
			}
			reqLog.Warn("openai_messages.account_select_failed",
				zap.Error(openAICompatibleSelectionErrorForLog(err, requestPlatform)),
				zap.Int("excluded_account_count", len(failedAccountIDs)),
			)
			if len(failedAccountIDs) == 0 {
				if err != nil {
					cls := classifyOpenAICompatibleNoAccountErrorFromGin(c, h.gatewayService, apiKey, currentRoutingModel, reqModel)
					cls = customizeCompositeNoAccountResponse(c, apiKey, err, cls)
					if !cls.ModelNotFound {
						markOpsRoutingCapacityLimitedIfNoAvailable(c, err)
					}
					h.anthropicStreamingAwareError(c, cls.Status, cls.ErrType, cls.Message, streamStarted)
					return
				}
			} else {
				if lastFailoverErr != nil {
					h.handleAnthropicFailoverExhausted(c, lastFailoverErr, streamStarted)
				} else if lastPolicyFailure.denied() {
					respondCompositePoolAttemptPolicyFailure(c, lastPolicyFailure, func(cc *gin.Context, status int, code, message string) {
						h.anthropicStreamingAwareError(cc, status, code, message, streamStarted)
					})
				} else {
					h.anthropicStreamingAwareError(c, http.StatusBadGateway, "api_error", "Upstream request failed", streamStarted)
				}
				return
			}
		}
		if selection == nil || selection.Account == nil {
			cls := classifyOpenAICompatibleNoAccountErrorFromGin(c, h.gatewayService, apiKey, currentRoutingModel, reqModel)
			cls = customizeCompositeNoAccountResponse(c, apiKey, nil, cls)
			if !cls.ModelNotFound {
				markOpsRoutingCapacityLimited(c)
			}
			h.anthropicStreamingAwareError(c, cls.Status, cls.ErrType, cls.Message, streamStarted)
			return
		}
		account := selection.Account
		sessionHash = ensureOpenAIPoolModeSessionHash(sessionHash, account)
		reqLog.Debug("openai_messages.account_selected", zap.Int64("account_id", account.ID), zap.String("account_name", account.Name))
		_ = scheduleDecision
		setOpsSelectedAccount(c, account.ID, account.Platform)

		// composite 账号池 per-attempt 平台策略：对实际选中平台补做 user×platform
		// 配额预检与渠道映射/限制（准入 CheckBillingEligibility 时池没有 resolved
		// 平台、这两个维度被跳过；不得只后扣不预检）。检查为纯读，不写 RPM/计数。
		// deny 不占并发槽：无状态请求记 deniedPlatforms 后按 masked 候选池整平台
		// 重选；候选全部被业务限制时按原语义终止，不误报 model unsupported。
		// （messages 循环无 previous_response_id，无 pinned 分支。）
		attemptPolicyMsg := compositePoolAttemptPolicy{AttemptCtx: c.Request.Context(), Mapping: channelMappingMsg}
		poolMessagesBody := body
		isPoolAttemptMsg := false
		if compositePoolAttemptPolicyApplies(c, apiKey) {
			attemptPolicyMsg = evaluateCompositePoolAttemptPolicy(
				c.Request.Context(), h.billingCacheService, h.gatewayService, apiKey, subscription, account, reqModel, false)
			isPoolAttemptMsg = true
			if attemptPolicyMsg.Failure.denied() {
				releaseCompositePoolSelection(selection)
				if attemptPolicyMsg.Failure.deniesPlatform() {
					poolDenials.deny(account.Platform)
				}
				lastPolicyFailure = attemptPolicyMsg.Failure
				// 同时排除该账号：下一轮 masked ctx 下 sticky 层对 excluded 账号
				// 提前返回（不 clear），不清掉原 sticky 粘性绑定。
				failedAccountIDs[account.ID] = struct{}{}
				_, ok := compositePoolSelectionRetryContext(c.Request.Context(), poolDenials)
				if !ok {
					respondCompositePoolAttemptPolicyFailure(c, attemptPolicyMsg.Failure, func(cc *gin.Context, status int, code, message string) {
						h.anthropicStreamingAwareError(cc, status, code, message, streamStarted)
					})
					return
				}
				continue
			}
			policyBody, _, policyErr := applyCompositePoolMessagesReasoningEffortPolicy(c, apiKey, account, body)
			if policyErr != nil {
				releaseCompositePoolSelection(selection)
				respondOpenAIReasoningEffortPolicyError(c, policyErr, func(cc *gin.Context, status int, code, message string) {
					h.anthropicStreamingAwareError(cc, status, code, message, streamStarted)
				})
				return
			}
			poolMessagesBody = policyBody
		}

		accountReleaseFunc, slotResult := h.acquireResponsesAccountSlot(c, apiKey.GroupID, sessionHash, selection, reqStream, &streamStarted, reqLog)
		if slotResult == openAISlotAcquireProfitVetoed {
			// 利润终检否决：排除该账号重新选号，全池耗尽由下一轮选号报错；
			// 否决次数达上限则直接终止，避免排队抢槽后才终检的延迟放大。
			if !recordOpenAIProfitVeto(failedAccountIDs, account.ID, &profitVetoCount) {
				h.handleOpenAIProfitVetoExhausted(c, streamStarted, reqLog, profitVetoCount)
				return
			}
			continue
		}
		if slotResult != openAISlotAcquireOK {
			return
		}

		service.SetOpsLatencyMs(c, service.OpsRoutingLatencyMsKey, time.Since(routingStart).Milliseconds())
		forwardStart := time.Now()

		defaultMappedModel := strings.TrimSpace(effectiveMappedModel)
		// 应用渠道模型映射到请求体；池请求按选中平台的渠道映射从 canonical body
		// 派生本次 attempt 的 body：公开模型 → 选中平台渠道映射 → 账号 model_mapping。
		forwardBody := mappedBodyForMessages(attemptPolicyMsg.Mapping.Mapped, attemptPolicyMsg.Mapping.MappedModel)
		if isPoolAttemptMsg {
			forwardBody = openAIModelMappedBody(poolMessagesBody, attemptPolicyMsg.Mapping.Mapped, attemptPolicyMsg.Mapping.MappedModel, h.gatewayService.ReplaceModelInBody)
		}
		writerSizeBeforeForward := service.OpenAICompactKeepaliveAdjustedWrittenSize(c)
		result, err := func() (*service.OpenAIForwardResult, error) {
			defer func() {
				if accountReleaseFunc != nil {
					accountReleaseFunc()
				}
			}()
			// 池请求的 attempt 局部 ctx 携带选中平台：forward 内渠道定价作用域与
			// 计费 QuotaPlatform 跟随实际平台，不写回 c.Request。
			forwardCtx := c.Request.Context()
			if isPoolAttemptMsg {
				forwardCtx = attemptPolicyMsg.AttemptCtx
			}
			forwardCtx = compositePoolReasoningEffortContext(forwardCtx, c, apiKey, account, body, true)
			return h.gatewayService.ForwardAsAnthropic(forwardCtx, c, account, forwardBody, promptCacheKey, defaultMappedModel)
		}()
		var cyberBlockBodyMsg []byte
		if service.GetOpsCyberPolicy(c) != nil {
			cyberBlockBodyMsg = body
		}
		h.recordCyberPolicyIfMarked(c, apiKey, account, subscription, reqModel, err != nil && result == nil, cyberBlockBodyMsg, clientRequestedUsageFields(c, attemptPolicyMsg.Mapping, reqModel, ""), service.HashUsageRequestPayload(body))
		if service.GetOpsCyberPolicy(c) == nil && service.GetOpsOpenAISafety(c) != nil {
			if isUpstreamFailoverError(err) {
				service.ClearOpsOpenAISafety(c)
			} else {
				h.recordOpenAISafetyIfMarked(c, apiKey, account, reqModel, body)
			}
		}
		forwardDurationMs := time.Since(forwardStart).Milliseconds()
		upstreamLatencyMs, _ := getContextInt64(c, service.OpsUpstreamLatencyMsKey)
		responseLatencyMs := forwardDurationMs
		if upstreamLatencyMs > 0 && forwardDurationMs > upstreamLatencyMs {
			responseLatencyMs = forwardDurationMs - upstreamLatencyMs
		}
		service.SetOpsLatencyMs(c, service.OpsResponseLatencyMsKey, responseLatencyMs)
		if result != nil && result.FirstTokenMs != nil {
			service.SetOpsLatencyMs(c, service.OpsTimeToFirstTokenMsKey, int64(*result.FirstTokenMs))
		}
		// Forward 与错误一起返回的部分结果：流中断/客户端断开排水前上游已计量的
		// usage 照常入账，避免上游已产生消耗的请求完全漏记（#5148，对齐 anthropic
		// 网关同名修复）。failover 错误恒定 result=nil，不会重复计费。
		submitMessagesUsage := func(res *service.OpenAIForwardResult) {
			if res == nil {
				return
			}
			stampOpenAIRequestedReasoningEffort(res, c)
			isComplete := err == nil && res.UsageComplete()
			userAgent := c.GetHeader("User-Agent")
			clientIP := ip.GetClientIP(c)
			requestPayloadHash := service.HashUsageRequestPayload(body)
			inboundEndpoint := GetInboundEndpoint(c)
			upstreamEndpoint := resolveOpenAIUpstreamEndpoint(c, account, res)
			// 池请求按选中平台计量 user×platform 配额（尝试 ctx 携带 resolved 平台）；
			// 非池保持准入语义不变。
			quotaPlatform := service.QuotaPlatform(c.Request.Context(), apiKey)
			if isPoolAttemptMsg {
				quotaPlatform = service.QuotaPlatform(attemptPolicyMsg.AttemptCtx, apiKey)
			}
			sessionID := service.ExtractClientSessionID(c)
			cyberBlocked := service.GetOpsCyberPolicy(c) != nil
			channelUsageFields := clientRequestedUsageFields(c, attemptPolicyMsg.Mapping, reqModel, res.UpstreamModel)
			h.submitOpenAIUsageRecordTask(c.Request.Context(), res, func(ctx context.Context) {
				if err := h.gatewayService.RecordUsage(ctx, &service.OpenAIRecordUsageInput{
					PricingSnapshot:    service.BillingPricingSnapshotFromContext(ctx),
					Result:             res,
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
					IsComplete:         &isComplete,
					ChannelUsageFields: channelUsageFields,
					PricingAt:          pricingAt,
					CyberBlocked:       cyberBlocked,
				}); err != nil {
					logger.L().With(
						zap.String("component", "handler.openai_gateway.messages"),
						zap.Int64("user_id", subject.UserID),
						zap.Int64("api_key_id", apiKey.ID),
						zap.Any("group_id", apiKey.GroupID),
						zap.String("model", reqModel),
						zap.Int64("account_id", account.ID),
					).Error("openai_messages.record_usage_failed", zap.Error(err))
				}
			})
		}
		if err != nil {
			if failoverClientGone(c) || h.handleOpenAISessionRouteError(c, err, streamStarted) {
				submitMessagesUsage(result)
				return
			}
			if result != nil && result.ImageCount > 0 {
				reqLog.Warn("openai_messages.forward_partial_error_with_image_result",
					zap.Int64("account_id", account.ID),
					zap.Int("image_count", result.ImageCount),
					zap.Error(err),
				)
			} else {
				var failoverErr *service.UpstreamFailoverError
				if errors.As(err, &failoverErr) {
					if failoverClientGone(c) {
						reqLog.Info("openai_messages.failover_aborted_client_disconnected",
							zap.Int64("account_id", account.ID),
							zap.Int("upstream_status", failoverErr.StatusCode),
						)
						return
					}
					if !openAIForwardMayFailover(c, writerSizeBeforeForward, failoverErr) {
						h.gatewayService.ObserveOpenAIAccountHealthFailure(c.Request.Context(), account, err)
						h.handleAnthropicFailoverExhausted(c, failoverErr, true)
						return
					}
					// Only keepalive bytes were written, so failover may continue, but
					// every later error must be written as an SSE event.
					if c.Writer.Written() {
						streamStarted = true
					}
					if failoverErr.ShouldReportAccountScheduleFailure() {
						h.gatewayService.ReportOpenAIAccountScheduleResult(account, openAIAccountScheduleModel(c, account, currentRoutingModel, false, nil), false, nil, err)
					}
					if !failoverErr.ShouldRetryNextAccount() || (account.Platform == service.PlatformOpenAI && !failoverErr.AllowsOpenAIAccountSwitch()) {
						h.handleAnthropicFailoverExhausted(c, failoverErr, streamStarted)
						return
					}
					// 池模式：同账号重试
					if failoverErr.RetryableOnSameAccount {
						retryLimit := effectiveSameAccountRetryLimit(failoverErr, account)
						if sameAccountRetryAllowed(failoverErr, sameAccountRetryCount[account.ID], retryLimit) {
							sameAccountRetryCount[account.ID]++
							c.Request = c.Request.WithContext(service.WithOpenAISessionRecovery(c.Request.Context(), account.ID, true))
							retryDelay := sameAccountRetryDelayFor(failoverErr, sameAccountRetryCount[account.ID])
							retryFields := appendUpstreamRetryAfterField([]zap.Field{
								zap.Int64("account_id", account.ID),
								zap.Int("upstream_status", failoverErr.StatusCode),
								zap.Int("retry_limit", sameAccountRetryLogLimit(failoverErr, retryLimit)),
								zap.Int("retry_count", sameAccountRetryCount[account.ID]),
								zap.Duration("retry_delay", retryDelay),
								zap.Duration("retry_budget_remaining", sameAccountRetryBudgetRemaining(failoverErr)),
							}, failoverErr)
							reqLog.Warn("openai_messages.pool_mode_same_account_retry", retryFields...)
							select {
							case <-c.Request.Context().Done():
								return
							case <-time.After(retryDelay):
							}
							continue
						}
					}
					h.gatewayService.RecordOpenAIAccountSwitch()
					c.Request = c.Request.WithContext(service.WithOpenAISessionRecovery(c.Request.Context(), account.ID, false))
					failedAccountIDs[account.ID] = struct{}{}
					lastFailoverErr = failoverErr
					if switchCount >= maxAccountSwitches {
						h.handleAnthropicFailoverExhausted(c, failoverErr, streamStarted)
						return
					}
					switchCount++
					if h.gatewayService.ShouldStopOpenAIOAuth429Failover(account, failoverErr, switchCount, &oauth429FailoverState) {
						h.handleAnthropicFailoverExhausted(c, failoverErr, streamStarted)
						return
					}
					switchFields := appendUpstreamRetryAfterField([]zap.Field{
						zap.Int64("account_id", account.ID),
						zap.Int("upstream_status", failoverErr.StatusCode),
						zap.Int("switch_count", switchCount),
						zap.Int("max_switches", maxAccountSwitches),
					}, failoverErr)
					reqLog.Warn("openai_messages.upstream_failover_switching", switchFields...)
					continue
				}
				if result != nil && result.ClientDisconnect {
					reqLog.Info("openai_messages.client_disconnected",
						zap.Int64("account_id", account.ID),
						zap.Error(err),
					)
				} else {
					wroteFallback := h.ensureAnthropicErrorResponse(c, streamStarted)
					reqLog.Warn("openai_messages.forward_failed",
						zap.Int64("account_id", account.ID),
						zap.Bool("fallback_error_response_written", wroteFallback),
						zap.Error(err),
					)
				}
				// Record partial non-cyber usage below with is_complete=false.
				if result == nil || service.GetOpsCyberPolicy(c) != nil {
					if (result == nil || !result.ClientDisconnect) && shouldReportOpenAIHTTPAccountFailure(c, err) {
						h.gatewayService.ReportOpenAIAccountScheduleResult(account, openAIAccountScheduleModel(c, account, currentRoutingModel, false, result), false, nil, err)
					}
					return
				}
			}
		}
		if err != nil && !shouldReportOpenAIHTTPAccountFailure(c, err) {
			submitMessagesUsage(result)
			return
		}
		if result != nil {
			h.gatewayService.ReportOpenAIAccountScheduleResult(account, openAIAccountScheduleModel(c, account, currentRoutingModel, false, result), openAIForwardSucceededForScheduling(err, result), result.FirstTokenMs, err)
		} else {
			h.gatewayService.ReportOpenAIAccountScheduleResult(account, openAIAccountScheduleModel(c, account, currentRoutingModel, false, result), openAIForwardSucceededForScheduling(err, result), nil, err)
		}

		submitMessagesUsage(result)
		reqLog.Debug("openai_messages.request_completed",
			zap.Int64("account_id", account.ID),
			zap.Int("switch_count", switchCount),
		)
		return
	}
}

func resolveOpenAIMessagesMetadataSession(c *gin.Context, sessionHash, promptCacheKey, reqModel string, body []byte) (string, string) {
	// Anthropic metadata.user_id 只作为账号粘性信号。上游 GPT/Codex 缓存键
	// 交给 ForwardAsAnthropic 从 cache_control 或完整消息 digest 派生，避免
	// 固定 metadata key 压住后续 turn 的缓存滚动。
	//
	// Claude Code 的 X-Claude-Code-Session-Id 是比 body content fallback 更稳定的
	// 会话边界，但它只用于本地账号粘性；不要把它提升为 prompt_cache_key 或上游
	// session_id，否则会改变现有 Messages→Codex 缓存滚动语义。
	if promptCacheKey == "" {
		if claudeSessionID := service.ClaudeCodeSessionIDFromHeader(c); claudeSessionID != "" {
			return service.DeriveSessionHashFromSeed(service.ScopeOpenAISchedulingSeed(c, claudeSessionID)), promptCacheKey
		}
	}
	if sessionHash != "" {
		return sessionHash, promptCacheKey
	}
	if userID := strings.TrimSpace(gjson.GetBytes(body, "metadata.user_id").String()); userID != "" {
		seed := reqModel + "-" + userID
		sessionHash = service.DeriveSessionHashFromSeed(service.ScopeOpenAISchedulingSeed(c, seed))
	}
	return sessionHash, promptCacheKey
}

// anthropicErrorResponse writes an error in Anthropic Messages API format.
func (h *OpenAIGatewayHandler) anthropicErrorResponse(c *gin.Context, status int, errType, message string) {
	c.JSON(status, gin.H{
		"type": "error",
		"error": gin.H{
			"type":    errType,
			"message": message,
		},
	})
}

// anthropicStreamingAwareError handles errors that may occur during streaming,
// using Anthropic SSE error format.
func (h *OpenAIGatewayHandler) anthropicStreamingAwareError(c *gin.Context, status int, errType, message string, streamStarted bool) {
	if streamStarted {
		flusher, ok := c.Writer.(http.Flusher)
		if ok {
			errPayload, _ := json.Marshal(gin.H{
				"type": "error",
				"error": gin.H{
					"type":    errType,
					"message": message,
				},
			})
			fmt.Fprintf(c.Writer, "event: error\ndata: %s\n\n", errPayload) //nolint:errcheck
			flusher.Flush()
		}
		return
	}
	h.anthropicErrorResponse(c, status, errType, message)
}

// handleAnthropicFailoverExhausted maps upstream failover errors to Anthropic format.
func (h *OpenAIGatewayHandler) handleAnthropicFailoverExhausted(c *gin.Context, failoverErr *service.UpstreamFailoverError, streamStarted bool) {
	if failoverErr != nil {
		applyRateLimitRetryAfter(c, failoverErr, h.cfg)
	}
	if failoverErr != nil && failoverErr.IsCredentialFailure() {
		status, message := credentialFailoverClientResponse(failoverErr)
		h.anthropicStreamingAwareError(c, status, "api_error", message, streamStarted)
		return
	}
	if failoverErr != nil && failoverErr.IsOpenAICapacityShed() && strings.TrimSpace(failoverErr.ClientMessage) != "" {
		status := failoverErr.ClientStatusCode
		if status <= 0 {
			status = http.StatusServiceUnavailable
		}
		h.anthropicStreamingAwareError(c, status, "api_error", failoverErr.ClientMessage, streamStarted)
		return
	}
	// A failed or error frame that triggered the failover no longer reaches the
	// client in-band, so its error passthrough rule is applied here instead.
	if status, errType, msg, ok := service.ApplyOpenAIStreamFailedFrameRule(c, failoverErr); ok {
		h.anthropicStreamingAwareError(c, status, errType, msg, streamStarted)
		return
	}
	status, errType, errMsg := h.mapUpstreamError(failoverErr.StatusCode)
	h.anthropicStreamingAwareError(c, status, errType, errMsg, streamStarted)
}

// ensureAnthropicErrorResponse writes a fallback Anthropic error if no response was written.
func (h *OpenAIGatewayHandler) ensureAnthropicErrorResponse(c *gin.Context, streamStarted bool) bool {
	// Keepalive pings alone do not count as a written response, but they do
	// commit the response as SSE, so the fallback must then be an SSE event.
	if c == nil || c.Writer == nil || service.OpenAICompactKeepaliveAdjustedWrittenSize(c) >= 0 {
		return false
	}
	h.anthropicStreamingAwareError(c, http.StatusBadGateway, "api_error", "Upstream request failed", streamStarted || c.Writer.Written())
	return true
}

type openAIResponsesIngressFields struct {
	Model                     string
	ModelValid                bool
	Stream                    bool
	StreamValid               bool
	ServiceTier               gjson.Result
	PreviousResponseID        string
	ReasoningEffort           string
	ReasoningEffortTop        string
	OutputConfigEffort        string
	HasExperimentalPersistent bool
}

// parseOpenAIResponsesIngressFields 单次只读扫描 /v1/responses 顶层入口字段，
// 提取出的字符串全部 clone 断开对原始请求体的引用；ServiceTier 仅在本次同步校验期间使用。
func parseOpenAIResponsesIngressFields(body []byte) openAIResponsesIngressFields {
	fields := openAIResponsesIngressFields{StreamValid: true}
	if len(body) == 0 {
		return fields
	}
	root := gjson.Parse(unsafe.String(unsafe.SliceData(body), len(body)))
	if !root.IsObject() {
		return fields
	}
	const (
		seenModel uint8 = 1 << iota
		seenStream
		seenServiceTier
		seenPrevRespID
		seenReasoning
		seenReasoningTop
		seenOutputConfig
		seenAll = seenModel | seenStream | seenServiceTier | seenPrevRespID |
			seenReasoning | seenReasoningTop | seenOutputConfig
	)
	var seen uint8
	root.ForEach(func(key, value gjson.Result) bool {
		switch key.Str {
		case "model":
			if seen&seenModel == 0 {
				seen |= seenModel
				if value.Type == gjson.String && value.String() != "" {
					fields.ModelValid = true
					fields.Model = strings.Clone(value.String())
				}
			}
		case "stream":
			if seen&seenStream == 0 {
				seen |= seenStream
				if value.Type != gjson.True && value.Type != gjson.False {
					fields.StreamValid = false
				} else {
					fields.Stream = value.Bool()
				}
			}
		case "service_tier":
			if seen&seenServiceTier == 0 {
				seen |= seenServiceTier
				fields.ServiceTier = value
			}
		case "previous_response_id":
			if seen&seenPrevRespID == 0 {
				seen |= seenPrevRespID
				fields.PreviousResponseID = strings.Clone(strings.TrimSpace(value.String()))
			}
		case "reasoning":
			if !fields.HasExperimentalPersistent && value.Get("experimental.persistent").IsObject() {
				fields.HasExperimentalPersistent = true
			}
			if seen&seenReasoning == 0 {
				if effort := value.Get("effort"); effort.Exists() {
					seen |= seenReasoning
					fields.ReasoningEffort = strings.Clone(strings.TrimSpace(effort.String()))
				}
			}
		case "reasoning_effort":
			if seen&seenReasoningTop == 0 {
				seen |= seenReasoningTop
				fields.ReasoningEffortTop = strings.Clone(strings.TrimSpace(value.String()))
			}
		case "output_config":
			if seen&seenOutputConfig == 0 {
				if effort := value.Get("effort"); effort.Exists() {
					seen |= seenOutputConfig
					fields.OutputConfigEffort = strings.Clone(strings.TrimSpace(effort.String()))
				}
			}
		}
		return seen != seenAll
	})
	return fields
}

func (h *OpenAIGatewayHandler) validateFunctionCallOutputRequest(c *gin.Context, body []byte, reqLog *zap.Logger) bool {
	if !bytes.Contains(body, []byte("function_call_output")) && !service.JSONMayEscapePlainASCII(body) {
		return true
	}
	if !gjson.GetBytes(body, `input.#(type=="function_call_output")`).Exists() {
		return true
	}

	validation := service.ValidateFunctionCallOutputContextBytes(body)
	if !validation.HasFunctionCallOutput {
		return true
	}

	previousResponseID := gjson.GetBytes(body, "previous_response_id").String()
	if strings.TrimSpace(previousResponseID) != "" || validation.HasToolCallContext {
		return true
	}

	if validation.HasFunctionCallOutputMissingCallID {
		reqLog.Warn("openai.request_validation_failed",
			zap.String("reason", "function_call_output_missing_call_id"),
		)
		h.errorResponse(c, http.StatusBadRequest, "invalid_request_error", "function_call_output requires call_id on HTTP requests; continuation via previous_response_id is only supported on Responses WebSocket v2")
		return false
	}
	if validation.HasItemReferenceForAllCallIDs {
		return true
	}

	reqLog.Warn("openai.request_validation_failed",
		zap.String("reason", "function_call_output_missing_item_reference"),
	)
	h.errorResponse(c, http.StatusBadRequest, "invalid_request_error", "function_call_output requires item_reference ids matching each call_id on HTTP requests; continuation via previous_response_id is only supported on Responses WebSocket v2")
	return false
}

func normalizeCodexDelegationBootstrap(body []byte) ([]byte, bool) {
	return openaiwire.NormalizeCodexDelegationBootstrap(body)
}

func normalizeCodexAutomationBootstrap(body []byte) ([]byte, bool) {
	return openaiwire.NormalizeCodexAutomationBootstrap(body)
}

func validCodexAutomationHeartbeat(value string) bool {
	return openaiwire.ValidCodexAutomationHeartbeat(value)
}

func (h *OpenAIGatewayHandler) acquireResponsesUserSlot(
	c *gin.Context,
	userID int64,
	userConcurrency int,
	streamStarted *bool,
	reqLog *zap.Logger,
) (func(), bool) {
	userReleaseFunc, err := h.concurrencyHelper.AcquireUserSlot(c, userID, userConcurrency)
	if err != nil {
		reqLog.Warn("openai.user_slot_acquire_failed", zap.Error(err))
		h.handleConcurrencyError(c, err, "user", *streamStarted)
		return nil, false
	}
	return wrapReleaseOnDone(c.Request.Context(), userReleaseFunc), true
}

// openAISlotAcquireResult 是账号槽位获取的三态结果。
type openAISlotAcquireResult int

const (
	openAISlotAcquireOK openAISlotAcquireResult = iota
	// openAISlotAcquireFailed：错误响应已写出，调用方直接 return。
	openAISlotAcquireFailed
	// openAISlotAcquireProfitVetoed：槽位获取成功后利润终检否决。槽位已释放、
	// 未写任何响应；调用方应经 recordOpenAIProfitVeto 把该账号加入本请求排除集
	// 后重新选号，全池耗尽由下一轮选号返回标准 no available accounts。
	openAISlotAcquireProfitVetoed
)

// openAIWSTurnPricing 按 turn 保存计费定价时刻。保留当前与上一轮，确保下一轮
// BeforeTurn 先执行时，上一轮 AfterTurn 仍使用自己的高峰/时段定价。
//
// 所有 ingress 模式（包括 ws_v2 passthrough）都必须在每个 response.create 前
// 调用 BeforeTurn；本值由该回调按 turn 冻结。零值仅用于尚未开始 turn 的连接，
// RecordUsage 会防御性回退到记录时刻。绝不能用建连时刻初始化：那会把长连接
// 的所有 turn 钉死在建连时的高峰因子，客户端只要峰前建连并保活即可长期按
// 旧时刻计费，也会绕过每 turn 的账号硬资格复核。
type openAIWSTurnPricing struct {
	mu        sync.Mutex
	times     map[int]time.Time
	snapshots map[int]*service.BillingPricingSnapshot
}

func (p *openAIWSTurnPricing) freezeSnapshot(turn int, snapshot *service.BillingPricingSnapshot) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.snapshots == nil {
		p.snapshots = make(map[int]*service.BillingPricingSnapshot, 2)
	}
	for previous := range p.snapshots {
		if previous < turn-1 {
			delete(p.snapshots, previous)
		}
	}
	p.snapshots[turn] = snapshot
}

func (p *openAIWSTurnPricing) snapshotForTurn(turn int) *service.BillingPricingSnapshot {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.snapshots[turn]
}

func (p *openAIWSTurnPricing) freeze(turn int, at time.Time) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.times == nil {
		p.times = make(map[int]time.Time, 2)
	}
	for previous := range p.times {
		if previous < turn-1 {
			delete(p.times, previous)
		}
	}
	p.times[turn] = at
}

func (p *openAIWSTurnPricing) forTurnOr(turn int, fallback time.Time) time.Time {
	p.mu.Lock()
	defer p.mu.Unlock()
	if at := p.times[turn]; !at.IsZero() {
		return at
	}
	return fallback
}

// openAIWSTurnAPIKeyLookup 是后续 turn 重取 API Key 认证快照的入口
// （APIKeyService.GetByKey：经 L1/L2 认证缓存，未命中才回源）。
type openAIWSTurnAPIKeyLookup interface {
	GetByKey(ctx context.Context, key string) (*service.APIKey, error)
}

// openAIWSTurnBillingAPIKeys 按 turn 号保存每个 turn 计费用的 API Key 快照。
//
// API Key 认证快照只在建连时取一次。若连接内所有 turn 共用它，分组定价（倍率、
// 高峰、图片定价、利润门参数）会停留在建连时刻：管理员调价后，已打开的长连接
// 在客户端重连前一直按旧价计费、按旧售价过利润门，而 HTTP 请求每次都经认证缓存
// 取快照，缓存失效后即生效。
//
// 因此后续 turn 在 BeforeTurn（与 HTTP 请求进入认证中间件同位）经同一认证缓存
// 重取快照，同一用户与 Key 的全局 RPM 准入字段始终刷新，不依赖分组兼容性。
// 分组只在 ID、平台与订阅类型均未改变时采用，作为该 turn 利润门准入与用量计费
// 共同的分组；其余用户字段、Key 限额、订阅仍沿用建连快照。Key 换组或分组改平台/
// 订阅类型不是调价，该连接保留建连计费分组，清除不属于该分组的 RPM override 后
// 按原分组查询。重取失败或身份不一致仍保留建连快照，不断连。
//
// 首轮沿用刚经认证中间件取得的建连快照；没有经过 BeforeTurn 的 turn 回退建连
// 快照。只保留当前与上一个 turn：下一 turn 的 BeforeTurn 先于上一 turn 的
// AfterTurn 执行时，上一 turn 仍取到自己的快照。
type openAIWSTurnBillingAPIKeys struct {
	mu   sync.Mutex
	keys map[int]*service.APIKey
}

// begin 在 BeforeTurn 重装利润门前调用：后续 turn 重取计费分组并按 turn 记下，
// 返回换入该分组的上下文供本 turn 的利润门使用。
func (k *openAIWSTurnBillingAPIKeys) begin(ctx context.Context, apiKeyService *service.APIKeyService, turn int, conn *service.APIKey) context.Context {
	turnKey := conn
	if turn > 1 {
		ctx = service.WithNewRPMAdmissionScope(ctx)
	} else {
		ctx = service.WithRPMAdmissionScope(ctx)
	}
	if turn > 1 && apiKeyService != nil && !conn.IsAggregate() {
		turnKey = refreshOpenAIWSTurnBillingAPIKey(ctx, apiKeyService, conn)
	}
	k.set(turn, turnKey)
	return withOpenAIWSTurnBillingGroup(ctx, turnKey)
}

func (k *openAIWSTurnBillingAPIKeys) set(turn int, key *service.APIKey) {
	k.mu.Lock()
	defer k.mu.Unlock()
	if k.keys == nil {
		k.keys = make(map[int]*service.APIKey, 2)
	}
	for t := range k.keys {
		if t < turn-1 {
			delete(k.keys, t)
		}
	}
	k.keys[turn] = key
}

func (k *openAIWSTurnBillingAPIKeys) forTurn(turn int, conn *service.APIKey) *service.APIKey {
	k.mu.Lock()
	defer k.mu.Unlock()
	if key := k.keys[turn]; key != nil {
		return key
	}
	return conn
}

// refreshOpenAIWSTurnBillingAPIKey 独立刷新同身份用户的全局 RPM 准入字段。
// 计费分组与其 RPM override 只在分组兼容时刷新；旧 turn 的快照保持不变。
func refreshOpenAIWSTurnBillingAPIKey(ctx context.Context, lookup openAIWSTurnAPIKeyLookup, conn *service.APIKey) *service.APIKey {
	if lookup == nil || conn == nil || conn.Key == "" {
		return conn
	}
	latest, err := lookup.GetByKey(ctx, conn.Key)
	if err != nil || latest == nil || latest.ID != conn.ID {
		return conn
	}
	if conn.User == nil || latest.User == nil || latest.User.ID != conn.User.ID || latest.UserID != conn.UserID {
		return conn
	}
	turnKey := *conn
	user := *conn.User
	user.RPMLimit = latest.User.RPMLimit
	user.UserGroupRPMOverride = nil
	group := latest.Group
	if conn.GroupID != nil && conn.Group != nil && latest.GroupID != nil && group != nil &&
		*latest.GroupID == *conn.GroupID && group.ID == conn.Group.ID &&
		group.Platform == conn.Group.Platform && group.SubscriptionType == conn.Group.SubscriptionType {
		turnKey.Group = group
		if latest.User.UserGroupRPMOverride != nil {
			override := *latest.User.UserGroupRPMOverride
			user.UserGroupRPMOverride = &override
		}
	}
	turnKey.User = &user
	return &turnKey
}

// withOpenAIWSTurnBillingGroup 把本 turn 的计费分组换进认证分组上下文，使利润门
// 的售价与本 turn 计费同源。上下文里没有同 ID 的认证分组时不改动。
func withOpenAIWSTurnBillingGroup(ctx context.Context, turnKey *service.APIKey) context.Context {
	if turnKey == nil || turnKey.Group == nil {
		return ctx
	}
	current, ok := ctx.Value(ctxkey.Group).(*service.Group)
	if !ok || current == nil || current == turnKey.Group || current.ID != turnKey.Group.ID {
		return ctx
	}
	return context.WithValue(ctx, ctxkey.Group, turnKey.Group)
}

// recordOpenAIProfitVeto 记录 OpenAI 侧选号循环的一次利润门终检否决：把账号
// 加入本请求排除集并递增否决计数。返回 false 表示否决次数已达
// maxProfitVetoAttempts，调用方必须停止重选并按「无可用账号」终止。
//
// OpenAI 路径用的是各自的 failedAccountIDs map + for 循环（不是 FailoverState），
// 这里用一个独立计数器复用同一上限语义。上限是必需的：WaitPlan 分支先阻塞
// 排队（sticky 45s / fallback 30s）拿到槽位才终检，无上限重选会把单次请求的
// 延迟放大到 N × WaitPlan.Timeout。
func recordOpenAIProfitVeto(failedAccountIDs map[int64]struct{}, accountID int64, vetoCount *int) bool {
	failedAccountIDs[accountID] = struct{}{}
	*vetoCount++
	return *vetoCount < maxProfitVetoAttempts
}

// handleOpenAIProfitVetoExhausted 在利润否决预算耗尽时写出错误响应。
// 与 acquireResponsesAccountSlot 内部的 no-available-accounts 失败分支同形，
// 保证同一调用方在两条路径上拿到一致的响应格式。
func (h *OpenAIGatewayHandler) handleOpenAIProfitVetoExhausted(
	c *gin.Context,
	streamStarted bool,
	reqLog *zap.Logger,
	vetoCount int,
) {
	reqLog.Warn("openai.profit_veto_attempts_exhausted", zap.Int("profit_veto_count", vetoCount))
	markOpsRoutingCapacityLimited(c)
	service.MarkLocalOpenAIError(c)
	h.handleStreamingAwareError(c, http.StatusServiceUnavailable, "api_error", profitVetoExhaustedMessage, streamStarted)
}

func (h *OpenAIGatewayHandler) acquireResponsesAccountSlot(
	c *gin.Context,
	groupID *int64,
	sessionHash string,
	selection *service.AccountSelectionResult,
	reqStream bool,
	streamStarted *bool,
	reqLog *zap.Logger,
) (func(), openAISlotAcquireResult) {
	return h.acquireOpenAIAccountSlot(c, groupID, sessionHash, selection, reqStream, streamStarted, reqLog, nil)
}

type openAISlotErrorWriter func(status int, errType, code, message string)

// A waited slot has a new concurrency release, while selection still owns
// its route attempt. Release both on credential failure, cancellation or exit.
func openAIWaitSlotRelease(selection *service.AccountSelectionResult, slotRelease func()) func() {
	return func() {
		if selection.ReleaseFunc != nil {
			selection.ReleaseFunc()
		}
		if slotRelease != nil {
			slotRelease()
		}
	}
}

// acquireOpenAIAccountSlot centralizes scheduler selection admission. The
// optional error writer lets non-Responses endpoints retain their wire format
// while sharing the same WaitPlan, cancellation, and release semantics.
func (h *OpenAIGatewayHandler) handleOpenAISessionRouteError(c *gin.Context, err error, streamStarted bool) bool {
	if !service.IsOpenAISessionRouteError(err) {
		return false
	}
	service.MarkLocalOpenAIError(c)
	if GetInboundEndpoint(c) == EndpointMessages {
		payload := gin.H{"type": "error", "error": gin.H{"type": "api_error", "code": "session_route_unavailable", "message": "Session routing is temporarily unavailable; retry this request."}}
		if streamStarted {
			c.SSEvent("error", payload)
			c.Writer.Flush()
		} else {
			c.JSON(http.StatusServiceUnavailable, payload)
		}
		return true
	}
	h.handleStreamingAwareErrorWithCode(c, http.StatusServiceUnavailable, "server_error", "session_route_unavailable", "Session routing is temporarily unavailable; retry this request.", streamStarted, false)
	return true
}

func (h *OpenAIGatewayHandler) acquireOpenAIAccountSlot(
	c *gin.Context,
	groupID *int64,
	sessionHash string,
	selection *service.AccountSelectionResult,
	reqStream bool,
	streamStarted *bool,
	reqLog *zap.Logger,
	writeError openAISlotErrorWriter,
) (func(), openAISlotAcquireResult) {
	if writeError == nil {
		writeError = func(status int, errType, code, message string) {
			h.handleStreamingAwareErrorWithCode(c, status, errType, code, message, *streamStarted, false)
		}
	}
	// Every error produced here is a local admission/routing decision. It keeps
	// its own contract even after an OpenAI account (and platform) was selected.
	fail := func(status int, errType, code, message string) {
		service.MarkLocalOpenAIError(c)
		writeError(status, errType, code, message)
	}
	if selection == nil || selection.Account == nil {
		markOpsRoutingCapacityLimited(c)
		fail(http.StatusServiceUnavailable, "api_error", "", "No available accounts")
		return nil, openAISlotAcquireFailed
	}

	// 终检与准入后绑定使用选号结果携带的门：composite 等跨分组调度解析出的
	// 门只存在于调度栈的局部 ctx，必须经选号结果重放到本函数的 ctx 上。
	ctx := service.ContextWithSelectionProfitGate(c.Request.Context(), selection)
	c.Request = c.Request.WithContext(ctx)
	account := selection.Account
	if selection.Acquired {
		latest, vetoed, reason := h.gatewayService.ProfitControlVetoLatest(ctx, account)
		if vetoed {
			if selection.ReleaseFunc != nil {
				selection.ReleaseFunc()
			}
			reqLog.Debug("openai.account_slot_profit_vetoed", zap.Int64("account_id", account.ID), zap.String("reason", reason))
			return nil, openAISlotAcquireProfitVetoed
		}
		account = latest
		selection.Account = latest
		if err := ensureAccountInflightReservation(c, account); err != nil {
			if selection.ReleaseFunc != nil {
				selection.ReleaseFunc()
			}
			status, code, message, retryAfter := billingErrorDetails(err)
			if retryAfter > 0 {
				c.Header("Retry-After", strconv.Itoa(retryAfter))
			}
			fail(status, "billing_error", code, message)
			return nil, openAISlotAcquireFailed
		}
		ctx = c.Request.Context()
		// 调度器已抢槽路径无门时由选号内部完成 eager 绑定；门下选号内部
		// 推迟绑定，这里在终检通过后补准入后绑定。
		if !selection.PreserveStickyBinding() {
			if err := h.gatewayService.BindStickySessionAfterProfitAdmission(ctx, groupID, sessionHash, account.ID); err != nil {
				if selection.ReleaseFunc != nil {
					selection.ReleaseFunc()
				}
				if failoverClientGone(c) {
					return nil, openAISlotAcquireFailed
				}
				reqLog.Warn("openai.bind_sticky_session_after_profit_admission_failed", zap.Int64("account_id", account.ID), zap.Error(err))
				fail(http.StatusServiceUnavailable, "server_error", "session_route_unavailable", "Session routing is temporarily unavailable; retry this request.")
				return nil, openAISlotAcquireFailed
			}
		}
		return wrapReleaseOnDone(ctx, selection.ReleaseFunc), openAISlotAcquireOK
	}
	if selection.WaitPlan == nil {
		markOpsRoutingCapacityLimited(c)
		fail(http.StatusServiceUnavailable, "api_error", "", "No available accounts")
		return nil, openAISlotAcquireFailed
	}

	accountReleaseFunc, err := h.concurrencyHelper.AcquireAccountSlotForWaitPlan(
		c,
		account.ID,
		selection.WaitPlan,
		reqStream,
		streamStarted,
	)
	if err != nil {
		reqLog.Warn("openai.account_slot_acquire_failed", zap.Int64("account_id", account.ID), zap.Error(err))
		status, errType, code, message := concurrencyErrorResponse(err, "account")
		fail(status, errType, code, message)
		return nil, openAISlotAcquireFailed
	}

	// Slot acquired: no longer waiting in queue.
	accountReleaseFunc = openAIWaitSlotRelease(selection, accountReleaseFunc)
	// 分组利润控制：WaitPlan 排队成功后终检。排队期间账号倍率
	// 可能上调，越线则释放槽位交由调用方排除重选，不绑定粘连。
	latest, vetoed, reason := h.gatewayService.ProfitControlVetoLatest(ctx, account)
	if vetoed {
		if accountReleaseFunc != nil {
			accountReleaseFunc()
		}
		reqLog.Debug("openai.account_slot_profit_vetoed", zap.Int64("account_id", account.ID), zap.String("reason", reason))
		return nil, openAISlotAcquireProfitVetoed
	}
	account = latest
	selection.Account = latest
	if err := ensureAccountInflightReservation(c, account); err != nil {
		if accountReleaseFunc != nil {
			accountReleaseFunc()
		}
		status, code, message, retryAfter := billingErrorDetails(err)
		if retryAfter > 0 {
			c.Header("Retry-After", strconv.Itoa(retryAfter))
		}
		writeError(status, "billing_error", code, message)
		return nil, openAISlotAcquireFailed
	}
	ctx = c.Request.Context()
	if !selection.PreserveStickyBinding() {
		if err := h.gatewayService.BindStickySessionAfterProfitAdmission(ctx, groupID, sessionHash, account.ID); err != nil {
			if accountReleaseFunc != nil {
				accountReleaseFunc()
			}
			if failoverClientGone(c) {
				return nil, openAISlotAcquireFailed
			}
			reqLog.Warn("openai.bind_sticky_session_after_profit_admission_failed", zap.Int64("account_id", account.ID), zap.Error(err))
			writeError(http.StatusServiceUnavailable, "server_error", "session_route_unavailable", "Session routing is temporarily unavailable; retry this request.")
			return nil, openAISlotAcquireFailed
		}
	}
	return wrapReleaseOnDone(ctx, accountReleaseFunc), openAISlotAcquireOK
}

// ResponsesWebSocket handles OpenAI Responses API WebSocket ingress endpoint
// GET /openai/v1/responses (Upgrade: websocket)
func (h *OpenAIGatewayHandler) ResponsesWebSocket(c *gin.Context) {
	beginGatewayOutboundObservation(c)
	if !isOpenAIWSUpgradeRequest(c.Request) {
		h.errorResponse(c, http.StatusUpgradeRequired, "invalid_request_error", "WebSocket upgrade required (Upgrade: websocket)")
		return
	}
	setOpenAIClientTransportWS(c)

	apiKey, ok := middleware2.GetAPIKeyFromContext(c)
	if !ok {
		h.errorResponse(c, http.StatusUnauthorized, "authentication_error", "Invalid API key")
		return
	}
	subject, ok := middleware2.GetAuthSubjectFromContext(c)
	if !ok {
		h.errorResponse(c, http.StatusInternalServerError, "api_error", "User context not found")
		return
	}

	reqLog := requestLogger(
		c,
		"handler.openai_gateway.responses_ws",
		zap.Int64("user_id", subject.UserID),
		zap.Int64("api_key_id", apiKey.ID),
		zap.Any("group_id", apiKey.GroupID),
		zap.Bool("openai_ws_mode", true),
	)
	if !h.ensureResponsesDependencies(c, reqLog) {
		return
	}
	reqLog.Info("openai.websocket_ingress_started")
	clientIP := ip.GetClientIP(c)
	trustedClientIdentity := middleware2.TrustedClientIdentity(c)
	userAgent := strings.TrimSpace(c.GetHeader("User-Agent"))
	clientLifecycleCtx := c.Request.Context()
	ctx := clientLifecycleCtx
	// A WebSocket upgrade commits headers immediately. Apply the local Codex
	// subscription view before Accept so it follows the same switch as HTTP/SSE.
	if h.gatewayService != nil {
		h.gatewayService.ApplyCodexLocalGroupQuotaHeadersForRequest(c)
	}

	clientReadLimit := service.ResolveOpenAIWSClientReadLimitBytes(h.cfg)
	service.SetOpenAIWSClientMaxMessageBytesHeader(c.Writer.Header(), clientReadLimit)
	wsConn, err := coderws.Accept(c.Writer, c.Request, &coderws.AcceptOptions{
		CompressionMode: coderws.CompressionContextTakeover,
	})
	if err != nil {
		reqLog.Warn("openai.websocket_accept_failed",
			zap.Error(err),
			zap.String("client_ip", clientIP),
			zap.String("request_user_agent", userAgent),
			zap.String("upgrade_header", strings.TrimSpace(c.GetHeader("Upgrade"))),
			zap.String("connection_header", strings.TrimSpace(c.GetHeader("Connection"))),
			zap.String("sec_websocket_version", strings.TrimSpace(c.GetHeader("Sec-WebSocket-Version"))),
			zap.Bool("has_sec_websocket_key", strings.TrimSpace(c.GetHeader("Sec-WebSocket-Key")) != ""),
		)
		return
	}
	clientLifecycleCtx, ingressDeadline := newOpenAIWSIngressDeadline(clientLifecycleCtx, wsConn, reqLog)
	ctx = clientLifecycleCtx
	defer ingressDeadline.close()
	defer func() {
		// Policy checks run in a background watcher. Every return path, including
		// account selection and credential acquisition, funnels through here so a
		// newly blocked idle connection receives a protocol close frame instead of
		// only a transport reset.
		_ = closeOpenAIWSForIPPolicyCause(wsConn, ctx)
		_ = wsConn.CloseNow()
	}()
	wsConn.SetReadLimit(service.ResolveOpenAIWSClientReadLimitBytes(h.cfg))
	if policyErr := h.enforceOpenAIWSIPAccess(ctx, trustedClientIdentity); policyErr != nil {
		if closeErr, ok := openAIWSClientPolicyClose(policyErr); ok {
			closeOpenAIClientWS(wsConn, closeErr.StatusCode(), closeErr.Reason())
		} else {
			closeOpenAIClientWS(wsConn, coderws.StatusTryAgainLater, openAIWSIPAccessUnavailableMessage)
		}
		return
	}
	policyCtx, stopIPPolicyWatcher := h.watchOpenAIWSIPAccess(ctx, trustedClientIdentity)
	defer stopIPPolicyWatcher()
	ctx = policyCtx
	c.Request = c.Request.WithContext(ctx)

	firstMessageTimeout := service.ResolveOpenAIWSClientFirstMessageTimeout(h.cfg)
	msgType, firstMessage, err := service.ReadOpenAIWSClientMessage(
		ctx,
		wsConn,
		firstMessageTimeout,
		coderws.StatusPolicyViolation,
		"missing first response.create message",
	)
	if err != nil {
		if _, policyClosed := openAIWSClientPolicyClose(context.Cause(ctx)); policyClosed {
			return
		}
		closeStatus, closeReason := summarizeWSCloseErrorForLog(err)
		reqLog.Warn("openai.websocket_read_first_message_failed",
			zap.Error(err),
			zap.String("client_ip", clientIP),
			zap.String("close_status", closeStatus),
			zap.String("close_reason", closeReason),
			zap.Duration("read_timeout", firstMessageTimeout),
		)
		closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, "missing first response.create message")
		return
	}
	firstTurnStartedAt := time.Now()
	ingressDeadline.start(1, firstTurnStartedAt)
	if msgType != coderws.MessageText && msgType != coderws.MessageBinary {
		closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, "unsupported websocket message type")
		return
	}
	if !gjson.ValidBytes(firstMessage) {
		closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, "invalid JSON payload")
		return
	}
	reqModel := strings.TrimSpace(gjson.GetBytes(firstMessage, "model").String())
	if reqModel == "" {
		closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, "model is required in first response.create payload")
		return
	}
	// 分组级模型白名单：首帧校验客户端模型，不通过则关闭连接并标记运维原因。
	// 必须在合成路由解析和上游模型映射之前执行。
	// 与 HTTP 准入一致：帧内重复 model 键/大小写变体可能被上游按末值绑定，
	// 全部候选值逐一校验，任一未命中即拒绝。
	firstModelCandidates := requestmodel.FromBodyCandidates("", "application/json", firstMessage)
	if blocked := blockedModelAllowlistCandidate(apiKey.Group, firstModelCandidates); blocked != "" {
		service.MarkOpsClientBusinessLimited(c, service.OpsClientBusinessLimitedReasonLocalModelConfiguration)
		middleware2.MarkIngressRejected(c, middleware2.IngressRejectModelNotAllowed)
		closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, fmt.Sprintf("Model %q is not available for this group", blocked))
		return
	}
	// 帧内重复字段（model、service_tier、reasoning.effort 等，含大小写变体与
	// 嵌套对象）会让计费/策略读到的首个值与上游实际绑定的值分叉；取值相同也不
	// 放行，因为网关的 sjson 改写只动首个（GHSA-p3r4-jcm3-2hph）。与 HTTP 入口
	// （RejectConflictingRequestFields）同一规则，对所有分组生效。放在白名单
	// 之后，白名单的拒绝原因保持不变。
	if field, conflict := requestmodel.ConflictingField("application/json", firstMessage); conflict {
		middleware2.MarkIngressRejected(c, middleware2.IngressRejectConflictingRequestFields)
		closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, fmt.Sprintf("response.create payload declares field %.64q more than once", field))
		return
	}
	// Keep the client model in the frame for admission, response identity and usage.
	// Apply the resolved upstream model through MapRequestModel on every turn.
	wsRouteModel := reqModel
	if apiKey.Group != nil && apiKey.Group.Platform == service.PlatformComposite {
		decision, resolveErr := h.compositeResolver.Resolve(c.Request.Context(), apiKey.Group.ID, reqModel, service.CompositeRouteEndpointResponses)
		if resolveErr != nil {
			reqLog.Error("openai.websocket_composite_route_failed", zap.Error(resolveErr))
			closeOpenAIClientWS(wsConn, coderws.StatusInternalError, "Failed to resolve composite model route")
			return
		}
		if decision.OAuthAmbiguous() {
			service.MarkOpsClientBusinessLimited(c, service.OpsClientBusinessLimitedReasonLocalModelConfiguration)
			closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, decision.AmbiguousMessage())
			return
		}
		// An unresolved route has no target platform, so the capability probe
		// below would misreport it as a missing native Responses capability.
		// Report the routing cause instead of the protocol symptom.
		if !decision.Matched {
			closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, fmt.Sprintf("Composite model %q has no resolvable route: %s", reqModel, decision.Reason))
			return
		}
		allowed, capabilityErr := h.compositeResolver.NativeAccessAllowed(c.Request.Context(), decision, service.APIProtocolResponses)
		if capabilityErr != nil || !allowed {
			closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, "Model does not support native Responses access")
			return
		}
		{
			c.Request = c.Request.WithContext(service.WithCompositeRouteDecision(c.Request.Context(), decision))
			if upstreamModel := strings.TrimSpace(decision.UpstreamModel); upstreamModel != "" {
				wsRouteModel = upstreamModel
			}
		}
	}
	ctx = c.Request.Context()
	if apiKey.Group != nil && apiKey.Group.Platform == service.PlatformComposite {
		if _, isPool := compositeAccountPoolCandidates(c); !isPool {
			if platform, ok := service.ResolvedTargetPlatformFromContext(ctx); !ok || !isResponsesWebSocketCompositePlatform(platform) {
				closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, "Responses WebSocket API only supports OpenAI-compatible models for composite groups")
				return
			}
		}
	}
	previousResponseID := strings.TrimSpace(gjson.GetBytes(firstMessage, "previous_response_id").String())
	previousResponseIDKind := service.ClassifyOpenAIPreviousResponseIDKind(previousResponseID)
	if previousResponseID != "" && previousResponseIDKind == service.OpenAIPreviousResponseIDKindMessageID {
		closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, "previous_response_id must be a response.id (resp_*), not a message id")
		return
	}
	previousResponseCanMove := previousResponseID == ""
	reqLog = reqLog.With(
		zap.Bool("ws_ingress", true),
		zap.String("session_initial_model", reqModel),
		zap.Bool("has_previous_response_id", previousResponseID != ""),
		zap.String("previous_response_id_kind", previousResponseIDKind),
	)
	setOpsRequestContext(c, reqModel, true)
	setOpsEndpointContext(c, "", int16(service.RequestTypeWSV2))

	if decision := h.checkSecurityAuditStage(c, reqLog, apiKey, subject, service.ContentModerationProtocolOpenAIResponses, reqModel, firstMessage, "first_turn"); decision != nil && !decision.AllowNextStage {
		writeSecurityAuditWSError(ctx, wsConn, decision)
		closeOpenAIClientWS(wsConn, securityAuditWSCloseStatus(decision), securityAuditWSCloseReason(decision))
		return
	}
	// Audit derives this request context from the IP-policy domain. Retain all
	// admitted metadata, including Fast rules for keys without a group snapshot.
	ctx = c.Request.Context()
	requestPlatform := openAICompatibleRequestPlatform(ctx, apiKey)
	channelMappingWS, _ := h.gatewayService.ResolveChannelMappingAndRestrict(ctx, apiKey.GroupID, wsRouteModel)
	if compositePoolAttemptPolicyApplies(c, apiKey) {
		channelMappingWS = service.ChannelMappingResult{MappedModel: wsRouteModel}
	}
	wsForwardModel := openAIChannelForwardModel(channelMappingWS, wsRouteModel)
	imageIntent := service.IsExplicitImageGenerationIntent("/v1/responses", wsForwardModel, firstMessage)
	if imageIntent && !service.GroupAllowsImageGeneration(apiKey.Group) {
		closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, service.ImageGenerationPermissionMessage())
		return
	}
	if imageIntent && requestPlatform == service.PlatformOpenAI &&
		h.gatewayService.OpenAIImageGenerationDisabledForPool(ctx, apiKey.GroupID, wsForwardModel, service.OpenAIEndpointCapabilityResponses, "", false) {
		closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, service.OpenAINoImageAccountMessage)
		return
	}
	if apiKey.IsAggregate() {
		_ = h.apiKeyService.TouchLastUsed(ctx, apiKey.ID)
	}

	ctx = service.WithOutboundIdentityScope(ctx, c)
	// Connection capacity is a side effect too: only an authenticated, validated,
	// audited first turn may reserve it. The first-message deadline bounds clients
	// that upgrade without sending content. Keep the IP-policy context as parent.
	maxIngressConnections := 0
	if h.cfg != nil {
		maxIngressConnections = h.cfg.Gateway.OpenAIWS.MaxIngressConnectionsPerAPIKey
	}
	ingressLease, ingressLeaseAcquired, ingressLeaseErr := h.concurrencyHelper.AcquireOpenAIWSIngressLease(ctx, apiKey.ID, maxIngressConnections)
	if ingressLeaseErr != nil {
		reqLog.Error("openai.websocket_ingress_lease_acquire_failed", zap.Error(ingressLeaseErr))
		closeOpenAIClientWS(wsConn, coderws.StatusTryAgainLater, "WebSocket ingress capacity is temporarily unavailable")
		return
	}
	if !ingressLeaseAcquired {
		reqLog.Info("openai.websocket_ingress_capacity_rejected", zap.Int("max_ingress_connections_per_api_key", maxIngressConnections))
		closeOpenAIClientWS(wsConn, coderws.StatusTryAgainLater, "Too many open WebSocket connections, please retry later")
		return
	}
	if ingressLease != nil {
		defer ingressLease.Release()
		ctx = ingressLease.Context()
		c.Request = c.Request.WithContext(ctx)
	}

	// The first response.create frame is available here, so explicit IDs are
	// checked directly and body-derived sessions use the coarse scope gate.
	if cyberBlockKey := h.findBlockedCyberSessionForAPIKey(c, apiKey, firstMessage); cyberBlockKey != "" {
		writeCyberSessionBlockedWSError(c.Request.Context(), wsConn)
		closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, "session blocked by cyber-security policy")
		h.enqueueCyberSessionBlockedOpsEntry(c, apiKey, reqModel, cyberBlockKey)
		return
	}
	cyberBlockedThisConn := false
	cyberBlockPendingAfterFailover := false
	var cyberTurnBodiesMu sync.Mutex
	cyberTurnBodies := make(map[int][]byte)
	resetCyberTurnBodies := func(firstPayload []byte) {
		cyberTurnBodiesMu.Lock()
		clear(cyberTurnBodies)
		cyberTurnBodies[1] = append([]byte(nil), firstPayload...)
		cyberTurnBodiesMu.Unlock()
	}
	setCyberTurnBody := func(turn int, payload []byte) {
		cyberTurnBodiesMu.Lock()
		cyberTurnBodies[turn] = append([]byte(nil), payload...)
		cyberTurnBodiesMu.Unlock()
	}
	takeCyberTurnBody := func(turn int) []byte {
		cyberTurnBodiesMu.Lock()
		body := cyberTurnBodies[turn]
		delete(cyberTurnBodies, turn)
		cyberTurnBodiesMu.Unlock()
		return body
	}

	ctx = service.WithRPMAdmissionScope(ctx)
	leaseCtx, cancelLease := service.WithConcurrencyLeaseContext(ctx)
	defer cancelLease(nil)
	ctx = leaseCtx
	c.Request = c.Request.WithContext(ctx)

	var currentUserRelease func()
	var currentAccountRelease func()
	releaseAccountSlot := func() {
		if currentAccountRelease != nil {
			currentAccountRelease()
			currentAccountRelease = nil
		}
	}
	releaseTurnSlots := func() {
		releaseAccountSlot()
		if currentUserRelease != nil {
			currentUserRelease()
			currentUserRelease = nil
		}
	}
	// 必须尽早注册，确保任何 early return 都能释放已获取的并发槽位。
	defer releaseTurnSlots()

	// Acquire only for an audited turn. Reacquisition after failover must use
	// the same user and API-key counters and the same cancellation cleanup.
	acquireOpenAIWSUserSlot := func() (bool, error) {
		release, acquired, err := h.concurrencyHelper.TryAcquireUserSlotForAPIKey(ctx, subject.UserID, subject.Concurrency, apiKey.ID)
		if err == nil && acquired {
			currentUserRelease = wrapReleaseOnDone(ctx, release)
		}
		return acquired, err
	}
	userAcquired, err := acquireOpenAIWSUserSlot()
	if err != nil {
		reqLog.Warn("openai.websocket_user_slot_acquire_failed", zap.Error(err))
		closeOpenAIClientWS(wsConn, coderws.StatusInternalError, "failed to acquire user concurrency slot")
		return
	}
	if !userAcquired {
		closeOpenAIClientWS(wsConn, coderws.StatusTryAgainLater, "too many concurrent requests, please retry later")
		return
	}

	ensureUserSlotHeld := func() bool {
		if currentUserRelease != nil {
			return true
		}
		userAcquired, err := acquireOpenAIWSUserSlot()
		if err != nil {
			reqLog.Warn("openai.websocket_user_slot_reacquire_failed", zap.Error(err))
			closeOpenAIClientWS(wsConn, coderws.StatusInternalError, "failed to acquire user concurrency slot")
			return false
		}
		if !userAcquired {
			closeOpenAIClientWS(wsConn, coderws.StatusTryAgainLater, "too many concurrent requests, please retry later")
			return false
		}

		return true
	}

	subscription, _ := middleware2.GetSubscriptionFromContext(c)
	requiredTransport := service.OpenAIUpstreamTransportResponsesWebsocketV2Ingress
	if requestPlatform == service.PlatformGrok {
		requiredTransport = service.OpenAIUpstreamTransportHTTPSSE
	}
	if err := h.billingCacheService.CheckBillingEligibility(ctx, apiKey.User, apiKey, apiKey.Group, subscription, service.QuotaPlatform(c.Request.Context(), apiKey)); err != nil {
		reqLog.Info("openai.websocket_billing_eligibility_check_failed", zap.Error(err))
		closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, "billing check failed")
		return
	}

	// Each accepted turn owns a separate hold. Only sanitized estimation metadata
	// survives the frame; pending billing tasks retain their own turn's reference.
	firstInflightEstimate := tokenInflightEstimate(service.ContentModerationProtocolOpenAIResponses, reqModel, firstMessage)
	firstInflightEstimate.ResponsesWebSocket = true
	inflightCtx, inflightDone, inflightErr := reserveInflightBalanceCtx(ctx, h.billingCacheService, h.gatewayService, apiKey, subscription, firstInflightEstimate)
	if inflightErr != nil {
		reqLog.Info("openai.websocket_inflight_reservation_rejected", zap.Error(inflightErr))
		closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, "billing check failed")
		return
	}
	ctx = inflightCtx
	c.Request = c.Request.WithContext(ctx)
	type wsTurnInflight struct {
		ctx  context.Context
		done func()
	}
	var turnInflightMu sync.Mutex
	turnInflight := map[int]wsTurnInflight{1: {ctx: ctx, done: inflightDone}}
	turnInflightEstimates := map[int]service.InflightEstimateRequest{1: firstInflightEstimate}
	retryInflightEstimate, retryInflightCtx, retryInflightKey := firstInflightEstimate, ctx, apiKey
	defer func() {
		turnInflightMu.Lock()
		remaining := turnInflight
		turnInflight = nil
		turnInflightEstimates = nil
		turnInflightMu.Unlock()
		for _, hold := range remaining {
			hold.done()
		}
	}()
	// Proxy attempts restart their local turn numbering. A failed turn's hold
	// has already handed off billing and closed, so retries need a fresh owner.
	prepareAttemptInflight := func(account *service.Account, payload []byte) error {
		turnInflightMu.Lock()
		hold, exists := turnInflight[1]
		estimate, pricingCtx, key := retryInflightEstimate, retryInflightCtx, retryInflightKey
		turnInflightMu.Unlock()
		if !exists {
			base := service.CopyBillingPricingSnapshot(pricingCtx, service.WithoutInflightReservation(ctx))
			var err error
			hold.ctx, hold.done, err = reserveInflightBalanceCtx(base, h.billingCacheService, h.gatewayService, key, subscription, estimate)
			if err != nil {
				return err
			}
			turnInflightMu.Lock()
			turnInflight[1] = hold
			turnInflightEstimates[1] = estimate
			turnInflightMu.Unlock()
			ctx = hold.ctx
		}
		ctx = h.gatewayService.WithResponsesWebSocketInflightTransport(ctx, account, payload)
		c.Request = c.Request.WithContext(ctx)
		if err := ensureAccountInflightReservation(c, account); err != nil {
			return err
		}
		ctx = c.Request.Context()
		hold.ctx = ctx
		turnInflightMu.Lock()
		turnInflight[1] = hold
		turnInflightMu.Unlock()
		return nil
	}

	sessionHash := h.gatewayService.GenerateSessionHashWithFallback(
		c,
		firstMessage,
		openAIWSIngressFallbackSessionSeed(subject.UserID, apiKey.ID, apiKey.GroupID),
	)
	ctx = service.WithOpenAIOAuthSharedAffinity(ctx, c)
	ctx = service.WithOpenAIGuardianParentAffinity(ctx, c, firstMessage, reqModel)
	maxAccountSwitches := h.maxAccountSwitches
	switchCount := 0
	profitVetoCount := 0
	failedAccountIDs := make(map[int64]struct{})
	policyRejectedAccountCount := 0
	sameAccountRetryCount := make(map[int64]int)
	var lastFailoverErr *service.UpstreamFailoverError
	var oauth429FailoverState service.OpenAIOAuth429FailoverState
	wsAttemptMessage := append([]byte(nil), firstMessage...)
	waitForWSSameAccountRetry := func(account *service.Account, failoverErr *service.UpstreamFailoverError) bool {
		if account == nil || failoverErr == nil {
			return false
		}
		retryLimit := effectiveSameAccountRetryLimit(failoverErr, account)
		if !sameAccountRetryAllowed(failoverErr, sameAccountRetryCount[account.ID], retryLimit) {
			return false
		}
		sameAccountRetryCount[account.ID]++
		ctx = service.WithOpenAISessionRecovery(ctx, account.ID, true)
		retryDelay := sameAccountRetryDelayFor(failoverErr, sameAccountRetryCount[account.ID])
		reqLog.Warn("openai.websocket.same_account_retry",
			zap.Int64("account_id", account.ID),
			zap.Int("upstream_status", failoverErr.StatusCode),
			zap.Int("retry_count", sameAccountRetryCount[account.ID]),
			zap.Duration("retry_delay", retryDelay),
		)
		select {
		case <-ctx.Done():
			return false
		case <-time.After(retryDelay):
			return true
		}
	}
	handleWSFailover := func(account *service.Account, failoverErr *service.UpstreamFailoverError) bool {
		if ctx.Err() != nil {
			return false
		}
		if failoverErr.ShouldReportAccountScheduleFailure() {
			h.gatewayService.ReportOpenAIAccountScheduleResult(account, openAIAccountScheduleModel(c, account, wsForwardModel, false, nil), false, nil, failoverErr)
		}
		releaseAccountSlot()
		if !failoverErr.ShouldRetryNextAccount() || (account.Platform == service.PlatformOpenAI && !failoverErr.AllowsOpenAIAccountSwitch()) {
			h.closeOpenAIWSFailoverExhausted(c, wsConn, failoverErr)
			return false
		}
		if ctx.Err() != nil {
			return false
		}
		h.gatewayService.RecordOpenAIAccountSwitch()
		ctx = service.WithOpenAISessionRecovery(ctx, account.ID, false)
		failedAccountIDs[account.ID] = struct{}{}
		lastFailoverErr = failoverErr
		if switchCount >= maxAccountSwitches {
			h.closeOpenAIWSFailoverExhausted(c, wsConn, failoverErr)
			return false
		}
		switchCount++
		if h.gatewayService.ShouldStopOpenAIOAuth429Failover(account, failoverErr, switchCount, &oauth429FailoverState) {
			h.closeOpenAIWSFailoverExhausted(c, wsConn, failoverErr)
			return false
		}
		wsSwitchFields := appendUpstreamRetryAfterField([]zap.Field{
			zap.Int64("account_id", account.ID),
			zap.Int("upstream_status", failoverErr.StatusCode),
			zap.Int("switch_count", switchCount),
			zap.Int("max_switches", maxAccountSwitches),
		}, failoverErr)
		reqLog.Warn("openai.websocket_upstream_failover_switching", wsSwitchFields...)
		if ctx.Err() != nil {
			return false
		}
		return ensureUserSlotHeld()
	}

	// 与 HTTP Responses 路径保持一致：生图意图请求要求账号支持 Responses API（#4417）。
	// WSv2 传输本身已隐含 Responses 支持，此处为防御性对齐。
	// 使用 IsExplicitImageGenerationIntent 排除被动 namespace 声明（#4476）。
	requiredCapability := service.OpenAIEndpointCapabilityChatCompletions
	if imageIntent && requestPlatform == service.PlatformOpenAI {
		requiredCapability = service.OpenAIEndpointCapabilityResponses
	}

	// 分组利润控制：WS 桥按连接装配定价上下文并装门（选号与抢槽共用该
	// ctx）。连接内不重选号，但每个 turn 开始经 BeforeTurn 重新冻结 pricingAt
	// 并按最新门复核当前账号（准入与计费同源），峰前建连保活不能让后续 turn
	// 继续按建连时刻的谷价计费。生图意图只影响能力路由与图片计费，不关门。
	// 建连时刻只用于选号/准入，不作为任何 turn 的计费定价时刻。
	wsPricingCtx, _ := h.gatewayService.WithOpenAIRequestPricingContext(ctx, apiKey.GroupID)
	ctx = wsPricingCtx
	if requestPlatform == service.PlatformOpenAI {
		ctx = service.WithOpenAIClientRestriction(ctx, c, firstMessage)
	}
	wsPoolDenials := newCompositePoolPlatformDenials()

	for {
		if ctx.Err() != nil {
			return
		}
		// Re-evaluated on every selection: a current-turn failover replay clears
		// previousResponseID because the retry payload already carries the full
		// input, so it must not be held to the original continuation chain.
		strictPreviousResponseAffinity := previousResponseID != "" && requestPlatform == service.PlatformOpenAI
		schedulePreviousResponseCanMove := previousResponseCanMove && !strictPreviousResponseAffinity
		// Only a native Responses owner can resolve an opaque parent. A
		// subsequent full-input replay has no parent and uses its own capability.
		selectionCapability := requiredCapability
		if strictPreviousResponseAffinity {
			selectionCapability = service.OpenAIEndpointCapabilityResponses
		}
		reqLog.Debug("openai.websocket_account_selecting", zap.Int("excluded_account_count", len(failedAccountIDs)))
		scheduleCtx, _ := compositePoolSelectionRetryContext(ctx, wsPoolDenials)
		if imageIntent && requestPlatform == service.PlatformOpenAI {
			scheduleCtx = service.WithOpenAIImageSizeRouting(scheduleCtx, service.OpenAIResponsesImageRequestSize(firstMessage))
		}
		selection, scheduleDecision, err := h.gatewayService.SelectAccountWithSchedulerForCapability(
			scheduleCtx,
			apiKey.GroupID,
			previousResponseID,
			sessionHash,
			wsForwardModel,
			failedAccountIDs,
			requiredTransport,
			selectionCapability,
			false,
			schedulePreviousResponseCanMove,
			!imageIntent,
			requestPlatform,
		)
		if err != nil {
			if clientLifecycleCtx.Err() != nil {
				return
			}
			if service.IsOpenAISessionRouteError(err) {
				closeOpenAIClientWS(wsConn, coderws.StatusTryAgainLater, "session routing is temporarily unavailable; please reconnect")
				return
			}
			var clientPolicyErr *service.CodexClientRestrictionError
			if errors.As(err, &clientPolicyErr) {
				service.MarkOpsClientBusinessLimited(c, service.OpsClientBusinessLimitedReasonLocalPolicyDenied)
				closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, clientPolicyErr.Error())
				return
			}
			if errors.Is(err, service.ErrOpenAIOAuthSessionAccessDenied) {
				closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, "OpenAI OAuth account access denied")
				return
			}
			// A policy close is correct only when the scheduler actually exhausted
			// the remaining request-local candidates. Do not hide an unrelated
			// scheduler/database failure behind a client-profile message merely
			// because an earlier candidate was ineligible.
			if policyRejectedAccountCount > 0 && errors.Is(err, service.ErrNoAvailableAccounts) {
				service.MarkOpsClientBusinessLimited(c, service.OpsClientBusinessLimitedReasonLocalPolicyDenied)
				closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, service.CodexOfficialClientsOnlyMessage)
				return
			}
			reqLog.Warn("openai.websocket_account_select_failed",
				zap.Error(openAICompatibleSelectionErrorForLog(err, requestPlatform)),
				zap.Int("excluded_account_count", len(failedAccountIDs)),
			)
			if lastFailoverErr != nil {
				h.closeOpenAIWSFailoverExhausted(c, wsConn, lastFailoverErr)
			} else {
				closeOpenAIClientWS(wsConn, coderws.StatusTryAgainLater, "no available account")
			}
			return
		}
		if selection == nil || selection.Account == nil {
			if policyRejectedAccountCount > 0 {
				service.MarkOpsClientBusinessLimited(c, service.OpsClientBusinessLimitedReasonLocalPolicyDenied)
				closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, service.CodexOfficialClientsOnlyMessage)
				return
			}
			if lastFailoverErr != nil {
				h.closeOpenAIWSFailoverExhausted(c, wsConn, lastFailoverErr)
			} else {
				closeOpenAIClientWS(wsConn, coderws.StatusTryAgainLater, "no available account")
			}
			return
		}

		account := selection.Account
		restrictionResult := h.gatewayService.EvaluateCodexClientRestriction(c, account, firstMessage)
		if restrictionResult.Enabled && !restrictionResult.Matched {
			// A policy mismatch is a property of this request/account pair, not an
			// upstream or account-health failure. Release a pre-acquired selection,
			// exclude it only for this selection loop, then look for an account the
			// client is actually allowed to use.
			if selection.Acquired && selection.ReleaseFunc != nil {
				selection.ReleaseFunc()
			}
			failedAccountIDs[account.ID] = struct{}{}
			policyRejectedAccountCount++
			reqLog.Info("openai.websocket_account_client_profile_ineligible",
				zap.Int64("account_id", account.ID),
				zap.String("reason", restrictionResult.Reason),
				zap.String("profile", restrictionResult.Profile),
			)
			continue
		}
		isPoolAttempt := compositePoolAttemptPolicyApplies(c, apiKey)
		if isPoolAttempt {
			attemptPolicyWS := evaluateCompositePoolAttemptPolicy(
				ctx, h.billingCacheService, h.gatewayService, apiKey, subscription, account, wsRouteModel, false)
			if attemptPolicyWS.Failure.denied() {
				releaseCompositePoolSelection(selection)
				if attemptPolicyWS.Failure.deniesPlatform() {
					wsPoolDenials.deny(account.Platform)
				}
				failedAccountIDs[account.ID] = struct{}{}
				_, ok := compositePoolSelectionRetryContext(ctx, wsPoolDenials)
				if !ok {
					if attemptPolicyWS.Failure.QuotaErr != nil {
						closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, "billing check failed")
					} else {
						closeOpenAIClientWS(wsConn, coderws.StatusTryAgainLater, "no available account")
					}
					return
				}
				continue
			}
		}
		if strictPreviousResponseAffinity && !scheduleDecision.StickyPreviousHit {
			if selection.ReleaseFunc != nil {
				selection.ReleaseFunc()
				selection.ReleaseFunc = nil
			}
			reqLog.Warn("openai.websocket_previous_response_not_found",
				zap.Int64("account_id", account.ID),
				zap.String("schedule_layer", scheduleDecision.Layer),
			)
			writePreviousResponseNotFoundWSError(ctx, wsConn)
			closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, "previous_response_not_found")
			return
		}
		accountMaxConcurrency := account.Concurrency
		if selection.WaitPlan != nil && selection.WaitPlan.MaxConcurrency > 0 {
			accountMaxConcurrency = selection.WaitPlan.MaxConcurrency
		}
		// 终检、准入后绑定与后续 turn 级复核都使用选号结果携带的门（composite
		// 等跨分组调度的门只存在于调度栈局部 ctx）；准入成功后并入连接 ctx。
		admissionCtx := service.ContextWithSelectionProfitGate(ctx, selection)
		accountReleaseFunc := selection.ReleaseFunc
		if selection.Acquired {
			// 调度器已抢槽路径同样终检：选号与抢槽之间账号倍率可能刷新。
			latest, vetoed, reason := h.gatewayService.ProfitControlVetoLatest(admissionCtx, account)
			if vetoed {
				if accountReleaseFunc != nil {
					accountReleaseFunc()
				}
				reqLog.Debug("openai.websocket_account_slot_profit_vetoed", zap.Int64("account_id", account.ID), zap.String("reason", reason))
				if !recordOpenAIProfitVeto(failedAccountIDs, account.ID, &profitVetoCount) {
					reqLog.Warn("openai.websocket_profit_veto_attempts_exhausted", zap.Int("profit_veto_count", profitVetoCount))
					closeOpenAIClientWS(wsConn, coderws.StatusTryAgainLater, "no available account")
					return
				}
				continue
			}
			account = latest
			selection.Account = latest
		}
		if !selection.Acquired {
			if selection.WaitPlan == nil {
				closeOpenAIClientWS(wsConn, coderws.StatusTryAgainLater, "account is busy, please retry later")
				return
			}
			c.Request = c.Request.WithContext(ctx)
			var unusedStreamStarted bool
			fastReleaseFunc, err := h.concurrencyHelper.AcquireAccountSlotForWaitPlan(c, account.ID, selection.WaitPlan, false, &unusedStreamStarted)
			if err != nil {
				closeOpenAIClientWS(wsConn, coderws.StatusTryAgainLater, "account is busy, please retry later")
				return
			}
			// 分组利润控制：WS 快速抢槽成功后终检，越线则释放
			// 槽位、排除该账号重新选号，全池耗尽由下一轮选号关闭连接。
			latest, vetoed, reason := h.gatewayService.ProfitControlVetoLatest(admissionCtx, account)
			if vetoed {
				if fastReleaseFunc != nil {
					fastReleaseFunc()
				}
				reqLog.Debug("openai.websocket_account_slot_profit_vetoed", zap.Int64("account_id", account.ID), zap.String("reason", reason))
				if !recordOpenAIProfitVeto(failedAccountIDs, account.ID, &profitVetoCount) {
					reqLog.Warn("openai.websocket_profit_veto_attempts_exhausted", zap.Int("profit_veto_count", profitVetoCount))
					closeOpenAIClientWS(wsConn, coderws.StatusTryAgainLater, "no available account")
					return
				}
				continue
			}
			account = latest
			selection.Account = latest
			accountReleaseFunc = openAIWaitSlotRelease(selection, fastReleaseFunc)
		}
		// 准入完成：门并入连接 ctx，turn 级复核与 failover 重选共用。
		ctx = admissionCtx
		c.Request = c.Request.WithContext(ctx)
		// Account selection starts a fresh upstream attempt. Clear any model
		// captured by the previous failover account before credential lookup.
		setOpsSelectedAccount(c, account.ID, account.Platform)
		currentAccountRelease = wrapReleaseOnDone(ctx, accountReleaseFunc)
		wsFirstMessage := wsAttemptMessage
		// 切组/会话失配防护：previous_response_id 未在当前分组命中粘连账号（StickyPreviousHit=false），
		// 说明该会话链不属于本次调度到的账号，原样转发会触发上游会话链鉴权失败（“鉴权失败，请检查 API Key”）。
		// 故剥离首包里的 previous_response_id，改用首包内 input 重建上下文；带 function_call_output 的
		// 工具续链无法重建，保持原样。仅作用于首轮首包，后续 turn 的续链由 WS 转发层既有逻辑处理。
		if previousResponseID != "" && !scheduleDecision.StickyPreviousHit && previousResponseCanMove {
			wsFirstMessage = service.RemovePreviousResponseIDFromBody(wsFirstMessage)
			reqLog.Debug("openai.websocket_previous_response_id_stripped_cross_group",
				zap.Int64("account_id", account.ID),
				zap.String("schedule_layer", scheduleDecision.Layer),
			)
		}

		if err := prepareAttemptInflight(account, wsFirstMessage); err != nil {
			reqLog.Info("openai.websocket_account_inflight_reservation_rejected", zap.Int64("account_id", account.ID), zap.Error(err))
			closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, "billing check failed")
			return
		}
		if !selection.PreserveStickyBinding() {
			if err := h.gatewayService.BindStickySessionAfterProfitAdmission(ctx, apiKey.GroupID, sessionHash, account.ID); err != nil {
				if currentAccountRelease != nil {
					currentAccountRelease()
					currentAccountRelease = nil
				}
				if clientLifecycleCtx.Err() != nil {
					return
				}
				reqLog.Warn("openai.websocket_bind_sticky_session_after_profit_admission_failed", zap.Int64("account_id", account.ID), zap.Error(err))
				closeOpenAIClientWS(wsConn, coderws.StatusTryAgainLater, "session routing temporarily unavailable")
				return
			}
		}

		token, _, err := h.gatewayService.GetRequestCredential(ctx, c, account)
		if err != nil {
			reqLog.Warn("openai.websocket_get_access_token_failed", zap.Int64("account_id", account.ID), zap.Error(err))
			if ctx.Err() != nil {
				return
			}
			var failoverErr *service.UpstreamFailoverError
			if errors.As(err, &failoverErr) {
				if handleWSFailover(account, failoverErr) {
					continue
				}
				return
			}
			closeOpenAIClientWS(wsConn, coderws.StatusInternalError, "failed to get access token")
			return
		}

		reqLog.Debug("openai.websocket_account_selected",
			zap.Int64("account_id", account.ID),
			zap.String("account_name", account.Name),
			zap.String("schedule_layer", scheduleDecision.Layer),
			zap.Int("candidate_count", scheduleDecision.CandidateCount),
		)

		maxReasoningEffort, reasoningEffortMappings, maxReasoningEffortOverLimit, _ := openAIWSReasoningEffortPolicyForAccount(c, apiKey, account)
		var requestPayloadHash string
		var turnStartsMu sync.Mutex
		turnStarts := make(map[int]time.Time, 4)
		var turnDisconnectRiskMu sync.Mutex
		turnDisconnectRisks := make(map[int]*service.ClientDisconnectLifecycle, 4)
		role, roleAvailable := middleware2.GetUserRoleFromContext(c)
		baseRequestID, _ := clientLifecycleCtx.Value(ctxkey.ClientRequestID).(string)
		if strings.TrimSpace(baseRequestID) == "" {
			baseRequestID = uuid.NewString()
		}
		clientSessionID := service.ExtractClientSessionID(c)
		recordTurnStart := func(turn int, startedAt time.Time) {
			if turn <= 0 || startedAt.IsZero() {
				return
			}
			turnStartsMu.Lock()
			turnStarts[turn] = startedAt
			turnStartsMu.Unlock()
		}
		acceptTurnDisconnectRisk := func(turn int) {
			if turn <= 0 || !roleAvailable || h.clientDisconnectRisk == nil {
				return
			}
			turnDisconnectRiskMu.Lock()
			if _, exists := turnDisconnectRisks[turn]; exists {
				turnDisconnectRiskMu.Unlock()
				return
			}
			lifecycle := h.clientDisconnectRisk.NewLifecycle(
				subject.UserID,
				apiKey.ID,
				role,
				fmt.Sprintf("%s-ws-turn-%d", strings.TrimSpace(baseRequestID), turn),
				clientSessionID,
				"openai_responses_ws",
			)
			if lifecycle != nil {
				turnDisconnectRisks[turn] = lifecycle
			}
			turnDisconnectRiskMu.Unlock()
			if lifecycle != nil {
				lifecycle.Accepted(clientLifecycleCtx)
			}
		}
		getTurnStart := func(turn int) time.Time {
			turnStartsMu.Lock()
			startedAt := turnStarts[turn]
			delete(turnStarts, turn)
			turnStartsMu.Unlock()
			return startedAt
		}
		// Passthrough rejects overlapping response.create frames, so one immutable
		// turn-tagged slot preserves the exact mapping used for the in-flight request.
		var turnChannelMapping atomic.Pointer[openAIWSTurnChannelMappingSnapshot]
		turnChannelMapping.Store(&openAIWSTurnChannelMappingSnapshot{
			turn:           1,
			requestedModel: reqModel,
			mapping:        channelMappingWS,
		})
		var turnCapability atomic.Pointer[openAIWSTurnCapabilitySnapshot]
		turnCapability.Store(&openAIWSTurnCapabilitySnapshot{turn: 1, capability: requiredCapability, image: imageIntent})
		// turn 级定价：BeforeTurn 重新冻结 pricingAt 并按最新门复核当前账号，
		// AfterTurn 的计费读取所属 turn 的时刻。零值起步的语义见
		// openAIWSTurnPricing 的注释——绝不能用建连时刻初始化。
		var turnPricing openAIWSTurnPricing
		var turnBillingAPIKeys openAIWSTurnBillingAPIKeys
		var aggregateTurnKey atomic.Pointer[service.APIKey]
		aggregateTurnKey.Store(apiKey)
		hooks := &service.OpenAIWSIngressHooks{
			ClientLifecycleContext:      clientLifecycleCtx,
			InitialRequestModel:         reqModel,
			InitialTurnStartedAt:        firstTurnStartedAt,
			MaxReasoningEffort:          maxReasoningEffort,
			MaxReasoningEffortOverLimit: maxReasoningEffortOverLimit,
			ReasoningEffortMappings:     reasoningEffortMappings,
			TurnStarted:                 recordTurnStart,
			TurnResponseDelivered:       ingressDeadline.finish,
			BeforeRequest: func(turn int, payload []byte, originalModel string) error {
				if turn > 1 && ingressDeadline != nil {
					if kind := strings.TrimSpace(gjson.GetBytes(payload, "type").String()); kind == "" || kind == "response.create" {
						ingressDeadline.start(turn, time.Now())
					}
				}
				if ingress.TimedOut(clientLifecycleCtx) {
					return ingress.ErrDeadline
				}
				c.Set(securityAuditWSTurnContextKey, turn)
				service.BeginOpsStreamTurn(c, turn)
				setCyberTurnBody(turn, payload)
				// 连接级 cyber session gate 也在 BeforeRequest 先执行，使 native 与
				// passthrough ingress 都能在 BeforeTurn 及上游写入前无副作用地拒绝。
				// BeforeTurn 中保留同一检查作为防御式兜底。
				if cyberBlockedThisConn && !h.cyberPolicyLogOnly(c, apiKey) {
					return service.NewOpenAIWSClientCloseError(coderws.StatusPolicyViolation, cyberSessionBlockedClientMsg, nil)
				}
				if turn == 1 {
					return nil
				}
				if !gjson.ValidBytes(payload) {
					return service.NewOpenAIWSClientCloseError(coderws.StatusPolicyViolation, "invalid websocket request payload", errors.New("invalid json"))
				}
				model := strings.TrimSpace(originalModel)
				if model == "" {
					model = strings.TrimSpace(gjson.GetBytes(payload, "model").String())
				}
				if model == "" {
					model = reqModel
				}
				if field, conflict := requestmodel.ConflictingField("application/json", payload); conflict {
					middleware2.MarkIngressRejected(c, middleware2.IngressRejectConflictingRequestFields)
					return service.NewOpenAIWSClientCloseError(coderws.StatusPolicyViolation, fmt.Sprintf("websocket request payload declares field %.64q more than once", field), nil)
				}
				auditKey := apiKey
				if apiKey.IsAggregate() {
					fresh, err := h.apiKeyService.RefreshAggregateBinding(ctx, apiKey, model, service.APIProtocolResponses)
					if err != nil {
						return service.NewOpenAIWSClientCloseError(coderws.StatusPolicyViolation, "aggregate group is no longer available; reconnect with an authorized group", err)
					}
					aggregateTurnKey.Store(fresh)
					auditKey = fresh
				}
				// 分组级模型白名单：后续 turn 同样校验客户端模型（省略 model 时
				// 沿用会话实际生效模型，含 session.update 轮换后的模型），不通过
				// 则关闭整条连接，与推理强度 deny 一致。实际生效模型始终参与校验；
				// 帧内重复 model 键/大小写变体/嵌套 session.model 额外逐一校验，
				// 防止候选集非空时掩盖被轮换掉的禁用模型。
				candidates := append([]string{model}, requestmodel.FromBodyCandidates("", "application/json", payload)...)
				if blocked := blockedModelAllowlistCandidate(auditKey.Group, candidates); blocked != "" {
					service.MarkOpsClientBusinessLimited(c, service.OpsClientBusinessLimitedReasonLocalModelConfiguration)
					middleware2.MarkIngressRejected(c, middleware2.IngressRejectModelNotAllowed)
					return service.NewOpenAIWSClientCloseError(coderws.StatusPolicyViolation, fmt.Sprintf("Model %q is not available for this group", blocked), nil)
				}
				if decision := h.checkSecurityAuditStage(c, reqLog, auditKey, subject, service.ContentModerationProtocolOpenAIResponses, model, payload, "subsequent_turn"); decision != nil && !decision.AllowNextStage {
					writeSecurityAuditWSError(ctx, wsConn, decision)
					return service.NewOpenAIWSClientCloseError(securityAuditWSCloseStatus(decision), securityAuditWSCloseReason(decision), nil)
				}
				turnRequiredCapability := service.OpenAIEndpointCapabilityChatCompletions
				turnImage := service.IsExplicitImageGenerationIntent("/v1/responses", model, payload)
				if turnImage && requestPlatform == service.PlatformOpenAI {
					turnRequiredCapability = service.OpenAIEndpointCapabilityResponses
				}
				turnCapability.Store(&openAIWSTurnCapabilitySnapshot{turn: turn, capability: turnRequiredCapability, image: turnImage})
				if eventType := strings.TrimSpace(gjson.GetBytes(payload, "type").String()); eventType == "" || eventType == "response.create" {
					estimate := tokenInflightEstimate(service.ContentModerationProtocolOpenAIResponses, model, payload)
					estimate.ResponsesWebSocket = true
					turnInflightMu.Lock()
					turnInflightEstimates[turn] = estimate
					turnInflightMu.Unlock()
				}
				return nil
			},
			TurnContext: func(turn int) context.Context {
				turnInflightMu.Lock()
				defer turnInflightMu.Unlock()
				return turnInflight[turn].ctx
			},
			MapRequestModel: func(turn int, originalModel string) (string, error) {
				if snapshot := turnChannelMapping.Load(); snapshot != nil && snapshot.turn == turn {
					return snapshot.mapping.MappedModel, nil
				}
				return "", service.NewOpenAIWSClientCloseError(coderws.StatusInternalError, "turn model mapping is unavailable; please reconnect", nil)
			},
			BeforeTurn: func(turn int) error {
				if err := service.ValidateOpenAISessionRouteOwner(ctx); err != nil {
					if clientLifecycleCtx.Err() != nil {
						return err
					}
					return service.NewOpenAIWSClientCloseError(coderws.StatusTryAgainLater, "session routing changed; please reconnect", err)
				}
				if err := h.enforceOpenAIWSIPAccess(ctx, trustedClientIdentity); err != nil {
					return err
				}
				// turn==1 的会话屏蔽已由握手层检查覆盖；连接内 flag 只拦截后续 turn。
				if cyberBlockedThisConn && !h.cyberPolicyLogOnly(c, apiKey) {
					return service.NewOpenAIWSClientCloseError(coderws.StatusPolicyViolation, cyberSessionBlockedClientMsg, nil)
				}
				turnRequestCapability := turnCapability.Load()
				turnImage := turnRequestCapability != nil && turnRequestCapability.turn == turn && turnRequestCapability.image
				acquireTurnUserSlot := func() error {
					// Audit has accepted this turn in BeforeClientMessage. Check the
					// current user-wide capacity before account or billing dependencies;
					// a full user must not consume RPM or wait on either dependency.
					// Clear any old turn owners before publishing the new owner.
					releaseTurnSlots()
					userAcquired, err := acquireOpenAIWSUserSlot()
					if err != nil {
						return service.NewOpenAIWSClientCloseError(coderws.StatusInternalError, "failed to acquire user concurrency slot", err)
					}
					if !userAcquired {
						return service.NewOpenAIWSClientCloseError(coderws.StatusTryAgainLater, "too many concurrent requests, please retry later", nil)
					}

					return nil
				}
				if turn > 1 && !turnImage {
					if err := acquireTurnUserSlot(); err != nil {
						return err
					}
				}
				// 每个 turn 按当前时刻重装利润门并复核当前账号，越线同样要求
				// 重连重选（连接绑定单一上游账号，无法中途换号）。本 turn 的
				// 准入与计费共用同一 pricingAt。
				turnInflightMu.Lock()
				estimate, hasEstimate := turnInflightEstimates[turn]
				firstAttemptKey := retryInflightKey
				turnInflightMu.Unlock()
				if !hasEstimate {
					return service.NewOpenAIWSClientCloseError(coderws.StatusInternalError, "billing estimate is unavailable; please reconnect", nil)
				}
				turnPublicModel := strings.TrimSpace(estimate.Model)
				if turnPublicModel == "" {
					turnPublicModel = reqModel
				}
				turnKey := apiKey
				if apiKey.IsAggregate() {
					turnKey = aggregateTurnKey.Load()
				}
				if turn == 1 {
					turnKey = firstAttemptKey
				}
				turnBillingCtx := turnBillingAPIKeys.begin(ctx, h.apiKeyService, turn, turnKey)
				if isPoolAttempt {
					turnBillingCtx = compositePoolAttemptContext(turnBillingCtx, account)
				}
				turnBillingKey := turnBillingAPIKeys.forTurn(turn, apiKey)
				if turnImage {
					if !service.GroupAllowsImageGeneration(turnBillingKey.Group) {
						return service.NewOpenAIWSClientCloseError(coderws.StatusPolicyViolation, service.ImageGenerationPermissionMessage(), nil)
					}
					turnBillingCtx = service.WithOpenAIImageGenerationIntent(turnBillingCtx)
				}
				if turn > 1 {
					turnBillingCtx = service.WithoutBillingPricingSnapshot(turnBillingCtx)
				}
				turnBillingCtx = h.gatewayService.WithBillingPricingSnapshot(turnBillingCtx, turnBillingKey, time.Now(), turnPublicModel)
				if err := service.ValidateBillingPricingSnapshot(turnBillingCtx); err != nil {
					return service.NewOpenAIWSClientCloseError(coderws.StatusTryAgainLater, "billing rates are unavailable; please reconnect", err)
				}
				setOpsRequestContext(c, turnPublicModel, true)
				routeModel := turnPublicModel
				if apiKey.Group != nil && apiKey.Group.Platform == service.PlatformComposite {
					// The resolved account/platform remain connection-scoped.
					if turnPublicModel != reqModel {
						return newOpenAIWSUnsupportedModelSwitchError(turnPublicModel)
					}
					routeModel = wsRouteModel
				}
				mapping, _ := h.gatewayService.ResolveChannelMappingAndRestrict(turnBillingCtx, apiKey.GroupID, routeModel)
				mappedModelUnchanged := false
				if previous := turnChannelMapping.Load(); previous != nil && previous.turn < turn {
					mappedModelUnchanged = strings.TrimSpace(previous.mapping.MappedModel) == strings.TrimSpace(mapping.MappedModel)
				}
				if turn > 1 && !mappedModelUnchanged && !account.IsModelSupported(turnPublicModel) && !account.IsModelSupported(mapping.MappedModel) {
					return newOpenAIWSUnsupportedModelSwitchError(mapping.MappedModel)
				}
				turnChannelMapping.Store(&openAIWSTurnChannelMappingSnapshot{
					turn: turn, requestedModel: turnPublicModel, mapping: mapping,
				})
				turnModel := strings.TrimSpace(mapping.MappedModel)
				if turnModel == "" {
					turnModel = turnPublicModel
				}
				turnRequiredCapability := requiredCapability
				if turnRequestCapability != nil && turnRequestCapability.turn == turn {
					turnRequiredCapability = turnRequestCapability.capability
				}
				// 长连接不能在 turn 间安全更换持有凭据的上游账号。每轮从 DB
				// 重载账号并执行与新 HTTP 请求一致的硬资格检查，使切组、禁用/
				// 暂停、配额、模型能力和传输模式变更都在写入上游前生效。
				latestAccount, err := h.gatewayService.RevalidateOpenAIAccountForWebSocketTurn(
					turnBillingCtx,
					account,
					apiKey.GroupID,
					requestPlatform,
					turnModel,
					requiredTransport,
					turnRequiredCapability,
				)
				if errors.Is(err, service.ErrOpenAIAccountImageGenerationDisabled) {
					return service.NewOpenAIWSClientCloseError(coderws.StatusPolicyViolation, service.OpenAIWSImageReconnectMessage, nil)
				}
				if err != nil {
					reqLog.Warn("openai.websocket_turn_account_revalidation_failed",
						zap.Int("turn", turn),
						zap.Int64("account_id", account.ID),
						zap.Error(err))
					return service.NewOpenAIWSClientCloseError(coderws.StatusTryAgainLater, "account eligibility could not be revalidated, please reconnect", err)
				}
				if latestAccount == nil {
					reqLog.Info("openai.websocket_turn_account_ineligible",
						zap.Int("turn", turn),
						zap.Int64("account_id", account.ID),
						zap.String("model", turnModel))
					return service.NewOpenAIWSClientCloseError(coderws.StatusTryAgainLater, "account is no longer eligible for this connection, please reconnect", nil)
				}
				// Admitted later turns use their refreshed group and pricing generation
				// for eligibility before taking an account slot or forwarding.
				if turn > 1 {
					if turnImage {
						if err := acquireTurnUserSlot(); err != nil {
							return err
						}
					}
					if err := h.billingCacheService.CheckBillingEligibility(turnBillingCtx, turnBillingKey.User, turnBillingKey, turnBillingKey.Group, subscription, service.QuotaPlatform(turnBillingCtx, turnBillingKey)); err != nil {
						reqLog.Info("openai.websocket_turn_billing_eligibility_check_failed", zap.Int("turn", turn), zap.Error(err))
						return service.NewOpenAIWSClientCloseError(coderws.StatusPolicyViolation, "billing check failed", err)
					}
				}
				turnCtx, turnAt := h.gatewayService.WithOpenAITurnPricingContext(turnBillingCtx, turnBillingKey.GroupID)
				if _, vetoed, reason := h.gatewayService.ProfitControlVetoLatest(turnCtx, latestAccount); vetoed {
					reqLog.Info("openai.websocket_turn_profit_vetoed",
						zap.Int("turn", turn),
						zap.Int64("account_id", account.ID),
						zap.String("reason", reason))
					return service.NewOpenAIWSClientCloseError(coderws.StatusTryAgainLater, "account is no longer eligible for this connection, please reconnect", nil)
				}
				turnPricing.freeze(turn, turnAt)
				turnPricing.freezeSnapshot(turn, service.BillingPricingSnapshotFromContext(turnCtx))
				if turn > 1 {
					var done func()
					turnCtx, done, err = reserveInflightBalanceCtx(service.WithoutInflightReservation(turnCtx), h.billingCacheService, h.gatewayService, turnBillingKey, subscription, estimate)
					if err != nil {
						return service.NewOpenAIWSClientCloseError(coderws.StatusPolicyViolation, "billing check failed", err)
					}
					turnInflightMu.Lock()
					turnInflight[turn] = wsTurnInflight{ctx: turnCtx, done: done}
					turnInflightMu.Unlock()
				}
				// The proxy forwards with this connection's credential/mapping
				// snapshot. A refreshed account can revalidate eligibility and slot
				// limits, but cannot reprice a wire model the proxy will not send.
				turnCtx, err = ensureAccountInflightReservationCtx(turnCtx, account)
				if err != nil {
					return service.NewOpenAIWSClientCloseError(coderws.StatusPolicyViolation, "billing check failed", err)
				}
				turnInflightMu.Lock()
				hold := turnInflight[turn]
				hold.ctx = turnCtx
				turnInflight[turn] = hold
				turnInflightMu.Unlock()
				accountMaxConcurrency = latestAccount.Concurrency
				if turn == 1 {
					acceptTurnDisconnectRisk(turn)
					return nil
				}
				accountReleaseFunc, accountAcquired, err := h.concurrencyHelper.TryAcquireAccountSlot(ctx, account.ID, accountMaxConcurrency)
				if err != nil {
					releaseTurnSlots()
					return service.NewOpenAIWSClientCloseError(coderws.StatusInternalError, "failed to acquire account concurrency slot", err)
				}
				if !accountAcquired {
					releaseTurnSlots()
					return service.NewOpenAIWSClientCloseError(coderws.StatusTryAgainLater, "account is busy, please retry later", nil)
				}
				currentAccountRelease = wrapReleaseOnDone(ctx, accountReleaseFunc)
				acceptTurnDisconnectRisk(turn)
				return nil
			},
			AfterTurn: func(turn int, result *service.OpenAIForwardResult, turnErr error) {
				turnInflightMu.Lock()
				hold, hasHold := turnInflight[turn]
				delete(turnInflight, turn)
				if estimate, ok := turnInflightEstimates[turn]; ok {
					retryInflightEstimate = estimate
					delete(turnInflightEstimates, turn)
				}
				if hasHold {
					retryInflightCtx = hold.ctx
				}
				retryInflightKey = turnBillingAPIKeys.forTurn(turn, apiKey)
				turnInflightMu.Unlock()
				usageCtx := service.WithoutInflightReservation(ctx)
				if hasHold {
					usageCtx = hold.ctx
					// submitOpenAIUsageRecordTask synchronously retains the billing
					// reference before this handler owner is released.
					defer hold.done()
				}
				usageObservationCtx := usageCtx
				turnDisconnectRiskMu.Lock()
				disconnectLifecycle := turnDisconnectRisks[turn]
				delete(turnDisconnectRisks, turn)
				turnDisconnectRiskMu.Unlock()
				if disconnectLifecycle != nil {
					switch {
					case result != nil && result.ClientDisconnect:
						disconnectLifecycle.Disconnected(clientLifecycleCtx)
					case turnErr == nil && result != nil && result.UsageComplete():
						disconnectLifecycle.Completed(clientLifecycleCtx)
					case clientLifecycleCtx.Err() != nil:
						disconnectLifecycle.Disconnected(clientLifecycleCtx)
					default:
						disconnectLifecycle.Neutral(clientLifecycleCtx)
					}
				}
				turnStart := getTurnStart(turn)
				cyberBlockBody := takeCyberTurnBody(turn)
				// 每次 attempt 都清 cyber mark；failover 链结束前保留 recorded guard，
				// 避免同一逻辑 turn 换号后重复落风控。CyberBlocked 必须在 submit 前
				// 同步预捕获（task 闭包由 worker 池异步执行，届时 mark 已清除）。
				defer func() {
					clearCyberPolicyAttemptState(c, !cyberBlockPendingAfterFailover)
				}()
				releaseTurnSlots()
				turnRequestedModel := reqModel
				turnUpstreamModel := ""
				if result != nil {
					turnUpstreamModel = strings.TrimSpace(result.UpstreamModel)
				}
				var turnMapping service.ChannelMappingResult
				if snapshot := turnChannelMapping.Load(); snapshot != nil && snapshot.turn == turn {
					if model := strings.TrimSpace(snapshot.requestedModel); model != "" {
						turnRequestedModel = model
					}
					turnMapping = snapshot.mapping
				} else {
					if result != nil && turn > 1 {
						if model := strings.TrimSpace(result.Model); model != "" {
							turnRequestedModel = model
						}
					}
					turnMapping, _ = h.gatewayService.ResolveChannelMappingAndRestrict(ctx, apiKey.GroupID, turnRequestedModel)
				}
				if turnUpstreamModel == "" {
					turnUpstreamModel = turnRequestedModel
				}
				turnUsageFields := turnMapping.ToUsageFields(turnRequestedModel, turnUpstreamModel)
				cyberMarked := service.GetOpsCyberPolicy(c) != nil
				if cyberMarked {
					cyberCtx := c.Copy()
					cyberCtx.Writer = c.Writer
					var turnOutbound *service.OutboundMetadata
					if result != nil {
						turnOutbound = result.Outbound
					}
					cyberCtx.Request = c.Request.WithContext(service.WithUsageOutboundMetadata(usageObservationCtx, turnOutbound))
					h.recordCyberPolicyIfMarked(cyberCtx, turnBillingAPIKeys.forTurn(turn, apiKey), account, subscription, turnRequestedModel, turnErr != nil, cyberBlockBody, turnUsageFields, requestPayloadHash, turnPricing.snapshotForTurn(turn))
					if cyberCtx.GetBool(cyberPolicyRecordedKey) {
						c.Set(cyberPolicyRecordedKey, true)
					}
				} else if service.GetOpsOpenAISafety(c) != nil {
					if isUpstreamFailoverError(turnErr) {
						service.ClearOpsOpenAISafety(c)
					} else {
						h.recordOpenAISafetyIfMarked(c, turnBillingAPIKeys.forTurn(turn, apiKey), account, turnRequestedModel, cyberBlockBody)
					}
				}
				cyberBlockedThisConn, cyberBlockPendingAfterFailover = advanceOpenAIWSCyberBlockState(
					cyberBlockedThisConn,
					cyberBlockPendingAfterFailover,
					cyberMarked && !h.cyberPolicyLogOnly(c, apiKey),
					turnErr,
				)
				routeFailure := service.IsOpenAISessionRouteError(turnErr)
				clientCanceled := turnErr != nil && (clientLifecycleCtx.Err() != nil || errors.Is(turnErr, context.Canceled))
				if turnErr != nil {
					hasMeasuredUsage := (routeFailure || clientCanceled) && result != nil && (result.Usage.InputTokens > 0 || result.Usage.OutputTokens > 0 || result.Usage.CacheReadInputTokens > 0 || result.Usage.CacheCreationInputTokens > 0)
					if result == nil || (result.ImageCount <= 0 && !hasMeasuredUsage) {
						return
					}
					// cyber 命中时该 turn 的用量已由 recordCyberPolicyIfMarked(forwardErrored=true)
					// 按真实 token 记录，这里不再走下方 RecordUsage，避免对同一 turn 双写/双扣费。
					if service.GetOpsCyberPolicy(c) != nil {
						return
					}
					reqLog.Warn("openai.websocket_partial_error_with_usage",
						zap.Int64("account_id", account.ID),
						zap.Int("image_count", result.ImageCount),
						zap.Error(turnErr),
					)
				}
				if result == nil {
					return
				}
				isComplete := turnErr == nil && result.UsageComplete()
				result.BillingModel = openAIWSTurnBillingModel(result, turnMapping, turnRequestedModel, turnUpstreamModel)
				reqLog.Debug("openai.websocket_turn_billing",
					zap.Int("turn", turn),
					zap.String("turn_requested_model", turnRequestedModel),
					zap.String("turn_upstream_model", turnUpstreamModel),
					zap.String("billing_model", result.BillingModel),
				)
				// 排除 spark 影子:其 codex_* 仅由 QueryUsage(/wham/usage bengalfox)更新(外审第7轮 P1)。
				if account.Type == service.AccountTypeOAuth && !account.IsShadow() {
					h.gatewayService.ApplyCodexUsageSnapshotFromResult(ctx, account, result)
				}
				scheduleModel := turnUpstreamModel
				if scheduleModel == "" {
					scheduleModel = turnRequestedModel
				}
				if !routeFailure && !clientCanceled {
					h.gatewayService.ReportOpenAIAccountScheduleResult(account, scheduleModel, openAIForwardSucceededForScheduling(turnErr, result), result.FirstTokenMs, turnErr)
				}
				inboundEndpoint := GetInboundEndpoint(c)
				upstreamEndpoint := resolveOpenAIUpstreamEndpoint(c, account, result)
				quotaPlatform := service.QuotaPlatform(ctx, apiKey)
				if isPoolAttempt {
					quotaPlatform = account.Platform
				}
				sessionID := service.ExtractClientSessionID(c)
				turnRecordPricingAt := turnPricing.forTurnOr(turn, turnStart)
				turnBillingAPIKey := turnBillingAPIKeys.forTurn(turn, apiKey)
				turnPricingSnapshot := turnPricing.snapshotForTurn(turn)
				cyberBlocked := service.GetOpsCyberPolicy(c) != nil
				nativeV2 := service.HasCompactionTriggerInInput(cyberBlockBody)
				h.submitOpenAIUsageRecordTask(usageObservationCtx, result, func(taskCtx context.Context) {
					if err := h.gatewayService.RecordUsage(taskCtx, &service.OpenAIRecordUsageInput{
						PricingSnapshot:    turnPricingSnapshot,
						Result:             result,
						APIKey:             turnBillingAPIKey,
						User:               apiKey.User,
						Account:            account,
						Subscription:       subscription,
						InboundEndpoint:    inboundEndpoint,
						UpstreamEndpoint:   upstreamEndpoint,
						UserAgent:          userAgent,
						IPAddress:          clientIP,
						RequestPayloadHash: requestPayloadHash,
						IsComplete:         &isComplete,
						APIKeyService:      h.apiKeyService,
						QuotaPlatform:      quotaPlatform,
						SessionID:          sessionID,
						ChannelUsageFields: turnUsageFields,
						NativeCompactionV2: nativeV2,
						PricingAt:          turnRecordPricingAt,
						CyberBlocked:       cyberBlocked,
					}); err != nil {
						reqLog.Error("openai.websocket_record_usage_failed",
							zap.Int64("account_id", account.ID),
							zap.String("request_id", result.RequestID),
							zap.Error(err),
						)
					}
				})
			},
		}

		// WebSocket 首包可能很大，hash 必须在 hooks 外算成字符串，避免 AfterTurn 闭包保活请求体。
		requestPayloadHash = service.HashUsageRequestPayload(wsFirstMessage)
		if preemptCtx, cleanupPreempt, armed := h.gatewayService.BeginOpenAIWSIngressSessionPreemptionWithClient(ctx, c, account, wsFirstMessage, wsConn); armed {
			ctx = preemptCtx
			defer cleanupPreempt()
		}

		for {
			// Every proxy attempt starts again at turn 1. A failover continuation
			// must not inherit bodies or compaction markers from the prior attempt.
			resetCyberTurnBodies(wsFirstMessage)
			if err := prepareAttemptInflight(account, wsFirstMessage); err != nil {
				reqLog.Info("openai.websocket_retry_inflight_reservation_rejected", zap.Int64("account_id", account.ID), zap.Error(err))
				closeOpenAIClientWS(wsConn, coderws.StatusPolicyViolation, "billing check failed")
				return
			}
			turnInflightMu.Lock()
			attemptPublicModel := retryInflightEstimate.Model
			turnInflightMu.Unlock()
			hooks.InitialRequestModel = attemptPublicModel
			wsAttemptCtx := ctx
			if isPoolAttempt {
				wsAttemptCtx = compositePoolAttemptContext(ctx, account)
			}
			err := h.gatewayService.ProxyResponsesWebSocketFromClient(wsAttemptCtx, c, wsConn, account, token, wsFirstMessage, hooks)
			if err == nil {
				reqLog.Info("openai.websocket_ingress_closed", zap.Int64("account_id", account.ID))
				return
			}
			if service.IsOpenAIWSSessionPreemptedError(err) {
				// 关闭帧已由抢占登记在取消前发给本连接，这里只记录并释放。
				reqLog.Info("openai.websocket_ingress_preempted", zap.Int64("account_id", account.ID))
				return
			}
			if clientLifecycleCtx.Err() != nil {
				return
			}
			if service.IsOpenAISessionRouteError(err) {
				reqLog.Warn("openai.websocket_route_unavailable", zap.Int64("account_id", account.ID), zap.Error(err))
				closeOpenAIClientWS(wsConn, coderws.StatusTryAgainLater, "session route unavailable; please reconnect")
				return
			}
			var failoverErr *service.UpstreamFailoverError
			if errors.As(err, &failoverErr) {
				retryPayload, retryCurrentTurn := service.OpenAIWSCurrentTurnRetryPayload(err)
				nextAttemptMessage, retrySafe := openAIWSNextAttemptMessage(wsAttemptMessage, retryPayload, retryCurrentTurn)
				if !retrySafe {
					h.closeOpenAIWSFailoverExhausted(c, wsConn, failoverErr)
					return
				}
				ingressDeadline.retry()
				wsAttemptMessage = nextAttemptMessage
				if retryCurrentTurn {
					previousResponseID = ""
					turnInflightMu.Lock()
					retryPublicModel := retryInflightEstimate.Model
					retryPricingCtx, retryKey := retryInflightCtx, retryInflightKey
					turnInflightMu.Unlock()
					ctx = withOpenAIWSTurnBillingGroup(service.CopyBillingPricingSnapshot(retryPricingCtx, ctx), retryKey)
					channelMappingWS, _ = h.gatewayService.ResolveChannelMappingAndRestrict(ctx, apiKey.GroupID, retryPublicModel)
					wsForwardModel = openAIChannelForwardModel(channelMappingWS, retryPublicModel)
					reqLog.Warn("openai.websocket_current_turn_failover_retry",
						zap.Int64("account_id", account.ID),
						zap.Int("upstream_status", failoverErr.StatusCode),
						zap.Int("retry_payload_bytes", len(retryPayload)),
					)
				}
				if waitForWSSameAccountRetry(account, failoverErr) {
					if failoverErr.ShouldReportAccountScheduleFailure() {
						h.gatewayService.ReportOpenAIAccountScheduleResult(account, openAIAccountScheduleModel(c, account, wsForwardModel, false, nil), false, nil, err)
					}
					if !ensureUserSlotHeld() {
						return
					}
					if currentAccountRelease == nil {
						accountRelease, acquired, acquireErr := h.concurrencyHelper.TryAcquireAccountSlot(ctx, account.ID, accountMaxConcurrency)
						if acquireErr != nil || !acquired {
							reqLog.Warn("openai.websocket_same_account_retry_slot_unavailable",
								zap.Int64("account_id", account.ID),
								zap.Error(acquireErr),
							)
							closeOpenAIClientWS(wsConn, coderws.StatusTryAgainLater, "account is busy, please retry later")
							return
						}
						currentAccountRelease = wrapReleaseOnDone(ctx, accountRelease)
					}
					setOpsSelectedAccount(c, account.ID, account.Platform)
					wsFirstMessage = wsAttemptMessage
					continue
				}
				if handleWSFailover(account, failoverErr) {
					break
				}
				return
			}

			if errors.Is(context.Cause(ctx), service.ErrOpenAIWSIngressLeaseLost) {
				reqLog.Warn("openai.websocket_ingress_lease_lost",
					zap.Int64("account_id", account.ID),
					zap.Error(err),
				)
				closeOpenAIClientWS(wsConn, coderws.StatusTryAgainLater, "websocket ingress capacity lease lost; please reconnect")
				return
			}

			if closeErr, isClientPolicyClose := openAIWSClientPolicyClose(err); isClientPolicyClose {
				if closeErr.StatusCode() == coderws.StatusNormalClosure {
					reqLog.Info("openai.websocket_ingress_closed_normally",
						zap.Int64("account_id", account.ID),
						zap.String("reason", closeErr.Reason()),
					)
				} else {
					// Client-policy closures (such as an IP ban, invalid follow-up
					// payload, or a security policy decision) have not failed the
					// upstream account. Keep them out of account scheduling health.
					reqLog.Info("openai.websocket_client_policy_closed",
						zap.Int64("account_id", account.ID),
						zap.Int("status", int(closeErr.StatusCode())),
						zap.String("reason", closeErr.Reason()),
					)
				}
				closeOpenAIClientWS(wsConn, closeErr.StatusCode(), closeErr.Reason())
				return
			}
			var closeErr *service.OpenAIWSClientCloseError
			hasClientCloseErr := errors.As(err, &closeErr)
			if openAIWSIngressEndedByClient(err) {
				closedFields := []zap.Field{zap.Int64("account_id", account.ID)}
				if hasClientCloseErr {
					closedFields = append(closedFields, zap.String("reason", closeErr.Reason()))
				} else {
					closedFields = append(closedFields, zap.Error(err))
				}
				reqLog.Info("openai.websocket_ingress_closed_normally", closedFields...)
				// A bare coderws.CloseError or a plain cancellation carries no
				// gateway-chosen close frame; mirror the client's clean 1000
				// rather than the 1011 the proxy-failure tail would have sent.
				if hasClientCloseErr {
					closeOpenAIClientWS(wsConn, closeErr.StatusCode(), closeErr.Reason())
				} else {
					closeOpenAIClientWS(wsConn, coderws.StatusNormalClosure, "")
				}
				return
			}

			if shouldReportOpenAIWSProxyAccountFailure(err) {
				h.gatewayService.ReportOpenAIAccountScheduleResult(account, openAIAccountScheduleModel(c, account, wsForwardModel, false, nil), false, nil, err)
			}
			closeStatus, closeReason := summarizeWSCloseErrorForLog(err)
			proxyFailedFields := []zap.Field{
				zap.Int64("account_id", account.ID),
				zap.Error(err),
				zap.String("close_status", closeStatus),
				zap.String("close_reason", closeReason),
			}
			if account.Proxy != nil {
				proxyFailedFields = append(proxyFailedFields,
					zap.Int64("proxy_id", account.Proxy.ID),
					zap.String("proxy_name", account.Proxy.Name),
					zap.String("proxy_host", account.Proxy.Host),
					zap.Int("proxy_port", account.Proxy.Port),
				)
			} else if account.ProxyID != nil {
				proxyFailedFields = append(proxyFailedFields, zap.Int64p("proxy_id", account.ProxyID))
			}
			reqLog.Warn("openai.websocket_proxy_failed", proxyFailedFields...)
			closeOpenAIClientWS(wsConn, coderws.StatusInternalError, "upstream websocket proxy failed")
			return
		}
	}
}

func (h *OpenAIGatewayHandler) recoverResponsesPanic(c *gin.Context, streamStarted *bool) {
	recovered := recover()
	if recovered == nil {
		return
	}

	started := false
	if streamStarted != nil {
		started = *streamStarted
	}
	wroteFallback := h.ensureForwardErrorResponse(c, started)
	requestLogger(c, "handler.openai_gateway.responses").Error(
		"openai.responses_panic_recovered",
		zap.Bool("fallback_error_response_written", wroteFallback),
		zap.Any("panic", recovered),
		zap.ByteString("stack", debug.Stack()),
	)
}

// recoverAnthropicMessagesPanic recovers from panics in the Anthropic Messages
// handler and returns an Anthropic-formatted error response.
func (h *OpenAIGatewayHandler) recoverAnthropicMessagesPanic(c *gin.Context, streamStarted *bool) {
	recovered := recover()
	if recovered == nil {
		return
	}

	started := streamStarted != nil && *streamStarted
	requestLogger(c, "handler.openai_gateway.messages").Error(
		"openai.messages_panic_recovered",
		zap.Bool("stream_started", started),
		zap.Any("panic", recovered),
		zap.ByteString("stack", debug.Stack()),
	)
	if !started {
		h.anthropicErrorResponse(c, http.StatusInternalServerError, "api_error", "Internal server error")
	}
}

func (h *OpenAIGatewayHandler) ensureResponsesDependencies(c *gin.Context, reqLog *zap.Logger) bool {
	missing := h.missingResponsesDependencies()
	if len(missing) == 0 {
		return true
	}

	if reqLog == nil {
		reqLog = requestLogger(c, "handler.openai_gateway.responses")
	}
	reqLog.Error("openai.handler_dependencies_missing", zap.Strings("missing_dependencies", missing))

	if c != nil && c.Writer != nil && !c.Writer.Written() {
		c.JSON(http.StatusServiceUnavailable, gin.H{
			"error": gin.H{
				"type":    "api_error",
				"message": "Service temporarily unavailable",
			},
		})
	}
	return false
}

func (h *OpenAIGatewayHandler) missingResponsesDependencies() []string {
	missing := make([]string, 0, 5)
	if h == nil {
		return append(missing, "handler")
	}
	if h.gatewayService == nil {
		missing = append(missing, "gatewayService")
	}
	if h.billingCacheService == nil {
		missing = append(missing, "billingCacheService")
	}
	if h.apiKeyService == nil {
		missing = append(missing, "apiKeyService")
	}
	if h.concurrencyHelper == nil || h.concurrencyHelper.concurrencyService == nil {
		missing = append(missing, "concurrencyHelper")
	}
	return missing
}

func getContextInt64(c *gin.Context, key string) (int64, bool) {
	if c == nil || key == "" {
		return 0, false
	}
	v, ok := c.Get(key)
	if !ok {
		return 0, false
	}
	switch t := v.(type) {
	case int64:
		return t, true
	case int:
		return int64(t), true
	case int32:
		return int64(t), true
	case float64:
		return int64(t), true
	default:
		return 0, false
	}
}

func (h *OpenAIGatewayHandler) submitUsageRecordTask(parent context.Context, task service.UsageRecordTask) {
	if task == nil {
		return
	}
	task, _ = wrapUsageRecordTaskContext(parent, task)
	if h.usageRecordWorkerPool != nil {
		if mode := h.usageRecordWorkerPool.Submit(task); !mode.Dropped() {
			return
		}
		logger.L().With(
			zap.String("component", "handler.openai_gateway.responses"),
		).Warn("openai.usage_record_task_dropped_sync_fallback")
	}
	// 回退路径：worker 池未注入或已停止时同步执行，避免退回到无界 goroutine 模式。
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	defer func() {
		if recovered := recover(); recovered != nil {
			logger.L().With(
				zap.String("component", "handler.openai_gateway.responses"),
				zap.Any("panic", recovered),
			).Error("openai.usage_record_task_panic_recovered")
		}
	}()
	task(ctx)
}

func (h *OpenAIGatewayHandler) submitOpenAIUsageRecordTask(parent context.Context, result *service.OpenAIForwardResult, task service.UsageRecordTask) {
	// Money-critical bills never drop on pool overflow: media, search surcharge, voice.
	if result != nil && (result.ImageCount > 0 || result.VideoCount > 0 ||
		result.SearchCount > 0 || result.WebSearchCalls > 0 || result.AudioUsage != nil) {
		h.submitMandatoryUsageRecordTask(parent, task)
		return
	}
	h.submitUsageRecordTask(parent, task)
}

func (h *OpenAIGatewayHandler) submitMandatoryUsageRecordTask(parent context.Context, task service.UsageRecordTask) {
	if task == nil {
		return
	}
	task, _ = wrapUsageRecordTaskContext(parent, task)
	if h.usageRecordWorkerPool != nil {
		if mode := h.usageRecordWorkerPool.Submit(task); !mode.Dropped() {
			return
		}
		logger.L().With(
			zap.String("component", "handler.openai_gateway.usage"),
		).Warn("openai.usage_record_task_mandatory_sync_fallback")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	defer func() {
		if recovered := recover(); recovered != nil {
			logger.L().With(
				zap.String("component", "handler.openai_gateway.usage"),
				zap.Any("panic", recovered),
			).Error("openai.usage_record_task_panic_recovered")
		}
	}()
	task(ctx)
}

func (h *OpenAIGatewayHandler) acquireImageGenerationSlot(c *gin.Context, streamStarted bool) (func(), bool) {
	if h == nil || h.cfg == nil || h.imageLimiter == nil {
		return nil, true
	}
	imageConcurrency := h.cfg.Gateway.ImageConcurrency
	wait := strings.TrimSpace(imageConcurrency.OverflowMode) == config.ImageConcurrencyOverflowModeWait
	release, acquired := h.imageLimiter.Acquire(
		c.Request.Context(),
		imageConcurrency.Enabled,
		imageConcurrency.MaxConcurrentRequests,
		wait,
		time.Duration(imageConcurrency.WaitTimeoutSeconds)*time.Second,
		imageConcurrency.MaxWaitingRequests,
	)
	if acquired {
		return release, true
	}
	h.handleStreamingAwareErrorWithCode(c, http.StatusTooManyRequests, "rate_limit_error", gatewayConcurrencyLimitCode, "Image generation concurrency limit exceeded, please retry later", streamStarted, false)
	return nil, false
}

// handleConcurrencyError handles concurrency-related acquire errors.
func (h *OpenAIGatewayHandler) handleConcurrencyError(c *gin.Context, err error, slotType string, streamStarted bool) {
	if c != nil && c.Request != nil && c.Request.Context().Err() != nil {
		if errors.Is(context.Cause(c.Request.Context()), service.ErrConcurrencyLeaseLost) {
			err = service.ErrConcurrencyLeaseLost
		} else if errors.Is(err, context.Canceled) && failoverClientGone(c) {
			return
		}
	}
	status, errType, code, message := concurrencyErrorResponse(err, slotType)
	setRPMRetryAfter(c, err)
	service.MarkLocalOpenAIError(c)
	h.handleStreamingAwareErrorWithCode(c, status, errType, code, message, streamStarted, false)
}

func (h *OpenAIGatewayHandler) handleFailoverExhausted(c *gin.Context, failoverErr *service.UpstreamFailoverError, streamStarted bool) {
	if failoverErr == nil {
		h.handleFailoverExhaustedSimple(c, http.StatusBadGateway, streamStarted)
		return
	}
	if failoverErr.Reason == service.OpenAIRequestFilteredReason {
		if !service.IsResponseCommitted(c) && !c.Writer.Written() {
			service.MarkResponseCommitted(c)
			h.handleStreamingAwareErrorWithCode(c, http.StatusBadRequest, "invalid_request_error",
				"request_filtered", "Request filtered by the upstream gateway", streamStarted, false)
		}
		return
	}
	if failoverErr.Reason == service.OpenAIAlphaSearchRejectedReason && !streamStarted {
		h.gatewayService.WriteAlphaSearchResponse(c, failoverErr.StatusCode, failoverErr.ResponseHeaders, failoverErr.ResponseBody)
		return
	}
	if failoverErr.Reason == service.OpenAIResponsesToolsUnsupportedReason {
		service.MarkLocalOpenAIError(c)
		h.handleStreamingAwareError(c, failoverErr.ClientStatusCode, "invalid_request_error", failoverErr.ClientMessage, streamStarted)
		return
	}
	// Classify the final attempt before any branch writes. Every writer below
	// uses the resulting public status so B01-B05 keep their 503 contract even
	// though the upstream status was 401/402/403. Other providers keep their
	// own existing mapping.
	failoverErr.SetOpenAIErrorMessageSource(c)
	publicStatus := failoverErr.StatusCode
	openAIPublicError := c.GetString(string(ctxkey.Platform)) == service.PlatformOpenAI
	if openAIPublicError {
		if classified, ok := service.CodexPublicErrorFinalStatus(c); ok {
			publicStatus = classified
		} else {
			_, publicStatus = service.ClassifyCodexPublicFailure(failoverErr.StatusCode, failoverErr.ResponseBody)
		}
	}
	// 只写出 keepalive 等非语义字节时，客户端仍看到已提交的 SSE 流：
	// 耗尽后必须用 SSE 错误事件收尾，不能退化成 JSON 错误体。
	if failoverErr.SafeToFailoverAfterWrite && c != nil && c.Writer != nil && c.Writer.Written() {
		streamStarted = true
	}
	applyRateLimitRetryAfter(c, failoverErr, h.cfg)
	if failoverErr.IsOpenAIRequestBodyTooLarge() {
		// An operator-configured passthrough rule wins over the built-in body
		// limit mapping below. Failover on 413 exists because different
		// accounts can front proxies with different body limits, so the
		// switching itself is left intact; what the rule controls is the
		// client-facing response once failover is exhausted. Without this
		// check a 413 rule can never match on the native /responses path,
		// because the body-limit branch returns before the generic rule
		// lookup further down.
		if h.applyOpenAIFailoverPassthroughRule(c, failoverErr.StatusCode, failoverErr.ResponseBody, streamStarted) {
			return
		}
		service.SetOpsUpstreamError(c, http.StatusRequestEntityTooLarge, service.OpenAIRequestBodyTooLargeClientMessage, "")
		h.handleStreamingAwareError(
			c,
			http.StatusRequestEntityTooLarge,
			"invalid_request_error",
			service.OpenAIRequestBodyTooLargeClientMessage,
			streamStarted,
		)
		return
	}
	if failoverErr.IsOpenAIProxyRetryBufferLimit() {
		service.SetOpsUpstreamError(c, http.StatusRequestEntityTooLarge, service.OpenAIProxyRetryBufferLimitClientMessage, "")
		h.handleStreamingAwareError(
			c,
			http.StatusRequestEntityTooLarge,
			"invalid_request_error",
			service.OpenAIProxyRetryBufferLimitClientMessage,
			streamStarted,
		)
		return
	}
	if failoverErr.Reason == service.OpenAIHTTPContinuationUnsupportedReason {
		message := strings.TrimSpace(failoverErr.ClientMessage)
		if message == "" {
			message = "previous_response_id requires an OpenAI API-key account for HTTP requests"
		}
		// This is a local routing decision, not an upstream public error.
		service.MarkLocalOpenAIError(c)
		h.handleStreamingAwareError(c, http.StatusBadRequest, "invalid_request_error", message, streamStarted)
		return
	}
	copyFailoverRetryAfter(c, failoverErr.ResponseHeaders)
	if failoverErr.IsCredentialFailure() {
		status, message := credentialFailoverClientResponse(failoverErr)
		if openAIPublicError {
			status = publicStatus
		}
		h.handleStreamingAwareError(c, status, "upstream_error", message, streamStarted)
		return
	}
	if failoverErr.IsOpenAICapacityShed() && strings.TrimSpace(failoverErr.ClientMessage) != "" {
		status := failoverErr.ClientStatusCode
		if status <= 0 {
			status = http.StatusServiceUnavailable
		}
		if openAIPublicError {
			status = publicStatus
		}
		errMessage := failoverErr.ClientMessage
		if service.IsOpenAIPolicyCapacityUnavailable(failoverErr.ResponseBody) {
			h.handleStreamingAwareErrorWithCode(c, status, "service_unavailable_error", "policy_capacity_unavailable", errMessage, streamStarted, false)
		} else {
			h.handleStreamingAwareError(c, status, "server_error", errMessage, streamStarted)
		}
		return
	}
	statusCode := failoverErr.StatusCode
	responseBody := failoverErr.ResponseBody
	if service.IsOpenAIModelNotFoundError(statusCode, responseBody) {
		upstreamMsg := service.SanitizeUpstreamErrorMessage(service.ExtractUpstreamErrorMessage(responseBody))
		if upstreamMsg == "" {
			upstreamMsg = "model_not_found"
		}
		service.SetOpsUpstreamError(c, statusCode, upstreamMsg, "")
		status := statusCode
		if openAIPublicError {
			status = publicStatus
		}
		if streamStarted || service.StopOpenAICompactSSEKeepaliveCommitted(c) {
			h.handleStreamingAwareErrorWithCode(c, status, "invalid_request_error", "model_not_found", upstreamMsg, true, false)
		} else {
			service.WriteOpenAIUpstreamClientError(c, status, responseBody, upstreamMsg)
		}
		return
	}
	if statusCode == http.StatusBadRequest && service.IsOpenAICompatibleModelNotFound400(responseBody) && !streamStarted {
		upstreamMsg := service.SanitizeUpstreamErrorMessage(service.ExtractUpstreamErrorMessage(responseBody))
		service.SetOpsUpstreamError(c, statusCode, upstreamMsg, "")
		status := statusCode
		if openAIPublicError {
			status = publicStatus
		}
		service.WriteOpenAIUpstreamClientError(c, status, responseBody, upstreamMsg)
		return
	}
	if service.IsOpenAISilentRefusalErrorBody(responseBody) {
		service.SetOpsUpstreamError(c, statusCode, service.OpenAISilentRefusalClientMessage(), "")
		status := http.StatusBadGateway
		if openAIPublicError {
			status = publicStatus
		}
		h.handleStreamingAwareError(c, status, "upstream_error", service.OpenAISilentRefusalClientMessage(), streamStarted)
		return
	}

	// 先检查透传规则
	if h.applyOpenAIFailoverPassthroughRule(c, statusCode, responseBody, streamStarted) {
		return
	}

	// 记录原始上游状态码，以便 ops 错误日志捕获真实的上游错误
	upstreamMsg := service.ExtractUpstreamErrorMessage(responseBody)
	service.SetOpsUpstreamError(c, statusCode, upstreamMsg, "")

	// Same client error as ensureOpenAIStreamReadErrorResponse.
	if failoverErr.StreamReadErrorCode != "" {
		h.handleStreamingAwareErrorWithCode(
			c, http.StatusBadGateway, "upstream_error", failoverErr.StreamReadErrorCode, failoverErr.ClientMessage, streamStarted, true,
		)
		return
	}

	// 使用默认的错误映射；OpenAI 的最终状态和字段按公开目录校正。
	status, errType, errMsg := h.mapUpstreamError(statusCode)
	if openAIPublicError {
		status = publicStatus
	}
	h.handleStreamingAwareError(c, status, errType, errMsg, streamStarted)
}

// applyOpenAIFailoverPassthroughRule applies a configured error passthrough
// rule to an exhausted OpenAI failover. It reports whether a rule matched and
// the client response has been written; callers must return when it does.
//
// Rules are operator opt-in overrides, so they take precedence over the
// gateway's built-in mapping for the same upstream status, including the
// body-too-large branch that otherwise returns a fixed 413.
func (h *OpenAIGatewayHandler) applyOpenAIFailoverPassthroughRule(
	c *gin.Context,
	statusCode int,
	responseBody []byte,
	streamStarted bool,
) bool {
	if h.errorPassthroughService == nil || statusCode <= 0 || len(responseBody) == 0 {
		return false
	}
	rule := h.errorPassthroughService.MatchRule("openai", statusCode, responseBody)
	if rule == nil {
		return false
	}

	respCode := statusCode
	if !rule.PassthroughCode && rule.ResponseCode != nil {
		respCode = *rule.ResponseCode
	}

	msg := service.ExtractUpstreamErrorMessage(responseBody)
	if !rule.PassthroughBody && rule.CustomMessage != nil {
		msg = *rule.CustomMessage
	}

	if rule.SkipMonitoring {
		c.Set(service.OpsSkipPassthroughKey, true)
	}

	h.handleStreamingAwareError(c, respCode, "upstream_error", msg, streamStarted)
	return true
}

func credentialFailoverClientResponse(failoverErr *service.UpstreamFailoverError) (int, string) {
	if failoverErr != nil && failoverErr.ClientMessage == service.CredentialUnavailableClientMessage {
		return http.StatusServiceUnavailable, service.CredentialUnavailableClientMessage
	}
	if failoverErr != nil && failoverErr.Reason == service.OpenAIUpstreamAccessStateReason && strings.TrimSpace(failoverErr.ClientMessage) != "" {
		status := failoverErr.ClientStatusCode
		if status <= 0 {
			status = http.StatusServiceUnavailable
		}
		return status, failoverErr.ClientMessage
	}
	if failoverErr != nil && failoverErr.Reason == service.AntigravityCredentialRejectedReason {
		return http.StatusBadGateway, service.AntigravityCredentialRejectedClientMessage
	}
	return http.StatusServiceUnavailable, service.GrokCredentialUnavailableClientMessage
}

// copyFailoverRetryAfter preserves the legacy bounded-header behavior for
// providers whose existing contracts are not restricted to explicit 429s.
func copyFailoverRetryAfter(c *gin.Context, headers http.Header) {
	if c == nil || headers == nil {
		return
	}
	retryAfter := strings.TrimSpace(headers.Get("Retry-After"))
	if retryAfter == "" || len(retryAfter) > 128 || strings.ContainsAny(retryAfter, "\r\n") || !isSafeRetryAfter(retryAfter) {
		return
	}
	c.Header("Retry-After", retryAfter)
}

func isSafeRetryAfter(value string) bool {
	digitsOnly := true
	for _, char := range value {
		if char < '0' || char > '9' {
			digitsOnly = false
			break
		}
	}
	if digitsOnly {
		seconds, err := strconv.ParseUint(value, 10, 32)
		return err == nil && seconds <= uint64((7*24*time.Hour)/time.Second)
	}
	retryAt, err := http.ParseTime(value)
	return err == nil && !retryAt.After(time.Now().Add(7*24*time.Hour))
}

// applyRateLimitRetryAfter forwards an upstream rate-limit cooldown hint to the
// downstream error response. Only explicit upstream 429s qualify: capacity-shed
// and generic 5xx responses advertise long windows that clients would honor by
// sleeping through a transient blip (#8560, #8938).
func applyRateLimitRetryAfter(c *gin.Context, failoverErr *service.UpstreamFailoverError, cfg *config.Config) {
	if c == nil || failoverErr == nil || (failoverErr.IsOpenAICapacityShed() && !service.IsOpenAIPolicyCapacityUnavailable(failoverErr.ResponseBody)) {
		return
	}
	service.SetUpstreamRateLimitRetryAfter(c, failoverErr.StatusCode, failoverErr.ResponseHeaders, failoverErr.ResponseBody, cfg)
	if c.Writer.Header().Get("Retry-After") == "" && service.IsOpenAIPolicyCapacityUnavailable(failoverErr.ResponseBody) {
		copyFailoverRetryAfter(c, failoverErr.ResponseHeaders)
	}
}

// handleFailoverExhaustedSimple 简化版本，用于没有响应体的情况
func (h *OpenAIGatewayHandler) handleFailoverExhaustedSimple(c *gin.Context, statusCode int, streamStarted bool) {
	status, errType, errMsg := h.mapUpstreamError(statusCode)
	service.SetOpsUpstreamError(c, statusCode, errMsg, "")
	h.handleStreamingAwareError(c, status, errType, errMsg, streamStarted)
}

func (h *OpenAIGatewayHandler) mapUpstreamError(statusCode int) (int, string, string) {
	switch statusCode {
	case 401:
		return http.StatusBadGateway, "upstream_error", "Upstream authentication failed, please contact administrator"
	case 403:
		return http.StatusBadGateway, "upstream_error", "Upstream access forbidden, please contact administrator"
	case 429:
		return http.StatusTooManyRequests, "rate_limit_error", "Upstream rate limit exceeded, please retry later"
	case 529:
		return http.StatusServiceUnavailable, "upstream_error", "Upstream service overloaded, please retry later"
	case 500, 502, 503, 504:
		return http.StatusBadGateway, "upstream_error", "Upstream service temporarily unavailable"
	default:
		return http.StatusBadGateway, "upstream_error", "Upstream request failed"
	}
}

// handleForwardRequestBodyMemoryOverload ends a request when rewriting exhausts
// local buffering capacity, without retrying or penalizing the upstream account.
func (h *OpenAIGatewayHandler) handleForwardRequestBodyMemoryOverload(c *gin.Context, err error, streamStarted bool) bool {
	if !errors.Is(err, pkghttputil.ErrRequestBodyMemoryBudget) {
		return false
	}
	// Stop compact heartbeats before inspecting or writing the response headers.
	if service.StopOpenAICompactSSEKeepaliveCommitted(c) {
		streamStarted = true
	}
	streamStarted = streamStarted || c.Writer.Written()
	if !c.Writer.Written() {
		c.Header("Retry-After", "1")
	}
	service.MarkLocalOpenAIError(c)
	h.handleStreamingAwareError(c, http.StatusServiceUnavailable, "service_unavailable",
		"Request body buffering capacity is exhausted; retry later", streamStarted)
	c.Abort()
	return true
}

// handleStreamingAwareError handles errors that may occur after streaming has started
func (h *OpenAIGatewayHandler) handleStreamingAwareError(c *gin.Context, status int, errType, message string, streamStarted bool) {
	h.handleStreamingAwareErrorWithCode(c, status, errType, "", message, streamStarted, false)
}

func (h *OpenAIGatewayHandler) handleStreamingAwareErrorWithCode(
	c *gin.Context,
	status int,
	errType string,
	code string,
	message string,
	streamStarted bool,
	countTowardsSLA bool,
) {
	// body-signal compact 心跳可能已把响应头提交为 200：先停心跳（建立
	// happens-before，接管 ResponseWriter），并升级为流内错误处理。
	if service.StopOpenAICompactSSEKeepaliveCommitted(c) {
		streamStarted = true
	}
	if streamStarted {
		if countTowardsSLA {
			service.MarkOpsStreamFailure(c, errType, code, message, status)
		} else {
			service.MarkOpsStreamError(c, errType, message, status)
		}
		// /v1/responses 的严格 SDK（Codex CLI）要求终止事件必须属于
		// response.completed/failed/incomplete/cancelled 集合。
		// 通用 `event: error` 帧不被识别为终止事件，会导致
		// "stream closed before response.completed"。
		if inboundIsResponses(c) {
			if code == "" {
				service.SetOpenAIErrorMessageGeneratedCode(c, mapResponsesErrorCode(errType, code))
			}
			if writeResponsesFailedSSE(c, errType, code, message) {
				return
			}
		}
		// Stream already started, send error as SSE event then close
		flusher, ok := c.Writer.(http.Flusher)
		if ok {
			errorObject := gin.H{"type": errType, "message": message}
			if code != "" {
				errorObject["code"] = code
			}
			payload, err := json.Marshal(gin.H{"error": errorObject})
			if err != nil {
				payload = []byte(`{"error":{"type":"upstream_error","message":"Upstream request failed"}}`)
			}
			errorEvent := "event: error\ndata: " + string(payload) + "\n\n"
			if _, err := fmt.Fprint(c.Writer, errorEvent); err != nil {
				_ = c.Error(err)
			}
			flusher.Flush()
		}
		return
	}

	// Normal case: return JSON response with proper status code
	// An abandoned upstream SSE attempt may have prepared, but never committed,
	// stream headers. Gin's JSON renderer only sets a missing Content-Type.
	c.Header("Content-Type", "application/json; charset=utf-8")
	if code == "" {
		h.errorResponse(c, status, errType, message)
		return
	}
	c.JSON(status, gin.H{"error": gin.H{
		"type": errType, "code": code, "message": message,
	}})
}

func (h *OpenAIGatewayHandler) ensureOpenAIStreamReadErrorResponse(c *gin.Context, err error, streamStarted bool) bool {
	code, message, ok := service.OpenAIUpstreamStreamReadErrorDetails(err)
	if !ok || c == nil || c.Writer == nil || service.IsResponseCommitted(c) {
		return false
	}
	if c.Writer.Written() {
		streamStarted = true
	}
	h.handleStreamingAwareErrorWithCode(
		c, http.StatusBadGateway, "upstream_error", code, message, streamStarted, true,
	)
	return true
}

// ensureForwardErrorResponse 在 Forward 返回错误但尚未写响应时补写统一错误响应。
func (h *OpenAIGatewayHandler) ensureForwardErrorResponse(c *gin.Context, streamStarted bool) bool {
	if c == nil || c.Writer == nil {
		return false
	}
	if c.Request != nil && errors.Is(c.Request.Context().Err(), context.Canceled) {
		failoverClientGone(c)
		return false
	}
	// 先停 compact 心跳再读 Writer 状态，避免与心跳 goroutine 竞争。
	compactKeepaliveCommitted := service.StopOpenAICompactSSEKeepaliveCommitted(c)
	if compactKeepaliveCommitted {
		streamStarted = true
	}
	imageKeepalivePresent := service.OpenAIImagesJSONKeepalivePresent(c)
	service.StopOpenAIImagesJSONKeepaliveCommitted(c)
	imageKeepalivePaddingOnly := false
	imageKeepaliveResponseWritten := false
	if imageKeepalivePresent {
		adjustedSize := service.OpenAIImagesJSONKeepaliveAdjustedWrittenSize(c)
		imageKeepalivePaddingOnly = adjustedSize < 0
		imageKeepaliveResponseWritten = adjustedSize >= 0
	}
	compactKeepaliveHasMeaningfulOutput := compactKeepaliveCommitted && service.OpenAICompactKeepaliveAdjustedWrittenSize(c) > 0
	// Compact keepalive may have committed 200 headers without writing a
	// semantic SSE event. In that case the Responses stream still needs its
	// protocol-correct terminal response.failed event.
	if (service.IsResponseCommitted(c) && (!compactKeepaliveCommitted || compactKeepaliveHasMeaningfulOutput)) || (!compactKeepaliveCommitted && imageKeepaliveResponseWritten) {
		return false
	}
	if c.Writer.Written() && !imageKeepalivePaddingOnly {
		streamStarted = true
	}
	status := http.StatusBadGateway
	if c.GetString(string(ctxkey.Platform)) == service.PlatformOpenAI {
		if publicStatus, ok := service.CodexPublicErrorFinalStatus(c); ok {
			status = publicStatus
		}
	}
	h.handleStreamingAwareError(c, status, "upstream_error", "Upstream request failed", streamStarted)
	return true
}

func shouldLogOpenAIForwardFailureAsWarn(c *gin.Context, wroteFallback bool) bool {
	if wroteFallback {
		return false
	}
	if c == nil || c.Writer == nil {
		return false
	}
	return c.Writer.Written()
}

// openAIForwardErrorAlreadyCommunicated reports whether Forward returned an
// error after it had already written the upstream terminal error response to
// the client.
//
// This matters for Responses streams: upstream may return HTTP 200 with a
// non-retryable `response.failed` event (for example a policy/safety rejection).
// The service layer forwards that terminal event verbatim, then returns an
// error so the caller can log/account for the failed upstream response. The
// handler must not append its generic fallback `response.failed`, otherwise
// strict clients may see the useful upstream message replaced by "Upstream
// request failed" or receive duplicate terminal events.
func openAIForwardErrorAlreadyCommunicated(c *gin.Context, writerSizeBeforeForward int, err error) bool {
	if err == nil || c == nil || c.Writer == nil {
		return false
	}
	// 与快照同口径：排除 compact 心跳字节，避免"仅心跳写出"被误判为
	// 响应已写出（#3887）。
	if service.OpenAICompactKeepaliveAdjustedWrittenSize(c) == writerSizeBeforeForward ||
		service.OpenAIImagesJSONKeepaliveAdjustedWrittenSize(c) == writerSizeBeforeForward {
		return false
	}

	// cyber_policy 命中时上游原始错误体已透传给客户端（非流式 c.Data 写出 400 body，
	// 流式写出 response.failed 事件），不能再让 ensureForwardErrorResponse 追加
	// fallback —— 否则在已写出的完整响应尾部追加 SSE（responses 端点尾随
	// response.failed、chat 端点尾随 event:error），污染响应体。Size 已变化证明响应确已写出。
	if service.GetOpsCyberPolicy(c) != nil {
		return true
	}

	msg := strings.TrimSpace(err.Error())
	for _, prefix := range []string{
		"upstream response failed:",
		"non-streaming openai protocol error:",
	} {
		if strings.HasPrefix(msg, prefix) {
			return true
		}
	}
	return false
}

func openAIForwardMayFailover(c *gin.Context, writerSizeBeforeForward int, failoverErr *service.UpstreamFailoverError) bool {
	if c == nil || c.Writer == nil {
		return false
	}
	if service.OpenAICompactKeepaliveAdjustedWrittenSize(c) == writerSizeBeforeForward {
		return true
	}
	return failoverErr != nil && failoverErr.SafeToFailoverAfterWrite
}

func openAIRequestAllowsFailoverReplay(c *gin.Context) bool {
	if c == nil || c.Request == nil {
		return false
	}
	return !failoverClientGone(c)
}

func openAIFirstOutputFailoverExhausted(cfg *config.Config, failoverErr *service.UpstreamFailoverError, switchCount *int) bool {
	if failoverErr == nil || !failoverErr.SafeToFailoverAfterWrite || switchCount == nil {
		return false
	}
	maxSwitches := defaultOpenAIFirstOutputTimeoutMaxSwitches
	if cfg != nil && cfg.Gateway.OpenAIFirstOutputTimeoutMaxSwitches > 0 {
		maxSwitches = cfg.Gateway.OpenAIFirstOutputTimeoutMaxSwitches
	}
	if *switchCount >= maxSwitches {
		return true
	}
	*switchCount = *switchCount + 1
	return false
}

// errorResponse returns OpenAI API format error response
func (h *OpenAIGatewayHandler) errorResponse(c *gin.Context, status int, errType, message string) {
	// body-signal compact 心跳可能已把响应头提交为 200：JSON 错误体会与已
	// 提交的 SSE 流交错，必须降级为 response.failed 终止事件（#3887）。
	if service.StopOpenAICompactSSEKeepaliveCommitted(c) {
		service.MarkOpsStreamError(c, errType, message, status)
		if writeResponsesFailedSSE(c, errType, "", message) {
			return
		}
	}
	c.JSON(status, gin.H{
		"error": gin.H{
			"type":    errType,
			"message": message,
		},
	})
}

// openAICompactKeepaliveInterval 复用流式 keepalive 配置作为 compact 下游
// 心跳间隔；0 表示禁用（与流式路径语义一致）。
func (h *OpenAIGatewayHandler) openAICompactKeepaliveInterval() time.Duration {
	if h.cfg == nil || h.cfg.Gateway.StreamKeepaliveInterval <= 0 {
		return 0
	}
	return time.Duration(h.cfg.Gateway.StreamKeepaliveInterval) * time.Second
}

func setOpenAIClientTransportHTTP(c *gin.Context) {
	service.SetOpenAIClientTransport(c, service.OpenAIClientTransportHTTP)
}

func setOpenAIClientTransportWS(c *gin.Context) {
	service.SetOpenAIClientTransport(c, service.OpenAIClientTransportWS)
}

func ensureOpenAIPoolModeSessionHash(sessionHash string, account *service.Account) string {
	if sessionHash != "" || account == nil || !account.IsPoolMode() {
		return sessionHash
	}
	// 为当前请求生成一次性粘性会话键，确保同账号重试不会重新负载均衡到其他账号。
	return "openai-pool-retry-" + uuid.NewString()
}

func openAIWSIngressFallbackSessionSeed(userID, apiKeyID int64, groupID *int64) string {
	gid := int64(0)
	if groupID != nil {
		gid = *groupID
	}
	return fmt.Sprintf("openai_ws_ingress:%d:%d:%d", gid, userID, apiKeyID)
}

func isOpenAIWSUpgradeRequest(r *http.Request) bool {
	if r == nil {
		return false
	}
	if !strings.EqualFold(strings.TrimSpace(r.Header.Get("Upgrade")), "websocket") {
		return false
	}
	return strings.Contains(strings.ToLower(strings.TrimSpace(r.Header.Get("Connection"))), "upgrade")
}

// blockedModelAllowlistCandidate 对全部候选模型逐一校验分组白名单，返回第一个
// 未命中的值（全部命中或白名单未开启返回空串）。WS 帧与 HTTP 请求体共用该
// 规则：重复 model 键/大小写变体可能被上游按末值绑定，任一未命中即拒绝。
func blockedModelAllowlistCandidate(group *service.Group, candidates []string) string {
	if group == nil || !group.ModelAllowlistEnabled() {
		return ""
	}
	for _, candidate := range candidates {
		if !group.ModelAllowlist.Allows(candidate) {
			return candidate
		}
	}
	return ""
}

func closeOpenAIClientWS(conn *coderws.Conn, status coderws.StatusCode, reason string) {
	if conn == nil {
		return
	}
	reason = strings.TrimSpace(reason)
	const closeReasonMaxBytes = 120 // 125-byte close payload minus the status code
	if len(reason) > closeReasonMaxBytes {
		reason = reason[:closeReasonMaxBytes]
		for len(reason) > 0 && !utf8.ValidString(reason) {
			reason = reason[:len(reason)-1]
		}
	}
	_ = conn.Close(status, reason)
	_ = conn.CloseNow()
}

func openAIWSNextAttemptMessage(current, retryPayload []byte, retryCurrentTurn bool) ([]byte, bool) {
	if !retryCurrentTurn {
		return append([]byte(nil), current...), true
	}
	if len(retryPayload) == 0 {
		return nil, false
	}
	return append([]byte(nil), retryPayload...), true
}

func (h *OpenAIGatewayHandler) closeOpenAIWSFailoverExhausted(c *gin.Context, conn *coderws.Conn, failoverErr *service.UpstreamFailoverError) {
	if failoverErr != nil && failoverErr.Stage == service.GatewayFailureStageAccountAuth && strings.HasPrefix(string(failoverErr.Reason), "grok_") {
		// Grok keeps its own credential contract; the Codex public catalog
		// applies only to OpenAI-owned failures.
		service.MarkOpsStreamFailure(c, "api_error", string(failoverErr.Reason), service.GrokCredentialUnavailableClientMessage, http.StatusServiceUnavailable)
		closeOpenAIClientWS(conn, coderws.StatusTryAgainLater, service.GrokCredentialUnavailableClientMessage)
		return
	}
	statusCode := 0
	var responseBody []byte
	stage := service.GatewayFailureStage("")
	if failoverErr != nil {
		statusCode = failoverErr.StatusCode
		responseBody = failoverErr.ResponseBody
		if frame := failoverErr.StreamFailedFrame; frame != nil && frame.Platform == service.PlatformOpenAI {
			// The sanitized stream envelope may have dropped the original code.
			responseBody = frame.Payload
		}
		stage = failoverErr.Stage
	}
	key, publicStatus := service.ClassifyCodexPublicFailure(statusCode, responseBody)
	if statusCode == 0 && stage == service.GatewayFailureStageAccountAuth {
		key, publicStatus = service.ClassifyCodexPublicFailureKey(0, "credential_unavailable")
	}
	// Resolve the effective text once; the error event and the close reason
	// must come from the same configuration snapshot.
	message := ""
	if h != nil && h.gatewayService != nil && c != nil && c.Request != nil {
		message = h.gatewayService.CodexPublicErrorMessage(c.Request.Context(), key)
	}
	if strings.TrimSpace(message) == "" {
		message = service.CodexPublicErrorDefaultMessage(key)
	}
	errType, errCode, ok := service.CodexPublicErrorWireFields(key)
	if !ok || errCode == "" {
		errType, errCode = "server_error", "service_error"
	}
	errorObject := gin.H{"type": errType, "code": errCode, "message": message}
	if key == "policy_capacity_unavailable" && failoverErr != nil {
		retryAdvice := make(map[string]string)
		for _, name := range []string{"Retry-After", "Retry-After-Ms"} {
			if value := failoverErr.ResponseHeaders.Get(name); value != "" {
				retryAdvice[name] = value
			}
		}
		if len(retryAdvice) > 0 {
			errorObject["headers"] = retryAdvice
		}
	}
	event := gin.H{
		"type":            "error",
		"sequence_number": 0,
		"status":          publicStatus,
		"error":           errorObject,
	}
	payload, err := json.Marshal(event)
	if err != nil {
		payload = []byte(`{"type":"error","sequence_number":0,"status":502,"error":{"type":"server_error","code":"service_error","message":"本次请求未能完成，请稍后再试。"}}`)
	}
	service.MarkOpsStreamFailure(c, errType, errCode, message, publicStatus)
	if conn != nil {
		writeCtx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		_ = conn.Write(writeCtx, coderws.MessageText, payload)
		cancel()
	}
	closeStatus := coderws.StatusInternalError
	switch {
	case publicStatus == http.StatusTooManyRequests || publicStatus >= 500:
		closeStatus = coderws.StatusTryAgainLater
	case publicStatus == http.StatusUnauthorized || publicStatus == http.StatusForbidden:
		closeStatus = coderws.StatusPolicyViolation
	}
	closeOpenAIClientWS(conn, closeStatus, message)
}
func writeContentModerationWSError(ctx context.Context, conn *coderws.Conn, decision *service.ContentModerationDecision) {
	if conn == nil || decision == nil {
		return
	}
	if ctx == nil {
		ctx = context.Background()
	}
	message := strings.TrimSpace(decision.Message)
	if message == "" {
		message = "content moderation blocked this request"
	}
	payload, err := json.Marshal(gin.H{
		"event_id": "evt_content_moderation_blocked",
		"type":     "error",
		"error": gin.H{
			"type":    "invalid_request_error",
			"code":    contentModerationErrorCode(decision),
			"message": message,
		},
	})
	if err != nil {
		payload = []byte(`{"event_id":"evt_content_moderation_blocked","type":"error","error":{"type":"invalid_request_error","code":"content_policy_violation","message":"content moderation blocked this request"}}`)
	}
	writeCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	_ = conn.Write(writeCtx, coderws.MessageText, payload)
}

// writePreviousResponseNotFoundWSError sends an error frame telling the client
// that previous_response_id could not be resolved to its owning upstream chain.
func writePreviousResponseNotFoundWSError(ctx context.Context, conn *coderws.Conn) {
	if conn == nil {
		return
	}
	if ctx == nil {
		ctx = context.Background()
	}
	payload, err := json.Marshal(gin.H{
		"event_id": "evt_previous_response_not_found",
		"type":     "error",
		"status":   http.StatusBadRequest,
		"error": gin.H{
			"type":    "invalid_request_error",
			"code":    "previous_response_not_found",
			"message": "Previous response not found; reconnect with full input history.",
		},
	})
	if err != nil {
		payload = []byte(`{"event_id":"evt_previous_response_not_found","type":"error","status":400,"error":{"type":"invalid_request_error","code":"previous_response_not_found","message":"Previous response not found; reconnect with full input history."}}`)
	}
	writeCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	_ = conn.Write(writeCtx, coderws.MessageText, payload)
}

// writeCyberSessionBlockedWSError sends an error frame telling the client this
// session is blocked by the cyber session block (F5a) before closing.
func writeCyberSessionBlockedWSError(ctx context.Context, conn *coderws.Conn) {
	if conn == nil {
		return
	}
	if ctx == nil {
		ctx = context.Background()
	}
	payload, err := json.Marshal(gin.H{
		"event_id": "evt_cyber_session_blocked",
		"type":     "error",
		"error": gin.H{
			"type":    "permission_error",
			"code":    "session_blocked_by_cyber_policy",
			"message": cyberSessionBlockedClientMsg,
		},
	})
	if err != nil {
		payload = []byte(`{"event_id":"evt_cyber_session_blocked","type":"error","error":{"type":"permission_error","code":"session_blocked_by_cyber_policy","message":"This session is blocked by cyber-security policy, please start a new session"}}`)
	}
	writeCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	_ = conn.Write(writeCtx, coderws.MessageText, payload)
}

// cyberPolicyRecordedKey guards against double-firing recordCyberPolicyIfMarked
// within one request (e.g. in a retry/failover loop).
const (
	cyberPolicyRecordedKey  = "ops_cyber_recorded"
	openAISafetyRecordedKey = "ops_openai_safety_recorded"
)

// cyberPolicyOpsErrorMeta carries request-scoped fields captured outside the
// async goroutine for building the cyber ops_error_logs entry.
type cyberPolicyOpsErrorMeta struct {
	RequestID       string
	ClientRequestID string
	Platform        string
	Model           string
	RequestPath     string
	Stream          bool
	InboundEndpoint string
	UserAgent       string
	APIKeyPrefix    string
	UserID          int64
	APIKeyID        int64
	AccountID       int64
	GroupID         *int64
	ClientIP        string
	CreatedAt       time.Time
	SessionBlockKey string
}

// buildCyberPolicyOpsErrorEntry builds the ops_error_logs entry for an upstream
// cyber_policy hit. StatusCode mirrors what the codex client actually received
// (400 non-stream / 200 stream), per F6.
func buildCyberPolicyOpsErrorEntry(meta cyberPolicyOpsErrorMeta, mark *service.CyberPolicyMark) *service.OpsInsertErrorLogInput {
	rt := int16(service.RequestTypeCyberBlocked)
	errType := mark.EffectiveOpsErrorType()
	entry := &service.OpsInsertErrorLogInput{
		RequestID:         meta.RequestID,
		ClientRequestID:   meta.ClientRequestID,
		Platform:          meta.Platform,
		Model:             meta.Model,
		RequestPath:       meta.RequestPath,
		Stream:            meta.Stream,
		InboundEndpoint:   meta.InboundEndpoint,
		RequestType:       &rt,
		UserAgent:         meta.UserAgent,
		APIKeyPrefix:      meta.APIKeyPrefix,
		ErrorPhase:        "request",
		ErrorType:         errType,
		Severity:          "P3",
		StatusCode:        mark.UpstreamStatus,
		IsBusinessLimited: true,
		ErrorMessage:      errType + ": " + mark.Message,
		// 原始 body 直接入队；ops service 落库前统一走 sanitizeErrorBodyForStorage 脱敏与截断。
		ErrorBody:   mark.Body,
		ErrorSource: "upstream_http",
		ErrorOwner:  "provider",
		CreatedAt:   meta.CreatedAt,
	}
	if meta.UserID > 0 {
		entry.UserID = &meta.UserID
	}
	if meta.APIKeyID > 0 {
		entry.APIKeyID = &meta.APIKeyID
	}
	if meta.AccountID > 0 {
		entry.AccountID = &meta.AccountID
	}
	entry.GroupID = meta.GroupID
	if meta.ClientIP != "" {
		entry.ClientIP = &meta.ClientIP
	}
	return entry
}

// 双语单串：网关客户端面向中英用户，且本错误无 i18n 协商通道。
const cyberSessionBlockedClientMsg = "该会话已被网络安全策略屏蔽，请开启新会话 / This session is blocked by cyber-security policy, please start a new session"

// buildCyberSessionBlockedOpsEntry builds the ops_error_logs entry for a request
// rejected locally by the cyber session block (F5a). Distinct error_type from
// upstream `cyber_policy`; never feeds moderation logs / violation counting
// (the request never reached upstream — see spec).
func buildCyberSessionBlockedOpsEntry(meta cyberPolicyOpsErrorMeta) *service.OpsInsertErrorLogInput {
	rt := int16(service.RequestTypeCyberBlocked)
	entry := &service.OpsInsertErrorLogInput{
		RequestID:         meta.RequestID,
		ClientRequestID:   meta.ClientRequestID,
		Platform:          meta.Platform,
		Model:             meta.Model,
		RequestPath:       meta.RequestPath,
		Stream:            meta.Stream,
		InboundEndpoint:   meta.InboundEndpoint,
		RequestType:       &rt,
		UserAgent:         meta.UserAgent,
		APIKeyPrefix:      meta.APIKeyPrefix,
		ErrorPhase:        "request",
		ErrorType:         "cyber_policy_session_blocked",
		Severity:          "P3",
		StatusCode:        http.StatusForbidden,
		IsBusinessLimited: true,
		ErrorMessage:      "cyber_policy_session_blocked: request rejected locally by session block",
		ErrorSource:       "gateway_local",
		ErrorOwner:        "platform",
		CreatedAt:         meta.CreatedAt,
		// AccountID 有意不设：请求在账号选择前即被拒绝。
	}
	if meta.SessionBlockKey != "" {
		entry.ErrorBody = "session_block_key=" + meta.SessionBlockKey
	}
	if meta.UserID > 0 {
		entry.UserID = &meta.UserID
	}
	if meta.APIKeyID > 0 {
		entry.APIKeyID = &meta.APIKeyID
	}
	entry.GroupID = meta.GroupID
	if meta.ClientIP != "" {
		entry.ClientIP = &meta.ClientIP
	}
	return entry
}

// cyberSessionBlockFormat selects the per-endpoint error envelope for a locally
// blocked session (用户决策：兼容路径各自格式).
type cyberSessionBlockFormat int

const (
	cyberBlockFormatResponses cyberSessionBlockFormat = iota
	cyberBlockFormatChat
	cyberBlockFormatAnthropic
)

func writeCyberSessionBlockedResponse(c *gin.Context, format cyberSessionBlockFormat) {
	// body-signal compact 心跳可能已把响应头提交为 200（cyber 检查在用户槽位
	// 长等待之后执行）：以 response.failed 终止事件回传；未提交时停拍后照常
	// 写 JSON（#3887）。
	if service.StopOpenAICompactSSEKeepaliveCommitted(c) {
		service.MarkOpsStreamError(c, "permission_error", cyberSessionBlockedClientMsg, http.StatusForbidden)
		service.MarkResponseCommitted(c)
		if writeResponsesFailedSSE(c, "permission_error", "", cyberSessionBlockedClientMsg) {
			return
		}
	}
	if c != nil && c.Writer != nil && c.Writer.Written() &&
		strings.HasPrefix(strings.ToLower(c.Writer.Header().Get("Content-Type")), "text/event-stream") {
		service.MarkOpsStreamError(c, "permission_error", cyberSessionBlockedClientMsg, http.StatusForbidden)
		service.MarkResponseCommitted(c)
		switch {
		case format == cyberBlockFormatResponses || inboundIsResponses(c):
			_ = writeResponsesFailedSSE(c, "permission_error", "session_blocked_by_cyber_policy", cyberSessionBlockedClientMsg)
		case format == cyberBlockFormatAnthropic:
			c.SSEvent("error", gin.H{
				"type": "error",
				"error": gin.H{
					"type":    "permission_error",
					"message": cyberSessionBlockedClientMsg,
				},
			})
			c.Writer.Flush()
		default:
			if flusher, ok := c.Writer.(http.Flusher); ok {
				payload, err := json.Marshal(gin.H{
					"error": gin.H{
						"type":    "permission_error",
						"code":    "session_blocked_by_cyber_policy",
						"message": cyberSessionBlockedClientMsg,
					},
				})
				if err == nil {
					_, _ = fmt.Fprintf(c.Writer, "data: %s\n\n", payload)
					flusher.Flush()
				}
			}
		}
		return
	}
	switch format {
	case cyberBlockFormatAnthropic:
		c.JSON(http.StatusForbidden, gin.H{"type": "error", "error": gin.H{
			"type":    "permission_error",
			"message": cyberSessionBlockedClientMsg,
		}})
	default: // cyberBlockFormatResponses 与 cyberBlockFormatChat：同构的 OpenAI error envelope
		c.JSON(http.StatusForbidden, gin.H{"error": gin.H{
			"type":    "permission_error",
			"code":    "session_blocked_by_cyber_policy",
			"message": cyberSessionBlockedClientMsg,
		}})
	}
}

// rejectIfCyberSessionBlocked checks the session-block table BEFORE account
// selection. Returns true when the request was rejected (response already
// written + ops entry enqueued). Fail-open: disabled switch / empty key /
// store error → false.
func (h *OpenAIGatewayHandler) rejectIfCyberSessionBlocked(c *gin.Context, apiKey *service.APIKey, body []byte, model string, format cyberSessionBlockFormat) bool {
	if h == nil || h.gatewayService == nil || apiKey == nil {
		return false
	}
	// 开关默认关：先走 ~ns 级缓存开关检查，再付出 key 派生(gjson+sha256)成本。
	if enabled, _ := h.gatewayService.CyberSessionBlockRuntime(c.Request.Context()); !enabled {
		return false
	}
	key := h.findBlockedCyberSessionForAPIKey(c, apiKey, body)
	if key == "" {
		return false
	}
	writeCyberSessionBlockedResponse(c, format)
	h.enqueueCyberSessionBlockedOpsEntry(c, apiKey, model, key)
	return true
}

func buildCyberSessionBlock(apiKeyID int64, c *gin.Context, body []byte) service.CyberSessionBlock {
	block := service.CyberSessionBlock{APIKeyID: apiKeyID}
	if key := service.CyberSessionExplicitBlockKey(apiKeyID, c, body); key != "" {
		block.Keys = append(block.Keys, key)
	}
	transcriptBlocks := service.CyberSessionTranscriptBlocks(apiKeyID, body)
	for _, transcript := range transcriptBlocks {
		block.Keys = append(block.Keys, transcript.Key)
		block.TranscriptLengths = append(block.TranscriptLengths, transcript.Length)
	}
	if len(transcriptBlocks) > 0 {
		block.ScopeKey = cyberSessionScopeKey(apiKeyID, c)
	}
	return block
}

func findBlockedCyberSessionKey(ctx context.Context, gatewayService *service.OpenAIGatewayService, apiKeyID int64, c *gin.Context, body []byte) string {
	if gatewayService == nil {
		return ""
	}
	clientIP, userAgent := "", ""
	if c != nil {
		clientIP = strings.TrimSpace(ip.GetClientIP(c))
		userAgent = c.GetHeader("User-Agent")
	}
	return gatewayService.FindCyberSessionBlockedForRequest(ctx, apiKeyID, c, body, clientIP, userAgent)
}

func cyberSessionScopeKey(apiKeyID int64, c *gin.Context) string {
	if c == nil {
		return ""
	}
	return service.CyberSessionScopeKey(apiKeyID, strings.TrimSpace(ip.GetClientIP(c)), c.GetHeader("User-Agent"))
}

// enqueueCyberSessionBlockedOpsEntry captures request meta and enqueues the
// ops_error_logs entry for a locally blocked request.
func (h *OpenAIGatewayHandler) enqueueCyberSessionBlockedOpsEntry(c *gin.Context, apiKey *service.APIKey, model string, sessionBlockKey string) {
	if h.opsService == nil {
		return
	}
	// The dedicated cyber_session_blocked entry owns Ops semantics for this
	// request; suppress the generic middleware record of the same 403 response.
	c.Set(opsDedicatedErrorRecordedKey, true)
	meta := cyberPolicyOpsErrorMeta{Model: model, InboundEndpoint: GetInboundEndpoint(c), CreatedAt: time.Now(), SessionBlockKey: sessionBlockKey}
	meta.RequestID = c.Writer.Header().Get("X-Request-Id")
	if c.Request != nil && c.Request.URL != nil {
		meta.RequestPath = c.Request.URL.Path
	}
	if v, ok := c.Get(opsStreamKey); ok {
		if b, ok := v.(bool); ok {
			meta.Stream = b
		}
	}
	requestCtx := context.Background()
	if c.Request != nil {
		requestCtx = c.Request.Context()
	}
	meta.Platform = resolveOpsPlatform(requestCtx, apiKey, guessPlatformFromPath(meta.RequestPath))
	if c.Request != nil {
		meta.ClientRequestID, _ = c.Request.Context().Value(ctxkey.ClientRequestID).(string)
		meta.UserAgent = c.GetHeader("User-Agent")
		meta.ClientIP = strings.TrimSpace(ip.GetClientIP(c))
	}
	meta.APIKeyID = apiKey.ID
	meta.GroupID = apiKey.GroupID
	meta.APIKeyPrefix = keyPrefix(apiKey.Key, 8)
	if apiKey.User != nil {
		meta.UserID = apiKey.User.ID
	}
	enqueueOpsErrorLog(h.opsService, buildCyberSessionBlockedOpsEntry(meta))
}

// recordCyberPolicyIfMarked 在 gateway forward 返回后检查 cyber 标记。
// 若开启 cyber_policy 自动封号，先同步停用账号或触发 API Key，再异步写风控日志/邮件。
// 当次响应已发给用户，不影响本请求。forwardErrored 为 true 时才写 tokens=0 用量行，
// 避免与正常 RecordUsage 重复。每请求至多记录一次。
func (h *OpenAIGatewayHandler) recordCyberPolicyIfMarked(c *gin.Context, apiKey *service.APIKey, account *service.Account, subscription *service.UserSubscription, model string, forwardErrored bool, cyberBlockBody []byte, channelFields service.ChannelUsageFields, requestPayloadHash string, turnSnapshot ...*service.BillingPricingSnapshot) {
	mark := service.GetOpsCyberPolicy(c)
	if mark == nil {
		return
	}
	if c.GetBool(cyberPolicyRecordedKey) {
		return
	}
	c.Set(cyberPolicyRecordedKey, true)
	model = clientRequestedModel(c, model)

	requestID := c.Writer.Header().Get("X-Request-Id")
	var userID, apiKeyID int64
	var userEmail, apiKeyName, groupName string
	var groupID *int64
	if apiKey != nil {
		apiKeyID = apiKey.ID
		apiKeyName = apiKey.Name
		groupID = apiKey.GroupID
		if apiKey.User != nil {
			userID = apiKey.User.ID
			userEmail = apiKey.User.Email
		}
		if apiKey.Group != nil {
			groupName = apiKey.Group.Name
		}
	}
	inboundEndpoint := GetInboundEndpoint(c)
	upstreamEndpoint := ""
	accountPlatform := ""
	var accountID int64
	if account != nil {
		accountID = account.ID
		accountPlatform = account.Platform
		upstreamEndpoint = resolveOpenAIUpstreamEndpoint(c, account, nil)
	}
	stream := false
	if v, ok := c.Get(opsStreamKey); ok {
		if b, ok := v.(bool); ok {
			stream = b
		}
	}
	cmSvc := h.contentModerationService
	gwSvc := h.gatewayService
	opsSvc := h.opsService
	apiKeySvc := h.apiKeyService
	requestPath := ""
	if c.Request != nil && c.Request.URL != nil {
		requestPath = c.Request.URL.Path
	}
	requestCtx := context.Background()
	if c.Request != nil {
		requestCtx = c.Request.Context()
	}
	platform := resolveOpsPlatform(requestCtx, apiKey, guessPlatformFromPath(requestPath))
	var clientRequestID, userAgent, clientIPStr string
	if c.Request != nil {
		clientRequestID, _ = c.Request.Context().Value(ctxkey.ClientRequestID).(string)
		userAgent = c.GetHeader("User-Agent")
		clientIPStr = strings.TrimSpace(ip.GetClientIP(c))
	}
	// 提前拍成标量，避免在下方 goroutine 内访问 gin.Context。
	sessionID := service.ExtractClientSessionID(c)
	nativeCompactionV2 := service.IsOpenAINativeCompactionV2(c)
	if len(cyberBlockBody) > 0 {
		// WS reuses one gin context across turns; the current body, not the
		// first turn's marker, defines native compaction for logging and billing.
		nativeCompactionV2 = service.HasCompactionTriggerInInput(cyberBlockBody)
	}
	upstreamModel := strings.TrimSpace(c.GetString(service.OpsUpstreamModelKey))
	pricingAt := service.RequestPricingAtFromContext(requestCtx)
	apiKeyPrefix := ""
	if apiKey != nil {
		apiKeyPrefix = keyPrefix(apiKey.Key, 8)
	}
	opsMeta := cyberPolicyOpsErrorMeta{
		RequestID:       requestID,
		ClientRequestID: clientRequestID,
		Platform:        platform,
		Model:           model,
		RequestPath:     requestPath,
		Stream:          stream,
		InboundEndpoint: inboundEndpoint,
		UserAgent:       userAgent,
		APIKeyPrefix:    apiKeyPrefix,
		UserID:          userID,
		APIKeyID:        apiKeyID,
		AccountID:       accountID,
		GroupID:         groupID,
		ClientIP:        clientIPStr,
		CreatedAt:       time.Now(),
	}
	pricingSnapshot := service.BillingPricingSnapshotFromContext(requestCtx)
	if len(turnSnapshot) > 0 {
		pricingSnapshot = turnSnapshot[0]
	}
	cyberLogOnly := h.cyberPolicyLogOnly(c, apiKey)
	if gwSvc != nil && apiKey != nil && !cyberLogOnly {
		block := buildCyberSessionBlock(apiKey.ID, c, cyberBlockBody)
		if len(block.Keys) > 0 {
			blockCtx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
			gwSvc.MarkCyberSessionBlocked(blockCtx, block)
			cancel()
		}
	}
	promptExcerpt := service.ExtractPostModerationAuditText(
		service.InferContentModerationProtocol(inboundEndpoint, cyberBlockBody),
		cyberBlockBody,
	)
	recordProvider := mark.EffectiveProvider(accountPlatform)
	recordAction := mark.EffectiveAction()
	recordCategory := mark.EffectiveCategory()
	cyberEvent := service.CyberPolicyRecordInput{
		// 透传 Plus 既有的 log-only 判定（cyberPolicyLogOnly）：命中用户只保留证据，
		// 不进入硬阻断/处罚链路；会话屏蔽写入在上方已按同一开关跳过。
		LogOnly:         cyberLogOnly,
		RequestID:       requestID,
		UserID:          userID,
		UserEmail:       userEmail,
		APIKeyID:        apiKeyID,
		APIKeyName:      apiKeyName,
		GroupID:         groupID,
		GroupName:       groupName,
		Endpoint:        inboundEndpoint,
		Provider:        recordProvider,
		Action:          recordAction,
		Category:        recordCategory,
		Model:           model,
		Prompt:          promptExcerpt,
		UpstreamMessage: mark.Message,
		UpstreamBody:    mark.Body,
		UpstreamStatus:  mark.UpstreamStatus,
		UpstreamInTok:   mark.UpstreamInTok,
		UpstreamOutTok:  mark.UpstreamOutTok,
	}
	if cmSvc != nil {
		enforceCtx, enforceCancel := context.WithTimeout(context.Background(), 2*time.Second)
		cmSvc.EnforceCyberPolicyAutoBan(enforceCtx, cyberEvent)
		enforceCancel()
	}
	frozenUsageCtx := service.WithUsageOutboundMetadata(context.Background(), nil)
	if c != nil && c.Request != nil {
		frozenUsageCtx = service.WithUsageOutboundSnapshot(context.Background(), c.Request.Context())
	}
	go func() {
		ctx, cancel := context.WithTimeout(frozenUsageCtx, 30*time.Second)
		defer cancel()
		if cmSvc != nil {
			cmSvc.RecordCyberPolicyEvent(ctx, cyberEvent)
		}
		if forwardErrored && gwSvc != nil {
			gwSvc.RecordCyberPolicyUsageLog(ctx, service.CyberPolicyUsageInput{
				PricingSnapshot:    pricingSnapshot,
				APIKey:             apiKey,
				Account:            account,
				Subscription:       subscription,
				RequestID:          requestID,
				Model:              model,
				UpstreamModel:      upstreamModel,
				PricingAt:          pricingAt,
				Stream:             stream,
				InputTokens:        mark.UpstreamInTok,
				OutputTokens:       mark.UpstreamOutTok,
				InboundEndpoint:    inboundEndpoint,
				UpstreamEndpoint:   upstreamEndpoint,
				UserAgent:          userAgent,
				IPAddress:          clientIPStr,
				SessionID:          sessionID,
				RequestPayloadHash: requestPayloadHash,
				APIKeyService:      apiKeySvc,
				NativeCompactionV2: nativeCompactionV2,
				ChannelUsageFields: channelFields,
			})
		}
		if opsSvc != nil {
			enqueueOpsErrorLog(opsSvc, buildCyberPolicyOpsErrorEntry(opsMeta, mark))
		}
	}()
}

func (h *OpenAIGatewayHandler) recordOpenAISafetyIfMarked(c *gin.Context, apiKey *service.APIKey, account *service.Account, model string, requestBody []byte) {
	if h == nil || c == nil || service.GetOpsCyberPolicy(c) != nil {
		return
	}
	mark := service.GetOpsOpenAISafety(c)
	if mark == nil {
		return
	}
	if c.GetBool(openAISafetyRecordedKey) {
		return
	}
	c.Set(openAISafetyRecordedKey, true)
	cmSvc := h.contentModerationService
	if cmSvc == nil {
		return
	}
	model = clientRequestedModel(c, model)
	requestID := ""
	if c.Request != nil {
		requestID = contentModerationRequestID(c.Request.Context())
	}
	if requestID == "" {
		requestID = c.Writer.Header().Get("X-Request-Id")
	}
	inboundEndpoint := GetInboundEndpoint(c)
	upstreamModel := strings.TrimSpace(c.GetString(service.OpsUpstreamModelKey))
	promptExcerpt := service.ExtractPostModerationAuditText(
		service.InferContentModerationProtocol(inboundEndpoint, requestBody),
		requestBody,
	)
	in := service.OpenAISafetyRecordInput{
		LogOnly:           h.cyberPolicyLogOnly(c, apiKey),
		IsImageModel:      service.IsImageGenerationSafetyModel(model) || service.IsImageGenerationSafetyModel(upstreamModel),
		IsImageGeneration: service.IsExplicitImageGenerationIntent(inboundEndpoint, model, requestBody),
		RequestID:         requestID,
		Endpoint:          inboundEndpoint,
		Model:             model,
		Prompt:            promptExcerpt,
		Category:          mark.Category,
		UpstreamStatus:    mark.UpstreamStatus,
		UpstreamType:      mark.ErrorType,
		UpstreamCode:      mark.Code,
		UpstreamMessage:   mark.Message,
		UpstreamBody:      mark.Body,
		UpstreamRequestID: mark.UpstreamRequestID,
	}
	if apiKey != nil {
		in.APIKeyID = apiKey.ID
		in.APIKeyName = apiKey.Name
		in.GroupID = apiKey.GroupID
		if apiKey.User != nil {
			in.UserID = apiKey.User.ID
			in.UserEmail = apiKey.User.Email
		}
		if apiKey.Group != nil {
			in.GroupName = apiKey.Group.Name
		}
	}
	if account != nil {
		in.Provider = account.Platform
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), imageSafetyRecordTimeout)
		defer cancel()
		cmSvc.RecordOpenAISafetyEvent(ctx, in)
	}()
}

// clearCyberPolicyTurnState resets the cyber mark and recorded guard after a
// logical WS turn has finished.
func clearCyberPolicyTurnState(c *gin.Context) {
	clearCyberPolicyAttemptState(c, true)
}

func clearCyberPolicyAttemptState(c *gin.Context, resetRecorded bool) {
	if c == nil {
		return
	}
	service.ClearOpsCyberPolicy(c)
	service.ClearOpsOpenAISafety(c)
	if resetRecorded {
		c.Set(cyberPolicyRecordedKey, false)
		c.Set(openAISafetyRecordedKey, false)
	}
}

func summarizeWSCloseErrorForLog(err error) (string, string) {
	if err == nil {
		return "-", "-"
	}
	statusCode := coderws.CloseStatus(err)
	if statusCode == -1 {
		return "-", "-"
	}
	closeStatus := fmt.Sprintf("%d(%s)", int(statusCode), statusCode.String())
	closeReason := "-"
	var closeErr coderws.CloseError
	if errors.As(err, &closeErr) {
		reason := strings.TrimSpace(closeErr.Reason)
		if reason != "" {
			closeReason = reason
		}
	}
	return closeStatus, closeReason
}
