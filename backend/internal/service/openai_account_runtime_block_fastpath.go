package service

import (
	"context"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/tidwall/gjson"
)

const (
	openAIAccountStateUpdateTimeout       = 5 * time.Second
	openAIOAuth429FallbackCooldown        = 5 * time.Second
	openAIOAuth429RetryWindow             = 2 * time.Minute
	openAIOAuth429RetryDelay              = 500 * time.Millisecond
	openAIOAuth429MaxRetryDelay           = 8 * time.Second
	openAIOAuth429MaxAccountAttempts      = 3
	openAIStopSchedulingBridgeCooldown    = 2 * time.Minute
	openAIOAuth429StormWindow             = 10 * time.Second
	openAIOAuth429StormMaxAccountSwitches = 1
)

// OpenAIOAuth429FailoverState tracks the request-local follow-up budget after
// the first Grok OAuth 429. Once that 429 occurs, exactly one different account
// may be attempted; any failure from that follow-up account ends failover.
type OpenAIOAuth429FailoverState struct {
	grokOAuth429FollowupPending bool
}

type openAIOAuth429Disposition uint8

const (
	openAIOAuth429Transient openAIOAuth429Disposition = iota
	openAIOAuth429Quota5h
	openAIOAuth429Quota7d
	openAIOAuth429QuotaReset
	// openAIOAuth429QuotaExhausted 是官方终态配额/额度错误（insufficient_quota /
	// credit_balance_exhausted / *_spend_limit_exceeded / usage_not_included）：
	// 账号预算已用尽，不开同账号重试窗，直接停车换号。
	openAIOAuth429QuotaExhausted
	openAIOAuth429UsageLimit
)

// openAIOAuth429QuotaExhaustedCooldown 是终态配额错误的停车下限。通用 429
// fallback cooldown 默认只有 5 秒，对不会自愈的终态配额太短。
const openAIOAuth429QuotaExhaustedCooldown = 2 * time.Minute

// openAI429ActiveLimitHeader 是官方在 429 上指明的命中计量族
// （api_bridge.rs ACTIVE_LIMIT_HEADER）。默认 codex 族之外还有 codex_other /
// codex_secondary 等族，只看默认族会把非默认族的耗尽误判成普通限流。
const openAI429ActiveLimitHeader = "x-codex-active-limit"

// classifyOpenAIOAuth429 区分账号配额耗尽信号与普通瞬时 429。只有窗口达到
// 100%、响应体明确给出 reset 时间，或结构化错误为 usage_limit_reached 时，才视为
// 配额限流信号。usage_limit_reached 可以不带 reset 时间，此时冷却时长由调用方兜底。
func classifyOpenAIOAuth429(headers http.Header, responseBody []byte) (openAIOAuth429Disposition, *time.Time) {
	if snapshot := ParseCodexRateLimitHeaders(headers); snapshot != nil {
		// 上游点名的计量族优先：它才是这次 429 实际命中的窗口。
		if family := openAIOAuth429ActiveLimitFamily(snapshot, headers.Get(openAI429ActiveLimitHeader)); family != nil {
			if disposition, resetAt := openAIOAuth429FamilyDisposition(family); disposition != openAIOAuth429Transient {
				return disposition, resetAt
			}
		}
		if normalized := snapshot.Normalize(); normalized != nil {
			if normalized.Used7dPercent != nil && *normalized.Used7dPercent >= 100 {
				if normalized.Reset7dSeconds != nil {
					now := time.Now()
					resetAt := now.Add(time.Duration(*normalized.Reset7dSeconds) * time.Second)
					return openAIOAuth429Quota7d, &resetAt
				}
				return openAIOAuth429Quota7d, nil
			}
			if normalized.Used5hPercent != nil && *normalized.Used5hPercent >= 100 {
				if normalized.Reset5hSeconds != nil {
					now := time.Now()
					resetAt := now.Add(time.Duration(*normalized.Reset5hSeconds) * time.Second)
					return openAIOAuth429Quota5h, &resetAt
				}
				return openAIOAuth429Quota5h, nil
			}
		}
	}
	if resetAt := calculateOpenAI429ResetTime(headers); resetAt != nil {
		return openAIOAuth429QuotaReset, resetAt
	}
	if resetUnix := parseOpenAIRateLimitResetTime(responseBody); resetUnix != nil {
		resetAt := time.Unix(*resetUnix, 0)
		return openAIOAuth429QuotaReset, &resetAt
	}
	// 官方终态配额类没有 reset 语义：绝不开同账号重试窗。
	if isOpenAITerminalQuotaErrorBody(responseBody) {
		return openAIOAuth429QuotaExhausted, nil
	}
	if isOpenAIUsageLimitReachedError(responseBody) {
		return openAIOAuth429UsageLimit, nil
	}
	return openAIOAuth429Transient, nil
}

// normalizeOpenAICodexLimitID 把头里的 limit id 归一成 Families 使用的下划线形态。
func normalizeOpenAICodexLimitID(value string) string {
	return strings.ReplaceAll(strings.ToLower(strings.TrimSpace(value)), "-", "_")
}

