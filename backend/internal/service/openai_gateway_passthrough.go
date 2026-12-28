package service

// 本文件承载 /v1/responses 透传转发及其流式、非流式响应与错误处理。

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/apicompat"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/ctxkey"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/logger"
	"github.com/LuckyKuang/sub2api-plus/internal/util/responseheaders"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
	"github.com/tidwall/sjson"
	"go.uber.org/zap"
)

const openAIResponsesClientToolMappingContextKey = "openai_responses_client_tool_mapping"

func hasOpenAIResponsesClientToolMapping(mapping apicompat.ResponsesClientToolMapping) bool {
	return len(mapping.CustomTools) > 0 || mapping.ToolSearch || len(mapping.NamespaceTools) > 0
}

func adaptOpenAIResponsesClientTools(body []byte) ([]byte, apicompat.ResponsesClientToolMapping, error) {
	if !needsOpenAIResponsesClientToolAdaptation(body) {
		return body, apicompat.ResponsesClientToolMapping{}, nil
	}

	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.UseNumber()
	var requestBody map[string]any
	if err := decoder.Decode(&requestBody); err != nil {
		return body, apicompat.ResponsesClientToolMapping{}, fmt.Errorf("decode OpenAI Responses client tools: %w", err)
	}
	var trailingValue any
	if err := decoder.Decode(&trailingValue); !errors.Is(err, io.EOF) {
		if err == nil {
			err = errors.New("multiple JSON values")
		}
		return body, apicompat.ResponsesClientToolMapping{}, fmt.Errorf("decode OpenAI Responses client tools trailing data: %w", err)
	}
	mapping, changed, err := apicompat.AdaptResponsesClientTools(requestBody)
	if err != nil || !changed {
		return body, mapping, err
	}
	rebuilt, err := marshalOpenAIUpstreamJSON(requestBody)
	if err != nil {
		return body, apicompat.ResponsesClientToolMapping{}, fmt.Errorf("encode OpenAI Responses client tools: %w", err)
	}
	return rebuilt, mapping, nil
}

func needsOpenAIResponsesClientToolAdaptation(body []byte) bool {
	needsAdaptation := false
	var visit func(gjson.Result) bool
	visit = func(value gjson.Result) bool {
		if value.IsObject() {
			switch strings.TrimSpace(value.Get("type").String()) {
			case "custom", "custom_tool_call", "custom_tool_call_output",
				"tool_search", "tool_search_call", "tool_search_output":
				needsAdaptation = true
				return false
			}
		}
		if value.IsObject() || value.IsArray() {
			value.ForEach(func(_, child gjson.Result) bool {
				return visit(child)
			})
		}
		return !needsAdaptation
	}
	visit(gjson.ParseBytes(body))
	return needsAdaptation
}

func openAIResponsesClientToolMapping(c *gin.Context) (apicompat.ResponsesClientToolMapping, bool) {
	if c == nil {
		return apicompat.ResponsesClientToolMapping{}, false
	}
	value, ok := c.Get(openAIResponsesClientToolMappingContextKey)
	mapping, typed := value.(apicompat.ResponsesClientToolMapping)
	return mapping, ok && typed && hasOpenAIResponsesClientToolMapping(mapping)
}

func setOpenAIResponsesClientToolMapping(c *gin.Context, mapping apicompat.ResponsesClientToolMapping) {
	if c == nil {
		return
	}
	if !hasOpenAIResponsesClientToolMapping(mapping) {
		clearOpenAIResponsesClientToolMapping(c)
		return
	}
	c.Set(openAIResponsesClientToolMappingContextKey, mapping)
}

// clearOpenAIResponsesClientToolMapping removes mapping state from the prior
// forwarding attempt. Forward retries accounts on the same Gin context.
func clearOpenAIResponsesClientToolMapping(c *gin.Context) {
	if c == nil {
		return
	}
	if _, exists := c.Get(openAIResponsesClientToolMappingContextKey); exists {
		c.Set(openAIResponsesClientToolMappingContextKey, apicompat.ResponsesClientToolMapping{})
	}
}

func restoreOpenAIResponsesClientToolPayload(c *gin.Context, payload []byte) ([]byte, error) {
	mapping, ok := openAIResponsesClientToolMapping(c)
	if !ok || !bytes.Contains(payload, []byte(`"function_call"`)) || !json.Valid(payload) {
		return payload, nil
	}
	restored, _, err := apicompat.RestoreResponsesClientToolPayload(payload, mapping)
	return restored, err
}

func (s *OpenAIGatewayService) forwardOpenAIPassthrough(
	ctx context.Context,
	c *gin.Context,
	account *Account,
	body []byte,
	canonicalImageIntentBody []byte,
	reqModel string,
	attemptImageIntentInvalidated bool,
	reasoningEffort *string,
	reqStream bool,
	startTime time.Time,
) (*OpenAIForwardResult, error) {
	ctx = WithOutboundIdentityScope(ctx, c)
	requestedModel := reqModel
	compactModelRewritten := false
	if isOpenAIResponsesCompactPath(c) {
		compactMappedModel := s.resolveOpenAICompactFallbackModel(account, reqModel)
		if compactMappedModel != "" && compactMappedModel != reqModel {
			nextBody, setErr := sjson.SetBytes(body, "model", compactMappedModel)
			if setErr != nil {
				return nil, fmt.Errorf("set compact passthrough model: %w", setErr)
			}
			body = nextBody
			attemptImageIntentInvalidated = true
			compactModelRewritten = true
		}
	}

	if account != nil && account.UsesOpenAICodexProtocol() {
		if isOpenAICodexModel(reqModel) && !gjson.GetBytes(body, "instructions").Exists() &&
			!openAIRequestBodyCarriesInstructionContent(body) {
			nextBody, setErr := sjson.SetBytes(body, "instructions", defaultCodexSynthInstructions(reqModel))
			if setErr != nil {
				return nil, fmt.Errorf("set passthrough codex instructions: %w", setErr)
			}
			body = nextBody
		}

		normalizedBody, normalized, err := normalizeOpenAIPassthroughOAuthBody(body, isOpenAIResponsesCompactPath(c))
		if err != nil {
			return nil, err
		}
		if normalized {
			body = normalizedBody
		}
		// 上游 ChatGPT internal API 要求 stream=true，但下游响应形态必须遵循
		// 客户端原始的 stream 标志：stream=false 时由非流式分支把上游 SSE
		// 聚合为单个 JSON（#7978）。compact 请求始终为非流式。
		if isOpenAIResponsesCompactPath(c) {
			reqStream = false
		}

	}
	if account != nil && account.IsOpenAI() {
		responsesLite := isOpenAIResponsesLiteHeader(c.GetHeader(responsesLiteHeader)) || isOpenAIResponsesLiteWebSocketPayload(body)
		normalizedBody, normalized, normalizeErr := normalizeOpenAIResponsesCompatibilityBodyWithOptions(body, account, openAIResponsesCompatibilityOptions{
			Config:                     s.cfg,
			ResponsesLite:              responsesLite,
			Compact:                    isOpenAIResponsesCompactPath(c),
			PreserveAdditionalToolsIDs: true,
		})
		if normalizeErr != nil {
			return nil, fmt.Errorf("normalize passthrough Responses compatibility: %w", normalizeErr)
		}
		if normalized {
			body = normalizedBody
		}
		if account.IsOpenAIOAuthLike() {
			aliasedBody, reverse, aliased, aliasErr := aliasOpenAIOAuthReservedToolNamesBody(body)
			if aliasErr != nil {
				return nil, aliasErr
			}
			mergeCodexToolNameReverse(c, reverse)
			if aliased {
				body = aliasedBody
			}
		}
	}

	if account != nil && account.Platform == PlatformOpenAI && account.Type == AccountTypeAPIKey &&
		!isOpenAIResponsesCompactPath(c) && needsOpenAIResponsesClientToolAdaptation(body) {
		adaptedBody, mapping, adaptErr := adaptOpenAIResponsesClientTools(body)
		if adaptErr != nil {
			return nil, adaptErr
		}
		body = adaptedBody
		setOpenAIResponsesClientToolMapping(c, mapping)
	}

	sanitizedBody, sanitized, err := sanitizeEmptyBase64InputImagesInOpenAIBody(body)
	if err != nil {
		return nil, err
	}
	if sanitized {
		body = sanitizedBody
	}

	// Apply OpenAI fast policy to the passthrough body (filter/block by service_tier).
	// 统一使用 upstream 视角的 model：透传路径下 body 已经过 compact 映射 +
	// OAuth normalize，body 中的 model 字段即上游真正会看到的 slug。
	// 这样可以与 chat-completions / messages / native /responses 入口的
	// upstreamModel 保持一致，避免 whitelist 命中差异。当 body 中没有
	// model 字段时退回 reqModel。
	policyModel := strings.TrimSpace(gjson.GetBytes(body, "model").String())
	if policyModel == "" {
		policyModel = reqModel
	}
	if cappedBody, changed, ceilingErr := enforceOpenAIGPT63PersistentCeilingFromContext(ctx, account, policyModel, body); ceilingErr != nil {
		if IsReasoningEffortPolicyDenied(ceilingErr) {
			writeOpenAIReasoningEffortPolicyDeniedResponse(c, ceilingErr)
		}
		return nil, ceilingErr
	} else if changed {
		body = cappedBody
		reasoningEffort = ApplyThinkingEnabledFallback(extractOpenAIReasoningEffortFromBody(body, policyModel, reqModel), body, policyModel)
	} else if compactModelRewritten {
		reasoningEffort = ApplyThinkingEnabledFallback(extractOpenAIReasoningEffortFromBody(body, policyModel, reqModel), body, policyModel)
	}
	updatedBody, policyErr := s.applyOpenAIFastPolicyToBody(ctx, account, policyModel, body)
	if policyErr != nil {
		var blocked *OpenAIFastBlockedError
		if errors.As(policyErr, &blocked) {
			writeOpenAIFastPolicyBlockedResponse(c, blocked)
		}
		return nil, policyErr
	}
	body = updatedBody
	if normalizedBody, changed, normalizeErr := normalizeOpenAIPromptCacheControlsForAccount(body, account, policyModel); normalizeErr != nil {
		return nil, normalizeErr
	} else if changed {
		body = normalizedBody
	}
	var cacheIdentityErr error
	body, _, _, cacheIdentityErr = s.ensureOpenAIResponsesPromptCacheIdentity(c, account, body, "", policyModel)
	if cacheIdentityErr != nil {
		return nil, cacheIdentityErr
	}

	apiKey := getAPIKeyFromContext(c)
	imageGenerationAllowed := GroupAllowsImageGeneration(apiKeyGroup(apiKey))
	// 同一 attempt 的最终 model/body 只判定一次，权限检查与后续图片状态设置共用该结果。
	imageIntent := resolveOpenAIPassthroughImageIntent(
		c,
		reqModel,
		canonicalImageIntentBody,
		policyModel,
		body,
		attemptImageIntentInvalidated,
		IsImageGenerationIntent,
	)
	if imageIntent && !imageGenerationAllowed {
		if IsExplicitImageGenerationIntent(openAIResponsesEndpoint, policyModel, body) {
			MarkOpsClientBusinessLimited(c, OpsClientBusinessLimitedReasonLocalFeatureGate)
			c.JSON(http.StatusForbidden, gin.H{
				"error": gin.H{
					"type":    "permission_error",
					"message": ImageGenerationPermissionMessage(),
				},
			})
			return nil, errors.New("image generation disabled for group")
		}
		imageIntent = false
	}
	imageBillingModel := ""
	imageSizeTier := ""
	imageInputSize := ""
	if imageIntent {
		var imageCfgErr error
		imageCfg, imageCfgErr := resolveOpenAIResponsesImageBillingConfigDetailedFromBody(body, reqModel)
		if imageCfgErr != nil {
			setOpsUpstreamError(c, http.StatusBadRequest, imageCfgErr.Error(), "")
			c.JSON(http.StatusBadRequest, gin.H{
				"error": gin.H{
					"type":    "invalid_request_error",
					"message": imageCfgErr.Error(),
					"param":   "size",
				},
			})
			return nil, imageCfgErr
		}
		imageBillingModel = imageCfg.Model
		imageSizeTier = imageCfg.SizeTier
		imageInputSize = imageCfg.InputSize
	}

	logger.LegacyPrintf("service.openai_gateway",
		"[OpenAI 自动透传] 命中自动透传分支: account=%d name=%s type=%s model=%s stream=%v",
		account.ID,
		account.Name,
		account.Type,
		reqModel,
		reqStream,
	)
	if reqStream && c != nil && c.Request != nil {
		if timeoutHeaders := collectOpenAIPassthroughTimeoutHeaders(c.Request.Header); len(timeoutHeaders) > 0 {
			streamWarnLogger := logger.FromContext(ctx).With(
				zap.String("component", "service.openai_gateway"),
				zap.Int64("account_id", account.ID),
				zap.Strings("timeout_headers", timeoutHeaders),
			)
			if s.isOpenAIPassthroughTimeoutHeadersAllowed() {
				streamWarnLogger.Warn("OpenAI passthrough 透传请求包含超时相关请求头，且当前配置为放行，可能导致上游提前断流")
			} else {
				streamWarnLogger.Warn("OpenAI passthrough 检测到超时相关请求头，将按配置过滤以降低断流风险")
			}
		}
	}

	// Get access token
	token, _, err := s.GetAccessToken(ctx, account)
	if err != nil {
		return nil, err
	}
	ctx = withRequestCredentialOwner(ctx, account, token)
	defer bindRequestCredentialOwnerContext(ctx, c)()
	if account.UsesOpenAICodexProtocol() || account.Type == AccountTypeAPIKey && !isOpenAIResponsesCompactPath(c) {
		body, _, err = s.mapCodexOutboundMetadata(ctx, c, account, body)
		if err != nil {
			return nil, err
		}
	}
	if account.UsesOpenAICodexProtocol() {
		body, _, err = s.prepareCodexFingerprintRaw(ctx, c, account, body)
		if err != nil {
			return nil, err
		}
	}

	if result, handled, wsErr := s.tryCodexHTTPWebSocket(ctx, c, account, body, token, requestedModel, policyModel, gjson.GetBytes(body, "prompt_cache_key").String(), startTime); handled {
		if result != nil {
			result.UpstreamModel = policyModel
			if result.ImageCount > 0 {
				result.ImageSize = imageSizeTier
				result.ImageInputSize = imageInputSize
				result.BillingModel = imageBillingModel
			}
		}
		return result, wsErr
	}

	if body, err = compactOpenAIHTTPAdditionalToolsIDs(account, body); err != nil {
		return nil, fmt.Errorf("normalize passthrough HTTP additional_tools ids: %w", err)
	}

	if c != nil {
		c.Set("openai_passthrough", true)
	}

	agentTaskRecoveryTried := false
	authRecoveryTried := false
	encryptedRecoveryTried := false
	encryptedEntryBody := append([]byte(nil), body...)
	compactModelFallbackRetried := false
	accountBoundHistoryRetryTried := false
	rejectedFieldRetryState := openAIResponsesRejectedFieldRetryStateForRequest(c, body)
	var resp *http.Response
	var usage *OpenAIUsage
	var firstTokenMs *int
	var lastTokenMs *int
	var firstOutputMs *int
	firstOutputKind := ""
	clientDisconnect := false
	var terminalErr error
	responseID := ""
	upstreamPassthroughModel := ""
	imageCount := 0
	var imageOutputSizes []string
	for {
		actualModel := strings.TrimSpace(gjson.GetBytes(body, "model").String())
		if actualModel == "" {
			actualModel = strings.TrimSpace(reqModel)
		}
		upstreamPassthroughModel = actualModel
		beginUpstreamResponseModelObservation(c)
		SetOpsUpstreamModel(c, actualModel)
		upstreamCtx, releaseUpstreamCtx := detachUpstreamContext(ctx)
		syncOpenAIResponsesInstructionsEcho(c, body)
		upstreamReq, buildErr := s.buildUpstreamRequestOpenAIPassthrough(upstreamCtx, c, account, body, token)
		releaseUpstreamCtx()
		if buildErr != nil {
			writeOpenAINamedContextHTTPError(c, buildErr)
			return nil, buildErr
		}
		proxyURL, proxyErr := requestCredentialOwnerProxyURL(ctx, account)
		if proxyErr != nil {
			return nil, proxyErr
		}

		upstreamStart := time.Now()
		resp, err = s.doOpenAIUpstream(upstreamReq, proxyURL, account)
		SetOpsLatencyMs(c, OpsUpstreamLatencyMsKey, time.Since(upstreamStart).Milliseconds())
		if err != nil {
			// Transport-level failure (proxy/DNS/TCP/TLS — no HTTP response). Convert to
			// a failover so the handler switches to a healthy account.
			return nil, s.handleOpenAIUpstreamTransportError(ctx, c, account, err, true)
		}
		if resp.StatusCode >= 400 {
			// Peek only to identify an invalid task. Restore the body so the existing
			// passthrough error handling sees the same response after recovery fails.
			probeBody := s.readUpstreamErrorBody(resp)
			_ = resp.Body.Close()
			resp.Body = io.NopCloser(bytes.NewReader(probeBody))
			if !encryptedRecoveryTried && account.Platform == PlatformOpenAI && resp.StatusCode == http.StatusBadRequest && extractUpstreamErrorCode(probeBody) == "invalid_encrypted_content" {
				retryBody, retryErr := prepareOpenAIEncryptedRecoveryBody(body)
				if retryErr != nil {
					return nil, retryErr
				}
				if len(retryBody) > 0 {
					s.recordOpenAIEncryptedRecovery(c, account, resp, encryptedEntryBody, true)
					body = retryBody
					encryptedRecoveryTried = true
					rejectedFieldRetryState.remember(body)
					continue
				}
			}
			if retryBody, reason, changed, retryErr := normalizeOpenAIResponsesRejectedFieldRetryBody(resp.StatusCode, body, probeBody); retryErr != nil {
				return nil, fmt.Errorf("normalize passthrough rejected Responses field retry body: %w", retryErr)
			} else if changed && rejectedFieldRetryState.Allow(retryBody) {
				body = retryBody
				logger.LegacyPrintf("service.openai_gateway", "[OpenAI] Retrying passthrough request after %s (account: %s)", reason, account.Name)
				continue
			}
			if !agentTaskRecoveryTried && s.isAgentIdentityAccount(ctx, account) && isAgentIdentityTaskInvalidHTTPResponse(resp.StatusCode, probeBody) {
				agentTaskRecoveryTried = true
				expectedTaskID := account.GetCredential("task_id")
				recoveredCtx, recoveryErr := s.recoverAgentIdentityTask(ctx, account, expectedTaskID)
				if recoveryErr != nil {
					return nil, fmt.Errorf("agent identity task recovery failed: %w", recoveryErr)
				}
				ctx = recoveredCtx
				defer bindRequestCredentialOwnerContext(ctx, c)()
				continue
			}
			if !accountBoundHistoryRetryTried && isOpenAIAccountBoundHistoryError(resp.StatusCode, probeBody) {
				accountBoundHistoryRetryTried = true
				retryBody, retry, retryErr := buildOpenAISelfContainedRetryBody(body)
				if retryErr != nil {
					return nil, retryErr
				}
				if retry {
					body = retryBody
					rejectedFieldRetryState.remember(body)
					logger.LegacyPrintf("service.openai_gateway", "[OpenAI] Retrying passthrough request once without account-bound history (account: %s)", account.Name)
					continue
				}
				logger.LegacyPrintf("service.openai_gateway", "[OpenAI] Skip passthrough account-bound history retry because the request is not self-contained without it (account: %s)", account.Name)
			}
			upstreamMsg := sanitizeUpstreamErrorMessage(strings.TrimSpace(extractUpstreamErrorMessage(probeBody)))
			if retryBody, fallbackModel, retry := s.prepareOpenAICompactFallbackRetry(
				c, account, requestedModel, body, resp.StatusCode, upstreamMsg, probeBody, compactModelFallbackRetried,
			); retry {
				s.appendOpenAICompactFallbackRetryOps(c, account, resp, probeBody, upstreamMsg, true)
				fromModel := strings.TrimSpace(gjson.GetBytes(body, "model").String())
				body = retryBody
				compactModelFallbackRetried = true
				SetOpsUpstreamModel(c, fallbackModel)
				logger.LegacyPrintf(
					"service.openai_gateway",
					"[OpenAI passthrough] Retrying explicit compact request once with fallback model (account: %s, from: %s, to: %s, upstream_code: %s)",
					account.Name, fromModel, fallbackModel, extractUpstreamErrorCode(probeBody),
				)
				continue
			}
			// 401 同账号恢复：与非透传路径相同，仅 OAuth-like Bearer 且仅 401。
			if !authRecoveryTried && isOpenAIUnauthorizedRecoverableStatus(resp.StatusCode) && s.canForceRefreshOpenAIAuthOnUnauthorized(account) {
				authRecoveryTried = true
				refreshedToken, refreshErr := s.recoverOpenAIAuthAfterUnauthorized(ctx, account, token)
				if refreshErr != nil {
					var credentialFailure *CredentialFailureError
					if errors.As(refreshErr, &credentialFailure) {
						return nil, s.accountCredentialFailure(ctx, c, account, refreshErr)
					}
					logger.LegacyPrintf("service.openai_gateway", "[OpenAI passthrough] 401 same-account recovery skipped after refresh failure (account: %s): %v", account.Name, refreshErr)
				} else {
					appendOpsUpstreamError(c, OpsUpstreamErrorEvent{
						ProxyID:            opsUpstreamProxyID(account),
						ProxyName:          opsUpstreamProxyName(account),
						Platform:           account.Platform,
						AccountID:          account.ID,
						AccountName:        account.Name,
						UpstreamStatusCode: resp.StatusCode,
						UpstreamRequestID:  resp.Header.Get("x-request-id"),
						Kind:               "retry",
						Reason:             openAIAuthRecoveryRetryReason,
						Message:            upstreamMsg,
					})
					token = refreshedToken
					ctx = withRequestCredentialOwner(ctx, account, token)
					defer bindRequestCredentialOwnerContext(ctx, c)()
					logger.LegacyPrintf("service.openai_gateway", "[OpenAI passthrough] Retrying same account once after 401 credential refresh (account: %s)", account.Name)
					continue
				}
			}

			// 透传模式默认保持原样代理；容量错误以及 API-key 上游的瞬时
			// 5xx 应先触发多账号 failover，且此时尚未写入下游响应。
			// probeBody 已在上方任务探测时读取过一次，直接复用避免重复读取。
			if shouldFailoverOpenAIPassthroughResponse(account, resp.StatusCode, probeBody) || s.codexAutoSwitch(account, resp.StatusCode, probeBody) {
				return nil, s.handleFailoverErrorResponsePassthrough(ctx, resp, c, account, body, probeBody)
			}
			return nil, s.handleErrorResponsePassthrough(ctx, resp, c, account, body, probeBody)
		}

		if mapping, ok := openAIResponsesClientToolMapping(c); ok && isEventStreamResponse(resp.Header) {
			maxLineSize := defaultMaxLineSize
			if s.cfg != nil && s.cfg.Gateway.MaxLineSize > 0 {
				maxLineSize = s.cfg.Gateway.MaxLineSize
			}
			resp.Body = newGrokResponsesClientToolStreamBody(resp.Body, mapping, maxLineSize, s.cfg)
		}

		// x-codex-turn-state 溯源：下游回传由 writeOpenAIPassthroughResponseHeaders
		// 在各 handler 的写头点强制放行，铸造账号在此统一记录，供出站守卫剥离
		// failover 换号后的跨账号回带（openai_codex_turn_state.go）。
		if extractOpenAICodexTurnState(resp.Header) != "" {
			s.noteOpenAICodexTurnStateProvenance(c, account, extractOpenAICodexTurnState(resp.Header))
		}

		retryBody, retryErr := prepareOpenAIEncryptedRecoveryBody(body)
		if retryErr != nil {
			return nil, retryErr
		}
		canRecoverEncrypted := account.Platform == PlatformOpenAI && !encryptedRecoveryTried && len(retryBody) > 0
		if reqStream {
			result, handleErr := s.handleStreamingResponsePassthrough(ctx, resp, c, account, startTime, reqModel, actualModel, canRecoverEncrypted)
			if handleErr != nil {
				var encryptedSignal *openAIEncryptedRecoverySignal
				if errors.As(handleErr, &encryptedSignal) && canRecoverEncrypted {
					_ = resp.Body.Close()
					s.recordOpenAIEncryptedRecovery(c, account, resp, encryptedEntryBody, true)
					body = retryBody
					encryptedRecoveryTried = true
					rejectedFieldRetryState.remember(body)
					continue
				}
				if retryBody, _, retry := s.applyOpenAIPassthroughCompactFallbackFromSignal(
					c, account, requestedModel, body, handleErr, compactModelFallbackRetried, resp,
				); retry {
					body = retryBody
					compactModelFallbackRetried = true
					continue
				}
				if signal, ok := asOpenAICompactFallbackSignal(handleErr); ok {
					_ = resp.Body.Close()
					compactResp, compactBody := openAICompactFallbackErrorResponse(resp, signal)
					if shouldFailoverOpenAIPassthroughResponse(account, compactResp.StatusCode, compactBody) || s.codexAutoSwitch(account, compactResp.StatusCode, compactBody) {
						return nil, s.handleFailoverErrorResponsePassthrough(ctx, compactResp, c, account, body, compactBody)
					}
					return nil, s.handleErrorResponsePassthrough(ctx, compactResp, c, account, body, compactBody)
				}
				var failoverErr *UpstreamFailoverError
				if result == nil {
					_ = resp.Body.Close()
					return nil, handleErr
				}
				if errors.As(handleErr, &failoverErr) {
					if result.firstOutputMs == nil {
						_ = resp.Body.Close()
						return nil, handleErr
					}
					terminalErr = errors.New("stream usage incomplete: missing terminal event")
				} else {
					terminalErr = handleErr
				}
			}
			usage = result.usage
			firstTokenMs = result.firstTokenMs
			lastTokenMs = result.lastTokenMs
			firstOutputMs = result.firstOutputMs
			firstOutputKind = result.firstOutputKind
			clientDisconnect = result.clientDisconnect
			responseID = strings.TrimSpace(result.responseID)
			imageCount = result.imageCount
			imageOutputSizes = result.imageOutputSizes
		} else {
			result, handleErr := s.handleNonStreamingResponsePassthrough(ctx, resp, c, account, reqModel, actualModel, canRecoverEncrypted)
			if handleErr != nil {
				var encryptedSignal *openAIEncryptedRecoverySignal
				if errors.As(handleErr, &encryptedSignal) && canRecoverEncrypted {
					_ = resp.Body.Close()
					s.recordOpenAIEncryptedRecovery(c, account, resp, encryptedEntryBody, true)
					body = retryBody
					encryptedRecoveryTried = true
					rejectedFieldRetryState.remember(body)
					continue
				}
				if retryBody, _, retry := s.applyOpenAIPassthroughCompactFallbackFromSignal(
					c, account, requestedModel, body, handleErr, compactModelFallbackRetried, resp,
				); retry {
					body = retryBody
					compactModelFallbackRetried = true
					continue
				}
				if signal, ok := asOpenAICompactFallbackSignal(handleErr); ok {
					_ = resp.Body.Close()
					compactResp, compactBody := openAICompactFallbackErrorResponse(resp, signal)
					if shouldFailoverOpenAIPassthroughResponse(account, compactResp.StatusCode, compactBody) || s.codexAutoSwitch(account, compactResp.StatusCode, compactBody) {
						return nil, s.handleFailoverErrorResponsePassthrough(ctx, compactResp, c, account, body, compactBody)
					}
					return nil, s.handleErrorResponsePassthrough(ctx, compactResp, c, account, body, compactBody)
				}
				_ = resp.Body.Close()
				if result == nil || (!IsOpenAISessionRouteError(handleErr) && !clientRequestCanceled(c)) {
					return nil, handleErr
				}
				terminalErr = handleErr
			}
			usage = result.usage
			responseID = strings.TrimSpace(result.responseID)
			imageCount = result.imageCount
			imageOutputSizes = result.imageOutputSizes
		}
		break
	}
	defer func() { _ = resp.Body.Close() }()
	serviceTier := extractOpenAIServiceTierFromBody(body)
	s.bindHTTPResponseAccount(ctx, c, account, responseID)

	// 排除 spark 影子:其 codex_* 仅由 QueryUsage(/wham/usage bengalfox)更新(外审第7轮 P1)。
	if !account.IsShadow() {
		if snapshot := ParseCodexRateLimitHeaders(resp.Header); snapshot != nil {
			s.updateCodexUsageSnapshot(ctx, account, snapshot)
		}
	} else if account.ParentAccountID != nil {
		notifyOpenAIAutoResetForOwner(capturedCodexUsageOwner(ctx, account))
	}

	if usage == nil {
		usage = &OpenAIUsage{}
	}

	forwardResult := &OpenAIForwardResult{
		RequestID:                     resp.Header.Get("x-request-id"),
		UpstreamHeaders:               resp.Header,
		ResponseID:                    responseID,
		Usage:                         *usage,
		Model:                         reqModel,
		UpstreamModel:                 upstreamPassthroughModel,
		UpstreamResponseModel:         observedUpstreamResponseModel(c),
		UpstreamResponseModelConflict: observedUpstreamResponseModelConflict(c),
		UpstreamResponseServiceTier:   observedUpstreamResponseServiceTier(c),
		ResponseServiceTier:           observedDeclaredServiceTier(c),
		ServiceTier:                   resolvedOpenAIUpstreamServiceTier(c, serviceTier),
		ReasoningEffort:               reasoningEffort,
		Stream:                        reqStream,
		OpenAIWSMode:                  false,
		Duration:                      time.Since(startTime),
		FirstTokenMs:                  firstTokenMs,
		LastTokenMs:                   lastTokenMs,
		FirstOutputMs:                 firstOutputMs,
		FirstOutputKind:               firstOutputKind,
		ClientDisconnect:              clientDisconnect,
	}
	if imageCount > 0 {
		forwardResult.ImageCount = imageCount
		forwardResult.ImageSize = imageSizeTier
		forwardResult.ImageInputSize = imageInputSize
		forwardResult.ImageOutputSizes = imageOutputSizes
		forwardResult.BillingModel = imageBillingModel
	}
	return forwardResult, terminalErr
}

