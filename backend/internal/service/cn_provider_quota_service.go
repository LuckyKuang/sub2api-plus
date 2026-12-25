package service

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"math"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
	infraerrors "github.com/LuckyKuang/sub2api-plus/internal/pkg/errors"
	"github.com/tidwall/gjson"
	"golang.org/x/sync/singleflight"
)

// Coding Plan control requests use the provider's documented API-key, native
// OAuth or project-PAT authorization. Recognized windows become account.Extra
// observations for scheduling thresholds; unsupported observations stay unknown.
// Legacy API-key schemas remain separate from the official native OAuth schemas.
const (
	cnQuotaUpstreamTimeout = 15 * time.Second
	cnQuotaMaxBodyBytes    = 256 * 1024

	// Extra 快照键后缀（加 provider 前缀，如 kimi_5h_used_percent）。
	cnExtraSuffix5hUsed           = "5h_used_percent"
	cnExtraSuffix5hReset          = "5h_reset_at"
	cnExtraSuffixWeeklyUsed       = "weekly_used_percent"
	cnExtraSuffixWeeklyReset      = "weekly_reset_at"
	cnExtraSuffixMonthlyUsed      = "monthly_used_percent"
	cnExtraSuffixMonthlyReset     = "monthly_reset_at"
	cnExtraSuffixMonthlyCodeUsed  = "monthly_code_used_percent"
	cnExtraSuffixMonthlyCodeReset = "monthly_code_reset_at"
	cnExtraSuffixUsageUpdated     = "usage_updated_at"
)

// cnExtraKey 拼接 provider 维度的 extra 键。
func cnExtraKey(provider, suffix string) string { return provider + "_" + suffix }

// CNQuotaTier 表示一个滚动用量窗口档位（5h / weekly）。
type CNQuotaTier struct {
	Window      string  `json:"window"`              // "5h" | "weekly" | "monthly" | "monthly_code"
	UsedPercent float64 `json:"used_percent"`        // 已用百分比（0-100+，不做裁剪）
	Unlimited   bool    `json:"unlimited,omitempty"` // Unlimited windows have no utilization percentage.
	ResetAt     string  `json:"reset_at,omitempty"`  // RFC3339，空表示无重置时间
}

// CNProviderQuotaProbeResult 是 Coding Plan 额度探测的返回结构（管理端 + UI 消费）。
type CNProviderQuotaProbeResult struct {
	Provider        string        `json:"provider"`
	Source          string        `json:"source"`
	Success         bool          `json:"success"`
	CredentialValid bool          `json:"credential_valid"` // true only for a usable observation from the current owner
	Tiers           []CNQuotaTier `json:"tiers,omitempty"`
	PlanLevel       string        `json:"plan_level,omitempty"` // 智谱套餐等级
	StatusCode      int           `json:"status_code,omitempty"`
	FetchedAt       int64         `json:"fetched_at"`
	Persisted       bool          `json:"persisted"`
	Error           string        `json:"error,omitempty"`

	// Balance 为同一次探测得到的余额（Command Code 积分与窗口同源），其余供应商为空。
	Balance *CNProviderBalanceResult `json:"balance,omitempty"`
	// Start is a separate entitlement observation, not a coding quota window.
	StartPlan   *ZhipuStartPlanEntitlement `json:"start_plan,omitempty"`
	StepFunPlan *StepFunPlanUsage          `json:"stepfun_plan,omitempty"`
}

// CNProviderQuotaService 探测 Kimi / Zhipu / MiniMax Coding Plan、OpenCode Go、
// Command Code 与 Cline（ClinePass）的滚动窗口用量。
type CNProviderQuotaService struct {
	accountRepo             AccountRepository
	httpUpstream            HTTPUpstream
	cfg                     *config.Config
	flight                  singleflight.Group
	cnOAuthService          *CNOAuthService
	projectTokens           *ZhipuProjectTokenManager
	stepFunUsageInFlight    sync.Map
	claimStepFunUsageWindow func(context.Context, string, time.Duration) (bool, error)
}

// NewCNProviderQuotaService 构造 Coding Plan 额度探测服务。
func NewCNProviderQuotaService(
	accountRepo AccountRepository,
	_ ProxyRepository,
	httpUpstream HTTPUpstream,
	cfg *config.Config,
) *CNProviderQuotaService {
	return &CNProviderQuotaService{
		accountRepo:  accountRepo,
		httpUpstream: httpUpstream,
		cfg:          cfg,
	}
}

// QueryUsage 探测指定账号的 Coding Plan 滚动窗口用量并落 Extra 快照。
// 同一账号的并发探测会被 singleflight 合并。
func (s *CNProviderQuotaService) QueryUsage(ctx context.Context, accountID int64) (*CNProviderQuotaProbeResult, error) {
	account, err := s.loadCodingPlanAccount(ctx, accountID)
	if err != nil {
		return nil, err
	}
	if stepFunAPIKeyUsageMode(account) == stepFunUsageAutomatic {
		return nil, infraerrors.BadRequest("STEPFUN_USAGE_AUTO_ONLY", "Step Plan usage refreshes automatically after model calls")
	}
	return s.QueryUsageForAccount(ctx, account)
}