// openAIOAuth429ActiveLimitFamily 从快照里找出 x-codex-active-limit 指名的计量族；
// 默认 codex 族由 Normalize() 处理，这里只解析附加族。
func openAIOAuth429ActiveLimitFamily(snapshot *OpenAICodexUsageSnapshot, activeLimit string) *OpenAICodexRateLimitFamily {
	if snapshot == nil {
		return nil
	}
	limit := normalizeOpenAICodexLimitID(activeLimit)
	if limit == "" || limit == "codex" {
		return nil
	}
	for i := range snapshot.Families {
		if normalizeOpenAICodexLimitID(snapshot.Families[i].LimitID) == limit {
			return &snapshot.Families[i]
		}
	}
	return nil
}

// openAI429FiveHourWindowMinutesThreshold 与默认族 Normalize() 的单窗阈值一致：
// <= 360 分钟视作 5h 窗口，否则视作 7d 窗口。
const openAI429FiveHourWindowMinutesThreshold = 360

// openAIOAuth429FamilyWindowOrientation 判定一个窗口属于 5h 还是 7d 口径，
// 规则与默认族 Normalize() 相同：单窗按 360 分钟阈值分类；没有 window-minutes
// 时按遗留假设（primary=7d / secondary=5h）处理。上游并不保证 primary 一定是
// 长窗，硬编码朝向会把两个窗口贴反。
func openAIOAuth429FamilyWindowOrientation(window string, minutes *int) openAIOAuth429Disposition {
	if minutes == nil {
		if window == "secondary" {
			return openAIOAuth429Quota5h
		}
		return openAIOAuth429Quota7d
	}
	if *minutes <= openAI429FiveHourWindowMinutesThreshold {
		return openAIOAuth429Quota5h
	}
	return openAIOAuth429Quota7d
}

// openAIOAuth429FamilyDisposition 用附加族的窗口判定配额信号：分别按各自
// window-minutes 归到 5h/7d 口径。两个窗口都耗尽时返回先到期的那一个（通常是
// 5h 短窗），更接近用户可感知的限制。
func openAIOAuth429FamilyDisposition(family *OpenAICodexRateLimitFamily) (openAIOAuth429Disposition, *time.Time) {
	if family == nil {
		return openAIOAuth429Transient, nil
	}
	if pct := family.SecondaryUsedPercent; pct != nil && *pct >= 100 {
		return openAIOAuth429FamilyWindowOrientation("secondary", family.SecondaryWindowMinutes),
			openAIOAuth429FamilyResetAt(family.SecondaryResetAtUnix)
	}
	if pct := family.PrimaryUsedPercent; pct != nil && *pct >= 100 {
		return openAIOAuth429FamilyWindowOrientation("primary", family.PrimaryWindowMinutes),
			openAIOAuth429FamilyResetAt(family.PrimaryResetAtUnix)
	}
	return openAIOAuth429Transient, nil
}

func openAIOAuth429FamilyResetAt(resetAtUnix *int64) *time.Time {
	if resetAtUnix == nil || !validOpenAIQuotaResetUnix(*resetAtUnix) {
		// 0 / 负值 / 超出 JSON-RFC3339 日历范围（含 MaxInt64 之类的畸形头）都丢弃：
		// BlockAccountScheduling 只夹过去/零值，不夹遥远未来，而 Spark 模型级限流
		// 会把 resetAt 落库——一个畸形头足以让账号/模型跨重启永久停车。
		return nil
	}
	resetAt := time.Unix(*resetAtUnix, 0)
	return &resetAt
	}

// isOpenAIUsageLimitReachedError 只认结构化的 code/type，不按错误文案猜测额度耗尽。
func isOpenAIUsageLimitReachedError(payload []byte) bool {
	for _, path := range []string{"response.error.code", "response.error.type", "error.code", "error.type"} {
		if strings.EqualFold(strings.TrimSpace(gjson.GetBytes(payload, path).String()), "usage_limit_reached") {
			return true
		}
	}
	return false
}

func openAIAccountStateContext(ctx context.Context) (context.Context, context.CancelFunc) {
	base := context.Background()
	if ctx != nil {
		base = context.WithoutCancel(ctx)
	}
	return context.WithTimeout(base, openAIAccountStateUpdateTimeout)
}

func isOpenAIOAuthAccount(account *Account) bool {
	return account != nil && account.IsOpenAIOAuthLike()
}

func isGrokOAuthAccount(account *Account) bool {
	return account != nil && account.Platform == PlatformGrok && account.Type == AccountTypeOAuth
}

