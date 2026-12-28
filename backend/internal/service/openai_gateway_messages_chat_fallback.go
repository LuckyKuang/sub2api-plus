package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/apicompat"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/claude"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/logger"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/openai"
	"github.com/LuckyKuang/sub2api-plus/internal/util/responseheaders"
	"github.com/gin-gonic/gin"
	"go.uber.org/zap"
)

// forwardAnthropicViaRawChatCompletions serves /v1/messages clients through
// an OpenAI-compatible upstream that only supports /v1/chat/completions.
//
// Conversion chain (direct, no Responses intermediary):
//
//	Request:  Anthropic Messages → Chat Completions (AnthropicToChatCompletionsRequest)
//	Response: CC chunk/response → Anthropic events/response (direct bridge)
//
// This is the /v1/messages counterpart of forwardResponsesViaRawChatCompletions
// (which serves /v1/responses clients). Unlike the Responses path, the direct
// bridge skips the Responses API intermediate representation entirely — every
// streaming token runs through a single state machine instead of two.
func (s *OpenAIGatewayService) forwardAnthropicViaRawChatCompletions(
	ctx context.Context,
	c *gin.Context,
	account *Account,
	body []byte,
	defaultMappedModel string,
) (forwardResult *OpenAIForwardResult, firstByteResultErr error) {
	startTime := time.Now()
	ctx, byteTiming := beginFirstByteTiming(ctx, startTime)
	defer func() {
		if forwardResult != nil && forwardResult.FirstByteMs == nil {
			forwardResult.FirstByteMs = byteTiming.Milliseconds()
		}
	}()
	if IsCNProvider(account.Platform) {
		policyBody, _, policyErr := ApplyOpenAIReasoningEffortPolicyFromContext(ctx, body)
		if policyErr != nil {
			if IsReasoningEffortPolicyDenied(policyErr) {
				MarkOpsClientBusinessLimited(c, OpsClientBusinessLimitedReasonLocalPolicyDenied)
				writeAnthropicError(c, http.StatusForbidden, "forbidden_error", policyErr.Error())
			}
			return nil, policyErr
		}
		body = policyBody
	}

	// 1. Parse Anthropic request
	var anthropicReq apicompat.AnthropicRequest
	if err := json.Unmarshal(body, &anthropicReq); err != nil {
		writeAnthropicError(c, http.StatusBadRequest, "invalid_request_error", "Failed to parse request body")
		return nil, fmt.Errorf("parse anthropic request: %w", err)
	}
	originalModel := anthropicReq.Model
	if strings.TrimSpace(originalModel) == "" {
		writeAnthropicError(c, http.StatusBadRequest, "invalid_request_error", "model is required")
		return nil, fmt.Errorf("missing model in request")
	}
	applyOpenAICompatModelNormalization(&anthropicReq)
	clientStream := anthropicReq.Stream

	// 2. Anthropic → Chat Completions (direct, no Responses intermediary)
	chatReq, err := apicompat.AnthropicToChatCompletionsRequestWithMinOutputTokens(
		&anthropicReq,
		configuredMinOutputTokens(s.cfg),
	)
	if err != nil {
		writeAnthropicError(c, http.StatusBadRequest, "invalid_request_error", err.Error())
		return nil, fmt.Errorf("convert anthropic to chat completions: %w", err)
	}

	billingModel := resolveOpenAIForwardModel(account, anthropicReq.Model, defaultMappedModel)
	upstreamModel := normalizeOpenAIModelForUpstream(account, billingModel)
	if err := validateGPT61RawEffort(body, upstreamModel); err != nil {
		writeAnthropicError(c, http.StatusBadRequest, "invalid_request_error", err.Error())
		return nil, err
	}
	if openai.RequiresResponsesForToolCalls(upstreamModel) && len(anthropicReq.Tools) > 0 {
		err := fmt.Errorf("%s requires Responses for tool calls; this account only supports Chat Completions", upstreamModel)
		writeAnthropicError(c, http.StatusBadRequest, "invalid_request_error", err.Error())
		return nil, err
	}
	chatReq.Model = upstreamModel
	if openai.IsGPT61SolModelSpelling(upstreamModel) || openai.GPT62ModelID(upstreamModel) != "" || openai.GPT63ModelID(upstreamModel) != "" {
		chatReq.Temperature = nil
		chatReq.TopP = nil
	}
	chatReq.ReasoningEffort = openAICompatAnthropicReasoningEffort(&anthropicReq, upstreamModel, chatReq.ReasoningEffort)
	chatReq.Stream = clientStream
	if clientStream {
		chatReq.StreamOptions = &apicompat.ChatStreamOptions{IncludeUsage: true}
	}

	if account.Platform == PlatformOpenAI && containsBetaToken(c.GetHeader("anthropic-beta"), claude.BetaFastMode) {
		chatReq.ServiceTier = OpenAIFastTierPriority
	}
	chatBody, err := json.Marshal(chatReq)
	if err != nil {
		return nil, fmt.Errorf("marshal chat completions request: %w", err)
	}
	if !IsCNProvider(account.Platform) {
		if normalizedBody, normalized := NormalizeGLMOpenAIReasoningEffort(chatBody, upstreamModel); normalized {
			chatBody = normalizedBody
		}
	}
	if account.Platform == PlatformOpenAI || IsCNProvider(account.Platform) {
		policyBody, changed, policyErr := applyMessagesConvertedReasoningEffortPolicy(ctx, account, chatBody, upstreamModel)
		if policyErr != nil {
			if IsReasoningEffortPolicyDenied(policyErr) {
				MarkOpsClientBusinessLimited(c, OpsClientBusinessLimitedReasonLocalPolicyDenied)
				writeAnthropicError(c, http.StatusForbidden, "forbidden_error", policyErr.Error())
			} else {
				writeAnthropicError(c, http.StatusBadRequest, "invalid_request_error", policyErr.Error())
			}
			return nil, policyErr
		}
		if changed {
			chatBody = policyBody
		}
	}
	if IsCNProvider(account.Platform) {
		if normalizedBody, normalized := NormalizeGLMOpenAIReasoningEffort(chatBody, upstreamModel); normalized {
			chatBody = normalizedBody
		}
	}
	if err := validateGPT61CompatRequest(chatBody, upstreamModel); err != nil {
		writeAnthropicError(c, http.StatusBadRequest, "invalid_request_error", err.Error())
		return nil, err
	}
	// Provider normalization and policy caps can both change the converted effort.
	// Use the final outbound value for usage logs and billing.
	reasoningEffort := extractOpenAIReasoningEffortFromBody(chatBody, upstreamModel, billingModel, originalModel)
	reasoningEffort = ApplyThinkingEnabledFallback(reasoningEffort, chatBody, upstreamModel)
	// Trusted group force and missing-tier rules also apply when the client
	// entered through Messages. Apply them before any upstream write, just as
	// on the Messages-to-Responses conversion path.
	chatBody, policyErr := s.applyOpenAIFastPolicyToBody(ctx, account, upstreamModel, chatBody)
	if policyErr != nil {
		var blocked *OpenAIFastBlockedError
		if errors.As(policyErr, &blocked) {
			MarkOpsClientBusinessLimited(c, OpsClientBusinessLimitedReasonLocalPolicyDenied)
			writeAnthropicError(c, http.StatusForbidden, "forbidden_error", blocked.Message)
		}
		return nil, policyErr
	}
	// Ollama Cloud → DeepSeek 出站（chatReq.Model 已是模型映射后的 upstreamModel）：
	// 与 raw 路径同序——先归一化 request（历史 assistant 消息
	// reasoning_content → reasoning）、再 clamp max_tokens（>65535 → 65535）。
	// 官方 DeepSeek/glm 等未命中时字节级透传。
	chatBody = applyRawChatCompletionsReasoningCompatRequest(account, upstreamModel, chatBody)
	chatBody = clampOllamaCloudUpstreamMaxTokens(account, chatBody)
	// Keep the final outbound tier for usage-time reconciliation, matching
	// forwardResponsesViaRawChatCompletions.
	serviceTier := extractOpenAIServiceTierFromBody(chatBody)

	logger.L().Debug("openai messages: forwarding via raw chat completions",
		zap.Int64("account_id", account.ID),
		zap.String("original_model", originalModel),
		zap.String("billing_model", billingModel),
		zap.String("upstream_model", upstreamModel),
		zap.Bool("stream", clientStream),
	)

	// 3. Build and send upstream request via the shared CC pipeline
	apiKey, targetURL, err := s.resolveCCFallbackTarget(ctx, c, account)
	if err != nil {
		return nil, err
	}
	// 发送前记录最终映射模型（端点由 sendCCUpstreamRequest 统一记录），
	// 失败路径的错误日志才能带上真实的 account-mapped model。
	SetOpsUpstreamModel(c, upstreamModel)
	resp, err := s.sendCCUpstreamRequest(ctx, c, account, targetURL, chatBody, clientStream, apiKey, account.GetOpenAIUserAgent(), "")
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()

	// 4. Handle error responses
	if resp.StatusCode >= 400 {
		respBody, upstreamMsg := s.readOpenAIUpstreamError(resp)
		if foErr := s.failoverOpenAIUpstreamHTTPError(ctx, c, account, resp, respBody, upstreamMsg, upstreamModel); foErr != nil {
			return nil, foErr
		}
		// Non-failover error: return Anthropic-formatted error to client via the
		// shared compat handler (passthrough rules, ops recording, cyber_policy).
		return s.handleAnthropicErrorResponse(resp, c, account, billingModel)
	}

	// 5. Convert response
	if clientStream {
		return s.streamChatCompletionsAsAnthropic(c, resp, account, originalModel, billingModel, upstreamModel, reasoningEffort, serviceTier, startTime)
	}
	return s.bufferChatCompletionsAsAnthropic(c, resp, account, originalModel, billingModel, upstreamModel, reasoningEffort, serviceTier, startTime)
}