// QueryUsageForAccount 探测已加载账号（配额监控 fetcher 复用，避免二次 GetByID）。
// Native CN quota flights share only the same credential/proxy generation;
// compatible providers retain their own existing account-level contract.
func (s *CNProviderQuotaService) QueryUsageForAccount(ctx context.Context, account *Account) (*CNProviderQuotaProbeResult, error) {
	if s == nil || s.accountRepo == nil || s.httpUpstream == nil {
		return nil, infraerrors.New(http.StatusInternalServerError, "CN_QUOTA_NOT_CONFIGURED", "cn provider quota service is not configured")
	}
	if err := validateCodingPlanAccount(account); err != nil {
		return nil, err
	}
	if cnQuotaRequiresGeneration(account) && (account.CredentialGeneration != "" || account.CNQuotaGeneration != "") {
		return nil, infraerrors.New(http.StatusBadRequest, "CN_QUOTA_OWNER_INVALID", "quota request requires a hydrated credential owner")
	}
	account, err := snapshotCNControlAccount(account)
	if err != nil {
		return nil, err
	}
	owner, err := grokRequestOwnerFingerprint(account)
	if err != nil {
		return nil, err
	}
	key := "cn_quota:" + strconv.FormatInt(account.ID, 10) + ":" + owner + ":" + account.Status
	probeIdentityCtx := context.WithoutCancel(WithAccountOutboundIdentity(ctx, account))
	if isZhipuStartPlan(account) {
		key += ":" + startPlanIdentityGeneration(probeIdentityCtx, account)
	}
	resultCh := s.flight.DoChan(key, func() (any, error) {
		probeCtx, cancel := context.WithTimeout(probeIdentityCtx, cnQuotaUpstreamTimeout+5*time.Second)
		defer cancel()
		return s.queryUsageForAccount(probeCtx, account)
	})
	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case flightResult := <-resultCh:
		if flightResult.Err != nil {
			return nil, flightResult.Err
		}
		result, ok := flightResult.Val.(*CNProviderQuotaProbeResult)
		if !ok || result == nil {
			return nil, infraerrors.New(http.StatusInternalServerError, "CN_QUOTA_PROBE_RESULT_INVALID", "invalid cn provider quota probe result")
		}
		cloned := *result
		cloned.StartPlan = cloneStartPlanEntitlement(result.StartPlan)
		return &cloned, nil
	}
}