// handleOpenAIAccountUpstreamError expects canonicalModel to be the model used
// for scheduling after applying account mapping exactly once.
func (s *OpenAIGatewayService) handleOpenAIAccountUpstreamError(ctx context.Context, account *Account, statusCode int, headers http.Header, responseBody []byte, canonicalModel ...string) bool {
	// Every Grok sender reconciles its response through the owner-bound Grok
	// policy before reaching a generic formatter. Formatting must not apply a
	// second, ID-only OpenAI account policy to that same response.
	if account != nil && account.Platform == PlatformGrok {
		return false
	}
	// Any non-2xx upstream HTTP response means the model request was actually sent.
	if s != nil {
		scheduleOllamaCloudUsageActivity(s.deferredService, account)
		scheduleOpenCodeGoUsageActivity(s.deferredService, account)
	}
	if account != nil && account.Platform == PlatformOpenAI && openAIInputTerminalCode(statusCode, responseBody) != "" {
		return false
	}
	streamRule := ctx != nil && ctx.Value(openAIStreamRuleKey{}) == true
	// Capacity shedding describes this request, not account health. Keep the
	// account healthy; Plus returns the response without retry or failover.
	if account != nil && account.Platform == PlatformOpenAI && isOpenAIHTTPCapacityShed(statusCode, "", responseBody) {
		// An explicit model-scoped rule may park the mapped model without
		// turning this request-level overload into an account-wide health failure.
		model := firstRequestedModel(canonicalModel)
		if streamRule {
			_, updated := s.applyOpenAIStreamFailureTempUnschedRules(ctx, account, statusCode, responseBody, model)
			return updated
		}
		if s != nil && s.rateLimitService != nil && model != "" && account.IsTempUnschedulableEnabled() {
			ruleBody := openAICapacityShedRuleBody(responseBody)
			matches := matchTempUnschedulableRules(account, statusCode, ruleBody)
			if len(matches) > 0 && matches[0].rule.Scope == TempUnschedScopeModel {
				stateCtx, cancel := openAIAccountStateContext(ctx)
				defer cancel()
				return s.rateLimitService.HandleTempUnschedulable(stateCtx, account, statusCode, ruleBody, model)
			}
		}
		return false
	}
	stateCtx, cancel := openAIAccountStateContext(ctx)
	defer cancel()
	if account != nil && account.Platform == PlatformOpenAI && isOpenAIHTTPUpstreamAccessStateError(statusCode, "", responseBody) {
		message := "OpenAI upstream account or workspace is unavailable"
		if upstreamMsg := strings.TrimSpace(extractUpstreamErrorMessage(responseBody)); upstreamMsg != "" {
			message = upstreamMsg
		}
		if s != nil && s.rateLimitService != nil {
			if statusCode == http.StatusUnauthorized {
				owner := account
				if frozen, ok := requestCredentialOwner(stateCtx, account); ok {
					owner = frozen
				}
				s.rateLimitService.handleHTTP401CredentialError(stateCtx, account, owner, message)
			} else {
				s.rateLimitService.handleAuthError(stateCtx, account, message)
			}
		}
		if s != nil && statusCode != http.StatusUnauthorized {
			s.BlockAccountScheduling(account, time.Time{}, "openai_access_state")
		}
		return true
	}

	if account != nil && account.Platform == PlatformOpenAI && isOpenAIContextWindowError("", responseBody) {
		return false
	}

	if isOpenAIImageRateLimitError(statusCode, responseBody) {
		if s != nil && s.rateLimitService != nil {
			_ = s.rateLimitService.HandleOpenAIImageRateLimit(stateCtx, account, statusCode, headers, responseBody)
		}
		return false
	}

	// Self-built images requests always carry a matching image_generation tool, so a
	// "tool choice not found in 'tools'" 400 means upstream revoked this account's
	// image capability. Gated on the self-built marker: passthrough clients control
	// their own tools/tool_choice and could otherwise poison a healthy account.
	if isOpenAIImagesSelfBuiltRequest(ctx) && isOpenAIImageCapabilityLossError(statusCode, responseBody) {
		if s != nil && s.rateLimitService != nil {
			_ = s.rateLimitService.HandleOpenAIImageCapabilityLoss(stateCtx, account, statusCode, responseBody)
		}
		return false
	}

	if s == nil || account == nil {
		return false
	}
	// Team 联动熔断必须先于 model-not-found 与账户级临时不可调度规则的早退。
	if s.rateLimitService != nil {
		s.rateLimitService.maybeHandleOpenAITeamLinkedError(stateCtx, account, statusCode, responseBody)
	}
	stateCtx = withTempUnschedulableModel(stateCtx, canonicalModel)
	if s.rateLimitService != nil && (len(canonicalModel) > 0 || isOpenAIModelNotFoundError(statusCode, responseBody)) &&
		s.rateLimitService.HandleUpstreamModelNotFound(stateCtx, account, firstRequestedModel(canonicalModel), statusCode, responseBody) {
		return true
	}
	// Isolate a custom temporary-unschedulable match to the known upstream
	// model before entering the generic account error path. This keeps the
	// account available to other models and avoids the account runtime blocker.
	if streamRule {
		if matched, updated := s.applyOpenAIStreamFailureTempUnschedRules(stateCtx, account, statusCode, responseBody, firstRequestedModel(canonicalModel)); matched {
			return updated
		}
	} else if s.rateLimitService != nil && len(canonicalModel) > 0 && strings.TrimSpace(canonicalModel[0]) != "" &&
		tempUnschedRulesApply(account, statusCode, responseBody, canonicalModel[0]) &&
		s.rateLimitService.HandleTempUnschedulable(stateCtx, account, statusCode, responseBody, canonicalModel[0]) {
		return true
	}
	if statusCode == http.StatusTooManyRequests && s.rateLimitService != nil && len(canonicalModel) > 0 &&
		s.rateLimitService.HandleOpenAICodexSparkRateLimit(stateCtx, account, canonicalModel[0], statusCode, headers, responseBody) {
		return false
	}
	if statusCode == http.StatusTooManyRequests && account.IsOpenAIApiKey() && openAIRouteAttempt(ctx) != nil {
		disposition, _ := classifyOpenAIOAuth429(headers, responseBody)
		reset := parseRetryAfterResetTime(headers, time.Now())
		if disposition == openAIOAuth429Transient && (reset == nil || time.Until(*reset) <= openAIOAuth429MaxRetryDelay) {
			// Keep the selected credential available for this request's bounded
			// same-account recovery. Quota/admin/model blocks above still win.
			return false
		}
	}
	if statusCode == http.StatusTooManyRequests {
		s.markOpenAIOAuth429RateLimited(stateCtx, account, headers, responseBody)
	}
	if s.rateLimitService == nil {
		return false
	}
	shouldDisable := s.rateLimitService.HandleUpstreamError(stateCtx, account, statusCode, headers, responseBody)
	tempModel := tempUnschedulableModel(stateCtx, nil)
	modelTempMatched := !streamRule && tempModel != "" && tempUnschedRulesApply(account, statusCode, responseBody, tempModel) &&
		len(matchTempUnschedulableRules(account, statusCode, responseBody)) > 0
	// The mapped-provider 401 handler owns the exact-grant CAS and its
	// notification. Repeating an unconditional block here would bypass it.
	if shouldDisable && !modelTempMatched && (statusCode != http.StatusUnauthorized || !usesHTTP401CredentialFence(account)) {
		s.BlockAccountScheduling(account, time.Time{}, "upstream_disable")
	}
	// Pool-mode retryable upstream errors are already bounded by the request-local
	// same-account retry budget. Recording the generic account+model transient
	// cooldown here would block the next approved retry before that budget is used.
	poolModeRetryable := account.IsPoolMode() && account.IsPoolModeRetryableStatus(statusCode)
	if !shouldDisable && account.Platform == PlatformOpenAI && account.Type == AccountTypeAPIKey &&
		shouldCooldownOpenAITransientUpstreamError(statusCode, responseBody) && !poolModeRetryable {
		model := ""
		if len(canonicalModel) > 0 {
			model = canonicalModel[0]
		}
		observation := s.openAIAPIKeyTransientObservationOwner(stateCtx, account)
		decision := s.recordOpenAIAccountModelTransientFailure(observation, model, time.Now())
		if decision.FailureStreak > 0 {
			slog.Warn("openai_model_transient_state",
				"account_id", account.ID,
				"model", openAIAccountModelTransientModel(model),
				"failure_streak", decision.FailureStreak,
				"cooldown_ms", decision.Cooldown.Milliseconds(),
				"block_scope", "account_model",
			)
		}
	}
	return shouldDisable
}

