package service

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/apicompat"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/logger"
	"github.com/LuckyKuang/sub2api-plus/internal/util/responseheaders"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
	"go.uber.org/zap"
)

// 本文件收敛三个 CC（Chat Completions）forwarder 之间重复的 HTTP 管线与 SSE
// 循环骨架（PR #3802 遗留项）：
//
//   - forwardAsRawChatCompletions          （原生 CC 直转）
//   - forwardResponsesViaRawChatCompletions（/v1/responses → CC 回退）
//   - forwardAnthropicViaRawChatCompletions（/v1/messages → CC 回退）
//
// 以及 messages / chat_completions 两条 Responses 主路径中逐字相同的错误处理块。
// 所有 helper 都是对既有内联代码的等价提取，不改变任何行为；各路径的差异
// （GLM effort 归一化、fast policy、Grok 分支、ClientDisconnect 语义等）仍留在
// 调用方，属于有意保留的行为差异，不在此强行统一。

// newUpstreamSSEScanner 构造读取上游 SSE 流的行扫描器，按配置放大单行上限。
func (s *OpenAIGatewayService) newUpstreamSSEScanner(r io.Reader) *bufio.Scanner {
	scanner := bufio.NewScanner(r)
	maxLineSize := defaultMaxLineSize
	if s.cfg != nil && s.cfg.Gateway.MaxLineSize > 0 {
		maxLineSize = s.cfg.Gateway.MaxLineSize
	}
	scanner.Buffer(make([]byte, 0, 64*1024), maxLineSize)
	scanner.Split(newBoundedSSESplit(s.cfg, maxLineSize, nil))
	return scanner
}

// newStreamHeaderWriter 返回幂等的 SSE 响应头写入闭包：首次调用时透传过滤后的
// 上游响应头并写入标准 SSE 头 + 200 状态码，后续调用为 no-op。延迟到首个事件
// 写出前才提交响应头，使上游早期失败仍可改走 failover 或非流式错误响应。
func (s *OpenAIGatewayService) newStreamHeaderWriter(c *gin.Context, upstream http.Header, account *Account) func() {
	headersWritten := false
	return func() {
		if headersWritten {
			return
		}
		headersWritten = true
		if s.responseHeaderFilter != nil {
			responseheaders.WriteFilteredHeaders(c.Writer.Header(), upstream, s.responseHeaderFilter)
		}
		s.finalizeCodexClientQuotaHeaders(c.Writer.Header(), c, account)
		c.Writer.Header().Set("Content-Type", "text/event-stream")
		c.Writer.Header().Set("Cache-Control", "no-cache")
		c.Writer.Header().Set("Connection", "keep-alive")
		c.Writer.Header().Set("X-Accel-Buffering", "no")
		c.Writer.WriteHeader(http.StatusOK)
	}
}

// readOpenAIUpstreamError 读取上游错误体并把 resp.Body 回卷为可重读的副本
// （下游 handleXxxErrorResponse 需要再次读取），返回原始错误体与脱敏后的
// 上游错误消息。
func (s *OpenAIGatewayService) readOpenAIUpstreamError(resp *http.Response) ([]byte, string) {
	respBody, upstreamMsg, _ := s.readOpenAIUpstreamErrorWithCompleteness(resp)
	return respBody, upstreamMsg
}

func (s *OpenAIGatewayService) readOpenAIUpstreamErrorWithCompleteness(resp *http.Response) ([]byte, string, bool) {
	limit := openAIUpstreamErrorBodyReadLimitForConfig(nil)
	if s != nil {
		limit = openAIUpstreamErrorBodyReadLimitForConfig(s.cfg)
	}
	respBody, readErr := readUpstreamErrorResponseBody(resp, limit+1, UpstreamErrorBodyReadTimeout)
	complete := readErr == nil && int64(len(respBody)) <= limit
	if int64(len(respBody)) > limit {
		respBody = respBody[:limit]
	}
	_ = resp.Body.Close()
	resp.Body = io.NopCloser(bytes.NewReader(respBody))

	upstreamMsg := strings.TrimSpace(extractUpstreamErrorMessage(respBody))
	upstreamMsg = sanitizeUpstreamErrorMessage(upstreamMsg)
	return respBody, upstreamMsg, complete
}