func (s *CNProviderQuotaService) queryUsageForAccount(ctx context.Context, account *Account) (*CNProviderQuotaProbeResult, error) {
	if isZhipuStartPlan(account) {
		return s.queryZhipuStartPlanUsage(ctx, account)
	}
	if usesZhipuProjectToken(account) {
		return s.queryZhipuProjectUsage(ctx, account)
	}
	if stepFunAPIKeyUsageMode(account) != "" {
		result, err := s.queryNativePlanUsage(ctx, account)
		if err != nil || !result.Success {
			// Store failure independently so the last successful observation remains visible.
			saveCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
			defer cancel()
			_, _ = persistCNControlExtra(saveCtx, s.accountRepo, account, map[string]any{
				stepFunUsageErrorExtraKey:           true,
				stepFunUsageErrorGenerationExtraKey: cnQuotaGeneration(account),
			})
		}
		if err != nil {
			return nil, infraerrors.New(http.StatusBadGateway, "STEPFUN_USAGE_UNAVAILABLE", "Step Plan usage request failed")
		}
		return result, nil
	}
	if account.IsDomesticOAuth() && (account.Platform == PlatformKimi || account.Platform == PlatformStepFun) {
		return s.queryNativePlanUsage(ctx, account)
	}
	provider := account.GetCodingPlanProvider()
	if provider == PlatformCommandCode {
		return s.queryCommandCodeUsage(ctx, account)
	}
	if provider == PlatformCline {
		return s.queryClineUsage(ctx, account)
	}
	if provider != PlatformKimi && provider != PlatformZhipu && provider != PlatformMiniMax && provider != PlatformOpenCodeGo {
		return nil, infraerrors.New(http.StatusBadRequest, "CN_QUOTA_NOT_CODING_PLAN", "account is not a kimi/zhipu/minimax coding plan or opencode go account")
	}

	nativeMiniMax := account.IsDomesticOAuth() && provider == PlatformMiniMax
	apiKey := strings.TrimSpace(account.GetCNAPIKey())
	if !nativeMiniMax && apiKey == "" {
		return nil, infraerrors.New(http.StatusBadRequest, "CN_QUOTA_NO_APIKEY", "account api_key is empty")
	}
	if nativeMiniMax && s.cnOAuthService == nil {
		return nil, NewProviderCredentialFailure("native_oauth_service_unavailable", nil)
	}
	baseURL := account.GetOpenAIBaseURL()
	var (
		targetURL  string
		authHeader string
		zhipuOrg   string
	)
	switch provider {
	case PlatformKimi:
		targetURL = kimiQuotaURL(baseURL)
		authHeader = "Bearer " + apiKey
	case PlatformOpenCodeGo:
		targetURL = openCodeGoQuotaURL(baseURL)
		authHeader = "Bearer " + apiKey
	case PlatformZhipu:
		targetURL = zhipuQuotaURL(baseURL)
		authHeader = apiKey // 智谱额度端点鉴权不加 Bearer 前缀
		// 团队版 GLM Coding Plan：额度端点需 ?type=2 + 组织/项目请求头，
		// 否则官方 API 回「当前用户不存在coding plan」。组织 ID 存在即视为
		// 团队版（个人版凭据不含该字段，走原个人版查询路径）。
		zhipuOrg = normalizeZhipuOrganizationID(account.GetCredential("zhipu_organization"))
		if zhipuOrg != "" {
			targetURL += "?type=2"
		}
	case PlatformMiniMax:
		targetURL = minimaxQuotaURL(baseURL)
		if nativeMiniMax {
			_, origin, originErr := miniMaxOAuthQuotaOrigins(account)
			if originErr != nil {
				return nil, originErr
			}
			targetURL = origin + miniMaxOAuthQuotaPath
		}
		authHeader = "Bearer " + apiKey
	}

	// 探测发起前过出站 URL 安全策略（与网关转发/Grok 探测同一套校验）：
	// 端点多由账号 base_url 衍生，不得把 API key 发往策略外主机。
	validatedURL, err := cnValidateProbeURL(s.cfg, targetURL)
	if err != nil {
		return nil, infraerrors.New(http.StatusForbidden, "CN_QUOTA_URL_REJECTED", err.Error())
	}
	targetURL = validatedURL

	if _, err := account.StrictProxyURL(); err != nil {
		return nil, err
	}
	callCtx, cancel := context.WithTimeout(WithHTTPUpstreamRedirectsDisabled(ctx), cnQuotaUpstreamTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(callCtx, http.MethodGet, targetURL, nil)
	if err != nil {
		return nil, infraerrors.Newf(http.StatusInternalServerError, "CN_QUOTA_REQUEST_BUILD_FAILED", "build request: %v", err)
	}
	req.Header.Set("Authorization", authHeader)
	req.Header.Set("Accept", "application/json")
	if provider == PlatformZhipu || provider == PlatformMiniMax {
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Accept-Language", "en-US,en")
		if zhipuOrg != "" {
			req.Header.Set("bigmodel-organization", zhipuOrg)
			if project := normalizeZhipuProjectID(account.GetCredential("zhipu_project")); project != "" {
				req.Header.Set("bigmodel-project", project)
			}
		}
	}
	// 探测与真实转发保持同一套账号级请求头覆写，避免探测通过但转发失败。
	account.ApplyHeaderOverrides(req.Context(), req.Header)

	queryOwner := account
	send := func(attempt *http.Request) (*http.Response, error) {
		queryOwner = cnQuotaRequestOwner(attempt, account)
		attemptProxy, err := requestCredentialOwnerProxyURL(attempt.Context(), queryOwner)
		if err != nil {
			return nil, err
		}
		return s.httpUpstream.Do(prepareIsolatedOutboundRequest(attempt, queryOwner), attemptProxy, account.ID, maxInt(account.Concurrency, 1))
	}
	var resp *http.Response
	switch {
	case nativeMiniMax:
		resp, queryOwner, err = s.roundTripMiniMaxOAuthQuota(callCtx, account)
	default:
		req.Header.Set("Authorization", authHeader)
		resp, err = send(req)
	}
	if err != nil {
		return nil, infraerrors.Newf(http.StatusBadGateway, "CN_QUOTA_REQUEST_FAILED", "upstream request failed: %v", err)
	}
	if resp == nil || resp.Body == nil {
		return nil, infraerrors.New(http.StatusBadGateway, "CN_QUOTA_RESPONSE_MISSING", "quota response is missing")
	}
	defer func() { _ = resp.Body.Close() }()
	bodyBytes, readErr := io.ReadAll(io.LimitReader(resp.Body, cnQuotaMaxBodyBytes+1))

	now := time.Now().UTC()
	result := &CNProviderQuotaProbeResult{
		Provider:   provider,
		Source:     "coding_plan",
		FetchedAt:  now.Unix(),
		StatusCode: resp.StatusCode,
	}
	if readErr != nil || len(bodyBytes) > cnQuotaMaxBodyBytes {
		result.Error = "Quota response unavailable: incomplete or oversized body"
		return result, nil
	}

	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		// 鉴权失败：不落快照（不覆盖之前的有效值），仅返回失败结果供前端提示。
		result.Error = fmt.Sprintf("Authentication failed (HTTP %d)", resp.StatusCode)
		return result, nil
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		result.Error = fmt.Sprintf("API error (HTTP %d): %s", resp.StatusCode, truncate(strings.TrimSpace(string(bodyBytes)), 240))
		return result, nil
	}
	if !json.Valid(bodyBytes) {
		result.Error = "Invalid quota response"
		return result, nil
	}

	// 智谱业务级错误（HTTP 2xx 但 success=false）。
	if provider == PlatformZhipu {
		if success := gjson.GetBytes(bodyBytes, "success"); success.Exists() && !success.Bool() {
			msg := strings.TrimSpace(gjson.GetBytes(bodyBytes, "msg").String())
			if msg == "" {
				msg = "unknown zhipu quota error"
			}
			result.Error = "API error: " + msg
			return result, nil
		}
	}

	if readErr != nil || len(bodyBytes) > cnQuotaMaxBodyBytes || !gjson.ValidBytes(bodyBytes) {
		result.Error = "Invalid quota response"
		return result, nil
	}
	var tiers []CNQuotaTier
	switch provider {
	case PlatformKimi:
		tiers = parseKimiUsageTiers(bodyBytes)
	case PlatformOpenCodeGo:
		tiers = parseOpenCodeGoUsageTiers(bodyBytes)
		result.PlanLevel = "OpenCode Go"
	case PlatformZhipu:
		tiers = parseZhipuTokenTiers(gjson.GetBytes(bodyBytes, "data"))
		result.PlanLevel = strings.TrimSpace(gjson.GetBytes(bodyBytes, "data.level").String())
	case PlatformMiniMax:
		if status := gjson.GetBytes(bodyBytes, "base_resp.status_code"); status.Exists() && status.Int() != 0 {
			msg := strings.TrimSpace(gjson.GetBytes(bodyBytes, "base_resp.status_msg").String())
			if msg == "" {
				msg = "unknown minimax quota error"
			}
			result.Error = fmt.Sprintf("API error (%d): %s", status.Int(), msg)
			return result, nil
		}
		if nativeMiniMax {
			tiers = parseMiniMaxOAuthUsageTiers(bodyBytes)
		} else {
			tiers = parseMiniMaxUsageTiers(bodyBytes)
		}
		result.PlanLevel = strings.TrimSpace(gjson.GetBytes(bodyBytes, "current_subscribe_title").String())
	}
	if len(tiers) == 0 {
		result.Error = "No recognized quota windows in response"
		return result, nil
	}
	result.Tiers = tiers
	result.CredentialValid = true

	updates := cnQuotaSnapshotExtraUpdates(provider, tiers, now)
	if cnQuotaRequiresGeneration(queryOwner) {
		cnQuotaBoundExtraUpdates(queryOwner, updates)
	}
	result.Persisted, err = persistCNControlExtra(ctx, s.accountRepo, queryOwner, updates)
	if err != nil || !result.Persisted {
		slog.Warn("cn_quota_persist_failed", "account_id", account.ID, "provider", provider, "error", err)
		result.Error = "Quota owner changed or snapshot persistence unavailable"
		result.CredentialValid = false
		return result, nil
	}
	result.Success = true
	return result, nil
}