func shouldCooldownOpenAITransientUpstreamError(statusCode int, responseBody []byte) bool {
	switch statusCode {
	case http.StatusInternalServerError, http.StatusBadGateway, http.StatusServiceUnavailable, http.StatusGatewayTimeout, 520, 521, 522, 523, 524:
		return true
	case http.StatusBadRequest:
		return isOpenAITransientProcessingError(statusCode, "", responseBody)
	default:
		return false
	}
}

func (s *OpenAIGatewayService) markOpenAIOAuth429RateLimited(ctx context.Context, account *Account, headers http.Header, responseBody []byte) {
	if s == nil || !isOpenAIOAuthAccount(account) {
		return
	}
	// Spark 影子：不按 /responses 429 的 global x-codex-* 信号做内存运行时熔断(同 handle429,外审第8轮 P1)。
	// 同时避免把 spark 的 429 计入全局 429 storm 计数(recordOpenAIOAuth429),否则会误伤母账号 failover 决策。
	if account.IsShadow() {
		return
	}
	s.recordOpenAIOAuth429()
	disposition, resetAt := classifyOpenAIOAuth429(headers, responseBody)
	if disposition == openAIOAuth429Transient && s.openAIOAuth429RetryWindowActive(account) {
		return
	}

	now := time.Now()
	cooldownUntil := now.Add(openAIOAuth429FallbackCooldown)
	if resetAt != nil && resetAt.After(now) {
		cooldownUntil = *resetAt
	} else if disposition == openAIOAuth429QuotaExhausted {
		// 终态配额错误不会自愈：直接用 get429FallbackCooldown 的默认 5 秒停车，
		// 账号会立刻重新被选中、再 429、再换号，纯粹放大无收益请求。这里给一个
		// 更长的下限（仍远短于一次真实账单调速），但足够打断 churn；运维显式配了
		// 更长的 429 cooldown 时以配置为准。
		cooldownUntil = now.Add(openAIOAuth429QuotaExhaustedCooldown)
		if s.rateLimitService != nil {
			if cooldown, ok := s.rateLimitService.get429FallbackCooldown(ctx, account); ok && cooldown > openAIOAuth429QuotaExhaustedCooldown {
				cooldownUntil = now.Add(cooldown)
			}
		}
	} else if s.rateLimitService != nil {
		cooldown, ok := s.rateLimitService.get429FallbackCooldown(ctx, account)
		if !ok || cooldown <= 0 {
			s.openaiOAuth429RetryStartedAt.Delete(account.ID)
			return
		}
		cooldownUntil = now.Add(cooldown)
	}
	s.BlockAccountScheduling(account, cooldownUntil, "429")
	s.openaiOAuth429RetryStartedAt.Delete(account.ID)
}