func (s *OpenAIGatewayService) buildUpstreamRequestOpenAIPassthrough(
	ctx context.Context,
	c *gin.Context,
	account *Account,
	body []byte,
	token string,
) (*http.Request, error) {
	if account != nil && account.IsShadow() {
		if err := validateOpenAIOAuthSessionAccess(c, account); err != nil {
			return nil, err
		}
	}
	ctx = WithOutboundIdentityScope(ctx, c)
	ctx = WithAccountOutboundIdentity(ctx, account)
	credentialAccount, credentialErr := requestCredentialAccount(ctx, account)
	if credentialErr != nil {
		return nil, credentialErr
	}
	account = credentialAccount
	if err := validateOpenAIOAuthSessionAccess(c, account); err != nil {
		return nil, err
	}
	// Codex 可见时区对齐：与 buildUpstreamRequest 同一改写语义（幂等，
	// 失败保留原始自洽内容），覆盖普通透传与 WS→HTTP bridge。
	body = s.rewriteOpenAICodexEnvironmentContextBytes(ctx, account, body)
	targetURL := openaiPlatformAPIURL
	switch credentialAccount.Type {
	case AccountTypeOAuth:
		targetURL = chatgptCodexURL
	case AccountTypeSetupToken:
		if credentialAccount.IsOpenAIOAuthLike() {
			targetURL = chatgptCodexURL
		}
	case AccountTypeAPIKey:
		baseURL := credentialAccount.GetOpenAIBaseURL()
		if credentialAccount.UsesNativeCNResponses() && credentialAccount.IsAdaptiveAPIProtocol() {
			baseURL = credentialAccount.GetCNProtocolBaseURL(APIProtocolResponses)
		}
		if baseURL != "" {
			validatedURL, err := s.validateUpstreamBaseURL(baseURL)
			if err != nil {
				return nil, err
			}
			targetURL = buildOpenAIResponsesURLForPlatform(account.Platform, validatedURL)
		} else if account.IsMultiProtocolAPIKey() {
			// 多协议网关缺 base 时必须显式失败：targetURL 初值即官方域名，
			// 回落它会把第三方 key 明文发到 api.openai.com。
			return nil, fmt.Errorf("account %d has no openai responses base url", account.ID)
		}
	}
	targetURL = appendOpenAIResponsesRequestPathSuffix(targetURL, openAIResponsesRequestPathSuffix(c))

	// DeepSeek / Kimi / Ollama Cloud 原生 Responses 端点为无状态实现
	// （见 normalizeDeepSeekResponsesRequestBody）；conversation 显式 400。
	body, normalizeErr := normalizeDeepSeekResponsesRequestBody(account, body)
	if normalizeErr != nil {
		var statelessErr *openAIResponsesStatelessFieldError
		if errors.As(normalizeErr, &statelessErr) {
			respondOpenAIStatelessFieldError(c, statelessErr)
		}
		return nil, normalizeErr
	}

	body, err := adaptOpenAINamedContextForHTTPEndpoint(account, targetURL, body)
	if err != nil {
		return nil, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, targetURL, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req = req.WithContext(WithHTTPUpstreamProfile(req.Context(), HTTPUpstreamProfileOpenAI))

	// 透传客户端请求头（安全白名单）。
	allowTimeoutHeaders := s.isOpenAIPassthroughTimeoutHeadersAllowed()
	if c != nil && c.Request != nil {
		for key, values := range c.Request.Header {
			lower := strings.ToLower(strings.TrimSpace(key))
			if !isOpenAIPassthroughAllowedRequestHeader(lower, allowTimeoutHeaders) {
				continue
			}
			for _, v := range values {
				req.Header.Add(key, v)
			}
		}
	}

	// 客户端回带的 x-codex-turn-state 若已知由其他账号铸造（failover 换号），
	// 剥离后再出站（openai_codex_turn_state.go）。
	s.guardOpenAICodexTurnStateEcho(c, account, req.Header)

	// 覆盖入站鉴权残留，并注入上游认证
	req.Header.Del("authorization")
	req.Header.Del("x-api-key")
	req.Header.Del("x-goog-api-key")
	authHeaders, err := s.buildOpenAIAuthenticationHeaders(ctx, account, token)
	if err != nil {
		return nil, fmt.Errorf("build openai authentication headers: %w", err)
	}
	for key, values := range authHeaders {
		for _, value := range values {
			req.Header.Add(key, value)
		}
	}

	// OAuth 透传到 ChatGPT internal API 时补齐必要头。
	if account.UsesOpenAICodexProtocol() {
		// Current Codex OAuth HTTP no longer negotiates the legacy Responses
		// experiment. Passthrough may receive it from an older client, so remove
		// only that token while preserving any independent beta negotiation.
		stripOpenAILegacyResponsesBeta(req.Header)
		promptCacheKey := strings.TrimSpace(gjson.GetBytes(body, "prompt_cache_key").String())
		req.Host = "chatgpt.com"
		if err := resolveAndSetOpenAIChatGPTAccountHeaders(ctx, s.accountRepo, req.Header, account); err != nil {
			return nil, fmt.Errorf("resolve chatgpt account headers: %w", err)
		}
		// 先保存客户端原始值，再做 compact 补充，避免后续统一隔离时读到已处理的值。
		clientSessionID := strings.TrimSpace(req.Header.Get(codexSessionIDHeader))
		if clientSessionID == "" {
			clientSessionID = strings.TrimSpace(req.Header.Get("session_id"))
		}
		if isOpenAIResponsesCompactPath(c) {
			req.Header.Set("accept", "application/json")
			if req.Header.Get("version") == "" {
				req.Header.Set("version", CodexCanonicalClientVersion())
			}
			if clientSessionID == "" {
				clientSessionID = resolveOpenAICompactSessionID(c)
			}
		} else if req.Header.Get("accept") == "" {
			req.Header.Set("accept", "text/event-stream")
		}
		if req.Header.Get("originator") == "" {
			req.Header.Set("originator", resolveCodexOutboundIdentity("").originator)
		}
		// 用隔离后的 session 标识符覆盖客户端透传值，防止跨用户会话碰撞。
		if promptCacheKey != "" {
			clientSessionID = promptCacheKey
		}
		if clientSessionID != "" {
			upstreamSessionID, resolveErr := s.resolveOpenAIUpstreamPromptCacheHeaderIdentity(c, account, clientSessionID)
			if resolveErr != nil {
				return nil, resolveErr
			}
			setOpenAIUpstreamSessionIdentityForAccount(req.Header, account, upstreamSessionID)
		}
		// conversation_id 不是官方 Codex 头：客户端透传值一律剥离，终态别名
		// 清理（clearOpenAICodexLegacySessionAliases）保证 Codex 账号不出站。
		req.Header.Del("conversation_id")
	} else if isOpenAIResponsesCompactPath(c) {
		// 透传白名单会放行客户端的 Accept: text/event-stream；compact 上游是
		// unary JSON 协议，API-key 账号同样强制 Accept，避免上游按 SSE 返回
		// （#3777 期望行为 4）。
		req.Header.Set("accept", "application/json")
	} else if account.IsOpenAIApiKey() && gjson.GetBytes(body, "stream").Bool() {
		req.Header.Set("accept", "text/event-stream")
	}

	if err := applyCodexAccountIdentityHeaders(ctx, req.Header, codexAccountIdentitySource(c, account), getAPIKeyIDFromContext(c)); err != nil {
		return nil, err
	}

	// 指纹收敛：使用 forwardOpenAIPassthrough 中预计算的收敛 ID 改写出站头，
	// 与请求体 client_metadata 共享同一份 IDs（与非透传路径相同的相对位置：
	// 会话隔离之后、终态身份收口之前）。
	if err := s.applyStagedCodexFingerprintHeadersForAccount(ctx, c, account, req.Header); err != nil {
		return nil, err
	}
	if req.Header.Get("content-type") == "" {
		req.Header.Set("content-type", "application/json")
	}

	// 账号级请求头覆写（仅 openai api_key 账号启用时生效；OAuth 路径 no-op）
	credentialAccount.ApplyHeaderOverrides(req.Context(), req.Header)
	if err := s.alignOpenAIUpstreamSessionIdentityFromBody(c, account, req.Header, body); err != nil {
		return nil, err
	}
	alignOpenAICodexThreadHeaders(req.Header)
	applyOpenCodeSessionHeader(c, account, targetURL, req.Header, body)
	// x-codex-beta-features：按真实 Codex 的会话级行为补注（在账号级覆写之后，
	// 保证不被覆盖丢失）。
	applyOpenAICodexBetaFeatures(ctx, c, account, req.Header)
	if codexStreamExclusionsApplyTo(credentialAccount) {
		ensureOpenAICodexStreamExclusions(req.Header)
	}
	identity := s.applyOpenAIOutboundIdentity(ctx, account, req.Header, true)
	ApplyAccountOutboundHeaders(ctx, account, req.Header)
	clearOpenAICodexLegacySessionAliases(req.Header, account)
	installationOwner, ownerErr := s.resolveCodexFingerprintAccount(ctx, credentialAccount)
	if ownerErr != nil {
		return nil, ownerErr
	}
	finalizeCodexInstallationHeader(c, req.Header, installationOwner, req.URL.String())
	stripOpenAILegacyResponsesBeta(req.Header)
	applyOpenAICodexGuardianHeader(c, account, req.Header, gjson.GetBytes(body, "model").String())
	SetOpsRoutingDiagnostics(c, &OpsRoutingDiagnostics{OutboundIdentitySource: identity.Source})
	setOpenAICodexRoutingHintFromBody(req.Header, account, body)
	logOpenAIRoutingDiagnosticsFromBody(ctx, account, "http_passthrough", req.Header, body, "not_applicable")

	return req, nil
}

func stripOpenAILegacyResponsesBeta(headers http.Header) {
	if headers == nil {
		return
	}

	preserved := make([]string, 0)
	for key, values := range headers {
		if !strings.EqualFold(strings.TrimSpace(key), "OpenAI-Beta") {
			continue
		}
		delete(headers, key)
		for _, value := range values {
			parts := strings.Split(value, ",")
			kept := parts[:0]
			for _, part := range parts {
				part = strings.TrimSpace(part)
				if part == "" || strings.EqualFold(part, "responses=experimental") || strings.HasPrefix(strings.ToLower(part), "responses_websockets=") {
					continue
				}
				kept = append(kept, part)
			}
			if len(kept) > 0 {
				preserved = append(preserved, strings.Join(kept, ", "))
			}
		}
	}
	for _, value := range preserved {
		headers.Add("OpenAI-Beta", value)
	}
}

func shouldFailoverOpenAIPassthroughResponse(account *Account, statusCode int, responseBody []byte) bool {
	if hit, _, _ := detectOpenAICyberPolicy(responseBody); hit {
		return false
	}
	if isClaudeSafeguardForAccount(account, statusCode, responseBody) {
		return false
	}
	if isOpenAIContextWindowError("", responseBody) {
		return false
	}
	if isOpenAIHTTPUpstreamAccessStateError(statusCode, "", responseBody) {
		return true
	}
	if isOpenAIRequestBodyTooLargeError(statusCode, "", responseBody) {
		return true
	}
	if isOpenAIProxyRetryBufferLimitError(statusCode, "", responseBody) {
		return true
	}
	if account != nil && account.IsPoolMode() && account.IsPoolModeRetryableStatus(statusCode) {
		return true
	}
	if statusCode == http.StatusUnauthorized && usesHTTP401CredentialFence(account) && account.ShouldHandleErrorCode(statusCode) {
		return true
	}
	switch statusCode {
	case http.StatusTooManyRequests, 529:
		return true
	}
	if account == nil || account.Type != AccountTypeAPIKey {
		return false
	}
	switch statusCode {
	case http.StatusInternalServerError,
		http.StatusBadGateway,
		http.StatusServiceUnavailable,
		http.StatusGatewayTimeout,
		520, 521, 522, 523, 524:
		return true
	default:
		return false
	}
}

func writeOpenAIPassthroughErrorHeaders(dst, src http.Header) {
	if dst == nil {
		return
	}
	dst.Set("Content-Type", "application/json; charset=utf-8")
	dst.Set("Cache-Control", "no-store")
	dst.Del("Retry-After")
	if src == nil {
		return
	}
	rawRetryAfter := strings.TrimSpace(src.Get("Retry-After"))
	if validOpenAIPassthroughRetryAfter(rawRetryAfter, time.Now()) {
		dst.Set("Retry-After", rawRetryAfter)
	}
}

func validOpenAIPassthroughRetryAfter(raw string, now time.Time) bool {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return false
	}
	delaySeconds := true
	for i := 0; i < len(raw); i++ {
		if raw[i] < '0' || raw[i] > '9' {
			delaySeconds = false
			break
		}
	}
	if delaySeconds {
		seconds, err := strconv.ParseUint(raw, 10, 64)
		return err == nil && seconds > 0
	}
	parsed, err := http.ParseTime(raw)
	return err == nil && parsed.After(now)
}