func (s *CNProviderQuotaService) loadCodingPlanAccount(ctx context.Context, accountID int64) (*Account, error) {
	account, err := s.accountRepo.GetByID(ctx, accountID)
	if err != nil {
		return nil, infraerrors.Newf(http.StatusNotFound, "CN_QUOTA_ACCOUNT_NOT_FOUND", "account not found: %v", err)
	}
	if err := validateCodingPlanAccount(account); err != nil {
		return nil, err
	}
	return account, nil
}

// validateCodingPlanAccount 加载后的非 DB 校验（ForAccount 入口同样复用，
// 保证直传 account 也不绕过平台/模式检查）。
func validateCodingPlanAccount(account *Account) error {
	if account == nil {
		return infraerrors.New(http.StatusNotFound, "CN_QUOTA_ACCOUNT_NOT_FOUND", "account not found")
	}
	if account.Platform == PlatformStepFun {
		if !stepFunOAuthPlanUsageSupported(account) && stepFunAPIKeyUsageMode(account) == "" {
			return infraerrors.New(http.StatusBadRequest, "CN_QUOTA_NOT_CODING_PLAN", "StepFun usage requires Plan OAuth or a configured official China Step Plan API key")
		}
		return nil
	}
	if isZhipuStartPlan(account) {
		return nil
	}
	if account.IsOpenCodeGoPlan() {
		return nil
	}
	if account.IsCommandCode() {
		if !account.commandCodeUsageSupported() {
			return infraerrors.New(http.StatusBadRequest, "CN_QUOTA_NOT_CODING_PLAN", "command code usage is only available for api key accounts on the official host")
		}
		return nil
	}
	if account.IsCline() {
		if !account.clineAccountAPISupported() {
			return infraerrors.New(http.StatusBadRequest, "CN_QUOTA_NOT_CODING_PLAN", "cline usage is only available for api key accounts on the official host")
		}
		return nil
	}
	if account.IsOpenCodeGo() {
		return infraerrors.New(http.StatusBadRequest, "CN_QUOTA_NOT_CODING_PLAN", "opencode zen accounts have no subscription quota window")
	}
	if !account.IsCNProvider() {
		return infraerrors.New(http.StatusBadRequest, "CN_QUOTA_INVALID_PLATFORM", "account is not a CN provider account")
	}
	if !account.IsCodingPlan() {
		return infraerrors.New(http.StatusBadRequest, "CN_QUOTA_NOT_CODING_PLAN", "account is not a coding plan account")
	}
	return nil
}

// normalizeZhipuPrefixedID adds a team identifier's required prefix exactly
// once. Empty and prefix-only values stay empty so they cannot select the team
// endpoint or produce bogus organization/project headers.
func normalizeZhipuPrefixedID(raw, prefix string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	if len(trimmed) >= len(prefix) && strings.EqualFold(trimmed[:len(prefix)], prefix) {
		rest := strings.TrimSpace(trimmed[len(prefix):])
		if rest == "" {
			return ""
		}
		return prefix + rest
	}
	return prefix + trimmed
}

func normalizeZhipuOrganizationID(raw string) string {
	return normalizeZhipuPrefixedID(raw, "org-")
}

func normalizeZhipuProjectID(raw string) string {
	return normalizeZhipuPrefixedID(raw, "proj_")
}

// zhipuQuotaURL 根据 base_url 解析智谱额度端点（与数据面推理域名同主机）。
func zhipuQuotaURL(baseURL string) string {
	host := zhipuQuotaHost(baseURL)
	if host == "" {
		return ""
	}
	return host + "/api/monitor/usage/quota/limit"
}

// kimiQuotaURL 根据 base_url 解析 Kimi For Coding 额度端点。
// cc-switch query_kimi 固定探测 https://api.kimi.com/coding/v1/usages
// （实测 /coding/usages 无 /v1 → 404）。coding/v1（CC 协议默认）与
// coding（Anthropic 协议默认）两种 base 统一剥掉尾部后拼回 /v1/usages，
// 协议切换不影响额度探测端点。
func kimiQuotaURL(baseURL string) string {
	base := strings.TrimSuffix(strings.TrimRight(baseURL, "/"), "/v1")
	return base + "/v1/usages"
}

// miniMaxQuotaHost accepts only official HTTPS inference hosts. Never infer
// credential ownership from userinfo, paths, queries, or a domain substring.
func miniMaxQuotaHost(baseURL string) string {
	u, err := url.Parse(strings.TrimSpace(baseURL))
	if err != nil || !strings.EqualFold(u.Scheme, "https") || u.User != nil || (u.Port() != "" && u.Port() != "443") {
		return ""
	}
	switch strings.ToLower(u.Hostname()) {
	case "api.minimax.cn":
		return "https://api.minimax.cn"
	case "api.minimax.io":
		return "https://api.minimax.io"
	case "api.minimaxi.com", "api.minimax.com":
		return "https://api.minimaxi.com"
	default:
		return ""
	}
}