func (s *OpenAIGatewayService) bufferChatCompletionsAsAnthropic(
	c *gin.Context,
	resp *http.Response,
	account *Account,
	originalModel string,
	billingModel string,
	upstreamModel string,
	reasoningEffort *string,
	serviceTier *string,
	startTime time.Time,
) (*OpenAIForwardResult, error) {
	requestID := resp.Header.Get("x-request-id")
	ccResp, usage, usageSource, err := s.readCCUpstreamJSONResponse(c, resp, account, upstreamModel, writeAnthropicError)
	if err != nil {
		var rejected *UpstreamFailoverError
		if errors.As(err, &rejected) {
			return nil, err
		}
		return &OpenAIForwardResult{RequestID: requestID, Usage: usage, UsageSource: usageSource, Model: originalModel, BillingModel: billingModel, UpstreamModel: upstreamModel, Duration: time.Since(startTime)}, err
	}
	result := &OpenAIForwardResult{
		RequestID:                     requestID,
		UpstreamHeaders:               resp.Header,
		Usage:                         usage,
		UsageSource:                   usageSource,
		Model:                         originalModel,
		BillingModel:                  billingModel,
		UpstreamModel:                 upstreamModel,
		ReasoningEffort:               reasoningEffort,
		UpstreamResponseModel:         observedUpstreamResponseModel(c),
		UpstreamResponseModelConflict: observedUpstreamResponseModelConflict(c),
		UpstreamResponseServiceTier:   observedUpstreamResponseServiceTier(c),
		ResponseServiceTier:           observedDeclaredServiceTier(c),
		ServiceTier:                   resolvedOpenAIUpstreamServiceTier(c, serviceTier),
		Stream:                        false,
		Duration:                      time.Since(startTime),
		ImageCountUnmeasured:          true,
	}
	if err := apicompat.ValidateChatCompletionsAnthropicToolInputs(ccResp); err != nil {
		result.UsageIncomplete = true
		result.UsageSource = ccObservedUsageSource(usageSource != UsageSourceUnknown, true)
		writeAnthropicError(c, http.StatusBadGateway, "api_error", "Upstream returned invalid tool input")
		return result, err
	}
	anthropicResp := apicompat.ChatCompletionsResponseToAnthropic(ccResp, compositeClientModel(c.Request.Context(), originalModel))

	if s.responseHeaderFilter != nil {
		responseheaders.WriteFilteredHeaders(c.Writer.Header(), resp.Header, s.responseHeaderFilter)
	}
	s.finalizeCodexClientQuotaHeaders(c.Writer.Header(), c, account)
	c.JSON(http.StatusOK, anthropicResp)
	return result, nil
}