func (s *OpenAIGatewayService) shouldRetryOpenAIOAuth429OnSameAccount(account *Account, statusCode int, shouldDisable bool) bool {
	return s.shouldRetryOpenAIOAuth429OnSameAccountWithResponse(account, statusCode, shouldDisable, nil, nil)
}

func (s *OpenAIGatewayService) shouldRetryOpenAIOAuth429OnSameAccountWithResponse(account *Account, statusCode int, shouldDisable bool, headers http.Header, responseBody []byte) bool {
	if shouldDisable || statusCode != http.StatusTooManyRequests || !isOpenAIOAuthAccount(account) || account.IsShadow() {
		return false
	}
	disposition, _ := classifyOpenAIOAuth429(headers, responseBody)
	if disposition != openAIOAuth429Transient {
		return false
	}
	// markOpenAIOAuth429RateLimited parks the account once the window expires.
	// Do not accidentally create a fresh window after that transition.
	if s.isOpenAIAccountRuntimeBlocked(account) {
		return false
	}
	return s.openAIOAuth429RetryWindowActive(account)
}

// ShouldRetryOpenAIOAuth429 lets RateLimitService defer persistent account
// cooldown until the gateway's same-account retry window is exhausted.
func (s *OpenAIGatewayService) ShouldRetryOpenAIOAuth429(account *Account, headers http.Header, responseBody []byte) bool {
	if s == nil || !isOpenAIOAuthAccount(account) || account.IsShadow() || s.isOpenAIAccountRuntimeBlocked(account) {
		return false
	}
	disposition, _ := classifyOpenAIOAuth429(headers, responseBody)
	if disposition != openAIOAuth429Transient {
		return false
	}
	return s.openAIOAuth429RetryWindowActive(account)
}

func (s *OpenAIGatewayService) openAIOAuth429RetryWindowActive(account *Account) bool {
	if s == nil || !isOpenAIOAuthAccount(account) || account.IsShadow() {
		return false
	}
	now := time.Now()
	value, _ := s.openaiOAuth429RetryStartedAt.LoadOrStore(account.ID, now)
	startedAt, ok := value.(time.Time)
	if !ok {
		s.openaiOAuth429RetryStartedAt.Store(account.ID, now)
		startedAt = now
	}
	return now.Before(startedAt.Add(openAIOAuth429RetryWindow))
}

func (s *OpenAIGatewayService) openAIOAuth429RetryDeadline(account *Account) time.Time {
	if s == nil || !isOpenAIOAuthAccount(account) || account.IsShadow() {
		return time.Time{}
	}
	value, ok := s.openaiOAuth429RetryStartedAt.Load(account.ID)
	if !ok {
		return time.Time{}
	}
	startedAt, ok := value.(time.Time)
	if !ok {
		return time.Time{}
	}
	return startedAt.Add(openAIOAuth429RetryWindow)
}

func openAIOAuth429SameAccountRetryDelay(headers http.Header, deadline time.Time) time.Duration {
	delay := openAIOAuth429RetryDelay
	now := time.Now()
	if resetAt := parseRetryAfterResetTime(headers, now); resetAt != nil && resetAt.After(now) {
		delay = resetAt.Sub(now)
	}
	if delay > openAIOAuth429MaxRetryDelay {
		delay = openAIOAuth429MaxRetryDelay
	}
	if remaining := time.Until(deadline); !deadline.IsZero() && delay > remaining {
		delay = remaining
	}
	if delay < 0 {
		return 0
	}
	return delay
}

type credentialRuntimeBlockKey struct {
	accountID  int64
	generation string
}

func openAIAccountRuntimeBlockKey(account *Account) any {
	if account == nil {
		return int64(0)
	}
	if account.IsGrok() {
		return openAIAccountRuntimeOwnerKey(account)
	}
	if usesHTTP401CredentialFence(account) && (len(account.Credentials) > 0 || account.CredentialGeneration != "") {
		return credentialRuntimeBlockKey{account.ID, credentialStateGeneration(account)}
	}
	return account.ID
}

func (s *OpenAIGatewayService) BlockAccountScheduling(account *Account, until time.Time, reason string) {
	if s == nil || !usesHTTP401CredentialFence(account) {
		return
	}
	mu := s.openAIAccountRuntimeBlockLock(account.ID)
	mu.Lock()
	defer mu.Unlock()
	_, _ = s.blockAccountSchedulingLocked(account, until, reason)
}