// failoverOpenAIUpstreamHTTPError 对 >=400 的上游响应做 failover 判定：命中时
// 记录 ops 事件、执行账号级错误处置并返回 *UpstreamFailoverError；未命中返回
// nil，调用方继续走各自端点格式的非 failover 错误处理链。
func (s *OpenAIGatewayService) failoverOpenAIUpstreamHTTPError(
	ctx context.Context,
	c *gin.Context,
	account *Account,
	resp *http.Response,
	respBody []byte,
	upstreamMsg string,
	upstreamModel string,
) *UpstreamFailoverError {
	if hit, _, _ := detectOpenAICyberPolicy(respBody); hit {
		return nil
	}
	if isClaudeSafeguardForAccount(account, resp.StatusCode, respBody, upstreamModel) {
		return nil
	}
	shouldFailover := s.shouldFailoverOpenAIUpstreamResponse(account, resp.StatusCode, upstreamMsg, respBody)
	tempUnscheduled := false
	if c != nil && account != nil && account.Platform != PlatformGrok && !shouldFailover && !IsResponseCommitted(c) && s.rateLimitService != nil {
		tempUnscheduled = s.rateLimitService.CheckErrorPolicy(ctx, account, resp.StatusCode, respBody, upstreamModel) == ErrorPolicyTempUnscheduled
		shouldFailover = tempUnscheduled
	}
	if account != nil && account.Platform == PlatformGrok {
		shouldFailover = s.shouldFailoverGrokUpstreamError(resp.StatusCode, respBody)
	}
	if account != nil && account.Platform == PlatformGrok {
		s.handleGrokAccountUpstreamError(ctx, account, resp.StatusCode, resp.Header, respBody)
	}
	if !shouldFailover {
		return nil
	}
	upstreamDetail := ""
	if s.cfg != nil && s.cfg.Gateway.LogUpstreamErrorBody {
		maxBytes := s.cfg.Gateway.LogUpstreamErrorBodyMaxBytes
		if maxBytes <= 0 {
			maxBytes = 2048
		}
		upstreamDetail = truncateString(string(respBody), maxBytes)
	}
	if connectivityErr := s.handleOpenAIUpstreamConnectivityHTTPError(c, account, resp, respBody, upstreamMsg, upstreamDetail, false); connectivityErr != nil {
		return connectivityErr
	}
	if isOpenAIProxyRetryBufferLimitError(resp.StatusCode, upstreamMsg, respBody) {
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
		return newOpenAIUpstreamFailoverError(resp.StatusCode, resp.Header, respBody, upstreamMsg, false)
	}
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
	shouldDisable := tempUnscheduled
	if account.Platform != PlatformGrok && !tempUnscheduled {
		shouldDisable = s.handleOpenAIAccountUpstreamError(ctx, account, resp.StatusCode, resp.Header, respBody, upstreamModel)
	}
	return s.newOpenAIAccountFailoverError(
		account,
		resp.StatusCode,
		resp.Header,
		respBody,
		upstreamMsg,
		shouldDisable,
		!shouldDisable && account.IsPoolMode() && (account.IsPoolModeRetryableStatus(resp.StatusCode) || isOpenAITransientProcessingError(resp.StatusCode, upstreamMsg, respBody)),
	)
}

// openAIChatCompletionsTargetURL 解析账号的（非 Grok）Chat Completions 上游端点。
func (s *OpenAIGatewayService) openAIChatCompletionsTargetURL(account *Account) (string, error) {
	baseURL := account.GetOpenAIBaseURL()
	if baseURL == "" {
		if account.IsMultiProtocolAPIKey() {
			// 多协议网关缺 base 时必须显式失败：回落官方域名会把第三方 key
			// 明文发到 api.openai.com。
			return "", fmt.Errorf("account %d has no openai base url", account.ID)
		}
		baseURL = "https://api.openai.com"
	}
	validatedURL, err := s.validateUpstreamBaseURL(baseURL)
	if err != nil {
		return "", fmt.Errorf("invalid base_url: %w", err)
	}
	return buildOpenAIChatCompletionsURL(validatedURL), nil
}