func (s *OpenAIGatewayService) streamChatCompletionsAsAnthropic(
	c *gin.Context,
	resp *http.Response,
	account *Account,
	originalModel string,
	billingModel string,
	upstreamModel string,
	reasoningEffort *string,
	serviceTier *string,
	startTime time.Time,
) (*OpenAIForwardResult, error) {
	requestID := resp.Header.Get("x-request-id")
	writeStreamHeaders := s.newStreamHeaderWriter(c, resp.Header, account)

	anthropicState := apicompat.NewChatCompletionsToAnthropicStreamState(compositeClientModel(c.Request.Context(), originalModel))
	clientDisconnected := false
	timing := requestStreamOutputTiming(c)

	// 与 responses 兄弟不同：客户端断开后仍继续做事件转换（喂 anthropicState），
	// 仅跳过写出，保证 finalize 阶段的 usage 汇总不受断开影响。
	emitChunk := func(chunk *apicompat.ChatCompletionsChunk) {
		// CC chunk → Anthropic events (direct, single state machine)
		anthropicEvents := apicompat.ChatCompletionsChunkToAnthropicEvents(chunk, anthropicState)
		for i := range anthropicEvents {
			timing.Observe(startTime, apicompat.ObserveAnthropicOutput(&anthropicEvents[i]))
		}
		if clientDisconnected {
			return
		}
		for _, aEvt := range anthropicEvents {
			sse, err := apicompat.ResponsesAnthropicEventToSSE(aEvt)
			if err != nil {
				continue
			}
			writeStreamHeaders()
			if _, err := fmt.Fprint(c.Writer, sse); err != nil {
				clientDisconnected = true
				break
			}
		}
		if !clientDisconnected && len(anthropicEvents) > 0 {
			c.Writer.Flush()
		}
	}

	scan := s.scanCCStream(c, resp, account, upstreamModel, "openai messages chat fallback", requestID, startTime, &clientDisconnected, emitChunk)
	usage := scan.Usage
	if scan.completionError() == nil {
		if err := anthropicState.ValidateToolCallArguments(); err != nil {
			// A completed turn cannot have invalid tool_use input. A normal
			// length stop is allowed by the validator and retains max_tokens.
			// Preserve the provider's meter without finalizing or replaying
			// an actual protocol failure.
			scan.ProtocolErr, scan.SawError = err, true
		}
	}

	if streamErr := scan.completionError(); streamErr != nil {
		var rejected *UpstreamFailoverError
		if !clientDisconnected && errors.As(streamErr, &rejected) && !c.Writer.Written() {
			return nil, rejected
		}
		// Broken upstream read: skip finalization so no synthetic message_stop
		// masks the truncation, and surface the error to flag usage incomplete
		// (mirrors forwardResponsesViaRawChatCompletions).
		result := &OpenAIForwardResult{
			RequestID:                     requestID,
			UpstreamHeaders:               resp.Header,
			Usage:                         usage,
			UsageSource:                   scan.usageSource(clientDisconnected),
			Model:                         originalModel,
			BillingModel:                  billingModel,
			UpstreamModel:                 upstreamModel,
			ReasoningEffort:               reasoningEffort,
			UpstreamResponseModel:         observedUpstreamResponseModel(c),
			UpstreamResponseModelConflict: observedUpstreamResponseModelConflict(c),
			UpstreamResponseServiceTier:   observedUpstreamResponseServiceTier(c),
			ResponseServiceTier:           observedDeclaredServiceTier(c),
			ServiceTier:                   resolvedOpenAIUpstreamServiceTier(c, serviceTier),
			Stream:                        true,
			UsageIncomplete:               scan.usageIncomplete(),
			Duration:                      time.Since(startTime),
			FirstTokenMs:                  scan.FirstTokenMs,
			ClientDisconnect:              clientDisconnected,
			ImageCountUnmeasured:          true,
		}
		timing.ApplyOpenAIResult(result)
		if clientDisconnected && scan.ProtocolErr == nil && !errors.Is(streamErr, ErrOpenAISessionRouteNotAccepted) {
			return result, nil
		}
		// Once client output is committed this request cannot be replayed,
		// including an explicit error that arrived after successful deltas.
		if rejected != nil {
			return result, errors.New("stream usage incomplete: upstream error envelope")
		}
		return result, fmt.Errorf("stream usage incomplete: %w", streamErr)
	}

	// Finalize: close open blocks + emit message_delta/message_stop.
	finalEvents := apicompat.FinalizeChatCompletionsAnthropicStream(anthropicState)
	for i := range finalEvents {
		timing.Observe(startTime, apicompat.ObserveAnthropicOutput(&finalEvents[i]))
	}
	if !clientDisconnected {
		for _, aEvt := range finalEvents {
			sse, err := apicompat.ResponsesAnthropicEventToSSE(aEvt)
			if err != nil {
				continue
			}
			writeStreamHeaders()
			if _, err := fmt.Fprint(c.Writer, sse); err != nil {
				clientDisconnected = true
				break
			}
		}
		c.Writer.Flush()
	}

	result := &OpenAIForwardResult{
		RequestID:                     requestID,
		UpstreamHeaders:               resp.Header,
		Usage:                         usage,
		UsageSource:                   scan.usageSource(clientDisconnected),
		Model:                         originalModel,
		BillingModel:                  billingModel,
		UpstreamModel:                 upstreamModel,
		ReasoningEffort:               reasoningEffort,
		UpstreamResponseModel:         observedUpstreamResponseModel(c),
		UpstreamResponseModelConflict: observedUpstreamResponseModelConflict(c),
		UpstreamResponseServiceTier:   observedUpstreamResponseServiceTier(c),
		ResponseServiceTier:           observedDeclaredServiceTier(c),
		ServiceTier:                   resolvedOpenAIUpstreamServiceTier(c, serviceTier),
		Stream:                        true,
		UsageIncomplete:               scan.usageIncomplete(),
		Duration:                      time.Since(startTime),
		FirstTokenMs:                  scan.FirstTokenMs,
		ClientDisconnect:              clientDisconnected,
		ImageCountUnmeasured:          true,
	}
	timing.ApplyOpenAIResult(result)
	return result, nil
}