func (s *OpenAIGatewayService) openAIAccountRuntimeBlockLock(accountID int64) *sync.Mutex {
	actual, _ := s.openaiAccountRuntimeBlockLocks.LoadOrStore(accountID, &sync.Mutex{})
	mu, ok := actual.(*sync.Mutex)
	if !ok {
		mu = &sync.Mutex{}
		s.openaiAccountRuntimeBlockLocks.Store(accountID, mu)
	}
	return mu
}

func (s *OpenAIGatewayService) blockAccountSchedulingLocked(account *Account, until time.Time, _ string) (uint64, bool) {
	if account.IsGrok() {
		s.cleanupGrokRuntimeOwnersLocked(account.ID, time.Now())
	}
	key := openAIAccountRuntimeOwnerKey(account)
	generation := s.openaiAccountRuntimeBlockSequence.Add(1)
	s.openaiAccountRuntimeBlockGeneration.Store(key, generation)
	now := time.Now()
	blockUntil := until
	if blockUntil.IsZero() || !blockUntil.After(now) {
		blockUntil = now.Add(openAIStopSchedulingBridgeCooldown)
	}

	for {
		current, loaded := s.openaiAccountRuntimeBlockUntil.Load(key)
		if !loaded {
			actual, stored := s.openaiAccountRuntimeBlockUntil.LoadOrStore(key, blockUntil)
			if !stored {
				return generation, true
			}
			current = actual
		}

		currentUntil, ok := current.(time.Time)
		if !ok || currentUntil.IsZero() {
			if s.openaiAccountRuntimeBlockUntil.CompareAndSwap(key, current, blockUntil) {
				return generation, true
			}
			continue
		}
		if !blockUntil.After(currentUntil) {
			return generation, false
		}
		if s.openaiAccountRuntimeBlockUntil.CompareAndSwap(key, current, blockUntil) {
			return generation, true
		}
	}
}

func (s *OpenAIGatewayService) ClearAccountSchedulingBlock(accountID int64) {
	if s == nil || accountID <= 0 {
		return
	}
	publication, releasePublication := acquireGrokRuntimePublication(accountID)
	defer releasePublication()
	publication.mu.Lock()
	defer publication.mu.Unlock()
	publication.epoch++
	mu := s.openAIAccountRuntimeBlockLock(accountID)
	mu.Lock()
	defer mu.Unlock()
	s.openaiAccountRuntimeBlockUntil.Delete(accountID)
	s.openaiAccountRuntimeBlockUntil.Range(func(key, _ any) bool {
		if scoped, ok := key.(credentialRuntimeBlockKey); ok && scoped.accountID == accountID {
			s.openaiAccountRuntimeBlockUntil.Delete(key)
			s.openaiAccountRuntimeBlockGeneration.Store(key, s.openaiAccountRuntimeBlockSequence.Add(1))
		}
		return true
	})
	s.openaiOAuth429RetryStartedAt.Delete(accountID)
	s.openaiAccountRuntimeBlockGeneration.Store(accountID, s.openaiAccountRuntimeBlockSequence.Add(1))
	s.openaiAccountRuntimeBlockUntil.Range(func(key, _ any) bool {
		if grokKey, ok := key.(grokRuntimeOwnerKey); ok && grokKey.accountID == accountID {
			s.openaiAccountRuntimeBlockUntil.Delete(key)
			s.openaiAccountRuntimeBlockGeneration.Delete(key)
		}
		return true
	})
	s.openaiAccountRuntimeBlockGeneration.Range(func(key, _ any) bool {
		if grokKey, ok := key.(grokRuntimeOwnerKey); ok && grokKey.accountID == accountID {
			s.openaiAccountRuntimeBlockGeneration.Delete(key)
		}
		return true
	})
	clearGrokModelQuotaBlocks(accountID)
}

// Current-owner reads and writes also reclaim expired historical owner keys.
// Callers hold the account lock, so cleanup cannot race an in-flight rollback.
func (s *OpenAIGatewayService) cleanupGrokRuntimeOwnersLocked(accountID int64, now time.Time) {
	s.openaiAccountRuntimeBlockUntil.Range(func(key, value any) bool {
		owner, ok := key.(grokRuntimeOwnerKey)
		if !ok || owner.accountID != accountID {
			return true
		}
		until, valid := value.(time.Time)
		if !valid || !until.After(now) {
			s.openaiAccountRuntimeBlockUntil.Delete(key)
			s.openaiAccountRuntimeBlockGeneration.Delete(key)
		}
		return true
	})
	s.openaiAccountRuntimeBlockGeneration.Range(func(key, _ any) bool {
		if owner, ok := key.(grokRuntimeOwnerKey); ok && owner.accountID == accountID {
			if _, exists := s.openaiAccountRuntimeBlockUntil.Load(key); !exists {
				s.openaiAccountRuntimeBlockGeneration.Delete(key)
			}
		}
		return true
	})
}