// resolveCCFallbackTarget 解析两条 CC 回退路径共用的账号凭证与上游端点
// （APIKey 账号，以及保留各自官方凭据/地址语义的 Grok 和 ZCode linked 账号）。
func (s *OpenAIGatewayService) resolveCCFallbackTarget(ctx context.Context, c *gin.Context, account *Account) (apiKey string, targetURL string, err error) {
	ctx = WithOutboundIdentityScope(ctx, c)
	if account.IsGrok() {
		apiKey, _, err = s.GetRequestCredential(ctx, c, account)
		if err != nil {
			return "", "", err
		}
		account, err = requestCredentialAccount(withRequestCredentialOwner(ctx, account, apiKey), account)
		if err != nil {
			return "", "", err
		}
		targetURL, err = buildGrokChatCompletionsURL(account, s.cfg, s.settingService)
		return apiKey, targetURL, err
	}
	if account.Platform == PlatformZhipu && account.Type == AccountTypeOAuth {
		apiKey, _, err = s.GetRequestCredential(ctx, c, account)
		if err != nil {
			return "", "", err
		}
	} else {
		apiKey = strings.TrimSpace(account.GetOpenAIProtocolAPIKey())
		if apiKey == "" {
			if account.Type == AccountTypeAPIKey {
				return "", "", s.accountCredentialFailure(ctx, c, account, NewAccountCredentialFailure("account_credential_missing", nil))
			}
			return "", "", fmt.Errorf("account %d missing api_key", account.ID)
		}
	}
	targetURL, err = s.openAIChatCompletionsTargetURL(account)
	if err != nil {
		return "", "", err
	}
	return apiKey, targetURL, nil
}