func writeSanitizedOpenAIPassthroughError(c *gin.Context, upstreamStatus int, upstreamHeaders http.Header) {
	downstreamStatus := upstreamStatus
	message := "Upstream request failed"
	switch upstreamStatus {
	case http.StatusUnauthorized:
		downstreamStatus = http.StatusBadGateway
		message = "Upstream authentication failed"
	case http.StatusForbidden:
		downstreamStatus = http.StatusBadGateway
		message = "Upstream access denied"
	default:
		if upstreamStatus >= http.StatusInternalServerError {
			message = "Upstream service temporarily unavailable"
		}
	}
	writeOpenAIPassthroughErrorEnvelope(c, downstreamStatus, upstreamHeaders, message)
}

// writeOpenAIPassthroughErrorEnvelope 以本地 JSON 信封 + 净化后的头策略写出
// 错误响应；message 由调用方决定（净化通用文案或脱敏后的上游消息）。
func writeOpenAIPassthroughErrorEnvelope(c *gin.Context, downstreamStatus int, upstreamHeaders http.Header, message string) {
	if c == nil {
		return
	}
	errorType := "upstream_error"
	publicCode := ""
	if definition, ok := codexPublicErrorByKey(getOpenAIErrorMessageSource(c).key); ok {
		// Direct service callers (and the output middleware) see the same
		// public type/code/message. Custom text is applied by the middleware.
		errorType = definition.ErrorType
		publicCode = definition.PublicCode
		message = definition.DefaultMessage
	}
	errorObject := gin.H{
		"type":    errorType,
		"message": message,
	}
	if publicCode != "" {
		errorObject["code"] = publicCode
	}
	body, _ := json.Marshal(gin.H{"error": errorObject})
	if writeOpenAICompactSSEBridge(c, downstreamStatus, body) {
		return
	}
	writeOpenAIPassthroughErrorHeaders(c.Writer.Header(), upstreamHeaders)
	c.Data(downstreamStatus, "application/json; charset=utf-8", body)
}

func (s *OpenAIGatewayService) handleFailoverErrorResponsePassthrough(
	ctx context.Context,
	resp *http.Response,
	c *gin.Context,
	account *Account,
	requestBody []byte,
	responseBody []byte,
) error {
	body := s.redactAgentIdentitySensitiveBody(ctx, account, responseBody)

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
	if connectivityErr := s.handleOpenAIUpstreamConnectivityHTTPError(
		c, account, resp, body, upstreamMsg, upstreamDetail, true,
	); connectivityErr != nil {
		return connectivityErr
	}
	reqModel, _, _ := extractOpenAIRequestMetaFromBody(requestBody)
	canonicalModel := canonicalOpenAIAccountSchedulingModel(account, reqModel)
	shouldDisable := s.handleOpenAIAccountUpstreamError(ctx, account, resp.StatusCode, resp.Header, body, canonicalModel)
	appendOpsUpstreamError(c, OpsUpstreamErrorEvent{
		ProxyID:              opsUpstreamProxyID(account),
		ProxyName:            opsUpstreamProxyName(account),
		Platform:             account.Platform,
		AccountID:            account.ID,
		AccountName:          account.Name,
		UpstreamStatusCode:   resp.StatusCode,
		UpstreamRequestID:    resp.Header.Get("x-request-id"),
		Passthrough:          true,
		Kind:                 "failover",
		Message:              upstreamMsg,
		Detail:               upstreamDetail,
		UpstreamResponseBody: upstreamDetail,
	})
	return s.newOpenAIAccountFailoverError(
		account,
		resp.StatusCode,
		resp.Header,
		body,
		upstreamMsg,
		shouldDisable,
		!shouldDisable && account.IsPoolMode() && account.IsPoolModeRetryableStatus(resp.StatusCode),
	)
}