func minimaxQuotaURL(baseURL string) string {
	if isMiniMaxCNBaseURL(baseURL) {
		return "https://api.minimax.cn/backend/account/token_plan/remains_percent"
	}
	host := miniMaxQuotaHost(baseURL)
	if host == "" {
		return ""
	}
	return host + "/v1/api/openplatform/coding_plan/remains"
}

func zhipuQuotaHost(baseURL string) string {
	u, err := url.Parse(strings.TrimSpace(baseURL))
	if err != nil || !strings.EqualFold(u.Scheme, "https") || u.User != nil || (u.Port() != "" && u.Port() != "443") {
		return ""
	}
	switch strings.ToLower(u.Hostname()) {
	case "open.bigmodel.cn":
		return "https://open.bigmodel.cn"
	case "api.z.ai":
		return "https://api.z.ai"
	default:
		return ""
	}
}

// parseKimiUsageTiers accepts native managed OAuth usage ratios (including
// independent monthly total/code limits) and the API-key usage response.
//
// Kimi 目前并存两种套餐形态：
//
//   - 老套餐（5h + 7d）：limits[].detail.{limit,remaining,resetTime} → 5h
//     （取首个 detail），顶层 usage.{limit,remaining,resetTime} → 周窗口，
//     utilization = (limit-remaining)/limit*100。
//   - 新套餐（5h + 月度）：不再有顶层 usage，改由 usages.limit_5h /
//     usages.limit_7d / usages.limit_month_total / usages.limit_month_code
//     以 used_ratio（0-1）+ reset_time 上报。limit_month_total 与
//     limit_month_code 是两个**独立**的限流窗口，各自保留用量与重置时间；
//     合并会掩盖另一个窗口仍在耗尽的事实。
//
// 5h 的取值顺序是「limits[].detail 的绝对计数」优先，usages.limit_5h 仅在其
// 缺失或不可解析时补位，避免同一窗口产出两档；周窗口用 usages.limit_7d，
// 顶层 usage 只在老套餐没有 ratios 时兜底。used_ratio 的可信上限为 10
// （=1000%）：更大的值通常是把百分数直接塞进比例字段，按畸形丢弃。
func parseKimiUsageTiers(body []byte) []CNQuotaTier {
	if !json.Valid(body) {
		return nil
	}
	var tiers []CNQuotaTier
	// Native Code ratios 与老 API-key schema 共用同一条解析路径：usages 提供
	// 0-1 比例，limits[].detail 提供绝对计数（对 5h 更精确，优先采用）。
	// A zero/missing denominator cannot establish a percentage. Keep the
	// window unknown, rather than inventing a fresh zero utilization.

	hasFiveHour := false
	if limits := gjson.GetBytes(body, "limits"); limits.IsArray() {
		limits.ForEach(func(_, item gjson.Result) bool {
			detail := item.Get("detail")
			if !detail.Exists() {
				return true
			}
			// 字段节点存在不等于数值可信：limit/remaining 必须可解析、limit>0、
			// remaining 落在 [0, limit]，否则跳过该条（`{"detail":{}}` 或 limit=0
			// 不能产出一个「已用 0%」的伪窗口，那会掩盖真实的额度耗尽状态）。
			limit, okLimit := cnParseF64(detail.Get("limit").Value())
			remaining, okRemaining := cnParseF64(detail.Get("remaining").Value())
			if !okLimit || !okRemaining || limit <= 0 || remaining < 0 || remaining > limit {
				return true
			}
			util := (limit - remaining) / limit * 100
			tiers = append(tiers, CNQuotaTier{
				Window:      "5h",
				UsedPercent: util,
				ResetAt:     cnNormalizeResetTime(detail.Get("resetTime").Value()),
			})
			hasFiveHour = true
			return false // 取首个有效 detail 作为 5h 窗口
		})
	}
	if !hasFiveHour {
		if tier, ok := kimiUsedRatioTier(body, "limit_5h", "5h"); ok {
			tiers = append(tiers, tier)
			hasFiveHour = true
		}
	}

	// 周窗口：usages.limit_7d 优先，顶层 usage（老套餐单数）兜底。
	if tier, ok := kimiUsedRatioTier(body, "limit_7d", "weekly"); ok {
		tiers = append(tiers, tier)
	} else if usage := gjson.GetBytes(body, "usage"); usage.Exists() {
		limit, okLimit := cnParseF64(usage.Get("limit").Value())
		remaining, okRemaining := cnParseF64(usage.Get("remaining").Value())
		if okLimit && okRemaining && limit > 0 && remaining >= 0 && remaining <= limit {
			tiers = append(tiers, CNQuotaTier{
				Window:      "weekly",
				UsedPercent: (limit - remaining) / limit * 100,
				ResetAt:     cnNormalizeResetTime(usage.Get("resetTime").Value()),
			})
		}
	}

	// 月度限额（新套餐）：total 与 code 是两个**独立**的限流窗口，各自独立上报，
	// 任一耗尽都会限流；合并成一个窗口会隐藏另一个窗口的恢复时间。
	if tier, ok := kimiUsedRatioTier(body, "limit_month_total", "monthly"); ok {
		tiers = append(tiers, tier)
	}
	if tier, ok := kimiUsedRatioTier(body, "limit_month_code", "monthly_code"); ok {
		tiers = append(tiers, tier)
	}

	return tiers
}