// sendCCUpstreamRequest 构建并发送 CC 上游请求：分离的上游 context、OpenAI HTTP
// profile、标准头（含流式 Accept 切换）、客户端 header 白名单透传、自定义 UA 与
// 账号级 header 覆写，最后经代理发出。传输层失败（DNS/TCP/TLS，无 HTTP 响应）
// 统一由 handleOpenAIUpstreamTransportError 归一为 failover。
//
// userAgent 为空时保留默认 UA；Grok 的默认 UA 兜底由调用方解析后传入。
func (s *OpenAIGatewayService) sendCCUpstreamRequest(
	ctx context.Context,
	c *gin.Context,
	account *Account,
	targetURL string,
	body []byte,
	stream bool,
	bearerToken string,
	userAgent string,
	grokCacheIdentity string,
) (*http.Response, error) {
	selectedAccount := account
	if account.IsGrok() {
		ctx = WithOutboundIdentityScope(ctx, c)
		ctx = withRequestCredentialOwner(ctx, account, bearerToken)
		owner, err := requestCredentialAccount(ctx, account)
		if err != nil {
			return nil, err
		}
		account = owner
		// Both converted fallbacks and raw Chat calls may have resolved their
		// target before a refresh. Build it again from the acquired grant.
		targetURL, err = buildGrokChatCompletionsURL(account, s.cfg, s.settingService)
		if err != nil {
			return nil, err
		}
		userAgent = account.GetOpenAIUserAgent()
	}
	// DeepSeek thinking mode 要求历史 assistant 回传 reasoning_content。
	// Responses→CC 回退在加密-only / 缺 reasoning item 且缓存未命中时会漏掉该
	// 字段，上游 400 "The `reasoning_content` in the thinking mode must be
	// passed back to the API"。在共用出站点补空格占位，真实明文不覆盖。
	body = ensureDeepSeekChatReasoningPlaceholders(account, body)
	// 百炼对 temperature ≥ 2 回 400 "'temperature' must be Float"（越界，文案
	// 误导）；DeepSeek 系上游出站前钳进 [0, 1.99]。
	body = clampDeepSeekChatTemperature(account, body)
	// AI Studio rejects replayed tool calls without a Gemini thought signature.

	// Ollama Cloud 请求期定价预检（raw CC 出站）：未定价模型在任何上游 I/O 之前
	// 显式 400，且 400 已由 helper 写出。非 failover 错误 ⇒ 不换号、不写账号处置。
	if err := s.enforceOllamaCloudRequestPricingPreflight(ctx, c, account, body); err != nil {
		return nil, err
	}
	body = normalizeStepFunChatCompletionsBody(account, body)
	if account != nil && account.Platform == PlatformGrok {
		// Grok negotiates request compression below. Instructions must run on
		// the final plain JSON before that encoding step.
		body = s.applyPluginInstructionsToBody(ctx, body, account, APIProtocolChatCompletions)
	}
	upstreamCtx, releaseUpstreamCtx := detachUpstreamContext(ctx)
	if account != nil && account.Platform == PlatformGrok {
		upstreamCtx = withPluginInstructionsApplied(upstreamCtx)
	}
	upstreamReq, err := http.NewRequestWithContext(upstreamCtx, http.MethodPost, targetURL, bytes.NewReader(body))
	releaseUpstreamCtx()
	if err != nil {
		return nil, fmt.Errorf("build upstream request: %w", err)
	}
	// 记录本次实际选择的协议端点，供错误日志和用量日志在没有
	// OpenAIForwardResult（例如 503/传输失败）时使用。每次发送都覆盖，
	// 避免 Gin context 在账号 failover 尝试之间残留旧端点。
	SetActualOpenAIUpstreamEndpoint(c, "/v1/chat/completions")
	profile := HTTPUpstreamProfileOpenAI
	if account != nil && account.Platform == PlatformGrok {
		profile = HTTPUpstreamProfileGrok
	}
	upstreamReq = upstreamReq.WithContext(WithHTTPUpstreamProfile(upstreamReq.Context(), profile))
	upstreamReq.Header.Set("Content-Type", "application/json")
	upstreamReq.Header.Set("Authorization", "Bearer "+bearerToken)
	upstreamReq.Header.Set("Accept", grokSamplerAcceptHeader(stream))

	// 透传白名单中的客户端 header。详见 openaiCCRawAllowedHeaders 的设计说明。
	for key, values := range c.Request.Header {
		lowerKey := strings.ToLower(key)
		if account.Platform != PlatformGrok && openaiCCRawAllowedHeaders[lowerKey] {
			for _, v := range values {
				upstreamReq.Header.Add(key, v)
			}
		}
	}
	if userAgent != "" {
		upstreamReq.Header.Set("user-agent", userAgent)
	}

	if account.Platform == PlatformGrok {
		if account.IsGrokOAuth() {
			applyGrokCLIHeaders(upstreamReq.Header)
		}
		if err := applyGrokRequestMetadataForRequest(upstreamReq, c, account, body, grokCacheIdentity); err != nil {
			return nil, err
		}
	}
	applyOpenAIChatSessionIDHeader(c, account, upstreamReq.Header, body)
	// OpenAI identity is always the final stage. Other providers retain their
	// existing generic override behavior.
	if account.Platform == PlatformOpenAI {
		account.applyOpenAIHeaderOverrides(upstreamReq.Header)
		identity := s.applyOpenAIOutboundIdentity(ctx, account, upstreamReq.Header, true)
		SetOpsRoutingDiagnostics(c, &OpsRoutingDiagnostics{OutboundIdentitySource: identity.Source})
	} else {
		account.ApplyHeaderOverrides(upstreamReq.Context(), upstreamReq.Header)
	}
	applyOpenCodeSessionHeader(c, account, targetURL, upstreamReq.Header, body)
	if account.Platform == PlatformGrok {
		// Accept is a Grok request-owned operation declaration: it follows the
		// streaming state of the final body and survives account header
		// overrides.
		upstreamReq.Header.Set("Accept", grokSamplerAcceptHeader(stream))
		// Chat Completions sampler requests negotiate the same final-JSON
		// compression as the Responses and Messages adapters.
		s.applyGrokRequestCompression(upstreamReq, account, body, s.settingService)
	}

	proxyURL := ""
	if account.ProxyID != nil && account.Proxy != nil {
		proxyURL = account.Proxy.URL()
	}
	resp, err := s.doOpenAIUpstream(upstreamReq, proxyURL, selectedAccount)
	if err != nil {
		return nil, s.handleOpenAIUpstreamTransportError(ctx, c, selectedAccount, err, false)
	}
	return resp, nil
}

