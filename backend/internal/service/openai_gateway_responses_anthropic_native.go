package service

// 国产供应商 Anthropic 协议账号的 Responses 入站反向路径。
//
// 客户端说 OpenAI Responses（/v1/responses，Codex 等）、上游是供应商原生
// Anthropic 端点（api_protocol=anthropic）时的交叉组合：请求 Responses→Anthropic
// 单次转换，响应 Anthropic 事件→Responses 事件转换。转换链与 Anthropic 平台的
// gateway_forward_as_responses.go 完全一致（复用同一组 apicompat 状态机），仅上游
// 发送/错误处理对齐 OpenAI 网关语义（模型映射、failover、transport error）。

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

// forwardResponsesViaNativeAnthropic serves OpenAI /v1/responses clients through
// a CN provider's native Anthropic endpoint.
//
// Conversion chain:
//
//	Request:  Responses → Anthropic (single conversion)
//	Response: Anthropic events → Responses events (stream state machine)
func (s *OpenAIGatewayService) forwardResponsesViaNativeAnthropic(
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

	// 1. Lower Codex client-side tools to function tools understood by Anthropic.
	adaptedBody, clientToolMapping, err := adaptResponsesClientToolsForAnthropic(body)
	if err != nil {
		writeResponsesError(c, http.StatusBadRequest, "invalid_request_error", "Failed to adapt request tools")
		return nil, fmt.Errorf("adapt responses client tools: %w", err)
	}

	// 2. Parse Responses request
	var responsesReq apicompat.ResponsesRequest
	if err := json.Unmarshal(adaptedBody, &responsesReq); err != nil {
		writeResponsesError(c, http.StatusBadRequest, "invalid_request_error", "Failed to parse request body")
		return nil, fmt.Errorf("parse responses request: %w", err)
	}
	originalModel := responsesReq.Model
	if strings.TrimSpace(originalModel) == "" {
		writeResponsesError(c, http.StatusBadRequest, "invalid_request_error", "model is required")
		return nil, fmt.Errorf("missing model in request")
	}
	clientStream := responsesReq.Stream

	// 3. Convert Responses → Anthropic
	// 3.1 先解析映射后的上游模型，再选择 thinking/工具协议（Claude 5.5 校验与
	// Responses → Anthropic 的协议决策都必须看到最终上游模型）。映射语义沿用 Plus
	// 的 OpenAI 网关统一入口规则，见下方步骤 4。
	billingModel := resolveOpenAIForwardModel(account, originalModel, defaultMappedModel)
	upstreamModel := normalizeOpenAIModelForUpstream(account, billingModel)
	if err := validateClaude55Request(body, upstreamModel); err != nil {
		writeResponsesError(c, http.StatusBadRequest, "invalid_request_error", err.Error())
		return nil, err
	}
	responsesReq.Model = upstreamModel
	anthropicReq, err := apicompat.ResponsesToAnthropicRequest(&responsesReq)
	if err != nil {
		writeResponsesError(c, http.StatusBadRequest, "invalid_request_error", "Failed to convert request")
		return nil, fmt.Errorf("convert responses to anthropic: %w", err)
	}

	// 4. Model mapping（OpenAI 网关统一入口的映射语义；变量已在步骤 3.1 解析）
	anthropicReq.Model = upstreamModel

	// 5. Force upstream streaming（客户端原始终决定响应格式；
	// 上游恒为流式，非流式由缓冲路径组装）。
	anthropicReq.Stream = true
	reqStream := true

	logger.L().Debug("openai responses: forwarding via native anthropic endpoint",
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

	// 与 /v1/messages 直通路径相同的 pre-filter。
	anthropicBody = StripEmptyTextBlocks(anthropicBody)
	anthropicBody = FilterWebSearchHistoryBlocks(anthropicBody, upstreamModel)
	anthropicBody = enforceCacheControlLimit(anthropicBody)
	if IsCNProvider(account.Platform) {
		anthropicBody, _, err = applyFinalOpenAIReasoningEffortCeiling(ctx, account, anthropicBody, upstreamModel)
		if err != nil {
			MarkOpsClientBusinessLimited(c, OpsClientBusinessLimitedReasonLocalPolicyDenied)
			writeResponsesError(c, http.StatusForbidden, "permission_error", err.Error())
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
		errCode := "server_error"
		if (statusCode == http.StatusBadRequest || (safeguardHit && statusCode == http.StatusForbidden)) &&
			(GetOpsCyberPolicy(c) != nil || GetOpsOpenAISafety(c) != nil) {
			errCode = "invalid_request_error"
		}
		writeResponsesError(c, statusCode, errCode, upstreamMsg)
		return nil, fmt.Errorf("upstream error: %d %s", resp.StatusCode, upstreamMsg)
	}

	// 按最终转发到上游的 effort 计费（如 OpenAI xhigh 会以 output_config.effort=max
	// 转发给 Anthropic）；国产 passback-required 模型在缺失 effort 时按 thinking 补默认值。
	reasoningEffort := NormalizeClaudeOutputEffort(gjson.GetBytes(forwardedBody, "output_config.effort").String())
	reasoningEffort = ApplyThinkingEnabledFallback(reasoningEffort, forwardedBody, billingModel)

	if clientStream {
		return s.handleResponsesStreamingFromNativeAnthropic(ctx, account, resp, c, originalModel, billingModel, upstreamModel, reasoningEffort, startTime, clientToolMapping)
	}
	return s.handleResponsesBufferedFromNativeAnthropic(ctx, account, resp, c, originalModel, billingModel, upstreamModel, reasoningEffort, startTime, clientToolMapping)
}

// handleResponsesBufferedFromNativeAnthropic reads Anthropic SSE events, assembles
// the full response, then converts Anthropic → Responses.
func (s *OpenAIGatewayService) handleResponsesBufferedFromNativeAnthropic(
	ctx context.Context,
	account *Account,
	resp *http.Response,
	c *gin.Context,
	originalModel string,
	billingModel string,
	upstreamModel string,
	reasoningEffort *string,
	startTime time.Time,
	clientToolMapping apicompat.ResponsesClientToolMapping,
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
			logger.L().Warn("openai responses via native anthropic buffered: read error",
				zap.Error(err),
				zap.String("request_id", requestID),
			)
		}
	}
	onIdle := func() (*OpenAIForwardResult, error) {
		_ = resp.Body.Close()
		logger.L().Warn("openai responses via native anthropic buffered: data interval timeout",
			zap.String("request_id", requestID),
			zap.Duration("interval", streamInterval),
		)
		writeResponsesError(c, http.StatusBadGateway, "server_error", "Upstream stream data interval timeout")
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
		// SSE 规范允许 `event:xxx`（冒号后无空格）：Kimi 等上游返回紧凑格式。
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
				case "signature_delta":
					// 上游 v0.2.10 新增：与 handleResponsesBufferedStreamingResponse
					// 同款，缓冲路径必须累积签名分片。
					finalResp.Content[idx].Signature += event.Delta.Signature
				case "input_json_delta":
					finalResp.Content[idx].Input = appendRawJSON(finalResp.Content[idx].Input, event.Delta.PartialJSON)
				}
			}
		}
	}

	if finalResp != nil && (!sawMessageStop || sawStreamError) {
		UpdateOpsCyberPolicyUsage(c, usage.InputTokens+usage.CacheCreationInputTokens+usage.CacheReadInputTokens, usage.OutputTokens)
		statusCode, errCode := http.StatusBadGateway, "server_error"
		if streamStatus.upstreamErrPayload != "" && (GetOpsCyberPolicy(c) != nil || GetOpsOpenAISafety(c) != nil) {
			statusCode, errCode = http.StatusBadRequest, "invalid_request_error"
		}
		writeResponsesError(c, statusCode, errCode, "Upstream stream ended without a complete response")
		if streamStatus.readErr != nil && !errors.Is(streamStatus.readErr, io.EOF) {
			return partialResult(), fmt.Errorf("upstream anthropic stream incomplete: %w", streamStatus.readErr)
		}
		return partialResult(), fmt.Errorf("upstream anthropic stream incomplete")
	}
	if finalResp == nil {
		writeResponsesError(c, http.StatusBadGateway, "server_error", "Upstream stream ended without a response")
		return nil, fmt.Errorf("upstream stream ended without response")
	}

	// 累积 usage 保留了缓存明细与 prompt 总量对账结果，直接回填响应；
	// 重建 AnthropicUsage 会把 5m/1h 与推导出的聚合量一起丢掉。
	if usage.hasReportedTokens() {
		normalizeAnthropicEventUsageForResponses(&apicompat.AnthropicStreamEvent{Message: finalResp}, usage)
	}
	UpdateOpsCyberPolicyUsage(c, usage.InputTokens+usage.CacheCreationInputTokens+usage.CacheReadInputTokens, usage.OutputTokens)

	// Claude 5.5 signed-thinking 模型在缓冲路径也要回显真实上游模型，
	// 否则客户端拿到的仍是原始公共模型。
	if isClaude55SignedThinkingModel(upstreamModel) {
		finalResp.Model = upstreamModel
	}
	responsesResp := apicompat.AnthropicToResponsesResponse(finalResp)
	responsesResp.Model = originalModel

	if s.responseHeaderFilter != nil {
		responseheaders.WriteFilteredHeaders(c.Writer.Header(), resp.Header, s.responseHeaderFilter)
	}
	// 非流式响应必须是 application/json（上游被强制流式，透传头会污染）。
	c.Writer.Header().Set("Content-Type", "application/json; charset=utf-8")
	if respBytes, err := json.Marshal(responsesResp); err == nil {
		respBytes = reverseToolNamesIfPresent(c, respBytes)
		respBytes, _, err = apicompat.RestoreResponsesClientToolPayload(respBytes, clientToolMapping)
		if err != nil {
			return nil, fmt.Errorf("restore responses client tools: %w", err)
		}
		c.Data(http.StatusOK, "application/json; charset=utf-8", respBytes)
	} else {
		c.JSON(http.StatusOK, responsesResp)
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

// handleResponsesStreamingFromNativeAnthropic reads Anthropic SSE events, converts
// each to Responses SSE events, and writes them to the client.
func (s *OpenAIGatewayService) handleResponsesStreamingFromNativeAnthropic(
	ctx context.Context,
	account *Account,
	resp *http.Response,
	c *gin.Context,
	originalModel string,
	billingModel string,
	upstreamModel string,
	reasoningEffort *string,
	startTime time.Time,
	clientToolMapping apicompat.ResponsesClientToolMapping,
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

	state := apicompat.NewAnthropicEventToResponsesState()
	state.Model = originalModel
	// Claude 5.5 signed-thinking：流式路径保留签名，交由上游续接；
	// 与 Plus 的 responseCommitted/真实终态判定互不替代。
	state.PreserveThinkingSignatures = isClaude55SignedThinkingModel(upstreamModel)
	clientToolRestorer := apicompat.NewResponsesClientToolStreamRestorer(clientToolMapping)

	var usage ClaudeUsage
	timing := requestStreamOutputTiming(c)
	clientDisconnected := false
	sawMessageStop, sawUpstreamError := false, false
	accountSideEffectsApplied := false
	sawUsage := false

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

	// 读间隔上限：上游挂住 SSE（不发数据也不断连）时结束转换循环。上游 ctx 为
	// WithoutCancel 且 http.Client 无整体 Timeout，无此界限则 scanner.Scan()
	// 永久阻塞（见 anthropic native pump 文件注释）。
	streamInterval := anthropicNativeStreamInterval(s.cfg)
	pump := newAnthropicNativeLinePump(scanner, streamInterval, s.cfg)
	streamStatus := &anthropicCompatStream{body: resp.Body}
	defer pump.stop()

	logReadErr := func(err error) {
		if !errors.Is(err, io.EOF) && !errors.Is(err, context.Canceled) && !errors.Is(err, context.DeadlineExceeded) {
			logger.L().Warn("openai responses via native anthropic stream: read error",
				zap.Error(err),
				zap.String("request_id", requestID),
			)
		}
	}
	writeIncomplete := func(message string) {
		if clientDisconnected {
			return
		}
		var partialUsage *apicompat.ResponsesUsage
		if sawUsage {
			normalized := claudeUsageToOpenAIUsage(&usage)
			partialUsage = &apicompat.ResponsesUsage{
				InputTokens: normalized.InputTokens, OutputTokens: normalized.OutputTokens,
				TotalTokens:              normalized.InputTokens + normalized.OutputTokens,
				CacheCreationInputTokens: normalized.CacheCreationInputTokens,
			}
			if normalized.CacheReadInputTokens > 0 {
				partialUsage.InputTokensDetails = &apicompat.ResponsesInputTokensDetails{CachedTokens: normalized.CacheReadInputTokens}
			}
		}
		responseID := state.ResponseID
		if responseID == "" {
			responseID = fmt.Sprintf("resp_native_%d", startTime.UnixNano())
		}
		event := apicompat.ResponsesStreamEvent{
			Type: "response.failed", SequenceNumber: state.SequenceNumber,
			Response: &apicompat.ResponsesResponse{
				ID: responseID, Object: "response", CreatedAt: state.Created, Model: originalModel,
				Status: "failed", Output: []apicompat.ResponsesOutput{}, Usage: partialUsage,
				Error: &apicompat.ResponsesError{Code: "upstream_error", Message: message},
			},
		}
		payload, err := json.Marshal(event)
		if err != nil {
			return
		}
		_, err = fmt.Fprintf(c.Writer, "event: response.failed\ndata: %s\n\n", payload)
		clientDisconnected = err != nil
		if !clientDisconnected {
			c.Writer.Flush()
		}
	}
	onIdle := func() (*OpenAIForwardResult, error) {
		_ = resp.Body.Close()
		logger.L().Warn("openai responses via native anthropic stream: data interval timeout",
			zap.String("request_id", requestID),
			zap.Duration("interval", streamInterval),
		)
		writeIncomplete("Upstream stream data interval timeout")
		return resultWithUsage(), fmt.Errorf("stream data interval timeout")
	}

	// 与 CC 姊妹路径（handleCCStreamingFromNativeAnthropic.writeChunk）同语义：
	// 客户端断开后不再写出，但继续排水上游至流自然结束——Anthropic 的最终
	// output_tokens 只在末尾 message_delta 携带，提前退出会把整段生成记成 ~1
	// token，payg 上游照常计费而平台漏记。断连后只采集 usage，避免继续累积转换输出。
	processAnthropicEvent := func(event *apicompat.AnthropicStreamEvent) {
		sawMessageStop = sawMessageStop || event.Type == "message_stop"
		sawUpstreamError = sawUpstreamError || event.Type == "error"
		timing.Observe(startTime, apicompat.ObserveAnthropicOutput(event))

		if event.Type == "message_delta" && event.Usage != nil {
			mergeAnthropicUsage(&usage, *event.Usage)
		}
		if event.Type == "message_start" && event.Message != nil {
			mergeAnthropicUsage(&usage, event.Message.Usage)
		}
		if sawUpstreamError {
			// Keep draining authoritative usage; emit one failed terminal after
			// the provider stops or the existing read interval expires.
			return
		}

		// Keep terminal Responses usage aligned with the normalized billing
		// buckets. Normalize converter input too so raw overlapping totals cannot
		// overwrite the state when message_start/message_delta handlers run.
		syncAnthropicResponsesUsage(state, usage)
		normalizeAnthropicEventUsageForResponses(event, usage)

		if clientDisconnected {
			return
		}
		events := apicompat.AnthropicEventToResponsesEvents(event, state)
		for _, evt := range events {
			payload, err := json.Marshal(evt)
			if err != nil {
				continue
			}
			payload = reverseToolNamesIfPresent(c, payload)
			payloads, _, err := clientToolRestorer.RestoreEvent(payload)
			if err != nil {
				continue
			}
			for _, restored := range payloads {
				eventType := gjson.GetBytes(restored, "type").String()
				if _, err := fmt.Fprintf(c.Writer, "event: %s\ndata: %s\n\n", eventType, restored); err != nil {
					clientDisconnected = true
					return
				}
			}
		}
		if len(events) > 0 {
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
		sawUsage = sawUsage || anthropicChatStreamHasUsage(&event, payload)
		MarkNativeAnthropicRefusalOrSafety(c, "", []byte(payload), &usage, originalModel, billingModel, upstreamModel)
		streamStatus.observe(&event, payload)
		if streamStatus.upstreamErrType != "" {
			if !MarkClaudeSafeguardErrorForModels(c, "", http.StatusOK, []byte(streamStatus.upstreamErrPayload), &usage, originalModel, billingModel, upstreamModel) {
				MarkOpenAIUpstreamSafetyEvent(c, http.StatusOK, []byte(streamStatus.upstreamErrPayload), requestID)
			}
		}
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
	// Finalize state machine（客户端已断开时仍推进，保证 usage 汇总完整；仅在
	// 客户端仍连接时写出）。终态帧与逐事件路径一致过工具名反转与客户端工具还原，
	// 避免流截断时终态帧携带改写后的工具名。
	if finalEvents := apicompat.FinalizeAnthropicResponsesStream(state); len(finalEvents) > 0 && !clientDisconnected {
		wrote := false
		for _, evt := range finalEvents {
			payload, err := json.Marshal(evt)
			if err != nil {
				continue
			}
			payload = reverseToolNamesIfPresent(c, payload)
			payloads, _, err := clientToolRestorer.RestoreEvent(payload)
			if err != nil {
				continue
			}
			for _, restored := range payloads {
				eventType := gjson.GetBytes(restored, "type").String()
				if _, err := fmt.Fprintf(c.Writer, "event: %s\ndata: %s\n\n", eventType, restored); err != nil {
					clientDisconnected = true
					break
				}
				wrote = true
			}
			if clientDisconnected {
				break
			}
		}
		if wrote {
			c.Writer.Flush()
		}
	}

	UpdateOpsCyberPolicyUsage(c, usage.InputTokens+usage.CacheCreationInputTokens+usage.CacheReadInputTokens, usage.OutputTokens)
	return resultWithUsage(), nil
}