func (s *OpenAIGatewayService) handleErrorResponsePassthrough(
	ctx context.Context,
	resp *http.Response,
	c *gin.Context,
	account *Account,
	requestBody []byte,
	responseBody []byte,
) error {
	body := s.redactAgentIdentitySensitiveBody(ctx, account, responseBody)

	// cyber_policy 仍按原始 body 打内部标记，供 handler 事后写风控/邮件；面向客户端的
	// 错误体在下方统一重建。cyber 是上游网络安全策略拦截，不冷却账号，
	// 故下方跳过 handleOpenAIAccountUpstreamError（避免自定义 temp-unschedulable 规则误冷却）。
	reqModel, _, _ := extractOpenAIRequestMetaFromBody(requestBody)
	cyberHit, cyberCode, cyberMsg := detectOpenAICyberPolicy(body)
	safeguardHit := false
	openAISafetyHit := false
	if cyberHit {
		MarkOpsCyberPolicy(c, CyberPolicyMark{
			Code:           cyberCode,
			Message:        cyberMsg,
			Body:           truncateString(string(body), 4096),
			UpstreamStatus: resp.StatusCode,
		})
	} else {
		safeguardHit = MarkClaudeSafeguardErrorForAccount(c, account, resp.StatusCode, body, nil, reqModel)
		if !safeguardHit {
			openAISafetyHit = MarkOpenAIUpstreamSafetyEvent(c, resp.StatusCode, body, resp.Header.Get("x-request-id"))
		}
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
	// Provider connectivity diagnostics are recorded for every account type.
	// OAuth passthrough intentionally keeps the client-visible HTTP error instead
	// of switching accounts, while API-key 5xx paths are classified earlier as
	// failover and return the typed error from handleFailoverErrorResponsePassthrough.
	connectivityErr := s.handleOpenAIUpstreamConnectivityHTTPError(c, account, resp, body, upstreamMsg, upstreamDetail, true)
	MarkResponseCommitted(c)
	// 错误体虽不会原样透传，运行态账号状态仍需更新，避免粘性路由继续复用
	// 刚被限流的账号。cyber / safeguard / 内容安全拒绝例外：不冷却账号。
	if !cyberHit && !safeguardHit && !openAISafetyHit {
		canonicalModel := canonicalOpenAIAccountSchedulingModel(account, reqModel)
		_ = s.handleOpenAIAccountUpstreamError(ctx, account, resp.StatusCode, resp.Header, body, canonicalModel)
	}
	if connectivityErr == nil {
		appendOpsUpstreamError(c, OpsUpstreamErrorEvent{
			ProxyID:              opsUpstreamProxyID(account),
			ProxyName:            opsUpstreamProxyName(account),
			Platform:             account.Platform,
			AccountID:            account.ID,
			AccountName:          account.Name,
			UpstreamStatusCode:   resp.StatusCode,
			UpstreamRequestID:    resp.Header.Get("x-request-id"),
			Passthrough:          true,
			Kind:                 "http_error",
			Message:              upstreamMsg,
			Detail:               upstreamDetail,
			UpstreamResponseBody: upstreamDetail,
		})
	}
	// context-window 超限是确定性请求失败（shouldFailoverOpenAIPassthroughResponse
	// 已保证不切号），其文案对客户端可操作（如触发自动压缩）；在净化信封内保留
	// 脱敏后的上游消息，而不是抹成通用文案。
	publicStatus := resp.StatusCode
	if key, classified, ok := classifyOpenAIFinalFailure(account, resp.StatusCode, upstreamMsg, body); ok {
		publicStatus = classified
		SetCodexPublicErrorFinal(c, key, classified)
	} else {
		SetOpenAIErrorMessageSource(c, resp.StatusCode, body)
	}
	if resp.StatusCode == http.StatusBadRequest &&
		(isOpenAIInvalidEncryptedContentError(resp.StatusCode, upstreamMsg, body) || (isOpenAIContextWindowError(upstreamMsg, body) && upstreamMsg != "")) {
		MarkOpsRequestScopedError(c, openAIUpstreamClientErrorFallbackType)
	}
	if status, _, errMsg, matched := applyErrorPassthroughRule(
		c,
		account.Platform,
		resp.StatusCode,
		body,
		resp.StatusCode,
		"upstream_error",
		"Upstream request failed",
	); matched {
		errMsg = sanitizeOpenAIPassthroughClientErrorText(account, errMsg)
		if errMsg == "" {
			errMsg = "Upstream request failed"
		}
		writeOpenAIPassthroughErrorEnvelope(c, status, resp.Header, errMsg)
		return fmt.Errorf("upstream error: %d (passthrough rule matched)", resp.StatusCode)
	}
	clientMsg := sanitizeOpenAIPassthroughClientErrorText(account, upstreamMsg)
	if isOpenAIModelNotFoundError(resp.StatusCode, body) || openAIInputTerminalCode(resp.StatusCode, body) != "" ||
		isOpenAIInvalidEncryptedContentError(resp.StatusCode, upstreamMsg, body) ||
		isOpenAIAccountBoundHistoryError(resp.StatusCode, body) {
		if isOpenAIAccountBoundHistoryError(resp.StatusCode, body) && resp.StatusCode == http.StatusBadRequest {
			MarkOpsRequestScopedError(c, openAIUpstreamClientErrorFallbackType)
		}
		writeOpenAIUpstreamClientError(c, publicStatus, body, clientMsg)
	} else if isOpenAIContextWindowError(upstreamMsg, body) && upstreamMsg != "" {
		writeOpenAIPassthroughErrorEnvelope(c, publicStatus, resp.Header, clientMsg)
	} else {
		writeSanitizedOpenAIPassthroughError(c, publicStatus, resp.Header)
	}

	terminalErr := fmt.Errorf("upstream error: %d (client response sanitized)", resp.StatusCode)
	if isOpenAIModelNotFoundError(resp.StatusCode, body) || openAIInputTerminalCode(resp.StatusCode, body) != "" {
		return &openAIRequestTerminalError{cause: terminalErr}
	}
	return terminalErr
}

func isOpenAIPassthroughAllowedRequestHeader(lowerKey string, allowTimeoutHeaders bool) bool {
	if lowerKey == "" {
		return false
	}
	if isOpenAIPassthroughTimeoutHeader(lowerKey) {
		return allowTimeoutHeaders
	}
	return openaiPassthroughAllowedHeaders[lowerKey]
}

func isOpenAIPassthroughTimeoutHeader(lowerKey string) bool {
	switch lowerKey {
	case "x-stainless-timeout", "x-stainless-read-timeout", "x-stainless-connect-timeout", "x-request-timeout", "request-timeout", "grpc-timeout":
		return true
	default:
		return false
	}
}

func (s *OpenAIGatewayService) isOpenAIPassthroughTimeoutHeadersAllowed() bool {
	return s != nil && s.cfg != nil && s.cfg.Gateway.OpenAIPassthroughAllowTimeoutHeaders
}

func collectOpenAIPassthroughTimeoutHeaders(h http.Header) []string {
	if h == nil {
		return nil
	}
	var matched []string
	for key, values := range h {
		lowerKey := strings.ToLower(strings.TrimSpace(key))
		if isOpenAIPassthroughTimeoutHeader(lowerKey) {
			entry := lowerKey
			if len(values) > 0 {
				entry = fmt.Sprintf("%s=%s", lowerKey, strings.Join(values, "|"))
			}
			matched = append(matched, entry)
		}
	}
	sort.Strings(matched)
	return matched
}

type openaiStreamingResultPassthrough struct {
	usage            *OpenAIUsage
	firstTokenMs     *int
	lastTokenMs      *int
	firstOutputMs    *int
	firstOutputKind  string
	responseID       string
	imageCount       int
	imageOutputSizes []string
	clientDisconnect bool
}

type openaiNonStreamingResultPassthrough struct {
	*OpenAIUsage
	usage            *OpenAIUsage
	responseID       string
	imageCount       int
	imageOutputSizes []string
}

const openAIStreamKeepaliveBytesKey = "openai_stream_keepalive_bytes"

// RecordOpenAIStreamKeepaliveBytes records SSE keepalive/heartbeat bytes written
// to c before semantic model output (including handler queue-wait pings), so
// OpenAICompactKeepaliveAdjustedWrittenSize excludes them when deciding whether
// pre-output failover and fallback error delivery are still safe.
func RecordOpenAIStreamKeepaliveBytes(c *gin.Context, written int) {
	if c == nil || written <= 0 {
		return
	}
	current := 0
	if value, ok := c.Get(openAIStreamKeepaliveBytesKey); ok {
		current, _ = value.(int)
	}
	c.Set(openAIStreamKeepaliveBytesKey, current+written)
}

func recordOpenAIStreamKeepaliveBytes(c *gin.Context, written int) {
	RecordOpenAIStreamKeepaliveBytes(c, written)
}

func openAIStreamClientOutputStarted(c *gin.Context, localStarted bool) bool {
	if localStarted {
		return true
	}
	if c == nil || c.Writer == nil {
		return false
	}
	// compact keepalive comments commit the HTTP response as 200, but they are
	// not semantic model output and therefore must not block a safe retry.
	// Without a compact keepalive this is equivalent to checking Writer.Size().
	return OpenAICompactKeepaliveAdjustedWrittenSize(c) >= 0
}

func openAIStreamEventIsPreamble(eventType string) bool {
	switch strings.TrimSpace(eventType) {
	// Queuing and moderation metadata do not commit model output or disarm the
	// first-output timeout; a following overload must remain safe to retry.
	case "response.created", "response.queued", "response.in_progress", "response.metadata",
		"codex.rate_limits", "codex.response.metadata", "keepalive":
		return true
	default:
		return false
	}
}

func openAIStreamAddedEventStartsClientOutput(payload []byte, eventType string) bool {
	if len(payload) == 0 || !gjson.ValidBytes(payload) {
		return true
	}

	switch strings.TrimSpace(eventType) {
	case "response.output_item.added":
		item := gjson.GetBytes(payload, "item")
		if !item.Exists() || !item.IsObject() {
			return true
		}
		switch strings.TrimSpace(item.Get("type").String()) {
		case "reasoning":
			if item.Get("encrypted_content").String() != "" {
				return true
			}
			summary := item.Get("summary")
			if !summary.IsArray() {
				return false
			}
			for _, part := range summary.Array() {
				if strings.TrimSpace(part.Get("type").String()) != "summary_text" || part.Get("text").String() != "" {
					return true
				}
			}
			return false
		case "message":
			content := item.Get("content")
			if !content.IsArray() {
				return false
			}
			for _, part := range content.Array() {
				switch strings.TrimSpace(part.Get("type").String()) {
				case "output_text":
					if part.Get("text").String() != "" {
						return true
					}
				case "refusal":
					if part.Get("refusal").String() != "" {
						return true
					}
				default:
					return true
				}
			}
			return false
		case "function_call":
			return item.Get("arguments").String() != ""
		case "custom_tool_call":
			return item.Get("input").String() != ""
		case "compaction":
			return item.Get("encrypted_content").String() != ""
		default:
			return true
		}
	case "response.content_part.added", "response.content_part.done":
		part := gjson.GetBytes(payload, "part")
		if !part.Exists() || !part.IsObject() {
			return true
		}
		switch strings.TrimSpace(part.Get("type").String()) {
		case "output_text":
			return part.Get("text").String() != ""
		case "refusal":
			return part.Get("refusal").String() != ""
		default:
			return true
		}
	case "response.reasoning_summary_part.added", "response.reasoning_summary_part.done":
		part := gjson.GetBytes(payload, "part")
		if !part.Exists() || !part.IsObject() || strings.TrimSpace(part.Get("type").String()) != "summary_text" {
			return true
		}
		return part.Get("text").String() != ""
	default:
		return true
	}
}

func openAIStreamDataStartsClientOutput(data, eventType string) bool {
	trimmed := strings.TrimSpace(data)
	if trimmed == "" {
		return false
	}
	field := ""
	switch strings.TrimSpace(eventType) {
	case "response.failed":
		return false
	case "error":
		// 上游降载/瞬时故障会先推 {"type":"error"} 帧、再以 response.failed 收尾。
		// 可重试类错误帧不能算客户端输出：一旦把它当首输出 flush，
		// clientOutputStarted 即被固化，随后的 failed 事件永远进不了 pre-output
		// failover 分支，只能把致命错误原样转发给客户端。不可重试类
		// （content_policy / invalid_request 等）维持原样转发，保留上游错误细节。
		payload := []byte(trimmed)
		return !openAIStreamFailedEventShouldFailover(payload, extractOpenAISSEErrorMessage(payload))
	case "response.output_item.added", "response.content_part.added", "response.reasoning_summary_part.added",
		"response.content_part.done", "response.reasoning_summary_part.done":
		return openAIStreamAddedEventStartsClientOutput([]byte(trimmed), eventType)
	case "response.output_text.delta", "response.reasoning_summary_text.delta", "response.reasoning_text.delta",
		"response.function_call_arguments.delta", "response.custom_tool_call_input.delta", "response.refusal.delta":
		field = "delta"
	case "response.output_text.done", "response.reasoning_summary_text.done", "response.reasoning_text.done":
		field = "text"
	case "response.refusal.done":
		field = "refusal"
	}
	if field != "" && gjson.Valid(trimmed) {
		value := gjson.Get(trimmed, field)
		return value.Type != gjson.String || value.String() != ""
	}
	return !openAIStreamEventIsPreamble(eventType)
}

func openAIStreamItemHasVisibleOutput(item gjson.Result) bool {
	if item.Get("arguments").String() != "" || item.Get("input").String() != "" || item.Get("result").String() != "" {
		return true
	}
	for _, path := range []string{"content", "summary"} {
		for _, part := range item.Get(path).Array() {
			if part.Get("text").String() != "" || part.Get("transcript").String() != "" {
				return true
			}
		}
	}
	return false
}

// Structural progress can commit an attempt and disarm first-output failover,
// but TTFT should start only when the stream carries content a client can use.
func openAIStreamDataStartsVisibleOutput(data, eventType string) bool {
	trimmed := strings.TrimSpace(data)
	if trimmed == "" || trimmed == "[DONE]" || !gjson.Valid(trimmed) {
		return false
	}
	eventType = strings.TrimSpace(eventType)
	if eventType == "" {
		eventType = strings.TrimSpace(gjson.Get(trimmed, "type").String())
	}
	if strings.HasSuffix(eventType, ".delta") {
		delta := gjson.Get(trimmed, "delta")
		return delta.Exists() && delta.String() != ""
	}
	switch eventType {
	case "response.output_text.done",
		"response.reasoning_summary_text.done",
		"response.reasoning_text.done",
		"response.audio_transcript.done":
		return gjson.Get(trimmed, "text").String() != ""
	case "response.function_call_arguments.done":
		return gjson.Get(trimmed, "arguments").String() != ""
	case "response.custom_tool_call_input.done":
		return gjson.Get(trimmed, "input").String() != ""
	case "response.image_generation_call.partial_image":
		return gjson.Get(trimmed, "partial_image_b64").String() != ""
	case "response.content_part.added", "response.content_part.done",
		"response.reasoning_summary_part.added", "response.reasoning_summary_part.done":
		part := gjson.Get(trimmed, "part")
		return part.Get("text").String() != "" || part.Get("transcript").String() != ""
	case "response.output_item.added", "response.output_item.done":
		return openAIStreamItemHasVisibleOutput(gjson.Get(trimmed, "item"))
	case "response.completed", "response.done":
		for _, item := range gjson.Get(trimmed, "response.output").Array() {
			if openAIStreamItemHasVisibleOutput(item) {
				return true
			}
		}
	}
	return false
}

// openAIStreamFailedEventErrorCode 提取流内 failed 事件的错误码（小写），
// 兼容 response.failed 的嵌套形态与裸 error 形态。
func openAIStreamFailedEventErrorCode(payload []byte) string {
	code := strings.ToLower(strings.TrimSpace(gjson.GetBytes(payload, "response.error.code").String()))
	if code == "" {
		code = strings.ToLower(strings.TrimSpace(gjson.GetBytes(payload, "error.code").String()))
	}
	return code
}

// isOpenAIUpstreamCapacityShedEvent 判断流内 failed 事件是否为上游容量降载信号。
// 上游在容量紧张时会把请求丢进降载路径：HTTP 200 之后立刻推 event: error
// （code=server_is_overloaded / slow_down）并以 response.failed 收尾。
func isOpenAIUpstreamCapacityShedEvent(payload []byte) bool {
	if openAIInputTerminalCode(0, payload) != "" {
		return false
	}
	if IsOpenAIPolicyCapacityUnavailable(payload) {
		return true
	}
	switch openAIStreamFailedEventErrorCode(payload) {
	case "server_is_overloaded", "slow_down":
		return true
	}
	for _, path := range []string{"response.error.message", "error.message", "message"} {
		if isOpenAICapacityShedMessage(gjson.GetBytes(payload, path).String()) {
			return true
		}
	}
	return false
}

// IsOpenAIPolicyCapacityUnavailable follows the official Codex error code
// exactly. A policy-like type or message is not evidence of this capacity class.
func IsOpenAIPolicyCapacityUnavailable(payload []byte) bool {
	errorObject := gjson.GetBytes(payload, "response.error")
	if !errorObject.IsObject() {
		errorObject = gjson.GetBytes(payload, "error")
	}
	return errorObject.Get("code").String() == "policy_capacity_unavailable"
}

func logOpenAICapacityFailoverSuppressed(
	ctx context.Context,
	account *Account,
	path string,
	upstreamRequestID string,
	eventType string,
) {
	fields := []zap.Field{
		zap.String("path", path),
		zap.String("event_type", strings.TrimSpace(eventType)),
		zap.String("upstream_request_id", strings.TrimSpace(upstreamRequestID)),
	}
	if account != nil {
		fields = append(fields,
			zap.Int64("account_id", account.ID),
			zap.String("platform", account.Platform),
		)
	}
	logger.FromContext(ctx).Warn("gateway.failover_suppressed_after_semantic_output", fields...)
}

// openAICapacityShedRetryableClientCode 是把上游容量降载错误转发给客户端时改写
// 使用的错误码。Codex CLI 按闭集对错误码分类：server_is_overloaded / slow_down
// 被判为致命错误（客户端提示 "Selected model is at capacity. Please try a
// different model." 并直接终止会话），而 server_error 等致命集之外的错误码会进入
// 客户端内置的退避重试。
const openAICapacityShedRetryableClientCode = "server_error"

// openAICapacityShedRetryDelayFieldNames 是容量降载事件转发给客户端前需要剥离的
// 重试延时字段。OpenAI 上游在容量降载事件中常附带 error.headers.retry-after /
// retry-after-ms（例如 326s），客户端（如 Codex CLI）一旦解析到这些字段就会用上游
// 给出的数分钟等待覆盖客户端内置的毫秒级指数退避，导致客户端长时间挂起在
// Reconnecting 状态。rate_limit_exceeded 不经过本函数，其配额重置时间不受影响。
var openAICapacityShedRetryDelayFieldNames = []string{
	"retry_after",
	"retry_after_ms",
	"resets_at",
	"resets_in_seconds",
}

func isOpenAICapacityShedRetryAfterHeaderKey(key string) bool {
	switch strings.ToLower(strings.TrimSpace(key)) {
	case "retry-after", "retry-after-ms", "retry_after", "retry_after_ms":
		return true
	default:
		return false
	}
}

// sanitizeOpenAICapacityShedErrorCodeForClient 把即将写给下游客户端的
// error / response.failed 事件中的容量降载错误码改写为客户端可重试的错误码，
// 并剥离上游附带的 retry-after 重试延时字段。
// 走到转发这一步说明网关侧 failover 已不可用（流中途）或已用尽；保留原始降载码
// 只会让客户端就地终止会话，而保留数分钟级的 retry-after 则会让客户端跳过内置的
// 毫秒级退避、长时间卡在重连倒计时。错误消息原样保留；监控与账号状态判定都基于改写前
// 的原始 payload，不受影响。rate_limit 等其他错误码一律不动（客户端依赖
// rate_limit_exceeded 原码解析重试延时）。
func sanitizeOpenAICapacityShedErrorCodeForClient(payload []byte) ([]byte, bool) {
	if len(payload) == 0 || !bytes.Contains(payload, []byte(`"error"`)) || !gjson.ValidBytes(payload) || !isOpenAIUpstreamCapacityShedEvent(payload) {
		return payload, false
	}
	updated := payload
	changed := false
	for _, path := range []string{"response.error.code", "error.code"} {
		parent := strings.TrimSuffix(path, ".code")
		if !gjson.GetBytes(updated, parent).Exists() {
			continue
		}
		code := strings.ToLower(strings.TrimSpace(gjson.GetBytes(updated, path).String()))
		if code != "" && code != "server_is_overloaded" && code != "slow_down" && code != openAICapacityShedRetryableClientCode {
			continue
		}
		if code != openAICapacityShedRetryableClientCode {
			next, err := sjson.SetBytes(updated, path, openAICapacityShedRetryableClientCode)
			if err != nil {
				return payload, false
			}
			updated = next
			changed = true
		}
		headersPath := parent + ".headers"
		if headersResult := gjson.GetBytes(updated, headersPath); headersResult.IsObject() {
			var removeKeys []string
			remainingKeys := 0
			headersResult.ForEach(func(k, _ gjson.Result) bool {
				key := k.String()
				if isOpenAICapacityShedRetryAfterHeaderKey(key) {
					removeKeys = append(removeKeys, key)
				} else {
					remainingKeys++
				}
				return true
			})
			if len(removeKeys) > 0 {
				if remainingKeys == 0 {
					next, err := sjson.DeleteBytes(updated, headersPath)
					if err != nil {
						return payload, false
					}
					updated = next
				} else {
					for _, key := range removeKeys {
						next, err := sjson.DeleteBytes(updated, headersPath+"."+key)
						if err != nil {
							return payload, false
						}
						updated = next
					}
				}
				changed = true
			}
		}
		for _, field := range openAICapacityShedRetryDelayFieldNames {
			fieldPath := parent + "." + field
			if !gjson.GetBytes(updated, fieldPath).Exists() {
				continue
			}
			next, err := sjson.DeleteBytes(updated, fieldPath)
			if err != nil {
				return payload, false
			}
			updated = next
			changed = true
		}
	}
	return updated, changed
}

func openAIStreamFailedEventSemanticStatus(payload []byte, message string) int {
	if openAIInputTerminalCode(0, payload) != "" {
		return http.StatusBadRequest
	}
	if status, ok := openAIModelNotFoundEventStatus(payload); ok {
		return status
	}
	if IsOpenAIPolicyCapacityUnavailable(payload) {
		return http.StatusServiceUnavailable
	}
	if isOpenAIContextWindowError(message, payload) {
		return http.StatusBadRequest
	}

	code := openAIStreamFailedEventErrorCode(payload)
	errType := strings.ToLower(strings.TrimSpace(gjson.GetBytes(payload, "response.error.type").String()))
	if errType == "" {
		errType = strings.ToLower(strings.TrimSpace(gjson.GetBytes(payload, "error.type").String()))
	}
	combined := strings.TrimSpace(errType + " " + code + " " + strings.ToLower(strings.TrimSpace(message)))
	if status := openAIErrorEventStatus(payload); status == http.StatusUnauthorized ||
		status == http.StatusForbidden || status == http.StatusTooManyRequests || status == 529 {
		return status
	}
	if openAIStreamCredentialAuthFailure(payload) {
		return http.StatusUnauthorized
	}
	switch {
	case code == "usage_limit_reached", errType == "usage_limit_reached", strings.Contains(combined, "rate_limit"):
		return http.StatusTooManyRequests
	case strings.Contains(errType, "invalid_request"):
		return http.StatusBadRequest
	case strings.Contains(combined, "authentication") || strings.Contains(combined, "unauthorized") || strings.Contains(combined, "invalid_api_key"):
		return http.StatusUnauthorized
	case strings.Contains(combined, "permission") || strings.Contains(combined, "forbidden") || strings.Contains(combined, "access denied"):
		return http.StatusForbidden
	case isOpenAIUpstreamAccessStateError(message, payload):
		return http.StatusForbidden
	case isOpenAIUpstreamCapacityShedEvent(payload):
		return http.StatusServiceUnavailable
	default:
		return http.StatusBadGateway
	}
}

func openAIStreamFailureStatus(payload []byte, message string) int {
	if openAIInputTerminalCode(0, payload) != "" {
		return http.StatusBadRequest
	}
	if len(bytes.TrimSpace(payload)) == 0 || !gjson.ValidBytes(payload) {
		return http.StatusBadGateway
	}
	if status, ok := openAIModelNotFoundEventStatus(payload); ok {
		return status
	}
	semanticStatus := openAIStreamFailedEventSemanticStatus(payload, message)
	switch semanticStatus {
	case http.StatusUnauthorized, http.StatusForbidden, http.StatusTooManyRequests, 529:
		return semanticStatus
	case http.StatusServiceUnavailable:
		if isOpenAIUpstreamCapacityShedEvent(payload) {
			return semanticStatus
		}
	}
	return http.StatusBadGateway
}

// openAIStreamCredentialAuthFailure distinguishes credential failures from
// request/content permission denials carried inside an HTTP 200 stream. Do not
// infer credential health from free-form 403 messages: providers also use
// permission_error/forbidden/access denied for request-scoped policy failures.
func openAIStreamCredentialAuthFailure(payload []byte) bool {
	if len(bytes.TrimSpace(payload)) == 0 || !gjson.ValidBytes(payload) {
		return false
	}
	for _, path := range []string{"response.error.status_code", "error.status_code", "status_code"} {
		if int(gjson.GetBytes(payload, path).Int()) == http.StatusUnauthorized {
			return true
		}
	}
	for _, path := range []string{"response.error.type", "error.type", "type"} {
		errType := strings.ToLower(strings.TrimSpace(gjson.GetBytes(payload, path).String()))
		if errType == "authentication_error" || errType == "authentication_failed" || errType == "unauthorized_error" {
			return true
		}
	}
	for _, path := range []string{"response.error.code", "error.code", "code"} {
		switch strings.ToLower(strings.TrimSpace(gjson.GetBytes(payload, path).String())) {
		case "invalid_api_key", "api_key_disabled", "unauthorized", "authentication_error",
			"invalid_token", "access_token_invalid", "token_revoked", "token_invalidated",
			"invalid_credentials", "credential_invalid":
			return true
		}
	}
	return false
}

func openAIStream403AccountFailure(payload []byte, message string) bool {
	return isOpenAIUpstreamAccessStateError(message, payload) || openAIStreamCredentialAuthFailure(payload)
}

// openAICapacityShedRuleBody excludes response output and metadata from custom
// cooldown keyword matching and from the persisted rule reason.
func openAICapacityShedRuleBody(payload []byte) []byte {
	if !gjson.ValidBytes(payload) {
		return payload
	}
	errorFields := gjson.GetBytes(payload, "response.error")
	if !errorFields.IsObject() {
		errorFields = gjson.GetBytes(payload, "error")
	}
	var errorValue any
	if errorFields.IsObject() {
		errorValue = json.RawMessage(errorFields.Raw)
	} else {
		// Some compatible providers send flat errors instead of an error object.
		flat := make(map[string]json.RawMessage)
		for _, key := range []string{"code", "type", "message", "param", "headers"} {
			if value := gjson.GetBytes(payload, key); value.Exists() {
				flat[key] = json.RawMessage(value.Raw)
			}
		}
		errorValue = flat
	}
	body, err := marshalOpenAIUpstreamJSON(gin.H{"error": errorValue})
	if err != nil {
		return nil
	}
	return body
}

func openAIStreamFailedEventPassthroughBody(payload []byte, failedMessage string) []byte {
	if len(payload) == 0 || !gjson.ValidBytes(payload) {
		return payload
	}
	if gjson.GetBytes(payload, "error").Exists() {
		return payload
	}
	responseError := gjson.GetBytes(payload, "response.error")
	if !responseError.Exists() {
		if strings.TrimSpace(failedMessage) == "" {
			return payload
		}
		body, err := marshalOpenAIUpstreamJSON(gin.H{
			"error": gin.H{
				"message": failedMessage,
			},
		})
		if err != nil {
			return payload
		}
		return body
	}

	errorPayload := gin.H{}
	if errType := strings.TrimSpace(gjson.Get(responseError.Raw, "type").String()); errType != "" {
		errorPayload["type"] = errType
	}
	if code := strings.TrimSpace(gjson.Get(responseError.Raw, "code").String()); code != "" {
		errorPayload["code"] = code
	}
	if IsOpenAIPolicyCapacityUnavailable(payload) {
		retryHeaders := openAIPolicyCapacityRetryHeaders(nil, payload)
		retryAdvice := make(map[string]string)
		for _, name := range []string{"Retry-After", "Retry-After-Ms"} {
			if value := retryHeaders.Get(name); value != "" {
				retryAdvice[name] = value
			}
		}
		if len(retryAdvice) > 0 {
			errorPayload["headers"] = retryAdvice
		}
	}
	if param := strings.TrimSpace(gjson.Get(responseError.Raw, "param").String()); param != "" {
		errorPayload["param"] = param
	}
	message := strings.TrimSpace(gjson.Get(responseError.Raw, "message").String())
	if message == "" {
		message = strings.TrimSpace(failedMessage)
	}
	if message != "" {
		errorPayload["message"] = message
	}
	if len(errorPayload) == 0 {
		return payload
	}
	body, err := marshalOpenAIUpstreamJSON(gin.H{"error": errorPayload})
	if err != nil {
		return payload
	}
	return body
}

// applyOpenAIStreamFailedErrorPassthroughRule 对 response.failed 事件应用错误透传规则：
// 归一化 body 供关键词匹配/消息提取，并推断语义状态码使按错误码配置的规则可以命中。
// platform 必须传 account.Platform——本服务同时承载 openai 与 grok 平台账号，规则按平台匹配。
func applyOpenAIStreamFailedErrorPassthroughRule(
	c *gin.Context,
	platform string,
	payload []byte,
	failedMessage string,
) (status int, errType string, errMsg string, matched bool) {
	ruleBody := openAIStreamFailedEventPassthroughBody(payload, failedMessage)
	upstreamStatus := openAIStreamFailedEventSemanticStatus(payload, failedMessage)
	return applyErrorPassthroughRule(
		c,
		platform,
		upstreamStatus,
		ruleBody,
		http.StatusBadGateway,
		"upstream_error",
		"Upstream request failed",
	)
}

// openAIStreamFailedErrorPassthroughMessage 返回命中规则想要写给客户端的自定义文案。
// 流内失败到达时若已向客户端输出过内容，HTTP 状态码与 SSE framing 都已提交，无法再
// 回写 JSON 错误响应；此时只能替换终止帧里的文案，事件类型、错误码与 sequence_number
// 必须保留（严格客户端依赖它们）。显式配置 passthrough_body=true 表示管理员要求透传
// 上游原文，此时不做替换。这里只做规则匹配，不走 applyErrorPassthroughRuleDetailed，
// 以免为已提交的失败重复打 skip_monitoring 标记（ops 上游错误事件已在判定前记录）。
func openAIStreamFailedErrorPassthroughMessage(
	c *gin.Context,
	platform string,
	payload []byte,
	eventType string,
) (string, bool) {
	eventType = strings.TrimSpace(eventType)
	if eventType != "error" && eventType != "response.failed" {
		return "", false
	}
	if c == nil || len(payload) == 0 || !gjson.ValidBytes(payload) {
		return "", false
	}
	svc := getBoundErrorPassthroughService(c)
	if svc == nil {
		return "", false
	}
	failedMessage := extractOpenAISSEErrorMessage(payload)
	ruleBody := openAIStreamFailedEventPassthroughBody(payload, failedMessage)
	upstreamStatus := openAIStreamFailedEventSemanticStatus(payload, failedMessage)
	rule := svc.MatchRule(platform, upstreamStatus, ruleBody)
	if rule == nil || rule.PassthroughBody || rule.CustomMessage == nil {
		return "", false
	}
	message := strings.TrimSpace(*rule.CustomMessage)
	if message == "" {
		return "", false
	}
	return message, true
}

// openAIStreamFailedErrorMessageObjectParents 是流内 error / response.failed 事件承载
// 客户端可见文案的协议字段：response.failed 用 response.error.message，error 事件用
// error.message。
var openAIStreamFailedErrorMessageObjectParents = []string{"response.error", "error"}

// openAIStreamFailedErrorMessageStringPaths 覆盖 OpenAI 兼容上游/中转的扁平写法：
// error 直接是字符串、{"detail":"..."}，或只写顶层 message。
var openAIStreamFailedErrorMessageStringPaths = []string{"response.error", "error", "detail", "message"}

// rewriteOpenAIStreamFailedErrorMessage 替换事件里的客户端可见文案，事件类型、错误码
// 与其余字段保持原样；所有已知文案字段都会替换（避免同一文案在嵌套与扁平字段中同时
// 出现时留下副本），找不到已知字段时原样返回，避免破坏协议。
func rewriteOpenAIStreamFailedErrorMessage(payload []byte, message string) ([]byte, bool) {
	message = strings.TrimSpace(message)
	if len(payload) == 0 || message == "" || !gjson.ValidBytes(payload) {
		return payload, false
	}
	updated := payload
	changed := false
	for _, parent := range openAIStreamFailedErrorMessageObjectParents {
		result := gjson.GetBytes(updated, parent)
		if !result.Exists() || !result.IsObject() {
			continue
		}
		if strings.TrimSpace(result.Get("message").String()) == message {
			continue
		}
		next, err := sjson.SetBytes(updated, parent+".message", message)
		if err != nil {
			return payload, false
		}
		updated = next
		changed = true
	}
	for _, path := range openAIStreamFailedErrorMessageStringPaths {
		result := gjson.GetBytes(updated, path)
		// 只在字段本来就是字符串时替换，null/对象/数组保持原类型：改写目标只是文案，
		// 不能把客户端依赖的结构字段改成字符串。
		if !result.Exists() || result.Type != gjson.String {
			continue
		}
		if strings.TrimSpace(result.String()) == message {
			continue
		}
		next, err := sjson.SetBytes(updated, path, message)
		if err != nil {
			return payload, false
		}
		updated = next
		changed = true
	}
	return updated, changed
}

// OpenAIStreamFailedFrame is the in-stream failed or error frame behind a
// failover, kept so an exhausted failover can still apply the error
// passthrough rules that would have matched the frame.
type OpenAIStreamFailedFrame struct {
	Platform string
	Payload  []byte
	Message  string
}

// ApplyOpenAIStreamFailedFrameRule applies the error passthrough rules to the
// frame that triggered an exhausted failover, matching it the way
// applyOpenAIStreamFailedErrorPassthroughRule does for an in-band frame.
func ApplyOpenAIStreamFailedFrameRule(c *gin.Context, failoverErr *UpstreamFailoverError) (status int, errType string, errMsg string, matched bool) {
	if failoverErr == nil || failoverErr.StreamFailedFrame == nil {
		return 0, "", "", false
	}
	frame := failoverErr.StreamFailedFrame
	status, errType, errMsg, matched = applyOpenAIStreamFailedErrorPassthroughRule(c, frame.Platform, frame.Payload, frame.Message)
	if !matched {
		return 0, "", "", false
	}
	if errMsg == "" {
		errMsg = frame.Message
	}
	return status, errType, errMsg, true
}

func openAIStreamFailedEventShouldFailover(payload []byte, message string) bool {
	if openAIInputTerminalCode(0, payload) != "" {
		return false
	}
	// This exact capacity code is transient, even though its spelling contains
	// "policy". Route it through the request-scoped stop/error synthesis path.
	if IsOpenAIPolicyCapacityUnavailable(payload) {
		return true
	}
	if _, ok := openAIModelNotFoundEventStatus(payload); ok {
		return false
	}
	if hit, _, _ := detectOpenAICyberPolicy(payload); hit {
		return false
	}
	if isOpenAIContextWindowError(message, payload) {
		return false
	}
	if isOpenAIUpstreamAccessStateError(message, payload) {
		return true
	}
	semanticStatus := openAIStreamFailureStatus(payload, message)
	if semanticStatus == http.StatusForbidden {
		return openAIStream403AccountFailure(payload, message)
	}
	// A response.failed event is transported over HTTP 200. Prefer its semantic
	// rate-limit status over a generic/invalid_request error type so it can enter
	// the same 429 retry policy as a regular upstream HTTP response.
	if semanticStatus == http.StatusTooManyRequests {
		return true
	}
	if isOpenAITransientProcessingError(http.StatusBadRequest, message, payload) {
		return true
	}
	if isOpenAIStreamDeterministicClientError(payload, message) {
		return false
	}
	code := strings.ToLower(strings.TrimSpace(gjson.GetBytes(payload, "response.error.code").String()))
	if code == "" {
		code = strings.ToLower(strings.TrimSpace(gjson.GetBytes(payload, "error.code").String()))
	}
	errType := strings.ToLower(strings.TrimSpace(gjson.GetBytes(payload, "response.error.type").String()))
	if errType == "" {
		errType = strings.ToLower(strings.TrimSpace(gjson.GetBytes(payload, "error.type").String()))
	}
	combined := strings.ToLower(strings.TrimSpace(message + " " + code + " " + errType))
	if combined == "" {
		return true
	}
	nonRetryableMarkers := []string{
		"invalid_request",
		"content_policy",
		"policy",
		"safety",
		"high-risk cyber",
		"not allowed",
		"violat",
	}
	for _, marker := range nonRetryableMarkers {
		if strings.Contains(combined, marker) {
			return false
		}
	}
	return true
}

func openAIStreamErrorEventShouldFailover(payload []byte, message string) bool {
	if openAIInputTerminalCode(0, payload) != "" {
		return false
	}
	if IsOpenAIPolicyCapacityUnavailable(payload) {
		return true
	}
	if _, ok := openAIModelNotFoundEventStatus(payload); ok {
		return false
	}
	if hit, _, _ := detectOpenAICyberPolicy(payload); hit {
		return false
	}
	if isOpenAIContextWindowError(message, payload) {
		return false
	}
	if isOpenAIUpstreamAccessStateError(message, payload) {
		return true
	}
	switch openAIStreamFailedEventSemanticStatus(payload, message) {
	case http.StatusForbidden:
		return openAIStream403AccountFailure(payload, message)
	case http.StatusUnauthorized, http.StatusTooManyRequests, 529:
		return true
	}
	if isOpenAITransientProcessingError(http.StatusBadRequest, message, payload) {
		return true
	}
	if isOpenAIStreamDeterministicClientError(payload, message) {
		return false
	}
	combined := strings.ToLower(strings.TrimSpace(message + " " +
		gjson.GetBytes(payload, "error.message").String() + " " +
		gjson.GetBytes(payload, "response.error.message").String()))
	return strings.Contains(combined, "temporary") ||
		strings.Contains(combined, "try again") ||
		strings.Contains(combined, "please retry")
}

func (s *OpenAIGatewayService) handleOpenAIStreamTerminalAccountSideEffects(
	c *gin.Context,
	account *Account,
	payload []byte,
	message string,
	headers http.Header,
	canonicalModel ...string,
) (int, bool) {
	ctx := context.Background()
	if c != nil && c.Request != nil {
		ctx = c.Request.Context()
	}
	return s.handleOpenAIStreamTerminalAccountSideEffectsContext(ctx, account, payload, message, headers, canonicalModel...)
}

func (s *OpenAIGatewayService) handleOpenAIStreamTerminalAccountSideEffectsContext(
	ctx context.Context,
	account *Account,
	payload []byte,
	message string,
	headers http.Header,
	canonicalModel ...string,
) (int, bool) {
	statusCode := openAIStreamFailureStatus(payload, message)
	model := firstNonEmpty(canonicalModel...)
	if model == "" {
		model = firstNonEmpty(gjson.GetBytes(payload, "model").String(), gjson.GetBytes(payload, "response.model").String())
	}
	if _, ok := openAIModelNotFoundEventStatus(payload); ok {
		return statusCode, false
	}
	if statusCode == http.StatusServiceUnavailable && (account == nil || account.Platform != PlatformOpenAI) {
		return statusCode, false
	}
	// Built-in policy owns the ordering of authentication, team and quota
	// handling. Its custom-rule step must use the stream's fenced writer too.
	switch statusCode {
	case http.StatusForbidden:
		if !openAIStream403AccountFailure(payload, message) {
			_, updated := s.applyOpenAIStreamFailureTempUnschedRules(ctx, account, statusCode, payload, model)
			return statusCode, updated
		}
		fallthrough
	case http.StatusUnauthorized, http.StatusTooManyRequests, http.StatusServiceUnavailable, 529:
		accountHeaders := headers
		if statusCode == http.StatusTooManyRequests {
			// 普通模型的流式 429 不能继承外层 HTTP 200 的全局 quota 快照；
			// 只有 OAuth/SetupToken 的 Spark 配额 429 才需要保留 headers 读取明确的 5h/7d reset。
			accountHeaders = openAIWSSemantic429Headers(account, model, headers)
		}
		return statusCode, s.handleOpenAIInbandAccountError(ctx, account, statusCode, accountHeaders, payload, model)
	default:
		if isOpenAIStreamDeterministicClientError(payload, message) {
			return statusCode, false
		}
		_, updated := s.applyOpenAIStreamFailureTempUnschedRules(ctx, account, statusCode, payload, model)
		return statusCode, updated
	}
}

// openAIStreamUpstreamErrorStatus returns only an explicit status carried by
// an in-band error event; response output and metadata never supply a status.
func openAIStreamUpstreamErrorStatus(payload []byte) int {
	for _, path := range []string{"response.error.status_code", "response.error.status", "error.status_code", "error.status", "status_code", "status"} {
		if status := int(gjson.GetBytes(payload, path).Int()); status >= 400 && status <= 599 {
			return status
		}
	}
	return 0
}

func openAIStreamRequestScopedFailure(payload []byte) bool {
	for _, path := range []string{"response.error.type", "error.type", "type"} {
		switch strings.ToLower(strings.TrimSpace(gjson.GetBytes(payload, path).String())) {
		case "invalid_request_error", "permission_error", "not_found_error":
			return true
		}
	}
	return false
}

type openAIStreamTempUnschedFence interface {
	SetCredentialTempUnschedulableIfUnchanged(context.Context, *Account, time.Time, string) (bool, error)
}

type openAIStreamModelTempUnschedFence interface {
	SetCredentialModelRateLimitIfUnchanged(context.Context, *Account, string, time.Time, string) (bool, error)
}

type openAIStreamRuleKey struct{}

func (s *OpenAIGatewayService) handleOpenAIInbandAccountError(ctx context.Context, account *Account, status int, headers http.Header, payload []byte, model string) bool {
	if ctx == nil {
		ctx = context.Background()
	}
	ctx = context.WithValue(ctx, openAIStreamRuleKey{}, true)
	return s.handleOpenAIAccountUpstreamError(ctx, account, status, headers, payload, model)
}

// A matched rule owns the decision even when the grant changed or a fenced
// write failed. Falling through would retry an unconditional mutation.
func (s *OpenAIGatewayService) applyOpenAIStreamFailureTempUnschedRules(ctx context.Context, account *Account, mappedStatus int, payload []byte, model string) (matched, updated bool) {
	if s == nil || s.rateLimitService == nil || account == nil || !account.IsTempUnschedulableEnabled() {
		return false, false
	}
	if account.IsPoolMode() && !account.IsCustomErrorCodesEnabled() {
		return false, false
	}
	if isOpenAIContextWindowError("", payload) ||
		openAIInputTerminalCode(0, payload) != "" || openAIStreamRequestScopedFailure(payload) {
		return false, false
	}
	statusCode := openAIStreamUpstreamErrorStatus(payload)
	if statusCode == 0 {
		statusCode = mappedStatus
	}
	ruleBody := openAICapacityShedRuleBody(payload)
	if !account.ShouldHandleErrorCode(statusCode) || !tempUnschedRulesApply(account, statusCode, ruleBody, model) ||
		(statusCode == http.StatusUnauthorized && unauthorizedRequiresCredentialHandling(account, payload)) {
		return false, false
	}
	matches := matchTempUnschedulableRules(account, statusCode, ruleBody)
	if len(matches) == 0 {
		return false, false
	}
	match := matches[0]
	if isOpenAIRequestScopedCapacityShed("", payload) && (model == "" || match.rule.Scope != TempUnschedScopeModel || mappedStatus != http.StatusServiceUnavailable) {
		return false, false
	}
	owner, err := requestCredentialAccount(ctx, account)
	if err != nil || owner == nil {
		return true, false
	}
	return true, s.persistOpenAIStreamRule(ctx, owner, statusCode, ruleBody, model, match)
}

func (s *OpenAIGatewayService) persistOpenAIStreamRule(ctx context.Context, account *Account, statusCode int, ruleBody []byte, model string, match tempUnschedulableRuleMatch) bool {
	stateCtx, cancel := openAIAccountStateContext(ctx)
	defer cancel()
	now := time.Now()
	state := TempUnschedState{
		UntilUnix:       now.Add(time.Duration(match.rule.DurationMinutes) * time.Minute).Unix(),
		TriggeredAtUnix: now.Unix(),
		StatusCode:      statusCode,
		MatchedKeyword:  match.matchedKeyword,
		RuleIndex:       match.ruleIndex,
		ErrorMessage:    truncateTempUnschedMessage(ruleBody, tempUnschedMessageMaxBytes),
		Scope:           TempUnschedScopeAccount,
	}
	modelScoped := tempUnschedHitUsesModelScope(account, match.rule, model, statusCode, ruleBody)
	if modelScoped {
		state.Scope = TempUnschedScopeModel
		state.Model = model
	}
	reason, err := json.Marshal(state)
	if err != nil {
		return false
	}
	until := time.Unix(state.UntilUnix, 0)
	if modelScoped {
		fence, ok := s.rateLimitService.accountRepo.(openAIStreamModelTempUnschedFence)
		if !ok {
			return false
		}
		updated, err := fence.SetCredentialModelRateLimitIfUnchanged(stateCtx, account, model, until, string(reason))
		return err == nil && updated
	}
	fence, ok := s.rateLimitService.accountRepo.(openAIStreamTempUnschedFence)
	if !ok {
		return false
	}
	updated, err := fence.SetCredentialTempUnschedulableIfUnchanged(stateCtx, account, until, string(reason))
	if err != nil || !updated {
		return false
	}
	s.rateLimitService.notifyAccountSchedulingBlocked(account, until, "temp_unschedulable")
	if s.rateLimitService.tempUnschedCache != nil {
		if err := s.rateLimitService.tempUnschedCache.SetTempUnsched(stateCtx, account.ID, &state); err != nil {
			slog.Warn("temp_unsched_cache_set_failed", "account_id", account.ID, "reason", "cache_write_failed")
		}
	}
	return true
}

func openAIStreamFailedEventRetryableOnSameAccount(account *Account, payload []byte, message string) bool {
	if openAIInputTerminalCode(0, payload) != "" {
		return false
	}
	if _, ok := openAIModelNotFoundEventStatus(payload); ok {
		return false
	}
	return openAIStreamFailedEventRetryableOnSameAccountWithHeaders(account, nil, payload, message)
}

func openAIStreamFailedEventRetryableOnSameAccountWithHeaders(account *Account, headers http.Header, payload []byte, message string) bool {
	if account == nil {
		return false
	}
	// 容量降载是请求级、全池共享的信号。同账号重试和换号都打同一容量池，
	// 只拉长延迟并放大上游压力。分类器会把这类错误标成 NextAccountStop。
	if isOpenAIUpstreamCapacityShedEvent(payload) || isOpenAICapacityShedMessage(message) {
		return false
	}
	if !account.IsPoolMode() {
		return false
	}
	semanticStatus := openAIStreamFailedEventSemanticStatus(payload, message)
	return account.IsPoolModeRetryableStatus(semanticStatus) ||
		isOpenAITransientProcessingError(http.StatusBadRequest, message, payload)
}

// openAIStreamFailedAfterOutputKind is the ops upstream-error kind for failures
// that arrive once semantic output has already been committed downstream. The
// stream cannot be replayed at that point, so these events are diagnostics-only
// and must stay distinguishable from pre-output failover attempts.
const openAIStreamFailedAfterOutputKind = "stream_failed_after_output"

func (s *OpenAIGatewayService) recordOpenAIStreamUpstreamError(
	c *gin.Context,
	account *Account,
	passthrough bool,
	upstreamRequestID string,
	kind string,
	payload []byte,
	message string,
) string {
	message = sanitizeUpstreamErrorMessage(strings.TrimSpace(message))
	if message == "" {
		message = "OpenAI upstream response failed"
	}
	statusCode := openAIStreamFailureStatus(payload, message)
	detail := ""
	if len(payload) > 0 && s != nil && s.cfg != nil && s.cfg.Gateway.LogUpstreamErrorBody {
		maxBytes := s.cfg.Gateway.LogUpstreamErrorBodyMaxBytes
		if maxBytes <= 0 {
			maxBytes = 2048
		}
		detail = truncateString(string(payload), maxBytes)
	}
	if c != nil {
		setOpsUpstreamError(c, statusCode, message, detail)
		event := OpsUpstreamErrorEvent{
			ProxyID:            opsUpstreamProxyID(account),
			ProxyName:          opsUpstreamProxyName(account),
			Platform:           PlatformOpenAI,
			UpstreamStatusCode: statusCode,
			UpstreamRequestID:  strings.TrimSpace(upstreamRequestID),
			Passthrough:        passthrough,
			Kind:               kind,
			Message:            message,
			Detail:             detail,
		}
		if account != nil {
			event.Platform = account.Platform
			event.AccountID = account.ID
			event.AccountName = account.Name
		}
		snapshotOpsOpenAIStream(c, &event)
		appendOpsUpstreamError(c, event)
	}
	return message
}

func (s *OpenAIGatewayService) newOpenAIStreamFailoverError(
	c *gin.Context,
	account *Account,
	passthrough bool,
	upstreamRequestID string,
	payload []byte,
	message string,
	responseHeaders ...http.Header,
) *UpstreamFailoverError {
	return s.newOpenAIStreamFailoverErrorWithModel(c, account, passthrough, upstreamRequestID, payload, message, "", responseHeaders...)
}

func (s *OpenAIGatewayService) newOpenAIStreamFailoverErrorWithModel(
	c *gin.Context,
	account *Account,
	passthrough bool,
	upstreamRequestID string,
	payload []byte,
	message string,
	canonicalModel string,
	responseHeaders ...http.Header,
) *UpstreamFailoverError {
	message = sanitizeUpstreamErrorMessage(strings.TrimSpace(message))
	if message == "" {
		message = "OpenAI stream disconnected before completion"
	}
	var headers http.Header
	if len(responseHeaders) > 0 && responseHeaders[0] != nil {
		headers = responseHeaders[0].Clone()
	}
	statusCode, shouldDisable := s.handleOpenAIStreamTerminalAccountSideEffects(c, account, payload, message, headers, canonicalModel)
	// 流内 failed 事件承载于 HTTP 200；使用事件的语义状态更新账号健康，
	// 再由 failover 引擎按 StatusCode/RetryableOnSameAccount 决定恢复策略。
	message = s.recordOpenAIStreamUpstreamError(c, account, passthrough, upstreamRequestID, "failover", payload, message)
	errType := "upstream_error"
	if statusCode == http.StatusTooManyRequests {
		errType = "rate_limit_error"
	}
	body, _ := json.Marshal(gin.H{
		"error": gin.H{
			"type":    errType,
			"message": message,
		},
	})
	retryableOnSameAccount := openAIStreamFailedEventRetryableOnSameAccountWithHeaders(account, headers, payload, message)
	// 流终止事件承载在 HTTP 200 内，外层响应头描述的是成功流状态，而不是语义上的
	// 429 事件。仅在配额分类时忽略这些头；故障转移错误仍保留它们，使 Retry-After
	// 和请求 ID 能继续传递给后续处理。
	classificationHeaders := headers
	if statusCode == http.StatusTooManyRequests {
		classificationHeaders = nil
	}
	failoverErr := s.newOpenAIAccountFailoverErrorWithClassificationHeaders(account, statusCode, headers, classificationHeaders, payload, message, shouldDisable, retryableOnSameAccount)
	failoverErr.streamUsageLimitReached = isOpenAIUsageLimitReachedError(payload)
	if len(payload) > 0 && account != nil {
		failoverErr.StreamFailedFrame = &OpenAIStreamFailedFrame{Platform: account.Platform, Payload: payload, Message: message}
	}
	if failoverErr.IsCredentialFailure() || failoverErr.RequestScopedTransient {
		return failoverErr
	}
	// Preserve the existing generic envelope for unclassified stream failures;
	// only typed access/capacity failures need the original payload downstream.
	failoverErr.openAIErrorMessageCode = openAIErrorMessageCode(payload)
	failoverErr.ResponseBody = body
	return failoverErr
}

// nonStreamingTerminalFailureFailover applies the streaming path's terminal-event
// verdict to a stream=false request whose upstream answered with SSE anyway
// (other sub2api instances and several OpenAI-compatible upstreams do this).
//
// Both handleSSEToJSON and handlePassthroughSSEToJSON collapsed every terminal
// `response.failed` / `error` frame into writeOpenAINonStreamingProtocolError, a
// fixed 502. The streaming readers sitting a few hundred lines away classify the
// very same frame with openAIStreamFailedEventShouldFailover /
// openAIStreamErrorEventShouldFailover and return an UpstreamFailoverError, so an
// upstream capacity error switched accounts when stream=true and was handed to the
// caller verbatim when stream=false — with other schedulable accounts still in the
// pool. Same event, same upstream, opposite outcome, decided only by a request flag
// the upstream never saw.
//
// Dispatching on terminalType keeps the two verdicts distinct exactly as the
// streaming readers do: a bare `error` frame goes through the conservative
// classifier that fails over only on positively transient markers, while
// `response.failed` uses the fuller one.
//
// Replay is safe here because the body was fully buffered by
// ReadUpstreamResponseBody and this runs before any semantic byte is written.
// Whether a failover actually happens stays the handler's call:
// openAIForwardMayFailover compares OpenAICompactKeepaliveAdjustedWrittenSize
// against its pre-Forward snapshot, so a request that already emitted output is
// refused there (#3887). This function only declines to propose failover once the
// service has explicitly committed a response, and never re-implements the
// keepalive accounting — a second copy of that rule would drift from the handler's.
//
// A nil account means there is nothing to fail over from: newOpenAIStreamFailoverError
// records ops attribution and account health against it, so those callers keep the
// protocol-error behaviour.
func (s *OpenAIGatewayService) nonStreamingTerminalFailureFailover(
	c *gin.Context,
	resp *http.Response,
	account *Account,
	passthrough bool,
	terminalType string,
	payload []byte,
	message string,
	canonicalModel ...string,
) *UpstreamFailoverError {
	if account == nil || IsResponseCommitted(c) {
		return nil
	}
	shouldFailover := openAIStreamFailedEventShouldFailover(payload, message)
	if terminalType == "error" {
		shouldFailover = openAIStreamErrorEventShouldFailover(payload, message)
	}
	if !shouldFailover && !s.codexAutoSwitch(account, 0, payload) {
		return nil
	}
	var headers http.Header
	upstreamRequestID := ""
	if resp != nil {
		headers = resp.Header
		upstreamRequestID = strings.TrimSpace(resp.Header.Get("x-request-id"))
	}
	return s.newOpenAIStreamFailoverErrorWithModel(c, account, passthrough, upstreamRequestID, payload, message, firstNonEmpty(canonicalModel...), headers)
}

func (s *OpenAIGatewayService) handleStreamingResponsePassthrough(
	ctx context.Context,
	resp *http.Response,
	c *gin.Context,
	account *Account,
	startTime time.Time,
	originalModel string,
	mappedModel string,
	encryptedRecoveryAllowed ...bool,
) (result *openaiStreamingResultPassthrough, returnErr error) {
	defer s.beginCodexSafetyBufferingHTTPOutput(ctx, c, account)()
	requestTerminal := false
	defer func() {
		if returnErr != nil && requestTerminal {
			returnErr = &openAIRequestTerminalError{cause: returnErr}
		}
	}()
	resetOpsOpenAIStreamObservation(c)
	observer := upstreamResponseModelObserverFromContext(c)
	if observer == nil {
		observer = beginUpstreamResponseModelObservation(c)
	}
	observeOpenAICodexServerResponseHeaders(observer, resp.Header)
	writeOpenAIPassthroughResponseHeaders(c.Writer.Header(), resp.Header, s.responseHeaderFilter)
	s.finalizeCodexClientQuotaHeaders(c.Writer.Header(), c, account)

	// SSE headers
	c.Header("Content-Type", "text/event-stream")
	c.Header("Cache-Control", "no-cache")
	c.Header("Connection", "keep-alive")
	c.Header("X-Accel-Buffering", "no")
	if v := resp.Header.Get("x-request-id"); v != "" {
		c.Header("x-request-id", v)
	}

	w := c.Writer
	flusher, ok := w.(http.Flusher)
	if !ok {
		return nil, errors.New("streaming not supported")
	}

	usage := &OpenAIUsage{}
	imageCounter := newOpenAIImageOutputCounter()
	timing := requestStreamOutputTiming(c)
	responseID := ""
	clientDisconnected := false
	sawDone := false
	sawTerminalEvent := false
	sawFailedEvent := false
	failedRequestScoped := false
	sawBareError := false
	sawResponseFailed := false
	terminalEventType := ""
	semanticOutputSeen := false
	capacityFailoverSuppressedLogged := false
	failedMessage := ""
	clientOutputStarted := false
	codexFailureTerminal := account != nil && account.Platform == PlatformOpenAI
	failureDelivered := false
	suppressCurrentEvent := false
	responseFailedPending := false
	var bareErrorPayload []byte
	bareErrorAccountSideEffectsPending := false
	afterOutputFailureRecorded := false
	// Passthrough leaves upstream events untouched; the tracker only learns the
	// upstream created_at so a synthesized response.failed matches the stream.
	var createdAtTracker responsesCreatedAtStamper
	upstreamRequestID := strings.TrimSpace(resp.Header.Get("x-request-id"))
	// pendingLines 在首个可见输出前保留前导事件，确保无输出失败仍可安全 failover。
	pendingLines := make([]string, 0, 8)

	// ── 首个可见输出之前的下游 keepalive ──────────────────────────────────
	//
	// 与 Forward 路径同源的问题。openai_gateway_response_handling.go 里那句注释
	// 说得最清楚：
	//
	//   "Track downstream writes separately from upstream reads: pre-output
	//    failover can buffer response.created / response.in_progress, so
	//    keepalive must be based on downstream idle time."
	//
	// 上面的 pendingLines 正是同一种缓冲：首个可见输出到来之前，下游【一个字节
	// 都收不到】—— 连 HTTP 响应头都不会提交（gin 的 ResponseWriter 直到首次写入
	// 才发送 header）。Forward 路径为此加了心跳，透传路径漏了。
	//
	// 推理模型在首个可见输出前思考数百秒是常态，于是中间层代理会按空闲超时把
	// 连接判死。这不是假设：某生产部署实测 12 小时内 44 个 /v1/responses 请求在
	// 600~900s 才产出首个可见输出（每个 3~5 万 output token，上游其实算完了），
	// 全部被中间 nginx 的 proxy_read_timeout(600s) 判超时回 504，用户一个字没拿到。
	//
	// 心跳写出的 SSE 注释同时做到三件事：
	//   1. 提交 HTTP 响应头，让下游知道连接活着；
	//   2. 刷新中间层的空闲超时（proxy_read_timeout 衡量的是两次读之间的间隔，
	//      不是请求总时长），长推理因此不再被误杀；
	//   3. 不写出任何 pendingLines、不泄露账号相关的头，
	//      且心跳字节已由 OpenAICompactKeepaliveAdjustedWrittenSize 排除，
	//      所以 pre-output failover 的能力完全不受影响（#3887 的记账在此复用）。
	//
	// 用 startOpenAISSEKeepalive 而不是 StartOpenAICompactSSEKeepalive：后者会检查
	// compact 标记，而这里是普通 /v1/responses 透传。走到这一行时上游已回
	// text/event-stream、SSE 响应头也已设好，处于流式上下文是确定的。
	stopKeepalive := func() {}
	if s.cfg != nil && s.cfg.Gateway.StreamKeepaliveInterval > 0 {
		stopKeepalive = startOpenAISSEKeepalive(c,
			time.Duration(s.cfg.Gateway.StreamKeepaliveInterval)*time.Second)
	}
	// 任何返回路径都要停拍。Stop 与心跳 goroutine 之间有互斥锁，
	// 返回后不会再有字节写出。
	defer stopKeepalive()
	// flushPending 表示已写入但未到 SSE 空行边界的脏状态；defer 兜底函数退出前的残留，断连后不再 Flush。
	flushPending := false
	pendingSSEEventType := ""
	flushPendingOutput := func() {
		if clientDisconnected || !flushPending {
			return
		}
		if err := flushCodexSafetyBufferingHTTPOutput(c); err != nil {
			clientDisconnected = true
			logger.LegacyPrintf("service.openai_gateway", "[OpenAI passthrough] Client disconnected during projected flush, continue draining upstream for usage: account=%d", account.ID)
			return
		}
		flusher.Flush()
		flushPending = false
	}
	defer func() {
		flushPendingOutput()
		// EOF may leave the final event in the output projection until this
		// flush. Named return values have already been evaluated, so propagate
		// a late write failure into the result without losing upstream usage
		// or replacing an existing upstream error.
		if clientDisconnected {
			if result != nil {
				result.clientDisconnect = true
			}
			if returnErr == nil {
				returnErr = fmt.Errorf("stream usage incomplete: client disconnected")
			}
		}
	}()
	writePendingLines := func() bool {
		for _, pending := range pendingLines {
			if _, err := fmt.Fprintln(w, pending); err != nil {
				clientDisconnected = true
				logger.LegacyPrintf("service.openai_gateway", "[OpenAI passthrough] Client disconnected during streaming, continue draining upstream for usage: account=%d", account.ID)
				return false
			}
		}
		pendingLines = pendingLines[:0]
		return true
	}
	ensureResponseFailedTerminal := func() {
		if !sawBareError || sawResponseFailed || failureDelivered {
			return
		}
		if bareErrorAccountSideEffectsPending {
			s.handleOpenAIStreamTerminalAccountSideEffects(c, account, bareErrorPayload, failedMessage, resp.Header, mappedModel)
			bareErrorAccountSideEffectsPending = false
			if !afterOutputFailureRecorded {
				// The bare error is the only failure signal when the upstream ends
				// the stream without an authoritative response.failed. Record the
				// original payload so the post-output failure stays queryable.
				s.recordOpenAIStreamUpstreamError(c, account, true, upstreamRequestID, openAIStreamFailedAfterOutputKind, bareErrorPayload, failedMessage)
				afterOutputFailureRecorded = true
			}
		}
		// Stop the background keepalive goroutine before writing to the
		// underlying ResponseWriter so EOF-synthesized frames cannot race beats.
		stopKeepalive()
		if clientDisconnected || !writePendingLines() {
			return
		}
		// 合成帧是客户端最终看到的错误，命中规则时用自定义文案；code/type 仍取上游原值，
		// 而 ops 记录与账号状态副作用已在上方用原始 payload 完成。cyber policy 帧与写
		// 路径保持一致，不套用管理员文案。
		failedSource := bareErrorPayload
		if account != nil {
			if hit, _, _ := detectOpenAICyberPolicy(bareErrorPayload); !hit {
				if message, ok := openAIStreamFailedErrorPassthroughMessage(c, account.Platform, bareErrorPayload, "error"); ok {
					if rewritten, changed := rewriteOpenAIStreamFailedErrorMessage(bareErrorPayload, message); changed {
						failedSource = rewritten
					}
				}
			}
		}
		if _, err := fmt.Fprint(w, buildOpenAIResponseFailedSSE(responseID, originalModel, createdAtTracker.Value(), failedSource, failedMessage)); err != nil {
			clientDisconnected = true
			return
		}
		clientOutputStarted = true
		failureDelivered = true
		flushPending = true
		flushPendingOutput()
	}

	scanner := bufio.NewScanner(resp.Body)
	maxLineSize := defaultMaxLineSize
	if s.cfg != nil && s.cfg.Gateway.MaxLineSize > 0 {
		maxLineSize = s.cfg.Gateway.MaxLineSize
	}
	scanBuf := getSSEScannerBuf64K()
	scanner.Buffer(scanBuf[:0], maxLineSize)
	scanner.Split(newBoundedSSESplit(s.cfg, maxLineSize, nil))
	defer putSSEScannerBuf64K(scanBuf)
	documentScanner := newOpenAISSEJSONDocumentScanner(scanner)

	needModelReplace := strings.TrimSpace(originalModel) != "" && strings.TrimSpace(mappedModel) != "" && strings.TrimSpace(originalModel) != strings.TrimSpace(mappedModel)
	resultWithUsage := func() *openaiStreamingResultPassthrough {
		observeOpsOpenAIStream(c, timing.firstTokenMs, false)
		return &openaiStreamingResultPassthrough{
			usage:            usage,
			firstTokenMs:     timing.firstTokenMs,
			lastTokenMs:      timing.lastTokenMs,
			firstOutputMs:    timing.firstOutputMs,
			firstOutputKind:  timing.firstOutputKind,
			responseID:       responseID,
			imageCount:       imageCounter.Count(),
			imageOutputSizes: imageCounter.Sizes(),
			clientDisconnect: clientDisconnected,
		}
	}

	for documentScanner.Scan() {
		line := documentScanner.Text()
		if eventType, ok := extractOpenAISSEEventLine(line); ok {
			pendingSSEEventType = eventType
			eventType = strings.TrimSpace(eventType)
			suppressCurrentEvent = codexFailureTerminal && (eventType == "error" || (sawBareError && !sawResponseFailed && eventType != "response.failed"))
		}
		lineStartsClientOutput := false
		forceFlushFailedEvent := false
		if data, ok := extractOpenAISSEDataLine(line); ok {
			dataBytes := []byte(data)
			trimmedData := strings.TrimSpace(data)
			rawEventType := effectiveOpenAISSEEventType(dataBytes, pendingSSEEventType)
			if normalized := openAICompatPayloadWithEventType(data, rawEventType); normalized != data {
				data = normalized
				dataBytes = []byte(data)
				trimmedData = strings.TrimSpace(data)
				line = "data: " + data
			}
			observer.ObserveOpenAI(dataBytes, rawEventType)
			if needModelReplace && strings.Contains(data, mappedModel) {
				line = s.replaceModelInSSELine(line, mappedModel, originalModel)
				if replacedData, replaced := extractOpenAISSEDataLine(line); replaced {
					dataBytes = []byte(replacedData)
					trimmedData = strings.TrimSpace(replacedData)
				}
			}
			if normalizedData, normalized := normalizeOpenAIResponsesFunctionCallArguments(dataBytes); normalized {
				dataBytes = normalizedData
				trimmedData = strings.TrimSpace(string(normalizedData))
				line = "data: " + string(normalizedData)
			}
			if normalizedData, normalized := normalizeCompletedImageGenerationStatus(dataBytes); normalized {
				dataBytes = normalizedData
				trimmedData = strings.TrimSpace(string(normalizedData))
				line = "data: " + string(normalizedData)
			}
			if trimmedData != "[DONE]" {
				restoredData, restoreErr := restoreOpenAIResponsesNamespacePayload(c, dataBytes)
				if restoreErr != nil {
					return resultWithUsage(), fmt.Errorf("restore OpenAI passthrough namespace response: %w", restoreErr)
				}
				restoredData = restoreCodexToolNamesFromSSEContext(c, restoredData, rawEventType)
				restoredData = restoreOpenAIResponsesInstructionsEchoInEvent(c, restoredData)
				if !bytes.Equal(restoredData, dataBytes) {
					dataBytes = restoredData
					trimmedData = strings.TrimSpace(string(restoredData))
					line = "data: " + string(restoredData)
				}
			}
			eventType := effectiveOpenAISSEEventType(dataBytes, rawEventType)
			switch eventType {
			case "error", "response.failed":
				_, requestTerminal = openAIRequestTerminalEventStatus(dataBytes)
			case "response.completed", "response.done":
				requestTerminal = false
			}
			createdAtTracker.Observe(dataBytes, eventType)
			if codexFailureTerminal && sawBareError && !sawResponseFailed && eventType != "response.failed" {
				suppressCurrentEvent = true
			}
			if !capacityFailoverSuppressedLogged && account != nil && account.Platform == PlatformOpenAI &&
				(eventType == "error" || eventType == "response.failed") &&
				openAIStreamClientOutputStarted(c, clientOutputStarted) &&
				isOpenAIUpstreamCapacityShedEvent(dataBytes) {
				logOpenAICapacityFailoverSuppressed(ctx, account, "passthrough_sse", upstreamRequestID, eventType)
				capacityFailoverSuppressedLogged = true
			}
			if eventType == "response.incomplete" || IsOpenAIRefusalStreamEvent(eventType, dataBytes) {
				MarkOpenAIUpstreamSafetyEvent(c, http.StatusOK, dataBytes, upstreamRequestID)
			}
			cyberHit := false
			if eventType == "response.failed" || eventType == "error" {
				if codexFailureTerminal && eventType == "error" {
					sawBareError = true
					bareErrorPayload = append(bareErrorPayload[:0], dataBytes...)
					suppressCurrentEvent = true
				} else if codexFailureTerminal && eventType == "response.failed" {
					sawResponseFailed = true
				}
				responseFailedPending = !codexFailureTerminal || eventType == "response.failed"
				failedMessage = extractOpenAISSEErrorMessage(dataBytes)
				if failedMessage == "" {
					failedMessage = "Upstream response failed"
				}
				// response.failed 自带上游已消耗的 usage（input token 通常已扣）；必须先解析
				// 再打 cyber 标记，否则 mark 记到的是解析前的 0，导致流式 cyber 按 0 token 计费
				// 而漏记真实用量。对齐 WS V2 / Chat 流式路径（均先解析 usage 再 Mark）。
				s.parseSSEUsageBytesWithType(dataBytes, eventType, usage)
				if hit, code, msg := detectOpenAICyberPolicy(dataBytes); hit {
					cyberHit = true
					MarkOpsCyberPolicy(c, CyberPolicyMark{
						Code:           code,
						Message:        msg,
						Body:           truncateString(string(dataBytes), 4096),
						UpstreamStatus: http.StatusOK,
						UpstreamInTok:  usage.InputTokens,
						UpstreamOutTok: usage.OutputTokens,
					})
				}
				outputStarted := openAIStreamClientOutputStarted(c, clientOutputStarted)
				if !outputStarted && !cyberHit {
					if recoveryErr := openAIEncryptedStreamRecoverySignal(dataBytes, encryptedRecoveryAllowed); recoveryErr != nil {
						return resultWithUsage(), recoveryErr
					}
					if compactErr := newOpenAICompactFallbackSignal(c, dataBytes, failedMessage); compactErr != nil {
						return resultWithUsage(), compactErr
					}
				}
				if outputStarted && !cyberHit {
					if codexFailureTerminal && eventType == "error" {
						// Wait for the authoritative response.failed before mutating
						// account health; EOF synthesis applies the pending effect.
						bareErrorAccountSideEffectsPending = true
					} else {
						s.handleOpenAIStreamTerminalAccountSideEffects(c, account, dataBytes, failedMessage, resp.Header, mappedModel)
						bareErrorAccountSideEffectsPending = false
						if !afterOutputFailureRecorded {
							// The stream cannot be replayed after semantic output. Preserve the
							// terminal event, while making the upstream failure queryable.
							s.recordOpenAIStreamUpstreamError(c, account, true, upstreamRequestID, openAIStreamFailedAfterOutputKind, dataBytes, failedMessage)
							afterOutputFailureRecorded = true
						}
					}
				}
				safeguardHit := !cyberHit && isClaudeSafeguardForAccount(account, http.StatusOK, dataBytes, originalModel, mappedModel)
				if !outputStarted {
					shouldFailover := false
					if !cyberHit && !safeguardHit {
						if eventType == "error" {
							shouldFailover = openAIStreamErrorEventShouldFailover(dataBytes, failedMessage)
						} else {
							shouldFailover = openAIStreamFailedEventShouldFailover(dataBytes, failedMessage)
						}
					}
					if shouldFailover || (!cyberHit && s.codexAutoSwitch(account, 0, dataBytes)) {
						return resultWithUsage(),
							s.newOpenAIStreamFailoverErrorWithModel(c, account, true, upstreamRequestID, dataBytes, failedMessage, mappedModel, resp.Header)
					}
					if !cyberHit && !sawBareError && !outputStarted {
						if status, errType, errMsg, matched := applyOpenAIStreamFailedErrorPassthroughRule(c, account.Platform, dataBytes, failedMessage); matched {
							SetOpenAIErrorMessageSource(c, openAIErrorEventStatus(dataBytes), dataBytes)
							sawFailedEvent = true
							s.recordOpenAIStreamUpstreamError(c, account, true, upstreamRequestID, "http_error", dataBytes, failedMessage)
							stopKeepalive()
							MarkResponseCommitted(c)
							writeOpenAIPassthroughRuleError(c, status, errType, errMsg)
							return resultWithUsage(), fmt.Errorf("upstream response failed: passthrough rule matched message=%s", errMsg)
						}
					}
				}
				if !cyberHit {
					if !MarkClaudeSafeguardErrorForAccount(c, account, http.StatusOK, dataBytes, nil, originalModel, mappedModel) {
						MarkOpenAIUpstreamSafetyEvent(c, http.StatusOK, dataBytes, upstreamRequestID)
					}
				}
				if !outputStarted && !cyberHit && !sawBareError {
					if status, errType, errMsg, matched := applyOpenAIStreamFailedErrorPassthroughRule(c, account.Platform, dataBytes, failedMessage); matched {
						SetOpenAIErrorMessageSource(c, openAIErrorEventStatus(dataBytes), dataBytes)
						s.recordOpenAIStreamUpstreamError(c, account, true, upstreamRequestID, "http_error", dataBytes, failedMessage)
						stopKeepalive()
						MarkResponseCommitted(c)
						writeOpenAIPassthroughRuleError(c, status, errType, errMsg)
						return resultWithUsage(), fmt.Errorf("upstream response failed: passthrough rule matched message=%s", errMsg)
					}
				}
				forceFlushFailedEvent = true
				sawFailedEvent = true
				failedRequestScoped = isOpenAIStreamDeterministicClientError(dataBytes, failedMessage)
			}
			if trimmedData == "[DONE]" {
				sawDone = true
				terminalEventType = "[DONE]"
			}
			if openAIStreamEventIsTerminalWithType(trimmedData, eventType) {
				sawTerminalEvent = true
				if trimmedData != "[DONE]" {
					terminalEventType = eventType
				}
			}
			if responseID == "" {
				responseID = extractOpenAIResponseIDFromJSONBytes(dataBytes)
			}
			imageCounter.AddSSEData(dataBytes)
			// 规则匹配必须用 sanitize 前的 payload：sanitize 会改写容量降载码与上下文
			// 超限 type/code，改写后再匹配会与流前路径不一致。
			ruleMatchPayload := dataBytes
			if eventType != "error" && eventType != "response.failed" {
				ruleMatchPayload = nil
			}
			if sanitizedData, sanitized := sanitizeOpenAIResponseFailedEventForClient(
				dataBytes,
				eventType,
				openAIStreamClientOutputStarted(c, clientOutputStarted),
			); sanitized {
				dataBytes = sanitizedData
				trimmedData = strings.TrimSpace(string(sanitizedData))
				line = "data: " + string(sanitizedData)
			}
			if !cyberHit && account != nil && ruleMatchPayload != nil && openAIStreamClientOutputStarted(c, clientOutputStarted) {
				// Passthrough 同样无法在已提交输出后改 HTTP 状态码；命中错误透传规则时
				// 只改写终止帧文案，事件与错误码保持上游原样。
				if message, ok := openAIStreamFailedErrorPassthroughMessage(c, account.Platform, ruleMatchPayload, eventType); ok {
					if rewritten, changed := rewriteOpenAIStreamFailedErrorMessage(dataBytes, message); changed {
						dataBytes = rewritten
						trimmedData = strings.TrimSpace(string(rewritten))
						line = "data: " + string(rewritten)
					}
				}
			}
			lineStartsClientOutput = forceFlushFailedEvent || openAIStreamDataStartsClientOutput(trimmedData, eventType)
			s.parseSSEUsageBytesWithType(dataBytes, eventType, usage)
			if !sawFailedEvent {
				if err := commitOpenAISessionTakeoverEvent(ctx, dataBytes); err != nil {
					return resultWithUsage(), err
				}
			}
			if openAISessionTakeoverPending(ctx) && !sawFailedEvent {
				lineStartsClientOutput = false
			}
			if lineStartsClientOutput && trimmedData != "[DONE]" && !openAIStreamEventTypeIsTerminal(eventType) {
				semanticOutputSeen = true
			}
			// OpenAI Responses streams that terminate with an empty
			// response.completed (no output, no usage, no error, nothing sent
			// to the client) are silent upstream refusals: fail over instead of
			// recording a successful 0/0 usage turn (issue #5009).
			if (eventType == "response.completed" || eventType == "response.done") &&
				!sawFailedEvent && !semanticOutputSeen && !clientOutputStarted &&
				openAIResponsesCompletedEventIsEmpty(dataBytes, usage) {
				return resultWithUsage(), newOpenAIResponsesEmptyCompletedFailoverError(c, account, upstreamRequestID)
			}
			timing.Observe(startTime, apicompat.ObserveResponsesOutput(dataBytes))
			s.parseSSEUsageBytesWithType(dataBytes, eventType, usage)
		}
		if line == "" {
			pendingSSEEventType = ""
			if suppressCurrentEvent {
				suppressCurrentEvent = false
				responseFailedPending = false
				continue
			}
		}

		if !clientDisconnected && !failureDelivered && !suppressCurrentEvent {
			if !clientOutputStarted && !lineStartsClientOutput {
				pendingLines = append(pendingLines, line)
				continue
			}
			// 真实输出开始，心跳的使命结束。停拍是幂等的，且会与心跳 goroutine
			// 建立 happens-before —— 之后 ResponseWriter 由本循环独占。
			if !clientOutputStarted {
				stopKeepalive()
			}
			if !clientOutputStarted && len(pendingLines) > 0 {
				if !writePendingLines() {
					continue
				}
			}
			if _, err := fmt.Fprintln(w, line); err != nil {
				clientDisconnected = true
				logger.LegacyPrintf("service.openai_gateway", "[OpenAI passthrough] Client disconnected during streaming, continue draining upstream for usage: account=%d", account.ID)
			} else {
				clientOutputStarted = true
				observeOpsOpenAIStream(c, timing.firstTokenMs, semanticOutputSeen)
				flushPending = true
				if line == "" {
					flushPendingOutput()
				}
			}
		}
		if line == "" && responseFailedPending {
			responseFailedPending = false
			failureDelivered = true
		}
	}
	ensureResponseFailedTerminal()
	if openAISessionTakeoverPending(ctx) && !sawFailedEvent && (sawDone || sawTerminalEvent) {
		return resultWithUsage(), ErrOpenAISessionRouteNotAccepted
	}
	if err := documentScanner.Err(); err != nil {
		if (sawDone || sawTerminalEvent) && !sawFailedEvent {
			s.clearOpenAIProxyStreamDisconnect(account)
			if clientDisconnected {
				return resultWithUsage(), fmt.Errorf("stream usage incomplete: client disconnected")
			}
			return resultWithUsage(), nil
		}
		if sawFailedEvent {
			if failedRequestScoped {
				MarkOpsRequestScopedError(c, openAIUpstreamClientErrorFallbackType)
			}
			return resultWithUsage(), fmt.Errorf("upstream response failed: %s", failedMessage)
		}
		if isCodexCLIBridgeFailure(err) {
			return resultWithUsage(), s.handleOpenAIUpstreamTransportError(ctx, c, account, err, true)
		}
		if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
			return resultWithUsage(), fmt.Errorf("stream usage incomplete: %w", err)
		}
		if errors.Is(err, bufio.ErrTooLong) {
			logger.LegacyPrintf("service.openai_gateway", "[OpenAI passthrough] SSE line too long: account=%d max_size=%d error=%v", account.ID, maxLineSize, err)
			return resultWithUsage(), err
		}
		if !openAIStreamClientOutputStarted(c, clientOutputStarted) {
			msg := "OpenAI stream disconnected before completion"
			if errText := strings.TrimSpace(err.Error()); errText != "" {
				msg += ": " + errText
			}
			return resultWithUsage(),
				s.newOpenAIStreamFailoverError(c, account, true, upstreamRequestID, nil, msg)
		}
		if clientDisconnected {
			return resultWithUsage(), fmt.Errorf("stream usage incomplete after disconnect: %w", err)
		}
		s.recordOpenAIProxyStreamDisconnect(account, err, upstreamRequestID)
		s.recordOpenAIStreamReadErrorAfterOutput(c, account, true, upstreamRequestID, err)
		logger.LegacyPrintf("service.openai_gateway",
			"[OpenAI passthrough] 流读取异常中断: account=%d request_id=%s err=%v",
			account.ID,
			upstreamRequestID,
			err,
		)
		return resultWithUsage(), fmt.Errorf("stream read error: %w", err)
	}
	if sawFailedEvent {
		if failedRequestScoped {
			MarkOpsRequestScopedError(c, openAIUpstreamClientErrorFallbackType)
		}
		return resultWithUsage(), fmt.Errorf("upstream response failed: %s", failedMessage)
	}
	if !clientDisconnected && !sawDone && !sawTerminalEvent && ctx.Err() == nil {
		logger.FromContext(ctx).With(
			zap.String("component", "service.openai_gateway"),
			zap.Int64("account_id", account.ID),
			zap.String("upstream_request_id", upstreamRequestID),
		).Info("OpenAI passthrough 上游流在未收到 [DONE] 时结束，疑似断流")
		if !openAIStreamClientOutputStarted(c, clientOutputStarted) {
			return resultWithUsage(),
				s.newOpenAIStreamFailoverError(c, account, true, upstreamRequestID, nil, "OpenAI stream ended before a terminal event")
		}
		s.recordOpenAIProxyStreamDisconnect(account, errors.New("stream ended before terminal event"), upstreamRequestID)
		return resultWithUsage(), s.newOpenAIStreamFailoverError(
			c, account, true, upstreamRequestID, nil, "OpenAI stream ended before a terminal event",
		)
	}
	if terminalEventType == "response.incomplete" {
		return resultWithUsage(), errors.New("stream usage incomplete: upstream terminal response.incomplete")
	}
	if (sawDone || sawTerminalEvent) && !sawFailedEvent {
		s.clearOpenAIProxyStreamDisconnect(account)
	}
	logOpenAISuccessMissingUsage(ctx, c, account, resp, usage, terminalEventType, clientDisconnected)
	if clientDisconnected {
		return resultWithUsage(), fmt.Errorf("stream usage incomplete: client disconnected")
	}

	return resultWithUsage(), nil
}