// ccStreamScanState 是 scanCCStream 返回的读取状态快照。
type ccStreamScanState struct {
	// Usage 为 include_usage chunk 中最近一次出现的用量（上游可能重复发送，
	// 总是保留最新值）；终态事件中的用量由调用方在 finalize 阶段自行覆盖。
	Usage    OpenAIUsage
	SawUsage bool
	// SawDone 表示上游发出了 [DONE] 哨兵。
	SawDone  bool
	SawError bool
	// Err 为 scanner 读错误（客户端 context 取消不属于此类，会原样带出）。
	// 非 nil 时跳过 finalize。客户端已断开时保留部分用量，不将排水超时归因于上游。
	Err error
	// ProtocolErr records an explicit upstream error independently of read I/O.
	ProtocolErr  error
	FirstTokenMs *int
}

// An explicit provider error is a protocol failure even when its HTTP status
// is 200. Keep the upstream body for the established failover/error renderer;
// never decode it as an empty successful completion or fabricate usage.
func ccExplicitUpstreamError(body []byte) error {
	if !gjson.GetBytes(body, "error").IsObject() {
		return nil
	}
	return &UpstreamFailoverError{StatusCode: http.StatusBadGateway, ResponseBody: body}
}

func (s ccStreamScanState) usageIncomplete() bool {
	return s.Err != nil || s.SawError || !s.SawDone
}

func ccObservedUsageSource(sawUsage, incomplete bool) string {
	if !sawUsage {
		return UsageSourceUnknown
	}
	if incomplete {
		return UsageSourcePartial
	}
	return UsageSourceUpstreamExact
}

func (s ccStreamScanState) usageSource(clientDisconnected bool) string {
	return ccObservedUsageSource(s.SawUsage, s.usageIncomplete() || clientDisconnected)
}

func (s ccStreamScanState) completionError() error {
	if s.Err != nil {
		return s.Err
	}
	if s.ProtocolErr != nil {
		return s.ProtocolErr
	}
	if !s.SawDone {
		return errors.New("missing [DONE]")
	}
	return nil
}

// readChatStreamLines keeps the upstream meter alive after a downstream
// disconnect. An idle drain closes the body without penalizing the provider.
func (s *OpenAIGatewayService) readChatStreamLines(ctx context.Context, scanner *bufio.Scanner, disconnected *bool, handle func(string) bool) error {
	pump := newAnthropicNativeLinePump(scanner, anthropicNativeStreamInterval(s.cfg), s.cfg)
	defer pump.stop()
	gone := ctx.Done()
	for {
		if *disconnected || ctx.Err() != nil {
			*disconnected = true
			gone = nil
			pump.enableInterval(anthropicCompatDisconnectDrainInterval)
		}
		line, err := pump.nextOrClientGone(gone)
		// Both the client and a buffered line (or the timer) can be ready.
		if ctx.Err() != nil {
			*disconnected = true
		}
		switch {
		case errors.Is(err, errAnthropicNativeClientGone):
			continue
		case errors.Is(err, io.EOF):
			return nil
		case err != nil:
			return err
		case handle(line):
			return nil
		}
	}
}

