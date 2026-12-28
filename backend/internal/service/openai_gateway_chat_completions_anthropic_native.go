package service

// 国产供应商 Anthropic 协议账号的 CC 入站反向路径。
//
// 客户端说 OpenAI Chat Completions、上游是供应商原生 Anthropic 端点
// （api_protocol=anthropic）时的交叉组合：请求 CC→Responses→Anthropic 转换，
// 响应 Anthropic→Responses→CC 转换。转换链与 Anthropic 平台的
// gateway_forward_as_chat_completions.go 完全一致（复用同一组 apicompat
// 状态机），仅上游发送/错误处理对齐 OpenAI 网关语义。

import (
	"bufio"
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

// forwardChatCompletionsViaNativeAnthropic serves OpenAI /v1/chat/completions
// clients through a CN provider's native Anthropic endpoint.
//
// Conversion chain:
//
//	Request:  Chat Completions → Responses → Anthropic (chained)
//	Response: Anthropic events → Responses events → CC chunks (chained state machines)
func (s *OpenAIGatewayService) forwardChatCompletionsViaNativeAnthropic(
	ctx context.Context,
	c *gin.Context,
	account *Account,
	body []byte,
	defaultMappedModel string,
) (forwardResult *OpenAIForwardResult, firstByteResultErr error) {
	startTime := time.Now()
	SetActualOpenAIUpstreamEndpoint(c, "/v1/messages")
	ctx, byteTiming := beginFirstByteTiming(ctx, startTime)
	defer func() {
		if forwardResult != nil && forwardResult.FirstByteMs == nil {
			forwardResult.FirstByteMs = byteTiming.Milliseconds()
		}
	}()
	if diagnosticRequestedReasoningEffortFromContext(ctx) == nil {
		ctx = WithRawRequestedReasoningEffort(ctx, body)
	}

	// 1. Parse Chat Completions request
	var ccReq apicompat.ChatCompletionsRequest
	if err := parseChatRequestForBridge(body, account.Platform, &ccReq); err != nil {
		writeChatCompletionsError(c, http.StatusBadRequest, "invalid_request_error", "Failed to parse request body")
		return nil, fmt.Errorf("parse chat completions request: %w", err)
	}
	originalModel := ccReq.Model
	if strings.TrimSpace(originalModel) == "" {
		writeChatCompletionsError(c, http.StatusBadRequest, "invalid_request_error", "model is required")
		return nil, fmt.Errorf("missing model in request")
	}
	clientStream := ccReq.Stream

	// 2. Convert CC → Responses → Anthropic (chained conversion)
	responsesReq, err := chatCompletionsToResponses(s.cfg, &ccReq)
	if err != nil {
		if !writeChatInputAudioValidationError(c, err) {
			writeChatCompletionsError(c, http.StatusBadRequest, "invalid_request_error", "Failed to convert request")
		}
		return nil, fmt.Errorf("convert chat completions to responses: %w", err)
	}
	// 2.1 先解析映射后的上游模型，再选择 thinking/工具协议（Claude 5.5 校验与
	// Responses → Anthropic 的协议决策都必须看到最终上游模型）。映射语义沿用 Plus
	// 的 OpenAI 网关统一入口规则，见下方步骤 3。
	billingModel := resolveOpenAIForwardModel(account, originalModel, defaultMappedModel)
	upstreamModel := normalizeOpenAIModelForUpstream(account, billingModel)
	if err := validateClaude55Request(body, upstreamModel); err != nil {
		writeChatCompletionsError(c, http.StatusBadRequest, "invalid_request_error", err.Error())
		return nil, err
	}
	responsesReq.Model = upstreamModel
	anthropicReq, err := apicompat.ResponsesToAnthropicRequest(responsesReq)
	if err != nil {
		writeChatCompletionsError(c, http.StatusBadRequest, "invalid_request_error", "Failed to convert request")
		return nil, fmt.Errorf("convert responses to anthropic: %w", err)
	}

	// 3. Model mapping（OpenAI 网关统一入口的映射语义；变量已在步骤 2.1 解析）
	anthropicReq.Model = upstreamModel

	// 4. Force upstream streaming（客户端原始终决定响应格式；
	// 上游恒为流式，非流式由缓冲路径组装）。
	anthropicReq.Stream = true
	reqStream := true

	applyChatCompletionsAnthropicAutoCache(account, upstreamModel, body, anthropicReq)

	logger.L().Debug("openai chat_completions: forwarding via native anthropic endpoint",
		zap.Int64("account_id", account.ID),
		zap.String("original_model", originalModel),
		zap.String("billing_model", billingModel),
		zap.String("upstream_model", upstreamModel),
		zap.Bool("client_stream", clientStream),
	)

	anthropicBody, err := json.Marshal(anthropicReq)
	if err != nil {
		return nil, fmt.Errorf("marshal anthropic request: %w", err)
	}
	anthropicBody = withChatCompletionsMetadataUserID(body, anthropicBody)

	// 与 /v1/messages 直通路径相同的 pre-filter。
	anthropicBody = StripEmptyTextBlocks(anthropicBody)
	anthropicBody = FilterWebSearchHistoryBlocks(anthropicBody, upstreamModel)
	anthropicBody = enforceCacheControlLimit(anthropicBody)
	if IsCNProvider(account.Platform) {
		anthropicBody, _, err = applyFinalOpenAIReasoningEffortCeiling(ctx, account, anthropicBody, upstreamModel)
		if err != nil {
			MarkOpsClientBusinessLimited(c, OpsClientBusinessLimitedReasonLocalPolicyDenied)
			writeChatCompletionsError(c, http.StatusForbidden, "permission_error", err.Error())
			return nil, err
		}
	}

	apiKey, _, err := s.GetRequestCredential(ctx, c, account)
	if err != nil {
		return nil, err
	}
	ctx = withRequestCredentialOwner(ctx, account, apiKey)
	defer bindRequestCredentialOwnerContext(ctx, c)()
	targetURL, err := s.nativeAnthropicTargetURL(account)
	if err != nil {
		return nil, err
	}

	proxyURL := ""
	if account.ProxyID != nil && account.Proxy != nil {
		proxyURL = account.Proxy.URL()
	}

	upstreamCtx, releaseUpstreamCtx := detachStreamUpstreamContext(ctx, reqStream)
	defer releaseUpstreamCtx()
	upstreamCtx = withNativeAnthropicPreflight(upstreamCtx)
	upstreamReq, forwardedBody, err := s.buildNativeAnthropicUpstreamRequest(upstreamCtx, c, account, anthropicBody, apiKey, targetURL, body)
	if err != nil {
		return nil, fmt.Errorf("build upstream request: %w", err)
	}

	resp, err := s.doOpenAIUpstream(upstreamReq, proxyURL, account)
	if err != nil {
		return nil, s.handleOpenAIUpstreamTransportError(ctx, c, account, err, true)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode >= 400 {
		respBody, upstreamMsg := s.readOpenAIUpstreamError(resp)
		safeguardHit := MarkClaudeSafeguardErrorForAccount(c, account, resp.StatusCode, respBody, nil, originalModel, billingModel, upstreamModel)
		if !safeguardHit {
			if foErr := s.failoverOpenAIUpstreamHTTPError(ctx, c, account, resp, respBody, upstreamMsg, upstreamModel); foErr != nil {
				return nil, foErr
			}
			MarkOpenAIUpstreamSafetyEvent(c, resp.StatusCode, respBody, resp.Header.Get("x-request-id"))
		}
		statusCode := mapUpstreamStatusCode(resp.StatusCode)
		if safeguardHit && isBedrockContentFilterError(resp.StatusCode, respBody) {
			statusCode = http.StatusBadRequest
		}
		errType := "server_error"
		if (statusCode == http.StatusBadRequest || (safeguardHit && statusCode == http.StatusForbidden)) &&
			(GetOpsCyberPolicy(c) != nil || GetOpsOpenAISafety(c) != nil) {
			errType = "invalid_request_error"
		}
		writeChatCompletionsError(c, statusCode, errType, upstreamMsg)
		return nil, fmt.Errorf("upstream error: %d %s", resp.StatusCode, upstreamMsg)
	}

	// 按最终转发到上游的 effort 计费（如 OpenAI xhigh 会以 output_config.effort=max
	// 转发给 Anthropic）；国产 passback-required 模型在缺失 effort 时按 thinking 补默认值。
	reasoningEffort := NormalizeClaudeOutputEffort(gjson.GetBytes(forwardedBody, "output_config.effort").String())
	reasoningEffort = ApplyThinkingEnabledFallback(reasoningEffort, forwardedBody, billingModel)

	if clientStream {
		return s.handleCCStreamingFromNativeAnthropic(ctx, account, resp, c, originalModel, billingModel, upstreamModel, reasoningEffort, startTime)
	}
	return s.handleCCBufferedFromNativeAnthropic(ctx, account, resp, c, originalModel, billingModel, upstreamModel, reasoningEffort, startTime)
}

// handleCCBufferedFromNativeAnthropic reads Anthropic SSE events, assembles the
// full response, then converts Anthropic → Responses → Chat Completions.
func (s *OpenAIGatewayService) handleCCBufferedFromNativeAnthropic(
	ctx context.Context,
	account *Account,
	resp *http.Response,
	c *gin.Context,
	originalModel string,
	billingModel string,
	upstreamModel string,
	reasoningEffort *string,
	startTime time.Time,
) (*OpenAIForwardResult, error) {
	requestID := resp.Header.Get("x-request-id")

	scanner := bufio.NewScanner(resp.Body)
	maxLineSize := defaultMaxLineSize
	if s.cfg != nil && s.cfg.Gateway.MaxLineSize > 0 {
		maxLineSize = s.cfg.Gateway.MaxLineSize
	}
	scanner.Buffer(make([]byte, 0, 64*1024), maxLineSize)
	scanner.Split(newBoundedSSESplit(s.cfg, maxLineSize, nil))

	var finalResp *apicompat.AnthropicResponse
	var usage ClaudeUsage
	sawMessageStop, sawStreamError := false, false
	partialResult := func() *OpenAIForwardResult {
		if finalResp == nil {
			return nil
		}
		return &OpenAIForwardResult{
			RequestID: requestID, UpstreamHeaders: resp.Header,
			Usage: claudeUsageToOpenAIUsage(&usage), UsageIncomplete: true,
			Model: originalModel, BillingModel: billingModel, UpstreamModel: upstreamModel,
			UpstreamEndpoint: "/v1/messages", ReasoningEffort: reasoningEffort,
			Duration: time.Since(startTime),
		}
	}

	// 读间隔上限：上游挂住 SSE 时中止组装（缓冲路径尚未提交响应头，可回 502）。
	streamInterval := anthropicNativeStreamInterval(s.cfg)
	pump := newAnthropicNativeLinePump(scanner, streamInterval, s.cfg)
	streamStatus := &anthropicCompatStream{body: resp.Body}
	defer pump.stop()

	logReadErr := func(err error) {
		if !errors.Is(err, io.EOF) && !errors.Is(err, context.Canceled) && !errors.Is(err, context.DeadlineExceeded) {
			logger.L().Warn("openai cc via native anthropic buffered: read error",
				zap.Error(err),
				zap.String("request_id", requestID),
			)
		}
	}
	onIdle := func() (*OpenAIForwardResult, error) {
		_ = resp.Body.Close()
		logger.L().Warn("openai cc via native anthropic buffered: data interval timeout",
			zap.String("request_id", requestID),
			zap.Duration("interval", streamInterval),
		)
		writeChatCompletionsError(c, http.StatusBadGateway, "server_error", "Upstream stream data interval timeout")
		return partialResult(), fmt.Errorf("stream data interval timeout")
	}

	for {
		line, rerr := pump.next()
		if rerr != nil {
			if errors.Is(rerr, errAnthropicNativeStreamIdle) {
				return onIdle()
			}
			logReadErr(rerr)
			streamStatus.readErr = rerr
			break
		}
		// SSE 规范允许 `event:xxx`（冒号后无空格）：Kimi 等 Anthropic 兼容上游
		// 返回紧凑格式，严格匹配 "event: " 会丢弃全部事件（#4653 同根因）。
		if _, ok := extractOpenAISSEEventLine(line); !ok {
			continue
		}

		dataLine, rerr := pump.next()
		if rerr != nil {
			if errors.Is(rerr, errAnthropicNativeStreamIdle) {
				return onIdle()
			}
			logReadErr(rerr)
			streamStatus.readErr = rerr
			break
		}
		payload, ok := extractOpenAISSEDataLine(dataLine)
		if !ok {
			continue
		}

		var event apicompat.AnthropicStreamEvent
		if err := json.Unmarshal([]byte(payload), &event); err != nil {
			continue
		}
		if event.Type == "error" {
			if nativeAnthropicErrorStatus(gjson.Get(payload, "error.type").String()) != 0 {
				s.handleOpenAIStreamTerminalAccountSideEffectsContext(ctx, account, []byte(payload), gjson.Get(payload, "error.message").String(), resp.Header, upstreamModel)
			}
			sawStreamError = true
			break
		}
		sawMessageStop = sawMessageStop || event.Type == "message_stop"
		if sawMessageStop {
			break
		}

		MarkNativeAnthropicRefusalOrSafety(c, "", []byte(payload), &usage, originalModel, billingModel, upstreamModel)
		streamStatus.observe(&event, payload)
		if streamStatus.upstreamErrType != "" {
			if !MarkClaudeSafeguardErrorForModels(c, "", http.StatusOK, []byte(streamStatus.upstreamErrPayload), &usage, originalModel, billingModel, upstreamModel) {
				MarkOpenAIUpstreamSafetyEvent(c, http.StatusOK, []byte(streamStatus.upstreamErrPayload), requestID)
			}
			break
		}

		if event.Type == "message_start" && event.Message != nil {
			finalResp = event.Message
			mergeAnthropicUsage(&usage, event.Message.Usage)
		}
		if event.Type == "message_delta" {
			if event.Usage != nil {
				mergeAnthropicUsage(&usage, *event.Usage)
			}
			if event.Delta != nil && event.Delta.StopReason != "" && finalResp != nil {
				finalResp.StopReason = apicompat.AnthropicStopReasonPtr(event.Delta.StopReason)
			}
		}
		if event.Type == "content_block_start" && event.ContentBlock != nil && finalResp != nil {
			finalResp.Content = append(finalResp.Content, *event.ContentBlock)
		}
		if event.Type == "content_block_delta" && event.Delta != nil && finalResp != nil && event.Index != nil {
			idx := *event.Index
			if idx >= 0 && idx < len(finalResp.Content) {
				switch event.Delta.Type {
				case "text_delta":
					finalResp.Content[idx].Text += event.Delta.Text
				case "thinking_delta":
					finalResp.Content[idx].Thinking += event.Delta.Thinking
				case "input_json_delta":
					finalResp.Content[idx].Input = appendRawJSON(finalResp.Content[idx].Input, event.Delta.PartialJSON)
				}
			}
		}
	}

	if finalResp != nil && (!sawMessageStop || sawStreamError) {
		UpdateOpsCyberPolicyUsage(c, usage.InputTokens+usage.CacheCreationInputTokens+usage.CacheReadInputTokens, usage.OutputTokens)
		statusCode, errType := http.StatusBadGateway, "server_error"
		if streamStatus.upstreamErrPayload != "" && (GetOpsCyberPolicy(c) != nil || GetOpsOpenAISafety(c) != nil) {
			statusCode, errType = http.StatusBadRequest, "invalid_request_error"
		}
		writeChatCompletionsError(c, statusCode, errType, "Upstream stream ended without a complete response")
		if streamStatus.readErr != nil && !errors.Is(streamStatus.readErr, io.EOF) {
			return partialResult(), fmt.Errorf("upstream anthropic stream incomplete: %w", streamStatus.readErr)
		}
		return partialResult(), fmt.Errorf("upstream anthropic stream incomplete")
	}
	if finalResp == nil {
		writeChatCompletionsError(c, http.StatusBadGateway, "server_error", "Upstream stream ended without a response")
		return nil, fmt.Errorf("upstream stream ended without response")
	}

	// 累积 usage 保留了缓存明细与 prompt 总量对账结果，直接回填响应；
	// 重建 AnthropicUsage 会把 5m/1h 与推导出的聚合量一起丢掉。
	if usage.hasReportedTokens() {
		normalizeAnthropicEventUsageForResponses(&apicompat.AnthropicStreamEvent{Message: finalResp}, usage)
	}
	UpdateOpsCyberPolicyUsage(c, usage.InputTokens+usage.CacheCreationInputTokens+usage.CacheReadInputTokens, usage.OutputTokens)

	responsesResp := apicompat.AnthropicToResponsesResponse(finalResp)
	ccResp := apicompat.ResponsesToChatCompletions(responsesResp, originalModel)

	if s.responseHeaderFilter != nil {
		responseheaders.WriteFilteredHeaders(c.Writer.Header(), resp.Header, s.responseHeaderFilter)
	}
	// 非流式响应必须是 application/json（上游被强制流式，透传头会污染）。
	c.Writer.Header().Set("Content-Type", "application/json; charset=utf-8")
	if respBytes, err := json.Marshal(ccResp); err == nil {
		respBytes = reverseToolNamesIfPresent(c, respBytes)
		c.Data(http.StatusOK, "application/json; charset=utf-8", respBytes)
	} else {
		c.JSON(http.StatusOK, ccResp)
	}

	return &OpenAIForwardResult{
		RequestID:        requestID,
		UpstreamHeaders:  resp.Header,
		Usage:            claudeUsageToOpenAIUsage(&usage),
		Model:            originalModel,
		BillingModel:     billingModel,
		UpstreamModel:    upstreamModel,
		UpstreamEndpoint: "/v1/messages",
		ReasoningEffort:  reasoningEffort,
		Stream:           false,
		Duration:         time.Since(startTime),
	}, nil
}

// handleCCStreamingFromNativeAnthropic reads Anthropic SSE events, converts each
// to Responses events, then to Chat Completions chunks, and writes them.
func (s *OpenAIGatewayService) handleCCStreamingFromNativeAnthropic(
	ctx context.Context,
	account *Account,
	resp *http.Response,
	c *gin.Context,
	originalModel string,
	billingModel string,
	upstreamModel string,
	reasoningEffort *string,
	startTime time.Time,
) (*OpenAIForwardResult, error) {
	requestID := resp.Header.Get("x-request-id")

	if s.responseHeaderFilter != nil {
		responseheaders.WriteFilteredHeaders(c.Writer.Header(), resp.Header, s.responseHeaderFilter)
	}
	c.Writer.Header().Set("Content-Type", "text/event-stream")
	c.Writer.Header().Set("Cache-Control", "no-cache")
	c.Writer.Header().Set("Connection", "keep-alive")
	c.Writer.Header().Set("X-Accel-Buffering", "no")
	c.Writer.WriteHeader(http.StatusOK)

	anthState := apicompat.NewAnthropicEventToResponsesState()
	anthState.Model = originalModel
	ccState := apicompat.NewResponsesEventToChatState()
	ccState.Model = originalModel

	var usage ClaudeUsage
	timing := requestStreamOutputTiming(c)
	clientDisconnected := false
	sawMessageStop, sawUpstreamError := false, false
	accountSideEffectsApplied := false

	scanner := bufio.NewScanner(resp.Body)
	maxLineSize := defaultMaxLineSize
	if s.cfg != nil && s.cfg.Gateway.MaxLineSize > 0 {
		maxLineSize = s.cfg.Gateway.MaxLineSize
	}
	scanner.Buffer(make([]byte, 0, 64*1024), maxLineSize)
	scanner.Split(newBoundedSSESplit(s.cfg, maxLineSize, nil))

	resultWithUsage := func() *OpenAIForwardResult {
		return &OpenAIForwardResult{
			RequestID:        requestID,
			UpstreamHeaders:  resp.Header,
			Usage:            claudeUsageToOpenAIUsage(&usage),
			Model:            originalModel,
			BillingModel:     billingModel,
			UpstreamModel:    upstreamModel,
			UpstreamEndpoint: "/v1/messages",
			ReasoningEffort:  reasoningEffort,
			Stream:           true,
			Duration:         time.Since(startTime),
			FirstTokenMs:     timing.firstTokenMs,
			LastTokenMs:      timing.lastTokenMs,
			FirstOutputMs:    timing.firstOutputMs,
			FirstOutputKind:  timing.firstOutputKind,
			ClientDisconnect: clientDisconnected,
			UsageIncomplete:  !sawMessageStop || sawUpstreamError,
		}
	}

	// 读间隔上限：上游挂住 SSE（不发数据也不断连）时结束排水。上游 ctx 为
	// WithoutCancel 且 http.Client 无整体 Timeout，无此界限则客户端断开后
	// scanner.Scan() 永久阻塞（见 anthropic native pump 文件注释）。
	streamInterval := anthropicNativeStreamInterval(s.cfg)
	pump := newAnthropicNativeLinePump(scanner, streamInterval, s.cfg)
	streamStatus := &anthropicCompatStream{body: resp.Body}
	defer pump.stop()

	logReadErr := func(err error) {
		if !errors.Is(err, io.EOF) && !errors.Is(err, context.Canceled) && !errors.Is(err, context.DeadlineExceeded) {
			logger.L().Warn("openai cc via native anthropic stream: read error",
				zap.Error(err),
				zap.String("request_id", requestID),
			)
		}
	}

	writeChunk := func(chunk apicompat.ChatCompletionsChunk) bool {
		if clientDisconnected {
			return false // 已断开：不再写客户端，只排水上游累计 usage
		}
		sse, err := apicompat.ChatChunkToSSE(chunk)
		if err != nil {
			return false
		}
		out := reverseToolNamesIfPresentString(c, sse)
		if _, err := fmt.Fprint(c.Writer, out); err != nil {
			clientDisconnected = true
			return false
		}
		return false
	}

	writePartialUsage := func() {
		if clientDisconnected || !ccState.IncludeUsage {
			return
		}
		normalized := claudeUsageToOpenAIUsage(&usage)
		partial := &apicompat.ChatUsage{PromptTokens: normalized.InputTokens, CompletionTokens: normalized.OutputTokens, TotalTokens: normalized.InputTokens + normalized.OutputTokens}
		if normalized.CacheReadInputTokens > 0 || normalized.CacheCreationInputTokens > 0 {
			partial.PromptTokensDetails = &apicompat.ChatTokenDetails{CachedTokens: normalized.CacheReadInputTokens, CacheCreationTokens: normalized.CacheCreationInputTokens}
		}
		writeChunk(apicompat.ChatCompletionsChunk{ID: ccState.ID, Object: "chat.completion.chunk", Created: ccState.Created, Model: originalModel, ServiceTier: ccState.ServiceTier, Choices: []apicompat.ChatChunkChoice{}, Usage: partial})
	}
	writeIncomplete := func(message string) {
		writePartialUsage()
		if !clientDisconnected {
			payload, _ := json.Marshal(map[string]any{"error": map[string]string{"type": "upstream_error", "message": message}})
			_, err := fmt.Fprintf(c.Writer, "data: %s\n\n", payload)
			clientDisconnected = err != nil
			if !clientDisconnected {
				c.Writer.Flush()
			}
		}
	}

	// onIdle 关闭上游连接（解除阻塞的读、归还连接池位），并按已累计 usage
	// 返回——与 messages 主路径 "stream usage incomplete after timeout" 同语义。
	onIdle := func() (*OpenAIForwardResult, error) {
		_ = resp.Body.Close()
		if !clientDisconnected {
			logger.L().Warn("openai cc via native anthropic stream: data interval timeout",
				zap.String("request_id", requestID),
				zap.Duration("interval", streamInterval),
			)
		}
		writeIncomplete("Upstream stream data interval timeout")
		return resultWithUsage(), fmt.Errorf("stream data interval timeout")
	}

	processAnthropicEvent := func(event *apicompat.AnthropicStreamEvent) {
		sawMessageStop = sawMessageStop || event.Type == "message_stop"
		sawUpstreamError = sawUpstreamError || event.Type == "error"
		timing.Observe(startTime, apicompat.ObserveAnthropicOutput(event))

		// usage 恒累计（含客户端断开后的排水阶段，payg 上游照常计费）。
		if event.Type == "message_delta" && event.Usage != nil {
			mergeAnthropicUsage(&usage, *event.Usage)
		}
		if event.Type == "message_start" && event.Message != nil {
			mergeAnthropicUsage(&usage, event.Message.Usage)
		}
		if sawUpstreamError {
			// Drain later usage before emitting the partial usage and error
			// terminal; neither conversion state machine may invent success.
			return
		}

		// Keep the outward Responses/Chat usage on the same normalized buckets used
		// for billing, including converter handlers that consume event usage.
		syncAnthropicResponsesUsage(anthState, usage)
		normalizeAnthropicEventUsageForResponses(event, usage)

		// 客户端已断开：跳过转换与写出，继续读上游直到流结束（usage 完整、
		// 连接及时归还），不再提前 return。
		if clientDisconnected {
			return
		}

		responsesEvents := apicompat.AnthropicEventToResponsesEvents(event, anthState)
		for _, resEvt := range responsesEvents {
			ccChunks := apicompat.ResponsesEventToChatChunks(&resEvt, ccState)
			for _, chunk := range ccChunks {
				writeChunk(chunk)
			}
		}
		if len(responsesEvents) > 0 {
			c.Writer.Flush()
		}
	}

	for {
		line, rerr := pump.next()
		if rerr != nil {
			if errors.Is(rerr, errAnthropicNativeStreamIdle) {
				return onIdle()
			}
			logReadErr(rerr)
			streamStatus.readErr = rerr
			break
		}
		if _, ok := extractOpenAISSEEventLine(line); !ok {
			continue
		}

		dataLine, rerr := pump.next()
		if rerr != nil {
			if errors.Is(rerr, errAnthropicNativeStreamIdle) {
				return onIdle()
			}
			// EOF / 读错误：事件行后流终止，进入 finalize。
			logReadErr(rerr)
			streamStatus.readErr = rerr
			break
		}
		payload, ok := extractOpenAISSEDataLine(dataLine)
		if !ok {
			continue
		}

		var event apicompat.AnthropicStreamEvent
		if err := json.Unmarshal([]byte(payload), &event); err != nil {
			continue
		}

		if event.Type == "error" && !accountSideEffectsApplied && nativeAnthropicErrorStatus(gjson.Get(payload, "error.type").String()) != 0 {
			status, disabled := s.handleOpenAIStreamTerminalAccountSideEffectsContext(ctx, account, []byte(payload), gjson.Get(payload, "error.message").String(), resp.Header, upstreamModel)
			accountSideEffectsApplied = disabled || status == http.StatusUnauthorized || status == http.StatusTooManyRequests || status == 529
		}
		MarkNativeAnthropicRefusalOrSafety(c, "", []byte(payload), &usage, originalModel, billingModel, upstreamModel)
		streamStatus.observe(&event, payload)
		if streamStatus.upstreamErrType != "" {
			if !MarkClaudeSafeguardErrorForModels(c, "", http.StatusOK, []byte(streamStatus.upstreamErrPayload), &usage, originalModel, billingModel, upstreamModel) {
				MarkOpenAIUpstreamSafetyEvent(c, http.StatusOK, []byte(streamStatus.upstreamErrPayload), requestID)
			}
		}
		// Forward received usage regardless of the client stream_options.
		// The intermediate Responses converter synthesizes usage even when absent.
		ccState.IncludeUsage = ccState.IncludeUsage || anthropicChatStreamHasUsage(&event, payload)

		processAnthropicEvent(&event)
		if sawMessageStop {
			break
		}
	}

	if sawUpstreamError || !sawMessageStop {
		UpdateOpsCyberPolicyUsage(c, usage.InputTokens+usage.CacheCreationInputTokens+usage.CacheReadInputTokens, usage.OutputTokens)
		message := "Upstream stream ended without a complete response"
		if sawUpstreamError {
			message = "Upstream stream error"
		}
		writeIncomplete(message)
		if streamStatus.readErr != nil && !errors.Is(streamStatus.readErr, io.EOF) {
			return resultWithUsage(), fmt.Errorf("upstream anthropic stream error: incomplete response: %w", streamStatus.readErr)
		}
		return resultWithUsage(), fmt.Errorf("upstream anthropic stream error: incomplete response")
	}
	// Finalize both state machines（客户端已断开时仍执行，保证 usage 汇总完整）。
	finalResEvents := apicompat.FinalizeAnthropicResponsesStream(anthState)
	for _, resEvt := range finalResEvents {
		ccChunks := apicompat.ResponsesEventToChatChunks(&resEvt, ccState)
		for _, chunk := range ccChunks {
			writeChunk(chunk) //nolint:errcheck
		}
	}
	finalCCChunks := apicompat.FinalizeResponsesChatStream(ccState)
	for _, chunk := range finalCCChunks {
		writeChunk(chunk) //nolint:errcheck
	}

	if !clientDisconnected {
		fmt.Fprint(c.Writer, "data: [DONE]\n\n") //nolint:errcheck
		c.Writer.Flush()
	}

	UpdateOpsCyberPolicyUsage(c, usage.InputTokens+usage.CacheCreationInputTokens+usage.CacheReadInputTokens, usage.OutputTokens)
	return resultWithUsage(), nil
}