// kimiUsedRatioTier 解析 usages.<key>.{used_ratio,reset_time} 为窗口档位。
// used_ratio 是 0-1 比例，输出换算为百分比；键缺失、不可解析或越界返回 false。
func kimiUsedRatioTier(body []byte, key, window string) (CNQuotaTier, bool) {
	node := gjson.GetBytes(body, "usages."+key)
	if !node.Exists() {
		return CNQuotaTier{}, false
	}
	ratioNode := node.Get("used_ratio")
	if !ratioNode.Exists() {
		return CNQuotaTier{}, false
	}
	ratio, ok := cnParseF64(ratioNode.Value())
	if !ok {
		return CNQuotaTier{}, false
	}
	// 必须是可信的比例：负值、NaN/Inf 不可信；把百分数直接塞进 used_ratio
	// （例如 65）会算出 6500%，同样丢弃。轻微超额（如 1.1 = 110%）是真实的
	// 超用观测，必须保留，因此上限取 10 而不是 1。
	if ratio < 0 || ratio > 10 || math.IsNaN(ratio) || math.IsInf(ratio, 0) {
		return CNQuotaTier{}, false
	}
	return CNQuotaTier{
		Window:      window,
		UsedPercent: ratio * 100,
		ResetAt:     cnNormalizeResetTime(node.Get("reset_time").Value()),
	}, true
}

// parseMiniMaxUsageTiers 解析 MiniMax Token Plan / Coding Plan remains 响应。
//
// 只取 general 额度池。新版 M Plan 直接提供已用百分比，旧版提供剩余百分比。
func parseMiniMaxUsageTiers(body []byte) []CNQuotaTier {
	remains := gjson.GetBytes(body, "model_remains")
	if !remains.IsArray() {
		return nil
	}
	var general gjson.Result
	remains.ForEach(func(_, item gjson.Result) bool {
		if strings.EqualFold(strings.TrimSpace(item.Get("model_name").String()), "general") {
			general = item
			return false
		}
		return true
	})
	if !general.Exists() {
		return nil
	}

	var tiers []CNQuotaTier
	if used, ok := miniMaxWindowUsage(general, "current_interval"); ok {
		tiers = append(tiers, CNQuotaTier{
			Window:      "5h",
			UsedPercent: used,
			ResetAt:     minimaxResetTime(general.Get("end_time")),
		})
	}
	if used, ok := miniMaxWindowUsage(general, "current_weekly"); ok {
		tiers = append(tiers, CNQuotaTier{
			Window:      "weekly",
			UsedPercent: used,
			ResetAt:     minimaxResetTime(general.Get("weekly_end_time")),
		})
	}
	return tiers
}

func miniMaxWindowUsage(general gjson.Result, prefix string) (float64, bool) {
	status := general.Get(prefix + "_status").Int()
	// 1 = active, 2 = exhausted, 3 = no limit. Legacy interval data can
	// omit its status, while the weekly pool requires an explicit status.
	if status == 2 {
		return 100, true
	}
	if status == 3 || (prefix == "current_weekly" && status != 1) {
		return 0, false
	}
	if raw := general.Get(prefix + "_used_percent"); raw.Exists() {
		used, ok := cnParseF64(strings.TrimSuffix(strings.TrimSpace(raw.String()), "%"))
		return used, ok && used >= 0 && used <= 100
	}
	remaining, ok := cnParseF64(general.Get(prefix + "_remaining_percent").Value())
	if !ok {
		return 0, false
	}
	return math.Max(0, 100-remaining), true
}

func minimaxResetTime(v gjson.Result) string {
	if !v.Exists() {
		return ""
	}
	ms := v.Int()
	if ms <= 0 {
		return cnNormalizeResetTime(v.Value())
	}
	if ms < 1_000_000_000_000 {
		return time.Unix(ms, 0).UTC().Format(time.RFC3339)
	}
	return time.UnixMilli(ms).UTC().Format(time.RFC3339)
}

// cnZhipuWindow 标识智谱额度条目（TOKENS_LIMIT / CREDIT_LIMIT）所属窗口。
type cnZhipuWindow int

const (
	cnZhipuWindowUnknown cnZhipuWindow = iota
	cnZhipuWindow5h
	cnZhipuWindowWeekly
)

// classifyZhipuWindowUnit 按 unit 字段判定窗口类型（3=5h，6=weekly）。
// unit 缺失或未识别时返回 Unknown，由调用方走 reset 时间启发式兜底。
func classifyZhipuWindowUnit(unit int64) cnZhipuWindow {
	switch unit {
	case 3:
		return cnZhipuWindow5h
	case 6:
		return cnZhipuWindowWeekly
	default:
		return cnZhipuWindowUnknown
	}
}