// scanCCStream 驱动两条 CC 回退路径共享的 SSE 读循环：提取 data 行、在 [DONE]
// 哨兵处停止、保留最新 usage，并把每个解析成功的 chunk 交给
// emit 回调做各自的协议转换与写出。读错误按既有约定过滤 context 取消类噪声后
// 记入 Warn 日志。account 与 upstreamModel 用于在解析成 chunk 之前对原始 SSE 行
// 做 Ollama Cloud DeepSeek reasoning 归一化（未命中时字节级透传，语义等同不挂）。
func (s *OpenAIGatewayService) scanCCStream(
	c *gin.Context,
	resp *http.Response,
	account *Account,
	upstreamModel string,
	logPrefix string,
	requestID string,
	startTime time.Time,
	clientDisconnected *bool,
	emit func(*apicompat.ChatCompletionsChunk),
) ccStreamScanState {
	var st ccStreamScanState
	var acceptance openAIChatTakeoverAcceptance
	var pending []*apicompat.ChatCompletionsChunk
	var pendingBytes int64

	scanner := s.newUpstreamSSEScanner(resp.Body)
	// handleLine processes one line and stops at a protocol terminal.
	handleLine := func(line string) bool {
		// Ollama Cloud DeepSeek 出站：在解析成 chunk 之前把 reasoning/thinking 归一化
		// 成 reasoning_content，让协议转换器看到与官方 DeepSeek 完全一致的形态。
		line = applyRawChatCompletionsReasoningCompatSSELine(account, upstreamModel, line)
		payload, ok := extractOpenAISSEDataLine(line)
		if !ok {
			return false
		}
		payload = strings.TrimSpace(payload)
		if payload == "" {
			return false
		}
		if payload == "[DONE]" {
			st.SawDone = true
			if openAISessionTakeoverPending(c.Request.Context()) {
				st.Err = ErrOpenAISessionRouteNotAccepted
			}
			return true
		}
		if gjson.Get(payload, "error").IsObject() {
			st.SawError = true
			st.ProtocolErr = ccExplicitUpstreamError([]byte(payload))
			return true
		}
		// 观察上游 CC chunk 回显的 model / service_tier（计费以回显为准）。
		// CC chunk 无 type 字段，按 untyped payload 观察（上游约束：只有终止
		// 事件与无类型 body 报告实际处理档位）。
		if observer := upstreamResponseModelObserverFromContext(c); observer != nil {
			observer.ObserveOpenAI([]byte(payload), "")
		}
		MarkOpenAIUpstreamSafetyEvent(c, http.StatusOK, []byte(payload), requestID)

		if u := extractCCStreamUsage(payload); u != nil {
			st.Usage = *u
			st.SawUsage = true
		}

		var chunk apicompat.ChatCompletionsChunk
		if err := json.Unmarshal([]byte(payload), &chunk); err != nil {
			logger.L().Warn(logPrefix+": failed to parse chat stream chunk",
				zap.Error(err),
				zap.String("request_id", requestID),
			)
			return false
		}
		if !st.SawError && acceptance.observe(&chunk, st.Usage) {
			if err := commitOpenAISessionTakeover(c.Request.Context()); err != nil {
				st.Err = err
				return true
			}
		}
		// Preserve structural/finish chunks for conversion while withholding
		// candidate output until persistent acceptance succeeds.
		if openAISessionTakeoverPending(c.Request.Context()) {
			pendingBytes += int64(len(payload))
			if pendingBytes > openAIFirstOutputStageMaxBytes {
				st.Err = ErrOpenAISessionRouteNotAccepted
				return true
			}
			pending = append(pending, &chunk)
			return false
		}
		for _, staged := range pending {
			emit(staged)
		}
		pending = nil
		pendingBytes = 0
		emit(&chunk)
		return false
	}

	if readErr := s.readChatStreamLines(c.Request.Context(), scanner, clientDisconnected, handleLine); readErr != nil {
		st.Err = readErr
	}
	if errors.Is(st.Err, errAnthropicNativeStreamIdle) {
		_ = resp.Body.Close()
		if *clientDisconnected {
			return st
		}
		streamInterval := anthropicNativeStreamInterval(s.cfg)
		logger.L().Warn(logPrefix+": data interval timeout",
			zap.String("request_id", requestID),
			zap.String("model", upstreamModel),
			zap.Duration("interval", streamInterval),
		)
		if s.rateLimitService != nil && c.Request != nil {
			s.rateLimitService.HandleStreamTimeout(c.Request.Context(), account, upstreamModel)
		}
	} else if err := st.Err; err != nil {
		if !errors.Is(err, context.Canceled) && !errors.Is(err, context.DeadlineExceeded) {
			logger.L().Warn(logPrefix+": stream read error",
				zap.Error(err),
				zap.String("request_id", requestID),
			)
		}
		st.Err = err
	}
	if st.Err == nil && openAISessionTakeoverPending(c.Request.Context()) {
		st.Err = ErrOpenAISessionRouteNotAccepted
	}

	return st
}