func (s *OpenAIGatewayService) handleNonStreamingResponsePassthrough(
	ctx context.Context,
	resp *http.Response,
	c *gin.Context,
	account *Account,
	originalModel string,
	mappedModel string,
	encryptedRecoveryAllowed ...bool,
) (*openaiNonStreamingResultPassthrough, error) {
	defer s.beginCodexSafetyBufferingHTTPOutput(ctx, c, account)()
	body, err := ReadUpstreamResponseBody(resp.Body, s.cfg, c, openAITooLargeError)
	if err != nil {
		return nil, err
	}
	observer := upstreamResponseModelObserverFromContext(c)
	if observer == nil {
		observer = beginUpstreamResponseModelObservation(c)
	}
	observeOpenAICodexServerResponseHeaders(observer, resp.Header)
	if bodyHasSSEFraming(body) {
		observeOpenAISSEBody(observer, string(body))
	} else {
		observer.ObserveOpenAI(body, strings.TrimSpace(gjson.GetBytes(body, "type").String()))
	}

	// Detect SSE responses from upstream and convert to JSON.
	// Some upstreams (e.g. other sub2api instances) may return SSE even when
	// stream=false was requested. Without this conversion the client would
	// receive raw SSE text or a terminal event with empty output.
	// The ChatGPT OAuth upstream may omit Content-Type while still sending SSE,
	// so OAuth accounts also fall back to the body framing (same rule as
	// handleNonStreamingResponse).
	bodyLooksLikeSSE := bodyHasSSEFraming(body)
	if isEventStreamResponse(resp.Header) {
		// A complete JSON document can arrive with text/event-stream; keep the
		// JSON path when the body carries usage so the request is not recorded
		// with zero usage through the SSE bridge (#9267).
		if bodyLooksLikeSSE {
			return s.handlePassthroughSSEToJSON(resp, c, account, body, originalModel, mappedModel, encryptedRecoveryAllowed...)
		}
		if _, usageOK := extractOpenAIUsageFromJSONBytes(body); !usageOK {
			return s.handlePassthroughSSEToJSON(resp, c, account, body, originalModel, mappedModel, encryptedRecoveryAllowed...)
		}
	} else if account != nil && account.Type == AccountTypeOAuth && bodyLooksLikeSSE {
		return s.handlePassthroughSSEToJSON(resp, c, account, body, originalModel, mappedModel, encryptedRecoveryAllowed...)
	}

	usage := &OpenAIUsage{}
	usageParsed := false
	if len(body) > 0 {
		if parsedUsage, ok := extractOpenAIUsageFromJSONBytes(body); ok {
			*usage = parsedUsage
			usageParsed = true
		}
	}
	if !usageParsed {
		// 兜底：尝试从 SSE 文本中解析 usage
		usage = s.parseSSEUsageFromBody(string(body))
	}
	logOpenAISuccessMissingUsage(ctx, c, account, resp, usage, "json", false)
	MarkOpenAIUpstreamSafetyEvent(c, resp.StatusCode, body, resp.Header.Get("x-request-id"))

	writeOpenAIPassthroughResponseHeaders(c.Writer.Header(), resp.Header, s.responseHeaderFilter)
	s.finalizeCodexClientQuotaHeaders(c.Writer.Header(), c, account)

	contentType := resp.Header.Get("Content-Type")
	if contentType == "" {
		contentType = "application/json"
	}
	// The body was accepted as JSON above, so a text/event-stream declaration
	// on the upstream response would make clients parse the JSON as SSE.
	// Set the header explicitly: c.Data keeps an existing Content-Type that
	// writeOpenAIPassthroughResponseHeaders copied from the upstream.
	if isEventStreamResponse(resp.Header) {
		contentType = "application/json"
		c.Writer.Header().Set("Content-Type", contentType)
	}
	if originalModel != "" && mappedModel != "" && originalModel != mappedModel {
		body = s.replaceModelInResponseBody(body, mappedModel, originalModel)
	}
	body, err = restoreOpenAIResponsesNamespacePayload(c, body)
	if err != nil {
		return nil, fmt.Errorf("restore OpenAI passthrough namespace response: %w", err)
	}
	body = restoreCodexToolNamesFromContext(c, body)
	body = restoreOpenAIResponsesInstructionsEchoInResponse(c, body)
	body, err = restoreOpenAIResponsesClientToolPayload(c, body)
	if err != nil {
		return nil, fmt.Errorf("restore OpenAI Responses client tools: %w", err)
	}
	if err := commitOpenAISessionTakeoverJSON(ctx, body); err != nil {
		return &openaiNonStreamingResultPassthrough{OpenAIUsage: usage, usage: usage}, err
	}
	if !writeOpenAICompactSSEBridge(c, resp.StatusCode, body) {
		c.Data(resp.StatusCode, contentType, body)
	}
	return &openaiNonStreamingResultPassthrough{
		OpenAIUsage:      usage,
		usage:            usage,
		responseID:       extractOpenAIResponseIDFromJSONBytes(body),
		imageCount:       countOpenAIResponseImageOutputsFromJSONBytes(body),
		imageOutputSizes: collectOpenAIResponseImageOutputSizesFromJSONBytes(body),
	}, nil
}