// parseZhipuTokenTiers 解析智谱额度响应 data.limits 为 5h + weekly 两档。
//
// 分类优先级（对齐 cc-switch parse_zhipu_token_tiers，issue #3036）：
//  1. 显式 unit 字段（3=5h / 6=weekly）——不能用 reset 排序代替，周期末尾
//     周窗口会比 5h 更早重置，时间排序必然标反。
//  2. unit 缺失/未识别：无 nextResetTime 的条目优先归 5h（0% 状态下 5h 桶可能
//     没有 reset），其余按 reset 升序依次填入仍空缺的槽位。
//
// CREDIT_LIMIT（信用额度）与 TOKENS_LIMIT（token 窗口）度量不同：两者同时返回时
// 只让 TOKENS_LIMIT 参与 5h/weekly 槽位竞争，避免信用额度百分比污染阈值停调
// 快照；仅当无任何 TOKENS_LIMIT 条目时才降级用 CREDIT_LIMIT 展示 —— 此时
// CREDIT_LIMIT 同样按 unit 分类（它也携带 unit），不依赖 reset 时间排序。
// 老套餐只回 1 条 TOKENS_LIMIT，自然降级为仅 5h；新套餐回 2 条。
func parseZhipuTokenTiers(data gjson.Result) []CNQuotaTier {
	type entry struct {
		resetMs    int64
		hasReset   bool
		percentage float64
		resetISO   string
		unit       int64
	}
	var (
		fiveHour     entry
		fiveHourSet  bool
		weekly       entry
		weeklySet    bool
		unclassified []entry
	)

	classify := func(unit int64, e entry) {
		switch classifyZhipuWindowUnit(unit) {
		case cnZhipuWindow5h:
			if !fiveHourSet {
				fiveHour, fiveHourSet = e, true
			} else {
				unclassified = append(unclassified, e)
			}
		case cnZhipuWindowWeekly:
			if !weeklySet {
				weekly, weeklySet = e, true
			} else {
				unclassified = append(unclassified, e)
			}
		default:
			unclassified = append(unclassified, e)
		}
	}
	var creditFallback []entry
	hasTokensLimit := false

	data.Get("limits").ForEach(func(_, item gjson.Result) bool {
		limitType := strings.ToUpper(strings.TrimSpace(item.Get("type").String()))
		if limitType != "TOKENS_LIMIT" && limitType != "CREDIT_LIMIT" {
			return true
		}
		// TOKENS_LIMIT 只要出现过，就不再降级使用 CREDIT_LIMIT 展示额度：
		// 两者同时返回时后者只是同一额度的换算视图。
		if limitType == "TOKENS_LIMIT" {
			hasTokensLimit = true
		}
		// percentage 缺失/非数字/NaN 时不能默认 0：那会产出一个「已用 0%」的
		// 合法窗口，既掩盖真实耗尽状态，也会被缺席清理当成有效快照落库。
		// 超过 100 是上游真实超用（Plus 保留该观测），不做截断也不丢弃。
		percentage, okPercentage := cnParseF64(item.Get("percentage").Value())
		if !okPercentage || percentage < 0 {
			return true
		}
		var (
			resetMs  int64
			hasReset bool
			resetISO string
		)
		if nr := item.Get("nextResetTime"); nr.Exists() {
			switch nr.Type {
			case gjson.Number:
				resetMs = nr.Int()
				hasReset = resetMs > 0
				resetISO = cnMillisToRFC3339(resetMs)
			case gjson.String:
				resetISO = cnNormalizeResetTime(nr.String())
				hasReset = resetISO != ""
			}
		}
		e := entry{resetMs: resetMs, hasReset: hasReset, percentage: percentage, resetISO: resetISO, unit: item.Get("unit").Int()}
		if limitType == "TOKENS_LIMIT" {
			classify(e.unit, e)
		} else {
			creditFallback = append(creditFallback, e)
		}
		return true
	})

	// 无任何 TOKENS_LIMIT 条目（部分套餐只报信用额度）：降级用 CREDIT_LIMIT 展示。
	// CREDIT_LIMIT 条目同样带 unit（3=5h / 6=weekly；实测 GLM Coding Plan 两条窗口
	// 都是 CREDIT_LIMIT），必须和 TOKENS_LIMIT 一样先按 unit 显式分类 —— 否则会退化
	// 成 reset 时间启发式，而周期末尾周窗口比 5h 更早重置，时间排序必然把两档标反。
	if !hasTokensLimit {
		for _, e := range creditFallback {
			if classifyZhipuWindowUnit(e.unit) != cnZhipuWindowUnknown {
				classify(e.unit, e)
				continue
			}
			unclassified = append(unclassified, e)
		}
	}

	// 无 reset 的条目排前，再按 reset 升序，依次填入仍空缺的槽位。
	sort.SliceStable(unclassified, func(i, j int) bool {
		if unclassified[i].hasReset != unclassified[j].hasReset {
			return !unclassified[i].hasReset
		}
		return unclassified[i].resetMs < unclassified[j].resetMs
	})
	for _, e := range unclassified {
		switch {
		case !fiveHourSet:
			fiveHour, fiveHourSet = e, true
		case !weeklySet:
			weekly, weeklySet = e, true
		}
	}

	var tiers []CNQuotaTier
	if fiveHourSet {
		tiers = append(tiers, CNQuotaTier{Window: "5h", UsedPercent: fiveHour.percentage, ResetAt: fiveHour.resetISO})
	}
	if weeklySet {
		tiers = append(tiers, CNQuotaTier{Window: "weekly", UsedPercent: weekly.percentage, ResetAt: weekly.resetISO})
	}
	return tiers
}

// cnQuotaExtraUpdates merges observed tiers. Multi-endpoint controls decide
// separately whether a failed endpoint leaves an existing window untouched.
func cnQuotaExtraUpdates(provider string, tiers []CNQuotaTier, now time.Time) map[string]any {
	updates := map[string]any{
		cnExtraKey(provider, cnExtraSuffixUsageUpdated): now.Format(time.RFC3339),
	}
	for _, t := range tiers {
		if t.Unlimited {
			updates[cnExtraKey(provider, t.Window+"_unlimited")] = true
			continue
		}
		switch t.Window {
		case "5h":
			updates[cnExtraKey(provider, cnExtraSuffix5hUsed)] = t.UsedPercent
			if t.ResetAt != "" {
				updates[cnExtraKey(provider, cnExtraSuffix5hReset)] = t.ResetAt
			}
		case "weekly":
			updates[cnExtraKey(provider, cnExtraSuffixWeeklyUsed)] = t.UsedPercent
			if t.ResetAt != "" {
				updates[cnExtraKey(provider, cnExtraSuffixWeeklyReset)] = t.ResetAt
			}
		case "monthly":
			updates[cnExtraKey(provider, cnExtraSuffixMonthlyUsed)] = t.UsedPercent
			if t.ResetAt != "" {
				updates[cnExtraKey(provider, cnExtraSuffixMonthlyReset)] = t.ResetAt
			}
		case "monthly_code":
			updates[cnExtraKey(provider, cnExtraSuffixMonthlyCodeUsed)] = t.UsedPercent
			if t.ResetAt != "" {
				updates[cnExtraKey(provider, cnExtraSuffixMonthlyCodeReset)] = t.ResetAt
			}
		}
	}
	// A newly observed Kimi window without a reset must not inherit the old
	// generation's future reset and become eligible for a false quota pause.
	if provider == PlatformKimi {
		for _, tier := range tiers {
			if tier.Window == "5h" || tier.Window == "weekly" || tier.Window == "monthly" || tier.Window == "monthly_code" {
				updates[cnExtraKey(provider, tier.Window+"_reset_at")] = tier.ResetAt
			}
		}
	}
	return updates
}