func (s *OpenAIGatewayService) isOpenAIAccountRuntimeBlocked(account *Account) bool {
	if s == nil || !usesHTTP401CredentialFence(account) {
		return false
	}
	mu := s.openAIAccountRuntimeBlockLock(account.ID)
	mu.Lock()
	defer mu.Unlock()
	if account.IsGrok() {
		s.cleanupGrokRuntimeOwnersLocked(account.ID, time.Now())
	}
	key := openAIAccountRuntimeOwnerKey(account)
	value, ok := s.openaiAccountRuntimeBlockUntil.Load(key)
	if !ok {
		return false
	}
	cooldownUntil, ok := value.(time.Time)
	if !ok || cooldownUntil.IsZero() {
		s.openaiAccountRuntimeBlockUntil.Delete(key)
		s.openaiAccountRuntimeBlockGeneration.Store(key, s.openaiAccountRuntimeBlockSequence.Add(1))
		return false
	}
	if time.Now().Before(cooldownUntil) {
		return true
	}
	s.openaiAccountRuntimeBlockUntil.Delete(key)
	s.openaiAccountRuntimeBlockGeneration.Store(key, s.openaiAccountRuntimeBlockSequence.Add(1))
	return false
}

func (s *OpenAIGatewayService) getOpenAIAccountModelTransientState() *openAIAccountModelTransientState {
	if s == nil {
		return nil
	}
	s.openaiModelTransientOnce.Do(func() {
		if s.openaiModelTransient == nil {
			s.openaiModelTransient = newOpenAIAccountModelTransientState(openAIModelTransientDefaultMax)
		}
	})
	return s.openaiModelTransient
}

func canonicalOpenAIAccountSchedulingModel(account *Account, requestedModel string) string {
	model := strings.TrimSpace(requestedModel)
	if account == nil || model == "" {
		return model
	}
	if account.IsOpenAI() {
		return resolveOpenAIAccountUpstreamModelForRequest(account, model, false)
	}
	if mapped := strings.TrimSpace(account.GetMappedModel(model)); mapped != "" {
		return mapped
	}
	return model
}

func openAIAccountModelTransientModel(canonicalModel string) string {
	return normalizeOpenAIAccountModelTransientModel(canonicalModel)
}

func (s *OpenAIGatewayService) recordOpenAIAccountModelTransientFailure(account *Account, canonicalModel string, now time.Time) openAIAccountModelTransientDecision {
	if s == nil || account == nil {
		return openAIAccountModelTransientDecision{}
	}
	state := s.getOpenAIAccountModelTransientState()
	if state == nil {
		return openAIAccountModelTransientDecision{}
	}
	return state.recordFailure(account.ID, openAIAccountModelTransientModel(canonicalModel), runtimeRecoveryGeneration(account), now)
}

func (s *OpenAIGatewayService) clearOpenAIAccountModelTransientState(account *Account, model string) {
	state := s.getOpenAIAccountModelTransientState()
	if state == nil || account == nil {
		return
	}
	state.recordSuccess(account.ID, model, runtimeRecoveryGeneration(account))
}

func (s *OpenAIGatewayService) isOpenAIAccountModelRuntimeBlocked(account *Account, requestedModel string) bool {
	if s == nil || account == nil {
		return false
	}
	state := s.getOpenAIAccountModelTransientState()
	if state == nil {
		return false
	}
	canonicalModel := canonicalOpenAIAccountSchedulingModel(account, requestedModel)
	return state.isBlocked(account.ID, openAIAccountModelTransientModel(canonicalModel), runtimeRecoveryGeneration(account), time.Now())
}

func accountPersistedSchedulingCooldownActive(account *Account) bool {
	if account == nil {
		return false
	}
	now := time.Now()
	if account.TempUnschedulableUntil != nil && now.Before(*account.TempUnschedulableUntil) {
		return true
	}
	if account.RateLimitResetAt != nil && now.Before(*account.RateLimitResetAt) {
		return true
	}
	if account.OverloadUntil != nil && now.Before(*account.OverloadUntil) {
		return true
	}
	return false
}

type openAIAccountRuntimeBlockSnapshot struct {
	key        any
	until      time.Time
	generation uint64
	blocked    bool
}

func (s *OpenAIGatewayService) peekOpenAIAccountRuntimeBlock(account *Account) openAIAccountRuntimeBlockSnapshot {
	if s == nil || !usesHTTP401CredentialFence(account) {
		return openAIAccountRuntimeBlockSnapshot{}
	}
	mu := s.openAIAccountRuntimeBlockLock(account.ID)
	mu.Lock()
	defer mu.Unlock()
	if account.IsGrok() {
		s.cleanupGrokRuntimeOwnersLocked(account.ID, time.Now())
	}
	key := openAIAccountRuntimeOwnerKey(account)
	value, ok := s.openaiAccountRuntimeBlockUntil.Load(key)
	if !ok {
		return openAIAccountRuntimeBlockSnapshot{}
	}
	until, isTime := value.(time.Time)
	if !isTime || until.IsZero() || !time.Now().Before(until) {
		s.openaiAccountRuntimeBlockUntil.Delete(key)
		s.openaiOAuth429RetryStartedAt.Delete(account.ID)
		s.openaiAccountRuntimeBlockGeneration.Store(key, s.openaiAccountRuntimeBlockSequence.Add(1))
		return openAIAccountRuntimeBlockSnapshot{}
	}
	generation, _ := s.openaiAccountRuntimeBlockGeneration.Load(key)
	gen, _ := generation.(uint64)
	return openAIAccountRuntimeBlockSnapshot{key: key, until: until, generation: gen, blocked: true}
}