// readCCUpstreamJSONResponse 读取并解析 CC 非流式 JSON 响应，失败时以调用方
// 端点格式回写错误；成功时顺带提取 usage。account 与 upstreamModel 用于在解析
// 成结构体之前对原始响应体做 Ollama Cloud DeepSeek reasoning 归一化（未命中时
// 字节级透传，语义等同不挂）。
func (s *OpenAIGatewayService) readCCUpstreamJSONResponse(
	c *gin.Context,
	resp *http.Response,
	account *Account,
	upstreamModel string,
	writeError compatErrorWriter,
) (*apicompat.ChatCompletionsResponse, OpenAIUsage, string, error) {
	respBody, err := ReadUpstreamResponseBody(resp.Body, s.cfg, c, openAITooLargeError)
	if err != nil {
		if !errors.Is(err, ErrUpstreamResponseBodyTooLarge) {
			writeError(c, http.StatusBadGateway, "api_error", "Failed to read upstream response")
		}
		return nil, OpenAIUsage{}, UsageSourceUnknown, fmt.Errorf("read upstream body: %w", err)
	}
	if err := ccExplicitUpstreamError(respBody); err != nil {
		return nil, OpenAIUsage{}, UsageSourceUnknown, err
	}

	// Ollama Cloud DeepSeek 出站：在解析成结构体之前把 message/delta 里的
	// reasoning/thinking 归一化成 reasoning_content，让协议转换器看到与官方
	// DeepSeek 完全一致的形态。
	respBody = applyRawChatCompletionsReasoningCompatResponse(account, upstreamModel, respBody)

	var ccResp apicompat.ChatCompletionsResponse
	if err := json.Unmarshal(respBody, &ccResp); err != nil {
		writeError(c, http.StatusBadGateway, "api_error", "Failed to parse upstream response")
		return nil, OpenAIUsage{}, UsageSourceUnknown, fmt.Errorf("parse chat completions response: %w", err)
	}
	// 观察上游 CC JSON 回显的 model / service_tier（计费以回显为准）。
	// CC JSON 无 type 字段，按 untyped payload 观察（上游约束）。
	if observer := upstreamResponseModelObserverFromContext(c); observer != nil {
		observer.ObserveOpenAI(respBody, "")
	}
	MarkOpenAIUpstreamSafetyEvent(c, resp.StatusCode, respBody, resp.Header.Get("x-request-id"))

	usage, sawUsage := extractOpenAIUsageFromJSONBytes(respBody)
	if err := commitOpenAISessionTakeoverJSON(c.Request.Context(), respBody); err != nil {
		return nil, usage, ccObservedUsageSource(sawUsage, true), err
	}
	return &ccResp, usage, ccObservedUsageSource(sawUsage, false), nil
}

// writeOpenAIResponsesFallbackError 以 /v1/responses 回退路径的既有错误格式回写
// （裸 error 对象；不调用 MarkResponseCommitted，与原内联写法保持一致）。
func writeOpenAIResponsesFallbackError(c *gin.Context, statusCode int, errType, message string) {
	MarkResponseCommitted(c)
	c.JSON(statusCode, gin.H{
		"error": gin.H{
			"type":    errType,
			"message": message,
		},
	})
}