// handlePassthroughSSEToJSON converts an SSE response body into a JSON
// response for the passthrough path. It mirrors handleSSEToJSON while
// preserving passthrough payloads, except compact-only model remapping may
// rewrite model fields back to the original requested model.
func (s *OpenAIGatewayService) handlePassthroughSSEToJSON(resp *http.Response, c *gin.Context, account *Account, body []byte, originalModel string, mappedModel string, encryptedRecoveryAllowed ...bool) (*openaiNonStreamingResultPassthrough, error) {
	bodyText := string(body)
	terminalType, terminalPayload, terminalOK := extractOpenAISSETerminalEvent(bodyText)
	if terminalOK && (terminalType == "response.failed" || terminalType == "error") {
		parsedUsage := s.parseSSEUsageFromBody(bodyText)
		if !markOpenAICyberPolicyEvent(c, terminalPayload, http.StatusOK, parsedUsage) {
			if !MarkClaudeSafeguardErrorForAccount(c, account, http.StatusOK, terminalPayload, nil, originalModel, mappedModel) {
				MarkOpenAIUpstreamSafetyEvent(c, http.StatusOK, terminalPayload, resp.Header.Get("x-request-id"))
			}
		}
		msg := extractOpenAISSEErrorMessage(terminalPayload)
		if msg == "" {
			msg = "Upstream compact response failed"
		}
		if openAIInputTerminalCode(0, terminalPayload) != "" {
			return nil, s.writeOpenAINonStreamingInputTerminal(resp, c, account, terminalPayload, msg)
		}
		if status, ok := openAIModelNotFoundEventStatus(terminalPayload); ok && !s.codexAutoSwitch(account, status, terminalPayload) {
			return nil, s.writeOpenAINonStreamingModelNotFound(resp, c, account, status, terminalPayload, msg)
		}
		if !openAIStreamClientOutputStarted(c, false) {
			if recoveryErr := openAIEncryptedStreamRecoverySignal(terminalPayload, encryptedRecoveryAllowed); recoveryErr != nil {
				return nil, recoveryErr
			}
		}
		if compactErr := newOpenAICompactFallbackSignal(c, terminalPayload, msg); compactErr != nil {
			return nil, compactErr
		}
		if failoverErr := s.nonStreamingTerminalFailureFailover(c, resp, account, true, terminalType, terminalPayload, msg, mappedModel); failoverErr != nil {
			return nil, failoverErr
		}
		SetOpenAIErrorMessageSource(c, openAIErrorEventStatus(terminalPayload), terminalPayload)
		return nil, s.writeOpenAINonStreamingProtocolError(resp, c, account, terminalPayload, msg)
	}
	finalResponse, ok := extractCodexFinalResponse(bodyText)
	if !ok && terminalOK {
		if terminalType == "response.incomplete" {
			MarkOpenAIUpstreamSafetyEvent(c, http.StatusOK, terminalPayload, resp.Header.Get("x-request-id"))
		}
		finalResponse, ok = extractOpenAINonCompletedTerminalResponse(terminalType, terminalPayload)
	}

	usage := s.parseSSEUsageFromBody(bodyText)
	if ok {
		if parsedUsage, parsed := extractOpenAIUsageFromJSONBytes(finalResponse); parsed {
			*usage = parsedUsage
		}
		// When the terminal event has an empty output array, reconstruct
		// output from accumulated delta events so the client gets full content.
		if len(gjson.GetBytes(finalResponse, "output").Array()) == 0 {
			if outputJSON, reconstructed := reconstructResponseOutputFromSSE(bodyText); reconstructed {
				if patched, err := sjson.SetRawBytes(finalResponse, "output", outputJSON); err == nil {
					finalResponse = patched
				}
			}
		}
		finalResponse = supplementCompactionItemFromSSE(c, finalResponse, bodyText)
		MarkOpenAIUpstreamSafetyEvent(c, http.StatusOK, finalResponse, resp.Header.Get("x-request-id"))
		body = finalResponse
		if originalModel != "" && mappedModel != "" && originalModel != mappedModel {
			body = s.replaceModelInResponseBody(body, mappedModel, originalModel)
		}
		// Correct tool calls in final response
		body = s.correctToolCallsInResponseBody(body)
		restoredBody, restoreErr := restoreOpenAIResponsesNamespacePayload(c, body)
		if restoreErr != nil {
			return nil, fmt.Errorf("restore OpenAI passthrough namespace response: %w", restoreErr)
		}
		restoredBody = restoreCodexToolNamesFromContext(c, restoredBody)
		body = restoreOpenAIResponsesInstructionsEchoInResponse(c, restoredBody)
	} else {
		if originalModel != "" && mappedModel != "" && originalModel != mappedModel {
			bodyText = s.replaceModelInSSEBody(bodyText, mappedModel, originalModel)
		}
		bodyText = restoreOpenAIResponsesInstructionsEchoInSSEBody(c, bodyText)
		body = []byte(bodyText)
	}

	writeOpenAIPassthroughResponseHeaders(c.Writer.Header(), resp.Header, s.responseHeaderFilter)
	s.finalizeCodexClientQuotaHeaders(c.Writer.Header(), c, account)
	logOpenAISuccessMissingUsage(c.Request.Context(), c, account, resp, usage, terminalType, false)

	contentType := "application/json; charset=utf-8"
	if !ok {
		contentType = resp.Header.Get("Content-Type")
		if contentType == "" {
			contentType = "text/event-stream"
		}
	}
	if err := commitOpenAISessionTakeoverJSON(c.Request.Context(), body); err != nil {
		return &openaiNonStreamingResultPassthrough{OpenAIUsage: usage, usage: usage}, err
	}
	if !writeOpenAICompactSSEBridge(c, resp.StatusCode, body) {
		// 上游的 Content-Type（text/event-stream）已复制到响应头，而 c.Data
		// 不会覆盖已存在的 Content-Type，这里需显式设置为聚合后的类型。
		c.Writer.Header().Set("Content-Type", contentType)
		c.Data(resp.StatusCode, contentType, body)
	}

	return &openaiNonStreamingResultPassthrough{
		OpenAIUsage:      usage,
		usage:            usage,
		responseID:       extractOpenAIResponseIDFromJSONBytes(body),
		imageCount:       countOpenAIImageOutputsFromSSEBody(bodyText),
		imageOutputSizes: collectOpenAIImageOutputSizesFromSSEBody(bodyText),
	}, nil
}