// clearOpenAIAccountRuntimeBlockIfUnchanged deletes the in-process account block
// only when generation and deadline are unchanged. A newer block installed after
// peek must be kept even if its deadline happens to match.
func (s *OpenAIGatewayService) clearOpenAIAccountRuntimeBlockIfUnchanged(accountID int64, snapshot openAIAccountRuntimeBlockSnapshot) {
	if s == nil || accountID <= 0 || !snapshot.blocked {
		return
	}
	mu := s.openAIAccountRuntimeBlockLock(accountID)
	mu.Lock()
	defer mu.Unlock()
	key := snapshot.key
	if key == nil {
		key = accountID
	}
	generation, ok := s.openaiAccountRuntimeBlockGeneration.Load(key)
	if !ok || generation != snapshot.generation {
		return
	}
	current, ok := s.openaiAccountRuntimeBlockUntil.Load(key)
	currentUntil, isTime := current.(time.Time)
	if !ok || !isTime || !currentUntil.Equal(snapshot.until) {
		return
	}
	s.openaiAccountRuntimeBlockUntil.Delete(key)
	s.openaiOAuth429RetryStartedAt.Delete(accountID)
	s.openaiAccountRuntimeBlockGeneration.Store(key, s.openaiAccountRuntimeBlockSequence.Add(1))
}

// isOpenAIAccountRequestRuntimeBlocked treats persisted cooldown fields on the
// scheduling Account as source of truth. When TempUnschedulableUntil,
// RateLimitResetAt, and OverloadUntil are all inactive, a stale local account
// block is dropped with generation+deadline CAS. Model-scoped transient blocks
// are left alone. This is fail-open if a DB write failed or the snapshot has
// not caught up yet: empty cooldown fields drop the local account-level block.
func (s *OpenAIGatewayService) isOpenAIAccountRequestRuntimeBlocked(account *Account, requestedModel string) bool {
	if s == nil {
		return false
	}
	if account != nil && account.IsGrok() {
		model := canonicalOpenAIAccountSchedulingModel(account, requestedModel)
		now := time.Now()
		if isGrokModelQuotaBlocked(account, model, now) || isGrokTeamModelRateLimited(account, model, now) {
			return true
		}
	}
	snapshot := s.peekOpenAIAccountRuntimeBlock(account)
	if snapshot.blocked {
		if accountPersistedSchedulingCooldownActive(account) {
			return true
		}
		s.clearOpenAIAccountRuntimeBlockIfUnchanged(account.ID, snapshot)
	}
	return s.isOpenAIAccountModelRuntimeBlocked(account, requestedModel)
}

func (s *OpenAIGatewayService) recordOpenAIOAuth429() {
	if s == nil {
		return
	}
	now := time.Now()
	windowStart := s.openaiOAuth429WindowStartUnixNano.Load()
	if windowStart == 0 || now.Sub(time.Unix(0, windowStart)) >= openAIOAuth429StormWindow {
		if s.openaiOAuth429WindowStartUnixNano.CompareAndSwap(windowStart, now.UnixNano()) {
			s.openaiOAuth429WindowCount.Store(1)
			return
		}
	}
	s.openaiOAuth429WindowCount.Add(1)
}

func (s *OpenAIGatewayService) ShouldStopOpenAIOAuth429Failover(account *Account, failoverErr *UpstreamFailoverError, failedSwitches int, state *OpenAIOAuth429FailoverState) bool {
	if failedSwitches < openAIOAuth429StormMaxAccountSwitches {
		return false
	}
	if state != nil && state.grokOAuth429FollowupPending {
		// The follow-up budget was armed by a Grok OAuth 429. Consume it on
		// any failing follow-up account, even if a mixed pool selected an API-key
		// account next.
		return true
	}
	if isGrokOAuthAccount(account) {
		if state == nil {
			// Preserve the old threshold for callers that have not adopted the
			// request-local state contract yet.
			return failoverErr.StatusCode == http.StatusTooManyRequests && failedSwitches >= 2
		}
		if failoverErr.StatusCode == http.StatusTooManyRequests {
			state.grokOAuth429FollowupPending = true
		}
		return false
	}
	if failoverErr.StatusCode != http.StatusTooManyRequests || !isOpenAIOAuthAccount(account) {
		return false
	}
	if failoverErr.streamUsageLimitReached {
		return false
	}
	// Each OpenAI OAuth candidate has already consumed its full same-account
	// retry window before reaching this switch point. A global storm is useful
	// telemetry, but must not prevent trying the bounded next-account budget.
	return failedSwitches >= openAIOAuth429MaxAccountAttempts
}