// A complete single-response snapshot clears unobserved windows and resets
// before advancing its shared timestamp. This differs from an independently
// failed endpoint in a multi-request control flow.
func cnQuotaSnapshotExtraUpdates(provider string, tiers []CNQuotaTier, now time.Time) map[string]any {
	updates := make(map[string]any)
	for _, suffix := range []string{cnExtraSuffix5hUsed, cnExtraSuffix5hReset, cnExtraSuffixWeeklyUsed, cnExtraSuffixWeeklyReset, cnExtraSuffixMonthlyUsed, cnExtraSuffixMonthlyReset, cnExtraSuffixMonthlyCodeUsed, cnExtraSuffixMonthlyCodeReset} {
		updates[cnExtraKey(provider, suffix)] = nil
	}
	for key, value := range cnQuotaExtraUpdates(provider, tiers, now) {
		// An empty reset clears a previous incremental observation, but a
		// complete snapshot records this value as unknown like absent windows.
		if reset, ok := value.(string); ok && reset == "" && strings.HasSuffix(key, "_reset_at") {
			value = nil
		}
		updates[key] = value
	}
	return updates
}

// parseOpenCodeGoUsageTiers 解析 OpenCode Go GET /usage 响应。
//
// 结构对齐 cc-switch extractor：
//
//	{ "usage": { "rolling": {percent, resetsAt}, "weekly": {...}, "monthly": {...} } }
//
// percent 为已用百分比（0-100）；rolling 映射为 5h 窗口。
func parseOpenCodeGoUsageTiers(body []byte) []CNQuotaTier {
	usage := gjson.GetBytes(body, "usage")
	if !usage.Exists() {
		return nil
	}
	var tiers []CNQuotaTier
	for _, item := range []struct {
		key    string
		window string
	}{
		{key: "rolling", window: "5h"},
		{key: "weekly", window: "weekly"},
		{key: "monthly", window: "monthly"},
	} {
		node := usage.Get(item.key)
		if !node.Exists() {
			continue
		}
		percentNode := node.Get("percent")
		if !percentNode.Exists() {
			continue
		}
		used, ok := cnParseF64(percentNode.Value())
		if !ok {
			continue
		}
		if used < 0 {
			used = 0
		}
		tiers = append(tiers, CNQuotaTier{
			Window:      item.window,
			UsedPercent: used,
			ResetAt:     cnNormalizeResetTime(node.Get("resetsAt").Value()),
		})
	}
	return tiers
}

// cnParseF64 把 JSON 数值或字符串解析为 float64（兼容 "100" 与 100）。
func cnParseF64(raw any) (float64, bool) {
	var value float64
	switch v := raw.(type) {
	case float64:
		value = v
	case float32:
		value = float64(v)
	case int:
		value = float64(v)
	case int64:
		value = float64(v)
	case json.Number:
		f, err := v.Float64()
		if err != nil {
			return 0, false
		}
		value = f
	case string:
		f, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
		if err != nil {
			return 0, false
		}
		value = f
	default:
		return 0, false
	}
	// strconv.ParseFloat 接受 "NaN"/"Inf"，JSON 的 1e999 也会得到 +Inf；
	// 这类值参与百分比与阈值比较会让停调判定失效，一律视为不可解析。
	if math.IsNaN(value) || math.IsInf(value, 0) {
		return 0, false
	}
	return value, true
}

// cnNormalizeResetTime 把上游重置时间（ISO8601 字符串 / 秒级 / 毫秒级数字）归一化为
// RFC3339 字符串；无法识别或非正时间戳返回空串。
func cnNormalizeResetTime(raw any) string {
	switch v := raw.(type) {
	case string:
		s := strings.TrimSpace(v)
		if s == "" {
			return ""
		}
		if ts, err := parseSchedulingTime(s); err == nil {
			return ts.UTC().Format(time.RFC3339)
		}
		return ""
	case float64:
		return cnMillisToRFC3339(int64(v))
	case int:
		return cnMillisToRFC3339(int64(v))
	case int64:
		return cnMillisToRFC3339(v)
	case json.Number:
		if n, err := v.Int64(); err == nil {
			return cnMillisToRFC3339(n)
		}
		return ""
	default:
		return ""
	}
}

// cnMillisToRFC3339 把秒级（<1e12）或毫秒级时间戳转为 RFC3339 字符串；非正返回空串。
func cnMillisToRFC3339(n int64) string {
	if n <= 0 {
		return ""
	}
	var ms int64
	if n < 1_000_000_000_000 {
		ms = n * 1000
	} else {
		ms = n
	}
	return time.UnixMilli(ms).UTC().Format(time.RFC3339)
}