func writeOpenAIPassthroughResponseHeaders(dst http.Header, src http.Header, filter *responseheaders.CompiledHeaderFilter) {
	if dst == nil || src == nil {
		return
	}
	if filter != nil {
		responseheaders.WriteFilteredHeaders(dst, src, filter)
	} else {
		// 兜底：尽量保留最基础的 content-type
		if v := strings.TrimSpace(src.Get("Content-Type")); v != "" {
			dst.Set("Content-Type", v)
		}
	}
	// 透传模式强制放行 x-codex-* 响应头（若上游返回）。
	// 注意：真实 http.Response.Header 的 key 一般会被 canonicalize；但为了兼容测试/自建响应，
	// 这里用 EqualFold 做一次大小写不敏感的查找。
	getCaseInsensitiveValues := func(h http.Header, want string) []string {
		if h == nil {
			return nil
		}
		for k, vals := range h {
			if strings.EqualFold(k, want) {
				return vals
			}
		}
		return nil
	}

	for _, rawKey := range []string{
		"x-codex-primary-used-percent",
		"x-codex-primary-reset-after-seconds",
		"x-codex-primary-reset-at",
		"x-codex-primary-window-minutes",
		"x-codex-secondary-used-percent",
		"x-codex-secondary-reset-after-seconds",
		"x-codex-secondary-reset-at",
		"x-codex-secondary-window-minutes",
		"x-codex-primary-over-secondary-limit-percent",
	} {
		vals := getCaseInsensitiveValues(src, rawKey)
		if len(vals) == 0 {
			continue
		}
		key := http.CanonicalHeaderKey(rawKey)
		dst.Del(key)
		for _, v := range vals {
			dst.Add(key, v)
		}
	}

	// x-codex-turn-state：Codex 回合状态头，客户端会在同回合后续请求回带。
	// 与上面的用量头不同，这里在上游缺失时也主动清除——failover 换号后残留
	// 上一账号的 blob 会构成跨账号矛盾（openai_codex_turn_state.go）。
	turnStateKey := http.CanonicalHeaderKey(openAICodexTurnStateHeader)
	dst.Del(turnStateKey)
	for _, v := range getCaseInsensitiveValues(src, openAICodexTurnStateHeader) {
		dst.Add(turnStateKey, v)
	}
}

func (s *OpenAIGatewayService) writeOpenAIPassthroughResponseHeaders(c *gin.Context, src http.Header, account *Account) {
	if c == nil {
		return
	}
	writeOpenAIPassthroughResponseHeaders(c.Writer.Header(), src, s.responseHeaderFilter)
	s.finalizeCodexClientQuotaHeaders(c.Writer.Header(), c, account)
}

func (s *OpenAIGatewayService) ApplyCodexLocalGroupQuotaHeadersForRequest(c *gin.Context) {
	if c == nil {
		return
	}
	s.finalizeCodexClientQuotaHeaders(c.Writer.Header(), c, nil)
}

func groupFromRequestContext(c *gin.Context) *Group {
	if c == nil || c.Request == nil {
		return nil
	}
	group, _ := c.Request.Context().Value(ctxkey.Group).(*Group)
	return group
}

func codexLocalSubscriptionFromGin(c *gin.Context) *UserSubscription {
	if c == nil {
		return nil
	}
	value, ok := c.Get("subscription")
	if !ok {
		return nil
	}
	sub, _ := value.(*UserSubscription)
	return sub
}

func applyCodexLocalQuotaHeaders(dst http.Header, group *Group, sub *UserSubscription) {
	if dst == nil {
		return
	}
	removeCodexDefaultQuotaHeaders(dst)
	quota := BuildCodexLocalGroupQuotaUsage(group, sub, time.Now())
	if quota == nil {
		return
	}
	if primary := quota.RateLimit.PrimaryWindow; primary != nil {
		dst.Set("X-Codex-Primary-Used-Percent", strconv.FormatFloat(primary.UsedPercent, 'f', -1, 64))
		dst.Set("X-Codex-Primary-Reset-After-Seconds", strconv.FormatInt(primary.ResetAfterSeconds, 10))
		dst.Set("X-Codex-Primary-Reset-At", strconv.FormatInt(primary.ResetAt, 10))
		dst.Set("X-Codex-Primary-Window-Minutes", strconv.FormatInt(primary.LimitWindowSeconds/60, 10))
	}
	if secondary := quota.RateLimit.SecondaryWindow; secondary != nil {
		dst.Set("X-Codex-Secondary-Used-Percent", strconv.FormatFloat(secondary.UsedPercent, 'f', -1, 64))
		dst.Set("X-Codex-Secondary-Reset-After-Seconds", strconv.FormatInt(secondary.ResetAfterSeconds, 10))
		dst.Set("X-Codex-Secondary-Reset-At", strconv.FormatInt(secondary.ResetAt, 10))
		dst.Set("X-Codex-Secondary-Window-Minutes", strconv.FormatInt(secondary.LimitWindowSeconds/60, 10))
	}
}
