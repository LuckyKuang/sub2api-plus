package service

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"net/http"
	"reflect"
	"strconv"
	"strings"
	"time"

	dbent "github.com/LuckyKuang/sub2api-plus/ent"
	"github.com/LuckyKuang/sub2api-plus/internal/config"
	infraerrors "github.com/LuckyKuang/sub2api-plus/internal/pkg/errors"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/logger"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/pagination"
)

// Account management implementations
func (s *adminServiceImpl) ListAccounts(ctx context.Context, page, pageSize int, platform, accountType, status, search string, groupID int64, privacyMode string, sortBy, sortOrder string) ([]Account, int64, error) {
	if groupID > 0 {
		if err := s.ValidateAccountGroupBindings(ctx, []int64{groupID}); err != nil {
			return nil, 0, err
		}
	}
	params := pagination.PaginationParams{Page: page, PageSize: pageSize, SortBy: sortBy, SortOrder: sortOrder}
	accounts, result, err := s.accountRepo.ListWithFilters(ctx, params, platform, accountType, status, search, groupID, privacyMode)
	if err != nil {
		return nil, 0, err
	}
	return accounts, result.Total, nil
}

func (s *adminServiceImpl) ListAccountsForSchedulerScoreFilter(ctx context.Context, platform, accountType, status, search string, groupID int64, privacyMode string) ([]Account, error) {
	if s == nil || s.accountRepo == nil {
		return nil, nil
	}
	return s.accountRepo.ListAllWithFilters(ctx, platform, accountType, status, search, groupID, privacyMode)
}

func (s *adminServiceImpl) ListOpenAISchedulableAccountsForSchedulerScore(ctx context.Context, groupID *int64) ([]Account, error) {
	if s == nil || s.accountRepo == nil {
		return nil, nil
	}
	if groupID != nil {
		return s.accountRepo.ListSchedulableByGroupIDAndPlatform(ctx, *groupID, PlatformOpenAI)
	}
	return s.accountRepo.ListSchedulableUngroupedByPlatform(ctx, PlatformOpenAI)
}

func (s *adminServiceImpl) GetAccount(ctx context.Context, id int64) (*Account, error) {
	return s.accountRepo.GetByID(ctx, id)
}

func (s *adminServiceImpl) GetAccountsByIDs(ctx context.Context, ids []int64) ([]*Account, error) {
	if len(ids) == 0 {
		return []*Account{}, nil
	}

	accounts, err := s.accountRepo.GetByIDs(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("failed to get accounts by IDs: %w", err)
	}

	return accounts, nil
}

const maxAccountNameRunes = 100
const duplicateAccountOperationIDExtraKey = "duplicate_operation_id"

func duplicateAccountName(sourceName string) string {
	const suffix = " (Copy)"
	nameRunes := []rune(strings.TrimSpace(sourceName))
	maxBaseRunes := maxAccountNameRunes - len([]rune(suffix))
	if len(nameRunes) > maxBaseRunes {
		nameRunes = nameRunes[:maxBaseRunes]
	}
	return string(nameRunes) + suffix
}

func cloneAccountJSONMap(value map[string]any) (map[string]any, error) {
	if value == nil {
		return nil, nil
	}
	payload, err := json.Marshal(value)
	if err != nil {
		return nil, err
	}
	cloned := make(map[string]any, len(value))
	if err := json.Unmarshal(payload, &cloned); err != nil {
		return nil, err
	}
	return cloned, nil
}

var duplicateAccountDiscardedExtraKeys = map[string]struct{}{
	// A retry identity belongs to the operation that created one copy, not to later copies.
	duplicateAccountOperationIDExtraKey: {},
	// External sync identity belongs to one local account only.
	"crs_account_id": {},
	"crs_kind":       {},
	"crs_synced_at":  {},
	// Local quota usage and derived window timestamps must start fresh.
	"quota_used":            {},
	"quota_daily_used":      {},
	"quota_weekly_used":     {},
	"quota_daily_start":     {},
	"quota_weekly_start":    {},
	"quota_daily_reset_at":  {},
	"quota_weekly_reset_at": {},
	// Provider observations, capability probes, and transient scheduling state.
	RuntimeRecoveryGenerationExtraKey:        {},
	"model_rate_limits":                      {},
	"session_window_utilization":             {},
	"passive_usage_7d_utilization":           {},
	"passive_usage_7d_reset":                 {},
	"passive_usage_7d_oi_utilization":        {},
	"passive_usage_7d_oi_reset":              {},
	"passive_usage_sampled_at":               {},
	"grok_usage_snapshot":                    {},
	"grok_billing_snapshot":                  {},
	"openai_responses_supported":             {},
	"openai_compact_supported":               {},
	"openai_compact_checked_at":              {},
	"openai_compact_last_status":             {},
	"openai_compact_last_error":              {},
	"antigravity_credits_overages":           {},
	"antigravity_force_token_refresh":        {},
	"antigravity_force_token_refresh_at":     {},
	"antigravity_force_token_refresh_reason": {},
	"drive_storage_limit":                    {},
	"drive_storage_usage":                    {},
	"drive_tier_updated_at":                  {},
	"codex_primary_used_percent":             {},
	"codex_primary_reset_after_seconds":      {},
	"codex_primary_window_minutes":           {},
	"codex_secondary_used_percent":           {},
	"codex_secondary_reset_after_seconds":    {},
	"codex_secondary_window_minutes":         {},
	"codex_primary_over_secondary_percent":   {},
	"codex_usage_updated_at":                 {},
	"codex_5h_used_percent":                  {},
	"codex_5h_reset_after_seconds":           {},
	"codex_5h_window_minutes":                {},
	"codex_5h_reset_at":                      {},
	"codex_7d_used_percent":                  {},
	"codex_7d_reset_after_seconds":           {},
	"codex_7d_window_minutes":                {},
	"codex_7d_reset_at":                      {},
	"codex_limit_name":                       {},
	"codex_credits_has_credits":              {},
	"codex_credits_unlimited":                {},
	"codex_credits_balance":                  {},
	"codex_rate_limit_families":              {},
	"upstream_billing_probe_enabled":         {},
	"upstream_billing_probe":                 {},
	"upstream_billing_rate_sync_enabled":     {},
}

func duplicateAccountExtra(value map[string]any) (map[string]any, error) {
	cloned, err := cloneAccountJSONMap(value)
	if err != nil {
		return nil, err
	}
	for key := range duplicateAccountDiscardedExtraKeys {
		delete(cloned, key)
	}
	return cloned, nil
}

func canDuplicateAccountType(accountType string) bool {
	switch accountType {
	case AccountTypeAPIKey, AccountTypeUpstream, AccountTypeBedrock, AccountTypeServiceAccount:
		return true
	default:
		return false
	}
}

func duplicateAccountGroups(source *Account) ([]AccountGroup, []int64) {
	if len(source.AccountGroups) > 0 {
		groups := make([]AccountGroup, 0, len(source.AccountGroups))
		groupIDs := make([]int64, 0, len(source.AccountGroups))
		for _, sourceGroup := range source.AccountGroups {
			groups = append(groups, AccountGroup{GroupID: sourceGroup.GroupID, Priority: sourceGroup.Priority})
			groupIDs = append(groupIDs, sourceGroup.GroupID)
		}
		return groups, groupIDs
	}

	groups := make([]AccountGroup, 0, len(source.GroupIDs))
	groupIDs := append([]int64(nil), source.GroupIDs...)
	for i, groupID := range groupIDs {
		groups = append(groups, AccountGroup{GroupID: groupID, Priority: i + 1})
	}
	return groups, groupIDs
}

func duplicateAccountOperationID(sourceID int64, actorScope, operationKey string) string {
	operationKey = strings.TrimSpace(operationKey)
	if operationKey == "" {
		return ""
	}
	actorScope = strings.TrimSpace(actorScope)
	if actorScope == "" {
		actorScope = "admin:0"
	}
	payload := "admin.accounts.duplicate\x00" + actorScope + "\x00" + strconv.FormatInt(sourceID, 10) + "\x00" + operationKey
	digest := sha256.Sum256([]byte(payload))
	return fmt.Sprintf("%x", digest)
}

func (s *adminServiceImpl) findDuplicateByOperationID(ctx context.Context, operationID string) (*Account, error) {
	if operationID == "" {
		return nil, nil
	}
	accounts, err := s.accountRepo.FindByExtraField(ctx, duplicateAccountOperationIDExtraKey, operationID)
	if err != nil {
		return nil, fmt.Errorf("find duplicate account operation: %w", err)
	}
	if len(accounts) == 0 {
		return nil, nil
	}
	account := accounts[0]
	return &account, nil
}

// RecoverDuplicateAccount performs a read-only lookup for an already committed duplicate.
// It is used when the idempotency coordinator cannot confirm whether response persistence
// succeeded, and deliberately never repeats the create side effect.
func (s *adminServiceImpl) RecoverDuplicateAccount(ctx context.Context, id int64, actorScope, operationKey string) (*Account, error) {
	return s.findDuplicateByOperationID(ctx, duplicateAccountOperationID(id, actorScope, operationKey))
}

func cloneAccountValuePointer[T any](value *T) *T {
	if value == nil {
		return nil
	}
	cloned := *value
	return &cloned
}

// DuplicateAccount creates a paused account from source configuration without carrying first-class
// runtime state. Credentials and extra configuration are deep-copied so normalization of the new
// account cannot mutate the in-memory source. Linked credential shadows are excluded because they
// intentionally do not own credentials and must be created through CreateShadow.
func (s *adminServiceImpl) DuplicateAccount(ctx context.Context, id int64, actorScope, operationKey string) (*Account, error) {
	operationID := duplicateAccountOperationID(id, actorScope, operationKey)
	existing, err := s.RecoverDuplicateAccount(ctx, id, actorScope, operationKey)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		return existing, nil
	}

	source, err := s.accountRepo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if source.IsCredentialShadow() {
		return nil, infraerrors.BadRequest(
			"ACCOUNT_DUPLICATE_SHADOW_UNSUPPORTED",
			"linked credential shadow accounts cannot be duplicated; duplicate the parent account instead",
		)
	}
	if !canDuplicateAccountType(source.Type) {
		return nil, infraerrors.BadRequest(
			"ACCOUNT_DUPLICATE_CREDENTIAL_TYPE_UNSUPPORTED",
			"accounts with rotating or unsupported credential types cannot be duplicated",
		)
	}

	credentials, err := cloneAccountJSONMap(source.Credentials)
	if err != nil {
		return nil, fmt.Errorf("clone account credentials: %w", err)
	}
	extra, err := duplicateAccountExtra(source.Extra)
	if err != nil {
		return nil, fmt.Errorf("clone account extra configuration: %w", err)
	}
	if operationID != "" {
		if extra == nil {
			extra = make(map[string]any, 1)
		}
		extra[duplicateAccountOperationIDExtraKey] = operationID
	}

	var expiresAt *int64
	if source.ExpiresAt != nil {
		unix := source.ExpiresAt.Unix()
		expiresAt = &unix
	}
	autoPauseOnExpired := source.AutoPauseOnExpired
	groups, groupIDs := duplicateAccountGroups(source)
	if err := s.ValidateAccountGroupBindings(ctx, groupIDs); err != nil {
		return nil, err
	}
	proxyID := source.ProxyID
	if source.ProxyFallbackOriginID != nil {
		// Proxy fallback is transient runtime state; duplicate the configured origin.
		proxyID = source.ProxyFallbackOriginID
	}
	input := &CreateAccountInput{
		Name:                  duplicateAccountName(source.Name),
		Notes:                 cloneAccountValuePointer(source.Notes),
		Platform:              source.Platform,
		Type:                  source.Type,
		Credentials:           credentials,
		Extra:                 extra,
		ProxyID:               cloneAccountValuePointer(proxyID),
		Concurrency:           source.Concurrency,
		Priority:              source.Priority,
		RateMultiplier:        cloneAccountValuePointer(source.RateMultiplier),
		LoadFactor:            cloneAccountValuePointer(source.LoadFactor),
		GroupIDs:              groupIDs,
		ExpiresAt:             expiresAt,
		AutoPauseOnExpired:    &autoPauseOnExpired,
		SkipDefaultGroupBind:  true,
		SkipMixedChannelCheck: true,
	}
	accountExtra, err := normalizeOpenAILongContextBillingExtra(input.Platform, input.Extra)
	if err != nil {
		return nil, fmt.Errorf("normalize duplicate account extra: %w", err)
	}
	accountExtra, err = normalizeOpenAIIgnoreDefaultServiceTierDowngradeExtra(input.Platform, input.Type, accountExtra)
	if err != nil {
		return nil, fmt.Errorf("normalize duplicate account extra: %w", err)
	}
	if err := NormalizeHeaderOverrideCredentials(input.Credentials); err != nil {
		return nil, err
	}
	if err := ValidateHeaderOverrideVariableUsage(input.Type, input.Credentials); err != nil {
		return nil, err
	}
	if err := s.normalizeOpenAIAccountUserAgent(ctx, source.Platform, source.Type, input.Credentials); err != nil {
		return nil, err
	}
	if err := ValidateCodexCLIEnablement(ctx, nil, input.Credentials); err != nil {
		return nil, err
	}
	if err := NormalizeProtocolRulesCredentials(input.Credentials); err != nil {
		return nil, err
	}
	duplicate, err := buildAccountForCreate(input, accountExtra)
	if err != nil {
		return nil, err
	}
	// A copied credential must be reviewed before it can share live traffic with its source.
	duplicate.Schedulable = false
	// B2-③ 保存期无价门禁：复制是创建路径的变体，产物与手工创建同样必须过门禁
	// （评审收口）——否则不合规的存量账号可以被无限复制放大。用「将要创建的账号」
	// 校验，credentials/extra 此时已是深拷贝后的最终形态。
	if err := validateOllamaCloudAccountModelPricingGate(s.billingService, duplicate); err != nil {
		return nil, err
	}
	if s.accountDuplicateRepo == nil {
		return nil, errors.New("account duplicate repository is not configured")
	}
	if err := s.accountDuplicateRepo.CreateWithAccountGroups(ctx, duplicate, groups); err != nil {
		return nil, fmt.Errorf("create duplicate account: %w", err)
	}
	for i := range groups {
		groups[i].AccountID = duplicate.ID
	}
	duplicate.AccountGroups = groups
	duplicate.GroupIDs = groupIDs
	return duplicate, nil
}

func normalizeAccountConcurrency(platform, accountType string, concurrency int) int {
	if platform == PlatformGrok && accountType == AccountTypeOAuth {
		if concurrency <= 0 {
			return 1
		}
	}
	return concurrency
}

// ValidateOpenAILongContextBillingExtra validates the OpenAI account billing flag when present.
func ValidateOpenAILongContextBillingExtra(platform string, extra map[string]any) error {
	if platform != PlatformOpenAI {
		return nil
	}
	raw, exists := extra[openAILongContextBillingEnabledKey]
	if !exists {
		return nil
	}
	if _, ok := raw.(bool); !ok {
		return infraerrors.BadRequest(
			"OPENAI_LONG_CONTEXT_BILLING_INVALID",
			"openai_long_context_billing_enabled must be a boolean",
		)
	}
	return nil
}

func normalizeOpenAILongContextBillingExtra(platform string, extra map[string]any) (map[string]any, error) {
	if platform != PlatformOpenAI {
		return extra, nil
	}
	if err := ValidateOpenAILongContextBillingExtra(platform, extra); err != nil {
		return nil, err
	}

	normalized := maps.Clone(extra)
	if normalized == nil {
		normalized = make(map[string]any, 1)
	}
	_, exists := normalized[openAILongContextBillingEnabledKey]
	if !exists {
		normalized[openAILongContextBillingEnabledKey] = false
	}
	return normalized, nil
}

func normalizeOpenAILongContextBillingUpdateExtra(account *Account, input *UpdateAccountInput) (map[string]any, error) {
	normalized, err := normalizeOpenAILongContextBillingExtra(account.Platform, input.Extra)
	if err != nil || account.Platform != PlatformOpenAI {
		return normalized, err
	}

	_, provided := input.Extra[openAILongContextBillingEnabledKey]
	current, hasCurrent := account.Extra[openAILongContextBillingEnabledKey].(bool)
	if !provided {
		if hasCurrent {
			normalized[openAILongContextBillingEnabledKey] = current
		}
	}
	return normalized, nil
}

// ValidateOpenAIIgnoreDefaultServiceTierDowngradeExtra validates the OpenAI
// API-key default service_tier downgrade override flag when present.
func ValidateOpenAIIgnoreDefaultServiceTierDowngradeExtra(platform string, extra map[string]any) error {
	if platform != PlatformOpenAI {
		return nil
	}
	raw, exists := extra[OpenAIIgnoreDefaultServiceTierDowngradeExtraKey]
	if !exists {
		return nil
	}
	if _, ok := raw.(bool); !ok {
		return infraerrors.BadRequest(
			"OPENAI_IGNORE_DEFAULT_SERVICE_TIER_DOWNGRADE_INVALID",
			"openai_ignore_default_service_tier_downgrade must be a boolean",
		)
	}
	return nil
}

// ValidateOpenAIIgnoreDefaultServiceTierDowngradeAccountExtra validates both
// the boolean type and account-type eligibility for incremental Extra writes
// (UpdateAccountExtra and OAuth re-auth).
func ValidateOpenAIIgnoreDefaultServiceTierDowngradeAccountExtra(platform, accountType string, extra map[string]any) error {
	if platform != PlatformOpenAI {
		return nil
	}
	if _, exists := extra[OpenAIIgnoreDefaultServiceTierDowngradeExtraKey]; !exists {
		return nil
	}
	if err := ValidateOpenAIIgnoreDefaultServiceTierDowngradeExtra(platform, extra); err != nil {
		return err
	}
	if accountType != AccountTypeAPIKey {
		return infraerrors.BadRequest(
			"OPENAI_IGNORE_DEFAULT_SERVICE_TIER_DOWNGRADE_ACCOUNT_INVALID",
			"openai_ignore_default_service_tier_downgrade is only supported for OpenAI API-key accounts",
		)
	}
	return nil
}

func normalizeOpenAIIgnoreDefaultServiceTierDowngradeExtra(platform, accountType string, extra map[string]any) (map[string]any, error) {
	if platform != PlatformOpenAI || extra == nil {
		return extra, nil
	}
	raw, exists := extra[OpenAIIgnoreDefaultServiceTierDowngradeExtraKey]
	if !exists {
		return extra, nil
	}
	if err := ValidateOpenAIIgnoreDefaultServiceTierDowngradeExtra(platform, extra); err != nil {
		return nil, err
	}
	normalized := maps.Clone(extra)
	enabled, _ := raw.(bool)
	if accountType == AccountTypeAPIKey && enabled {
		normalized[OpenAIIgnoreDefaultServiceTierDowngradeExtraKey] = true
	} else {
		delete(normalized, OpenAIIgnoreDefaultServiceTierDowngradeExtraKey)
	}
	return normalized, nil
}

// Grok media eligibility helpers live in account_grok_media_eligibility.go.

func buildAccountForCreate(input *CreateAccountInput, accountExtra map[string]any) (*Account, error) {
	if input.Platform == PlatformTypeSafe && input.Type != AccountTypeAPIKey {
		return nil, errors.New("typesafe accounts only support apikey credentials")
	}
	if input.Platform == PlatformOllamaCloud && input.Type != AccountTypeAPIKey {
		return nil, errors.New("ollama_cloud accounts only support apikey credentials")
	}
	// Probe/session state is system-managed. Only explicit account settings can enable it.
	if input.Platform == PlatformOpenAI && input.Type == AccountTypeAPIKey && accountExtra[OpenAIIgnoreDefaultServiceTierDowngradeExtraKey] == true {
		if err := validateOpenAITierEndpoint(input.Credentials); err != nil {
			return nil, err
		}
	}
	delete(accountExtra, OllamaCloudUsageSessionExtraKey)
	delete(accountExtra, OllamaCloudUsageAutoRefreshExtraKey)
	delete(accountExtra, OllamaCloudUsageSnapshotExtraKey)
	account := &Account{
		Name:        input.Name,
		Notes:       normalizeAccountNotes(input.Notes),
		Platform:    input.Platform,
		Type:        input.Type,
		Credentials: input.Credentials,
		Extra:       accountExtra,
		ProxyID:     input.ProxyID,
		Concurrency: normalizeAccountConcurrency(input.Platform, input.Type, input.Concurrency),
		Priority:    input.Priority,
		Status:      StatusActive,
		Schedulable: true,
	}
	if err := account.NormalizeCodexFingerprintMode(); err != nil {
		return nil, err
	}
	// 预计算固定时间重置的下次重置时间
	if account.Extra != nil {
		if err := ValidateQuotaResetConfig(account.Extra); err != nil {
			return nil, err
		}
		ComputeQuotaResetAt(account.Extra)
		NormalizeFixedQuotaWindows(account.Extra)
	}
	if input.ExpiresAt != nil && *input.ExpiresAt > 0 {
		expiresAt := time.Unix(*input.ExpiresAt, 0)
		account.ExpiresAt = &expiresAt
	}
	if input.AutoPauseOnExpired != nil {
		account.AutoPauseOnExpired = *input.AutoPauseOnExpired
	} else {
		account.AutoPauseOnExpired = true
	}
	if input.RateMultiplier != nil {
		if *input.RateMultiplier < 0 {
			return nil, errors.New("rate_multiplier must be >= 0")
		}
		account.RateMultiplier = input.RateMultiplier
	}
	if input.LoadFactor != nil && *input.LoadFactor > 0 {
		if *input.LoadFactor > 10000 {
			return nil, errors.New("load_factor must be <= 10000")
		}
		account.LoadFactor = input.LoadFactor
	}
	return account, nil
}

func (s *adminServiceImpl) CreateAccount(ctx context.Context, input *CreateAccountInput) (*Account, error) {
	accountExtra, err := normalizeOpenAILongContextBillingExtra(input.Platform, input.Extra)
	if err != nil {
		return nil, err
	}
	accountExtra, err = normalizeOpenAIIgnoreDefaultServiceTierDowngradeExtra(input.Platform, input.Type, accountExtra)
	if err != nil {
		return nil, err
	}
	accountExtra, err = normalizeGrokMediaEligibilityExtra(input.Platform, accountExtra)
	if err != nil {
		return nil, err
	}
	accountExtra, err = normalizeOpenAIAutoResetCreditExtra(input.Platform, input.Type, false, accountExtra)
	if err != nil {
		return nil, err
	}
	if err := ValidateUpstreamRequestIDHeaderExtra(accountExtra); err != nil {
		return nil, err
	}
	if err := ValidateEgressCountryExtra(accountExtra); err != nil {
		return nil, err
	}

	// 绑定分组
	groupIDs := input.GroupIDs
	// 如果没有指定分组,自动绑定对应平台的默认分组
	if len(groupIDs) == 0 && !input.SkipDefaultGroupBind {
		defaultGroupName := input.Platform + "-default"
		groups, err := s.groupRepo.ListActiveByPlatform(ctx, input.Platform)
		if err == nil {
			for _, g := range groups {
				if g.Name == defaultGroupName {
					groupIDs = []int64{g.ID}
					break
				}
			}
		}
	}

	// 检查混合渠道风险（除非用户已确认）
	if len(groupIDs) > 0 && !input.SkipMixedChannelCheck {
		if err := s.checkMixedChannelRisk(ctx, 0, input.Platform, groupIDs); err != nil {
			return nil, err
		}
	}
	accountExtra, err = normalizeOpenAIOAuthSessionPolicyExtra(nil, input.Platform, input.Type, accountExtra, groupIDs)
	if err != nil {
		return nil, err
	}

	// 校验并规范化请求头覆写配置（header 名小写化、格式检查）
	if err := NormalizeHeaderOverrideCredentials(input.Credentials); err != nil {
		return nil, err
	}
	if err := ValidateHeaderOverrideVariableUsage(input.Type, input.Credentials); err != nil {
		return nil, err
	}
	if err := NormalizeProtocolRulesCredentials(input.Credentials); err != nil {
		return nil, err
	}
	// Never persist ephemeral SSO/password secrets after OAuth conversion.
	input.Credentials = SanitizeStoredCredentials(input.Platform, input.Credentials)
	if err := s.normalizeOpenAIAccountUserAgent(ctx, input.Platform, input.Type, input.Credentials); err != nil {
		return nil, err
	}
	if err := ValidateCodexCLIEnablement(ctx, nil, input.Credentials); err != nil {
		return nil, err
	}

	account, err := buildAccountForCreate(input, accountExtra)
	if err != nil {
		return nil, err
	}
	// B2-③ 保存期无价门禁：ollama_cloud 账号的可出站模型名必须全部可定价。
	if err := validateOllamaCloudAccountModelPricingGate(s.billingService, account); err != nil {
		return nil, err
	}
	if err := ValidateCodexCLITaskOnlyCombination(account); err != nil {
		return nil, err
	}
	if err := s.ValidateAccountGroupBindings(ctx, groupIDs); err != nil {
		return nil, err
	}
	_, policyConfigured, _ := account.OpenAIOAuthSessionPolicy()
	if policyConfigured {
		atomicCreator := s.accountDuplicateRepo
		if atomicCreator == nil {
			atomicCreator, _ = s.accountRepo.(AccountDuplicateRepository)
		}
		if atomicCreator == nil {
			return nil, errors.New("OpenAI OAuth session policy requires atomic account and group persistence")
		}
		groups := make([]AccountGroup, 0, len(groupIDs))
		for index, groupID := range groupIDs {
			groups = append(groups, AccountGroup{GroupID: groupID, Priority: index + 1})
		}
		if err := atomicCreator.CreateWithAccountGroups(ctx, account, groups); err != nil {
			return nil, err
		}
	} else {
		if err := s.accountRepo.Create(ctx, account); err != nil {
			return nil, err
		}

		// 绑定分组
		if len(groupIDs) > 0 {
			if err := s.accountRepo.BindGroups(ctx, account.ID, groupIDs); err != nil {
				return nil, err
			}
		}
	}

	AfterAccountCommit(ctx, func(context.Context) {
		// OAuth 账号：创建后异步设置隐私（仅 Antigravity；官方 Codex 不在登录期
		// PATCH 训练开关，OpenAI 账号的隐私由管理员经 set-privacy 手动设置）。
		if account.Type == AccountTypeOAuth && account.Platform == PlatformAntigravity {
			go func() {
				defer func() {
					if r := recover(); r != nil {
						slog.Error("create_account_antigravity_privacy_panic", "account_id", account.ID, "recover", r)
					}
				}()
				s.EnsureAntigravityPrivacy(context.Background(), account)
			}()
		}
	})

	s.invalidateAvailableModelsCache()
	return account, nil
}

func (s *adminServiceImpl) UpdateAccount(ctx context.Context, id int64, input *UpdateAccountInput) (*Account, error) {
	account, err := s.accountRepo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	previousCredentials := maps.Clone(account.Credentials)
	if account.Platform == PlatformTypeSafe && input.Type != "" && input.Type != AccountTypeAPIKey {
		return nil, errors.New("typesafe accounts only support apikey credentials")
	}
	var credentialParent *Account
	// Keep the pre-update policy so a group-list change can rotate the session
	// scope version even though account.Extra is replaced later in this method.
	previousPolicyAccount := &Account{
		Platform: account.Platform,
		Type:     account.Type,
		Extra:    maps.Clone(account.Extra),
	}
	_, hadOpenAIOAuthSessionPolicy, _ := previousPolicyAccount.OpenAIOAuthSessionPolicy()
	if account.Platform == PlatformOllamaCloud && input.Type != "" && input.Type != AccountTypeAPIKey {
		return nil, errors.New("ollama_cloud accounts only support apikey credentials")
	}
	// B2-③ 保存期无价门禁的触发判定快照：必须在应用本次请求的变更之前采集。
	prevPlatform := account.Platform
	prevOutboundSet := append([]string(nil), ollamaCloudOutboundModelNames(account)...)
	prevSchedulable := ollamaCloudSchedulableBySave(account)
	var normalizedExtra map[string]any
	if input.Extra != nil {
		normalizedExtra, err = normalizeOpenAILongContextBillingUpdateExtra(account, input)
		if err != nil {
			return nil, err
		}
		normalizedExtra, err = normalizeGrokMediaEligibilityUpdateExtra(account, input, normalizedExtra)
		if err != nil {
			return nil, err
		}
		normalizedExtra = withExistingCodexFingerprintModeIfOmitted(account, normalizedExtra)
		effectiveType := account.Type
		if input.Type != "" {
			effectiveType = input.Type
		}
		normalizedExtra, err = normalizeOpenAIIgnoreDefaultServiceTierDowngradeExtra(account.Platform, effectiveType, normalizedExtra)
		if err != nil {
			return nil, err
		}
		normalizedExtra, err = normalizeOpenAIAutoResetCreditExtra(account.Platform, effectiveType, account.IsShadow(), normalizedExtra)
		if err != nil {
			return nil, err
		}
		if err := ValidateUpstreamRequestIDHeaderExtra(normalizedExtra); err != nil {
			return nil, err
		}
		if err := ValidateEgressCountryExtra(normalizedExtra); err != nil {
			return nil, err
		}
	} else {
		canonicalizeCodexFingerprintModeForOmittedExtraUpdate(account)
	}
	previousTierEndpoint := account.GetCredential("base_url")
	previousOllamaUsageIdentity := ollamaCloudUsageIdentity(account)
	// 安全/身份不变量(影子账号):通用更新路径被 edit/re-auth/refresh/batch 共用,
	// 必须在此守住,否则仅在创建时的保证可被这些路径绕过。
	if account.IsCredentialShadow() {
		if account.ParentAccountID == nil || *account.ParentAccountID <= 0 {
			return nil, infraerrors.New(http.StatusBadRequest, "SPARK_SHADOW_INVALID_PARENT",
				"spark shadow account has no valid credential-owning parent")
		}
		credentialParent, err = s.accountRepo.GetByID(ctx, *account.ParentAccountID)
		if err != nil {
			return nil, fmt.Errorf("get spark shadow parent: %w", err)
		}
		if !credentialParent.IsOpenAIOAuth() || credentialParent.IsCredentialShadow() {
			return nil, infraerrors.New(http.StatusBadRequest, "SPARK_SHADOW_INVALID_PARENT",
				"spark shadow credential-owning parent must be a real OpenAI OAuth account")
		}
		// 影子绝不持有凭据(凭据只在母账号)——外审 F5。
		if !isAllowedSparkShadowCredentialsUpdate(input.Credentials) {
			return nil, infraerrors.Newf(http.StatusBadRequest, "SPARK_SHADOW_NO_CREDENTIALS",
				"spark shadow accounts do not hold auth credentials; only model mapping can be configured on the shadow account")
		}
		// 影子 type 不可变——很多上游逻辑按 account.Type 分支(OAuth transform / ChatGPT
		// header 注入 / WS OAuth 决策),改成 apikey 会让 spark 影子被选中后按错误协议转发(外审 G7)。
		if input.Type != "" && input.Type != account.Type {
			return nil, infraerrors.Newf(http.StatusBadRequest, "SPARK_SHADOW_IMMUTABLE_TYPE",
				"spark shadow account type cannot be changed; it must remain an OpenAI OAuth shadow")
		}
	} else if input.Type != "" && input.Type != account.Type && input.Type != AccountTypeOAuth {
		// 母账号守卫(外审 D/P1):有 spark 影子的账号不能把 type 改出 OpenAI OAuth——影子读透母
		// 凭据,母变成 apikey/setup_token 会让影子被调度后按错协议失败(resolveCredentialAccount
		// 必报错)。须先删影子再改 type。
		shadows, serr := s.accountRepo.ListShadowsByParent(ctx, id)
		if serr != nil {
			return nil, serr
		}
		if len(shadows) > 0 {
			return nil, infraerrors.New(http.StatusBadRequest, "SPARK_SHADOW_PARENT_IMMUTABLE_TYPE",
				"cannot change account type while it has a spark shadow; delete the shadow first")
		}
	}
	wasOveragesEnabled := account.IsOveragesEnabled()

	if input.Name != "" {
		account.Name = input.Name
	}
	if input.Type != "" {
		account.Type = input.Type
	}
	if input.Notes != nil {
		account.Notes = normalizeAccountNotes(input.Notes)
	}
	if account.IsCredentialShadow() && input.Credentials != nil {
		account.Credentials = sanitizeSparkShadowCredentials(input.Credentials)
	} else if len(input.Credentials) > 0 {
		// 敏感子键采用"incoming 没提供就保留"的合并语义：前端响应已脱敏，
		// 全对象 PUT 编辑时不会再带回 token，避免覆盖时清空已有凭证。
		account.Credentials = MergePreservingSensitiveCreds(account.Credentials, input.Credentials)
		// 校验并规范化请求头覆写配置（header 名小写化、格式检查）
		if err := NormalizeHeaderOverrideCredentials(account.Credentials); err != nil {
			return nil, err
		}
		if err := NormalizeProtocolRulesCredentials(account.Credentials); err != nil {
			return nil, err
		}
		// Strip SSO/password residue that must never sit next to OAuth tokens.
		account.Credentials = SanitizeStoredCredentials(account.Platform, account.Credentials)
		if err := s.normalizeOpenAIAccountUserAgent(ctx, account.Platform, account.Type, account.Credentials); err != nil {
			return nil, err
		}
	}
	// 放在 credentials 分支之外：只改账号类型（不带 credentials）的更新同样要拦，
	// 否则 api_key 账号改成 OAuth 后会把带变量的覆写值留在 OAuth 账号上。
	if err := ValidateHeaderOverrideVariableUsage(account.Type, account.Credentials); err != nil {
		return nil, err
	}
	// Changing the auth type can change the required family (MiniMax OAuth vs
	// API Key), even when the caller sends no credential patch.
	if !account.IsCredentialShadow() && input.Type != "" && len(input.Credentials) == 0 {
		if err := NormalizeCodexCLIAccountCredentials(account.Platform, account.Type, account.Credentials); err != nil {
			return nil, err
		}
		if err := NormalizeAccountOutboundIdentity(account.Platform, account.Type, account.Credentials); err != nil {
			return nil, err
		}
	}
	if err := ValidateCodexCLIEnablement(ctx, previousCredentials, account.Credentials); err != nil {
		return nil, err
	}
	// Extra 使用 map：需要区分“未提供(nil)”与“显式清空({})”。
	// 关闭配额限制时前端会删除 quota_* 键并提交 extra:{}，此时也必须落库。
	if input.Extra != nil {
		delete(normalizedExtra, RuntimeRecoveryGenerationExtraKey)
		delete(normalizedExtra, "upstream_billing_probe_enabled")
		delete(normalizedExtra, "upstream_billing_rate_sync_enabled")
		delete(normalizedExtra, "upstream_billing_probe")
		delete(normalizedExtra, OllamaCloudUsageSessionExtraKey)
		delete(normalizedExtra, OllamaCloudUsageAutoRefreshExtraKey)
		delete(normalizedExtra, OllamaCloudUsageSnapshotExtraKey)
		// 目录观察和能力 metadata 只由同步写入。表单里的旧值或注入值不能进入本次更新。
		delete(normalizedExtra, grokObservedModelsExtraKey)
		delete(normalizedExtra, UpstreamModelMetadataExtraKey)
		// 保留配额用量和专用服务受管字段，防止普通账号编辑意外覆盖。
		for _, key := range []string{
			"quota_used",
			"quota_daily_used",
			"quota_daily_start",
			"quota_weekly_used",
			"quota_weekly_start",
			grokBillingExtraKey,
			grokObservedModelsExtraKey,
			UpstreamModelMetadataExtraKey,
			OllamaCloudUsageSessionExtraKey,
			OllamaCloudUsageAutoRefreshExtraKey,
			OllamaCloudUsageSnapshotExtraKey,
			OpenAIAutoResetCreditStateExtraKey,
			RuntimeRecoveryGenerationExtraKey,
		} {
			if v, ok := account.Extra[key]; ok {
				normalizedExtra[key] = v
			}
		}
		if account.Platform == PlatformStepFun {
			for _, key := range stepFunUsageExtraKeys {
				delete(normalizedExtra, key)
				if value, exists := account.Extra[key]; exists {
					normalizedExtra[key] = value
				}
			}
		}
		account.Extra = normalizedExtra
		if account.Platform == PlatformAntigravity && wasOveragesEnabled && !account.IsOveragesEnabled() {
			delete(account.Extra, "antigravity_credits_overages") // 清理旧版 overages 运行态
			// 清除 AICredits 限流 key
			if rawLimits, ok := account.Extra[modelRateLimitsKey].(map[string]any); ok {
				delete(rawLimits, creditsExhaustedKey)
			}
		}
		if account.Platform == PlatformAntigravity && !wasOveragesEnabled && account.IsOveragesEnabled() {
			delete(account.Extra, modelRateLimitsKey)
			delete(account.Extra, "antigravity_credits_overages") // 清理旧版 overages 运行态
		}
		// 校验并预计算固定时间重置的下次重置时间
		if err := ValidateQuotaResetConfig(account.Extra); err != nil {
			return nil, err
		}
		ComputeQuotaResetAt(account.Extra)
		NormalizeFixedQuotaWindows(account.Extra)
	}
	// 影子代理恒继承母账号(由 propagateProxyToShadows 同步),不接受独立编辑——外审 B/P1;
	// 否则要等母账号下次改 proxy 才被覆盖,期间影子会出现"有时继承、有时独立"的漂移。
	if input.ProxyID != nil && !account.IsCredentialShadow() {
		// 0 表示清除代理（前端发送 0 而不是 null 来表达清除意图）
		if *input.ProxyID == 0 {
			account.ProxyID = nil
		} else {
			account.ProxyID = input.ProxyID
		}
		account.Proxy = nil // 清除关联对象，防止 GORM Save 时根据 Proxy.ID 覆盖 ProxyID
	}
	if account.Extra != nil {
		if !IsOllamaCloudUsageAccount(account) {
			delete(account.Extra, OllamaCloudUsageSessionExtraKey)
			delete(account.Extra, OllamaCloudUsageAutoRefreshExtraKey)
			delete(account.Extra, OllamaCloudUsageSnapshotExtraKey)
		} else if !reflect.DeepEqual(previousOllamaUsageIdentity, ollamaCloudUsageIdentity(account)) {
			delete(account.Extra, OllamaCloudUsageSessionExtraKey)
			delete(account.Extra, OllamaCloudUsageAutoRefreshExtraKey)
			delete(account.Extra, OllamaCloudUsageSnapshotExtraKey)
		}
	}
	// 只在指针非 nil 时更新 Concurrency（支持设置为 0）
	if input.Concurrency != nil {
		account.Concurrency = normalizeAccountConcurrency(account.Platform, account.Type, *input.Concurrency)
	}
	// Extra 与 credentials 都已合并完毕，此时才能判断两个开关的组合是否可用。
	if err := ValidateCodexCLITaskOnlyCombination(account); err != nil {
		return nil, err
	}
	// 只在指针非 nil 时更新 Priority（支持设置为 0）
	if input.Priority != nil {
		account.Priority = *input.Priority
	}
	if input.RateMultiplier != nil {
		if *input.RateMultiplier < 0 {
			return nil, errors.New("rate_multiplier must be >= 0")
		}
		account.RateMultiplier = input.RateMultiplier
	}
	if input.LoadFactor != nil {
		if *input.LoadFactor <= 0 {
			account.LoadFactor = nil // 0 或负数表示清除
		} else if *input.LoadFactor > 10000 {
			return nil, errors.New("load_factor must be <= 10000")
		} else {
			account.LoadFactor = input.LoadFactor
		}
	}
	if account.Platform == PlatformOpenAI && account.Type != AccountTypeOAuth {
		stripOpenAIAutoResetCreditManagedExtra(account.Extra, true)
	}
	if account.Platform == PlatformOpenAI && account.Extra[OpenAIIgnoreDefaultServiceTierDowngradeExtraKey] == true {
		if account.Type != AccountTypeAPIKey || (input.Extra == nil && previousTierEndpoint != account.GetCredential("base_url")) {
			delete(account.Extra, OpenAIIgnoreDefaultServiceTierDowngradeExtraKey)
		} else if err := validateOpenAITierEndpoint(account.Credentials); err != nil {
			if input.Extra != nil {
				return nil, err
			}
			delete(account.Extra, OpenAIIgnoreDefaultServiceTierDowngradeExtraKey)
		}
	}
	if input.Status != "" {
		account.Status = input.Status
	}
	if input.ExpiresAt != nil {
		if *input.ExpiresAt <= 0 {
			account.ExpiresAt = nil
		} else {
			expiresAt := time.Unix(*input.ExpiresAt, 0)
			account.ExpiresAt = &expiresAt
		}
	}
	if input.AutoPauseOnExpired != nil {
		account.AutoPauseOnExpired = *input.AutoPauseOnExpired
	}

	groupIDsToBind := input.GroupIDs
	policyPreviousAccount := previousPolicyAccount
	if credentialParent != nil {
		parentPolicy, parentPolicyConfigured, parentPolicyValid := credentialParent.OpenAIOAuthSessionPolicy()
		if parentPolicyConfigured && !parentPolicyValid {
			return nil, errors.New("spark shadow parent OpenAI OAuth session-sharing policy is invalid")
		}

		// A shadow cannot own a policy independently from the OAuth credential it
		// borrows. Canonicalize the submitted full extra object back to the parent
		// policy, including the server-managed scope version.
		if account.Extra != nil {
			delete(account.Extra, OpenAIOAuthSessionPolicyExtraKey)
		}
		if parentPolicyConfigured {
			cloned, cloneErr := cloneAccountJSONMap(map[string]any{
				OpenAIOAuthSessionPolicyExtraKey: credentialParent.Extra[OpenAIOAuthSessionPolicyExtraKey],
			})
			if cloneErr != nil {
				return nil, fmt.Errorf("clone spark shadow parent OpenAI OAuth session-sharing policy: %w", cloneErr)
			}
			if account.Extra == nil {
				account.Extra = make(map[string]any)
			}
			account.Extra[OpenAIOAuthSessionPolicyExtraKey] = cloned[OpenAIOAuthSessionPolicyExtraKey]
		}
		policyPreviousAccount = credentialParent

		if parentPolicy.Enabled {
			enforcedGroupIDs := normalizedGroupIDs(parentPolicy.AllowedGroupIDs)
			if input.GroupIDs != nil && !sameGroupIDs(normalizedGroupIDs(*input.GroupIDs), enforcedGroupIDs) {
				return nil, errors.New("spark shadow groups must exactly match the parent OpenAI OAuth session-sharing whitelist")
			}
			groupIDsToBind = &enforcedGroupIDs
		}
	}

	// 先验证分组是否存在（在任何写操作之前）
	if groupIDsToBind != nil {
		if err := s.validateGroupIDsExist(ctx, *groupIDsToBind); err != nil {
			return nil, err
		}
		if err := s.ValidateAccountGroupBindings(ctx, *groupIDsToBind); err != nil {
			return nil, err
		}

		// 检查混合渠道风险（除非用户已确认）
		if !input.SkipMixedChannelCheck {
			if err := s.checkMixedChannelRisk(ctx, account.ID, account.Platform, *groupIDsToBind); err != nil {
				return nil, err
			}
		}
	}

	// B2-③ 保存期无价门禁：ollama_cloud 账号的可出站模型名必须全部可定价。
	// 放在全部字段/Extra 变更应用完、任何写操作之前，credentials（含
	// model_mapping）与 extra（含 allowed_models）读到的都是本次请求生效后的状态。
	// 只在可能改变可出站模型集合（platform / model_mapping / allowed_models）
	// 或影响调度准入（启用）的更新上重验；name、notes、并发数、状态等维护性
	// 更新放行，避免锁死缺 mapping/清单的存量账号（全对象 PUT 编辑会原样带回
	// credentials/extra，集合未变时不重验）。
	if ollamaCloudPricingGateRevalidationNeeded(prevPlatform, prevOutboundSet, prevSchedulable, account) {
		if err := validateOllamaCloudAccountModelPricingGate(s.billingService, account); err != nil {
			return nil, err
		}
	}

	boundGroupIDs := accountBoundGroupIDs(account)
	if groupIDsToBind != nil {
		boundGroupIDs = append([]int64(nil), (*groupIDsToBind)...)
	}
	account.Extra, err = normalizeOpenAIOAuthSessionPolicyExtra(policyPreviousAccount, account.Platform, account.Type, account.Extra, boundGroupIDs)
	if err != nil {
		return nil, err
	}
	if err := account.NormalizeCodexFingerprintMode(); err != nil {
		return nil, err
	}

	// Spark shadows borrow their credential owner's OAuth session policy. Keep
	// policy, proxy, group bindings, and billing writes within one transaction
	// when that sharing boundary changes.
	_, hasOpenAIOAuthSessionPolicy, _ := account.OpenAIOAuthSessionPolicy()
	policyMutation := account.IsOpenAIOAuth() && (hadOpenAIOAuthSessionPolicy || hasOpenAIOAuthSessionPolicy)
	persist := func(writeCtx context.Context, repo AccountRepository) error {
		if err := repo.Update(writeCtx, account); err != nil {
			return err
		}
		if input.ProxyID != nil && !account.IsCredentialShadow() {
			if err := propagateAccountProxyToShadows(writeCtx, repo, id, account.ProxyID); err != nil {
				return err
			}
		}
		if groupIDsToBind != nil {
			if err := repo.BindGroups(writeCtx, account.ID, *groupIDsToBind); err != nil {
				return err
			}
		}
		if !account.IsCredentialShadow() && policyMutation {
			if err := propagateOpenAIOAuthSessionPolicyToShadowsWithRepo(writeCtx, repo, account, boundGroupIDs); err != nil {
				return err
			}
		}
		return nil
	}
	if policyMutation {
		transactionRepo, ok := s.accountRepo.(OpenAIOAuthPolicyTransactionRepository)
		if !ok {
			return nil, errors.New("OpenAI OAuth session policy update requires atomic repository support")
		}
		if err := transactionRepo.RunOpenAIOAuthPolicyTransaction(ctx, persist); err != nil {
			return nil, err
		}
	} else if err := persist(ctx, s.accountRepo); err != nil {
		return nil, err
	}

	// 重新查询以确保返回完整数据（包括正确的 Proxy 关联对象）
	updated, err := s.accountRepo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	// 模型映射、状态或可调度性变化后，下游 /v1/models 必须立刻反映出来。
	s.invalidateAvailableModelsCache()
	return updated, nil
}

// normalizeOpenAIAccountUserAgent makes account validation observe the same
// global policy snapshot used later by outbound identity resolution.
func (s *adminServiceImpl) normalizeOpenAIAccountUserAgent(ctx context.Context, platform, accountType string, credentials map[string]any) error {
	if err := NormalizeCodexCLIAccountCredentials(platform, accountType, credentials); err != nil {
		return err
	}
	normalizeDeepSeekAnonymousUser(platform, credentials)
	if err := validateStepFunCredentials(platform, accountType, credentials); err != nil {
		return err
	}
	if err := NormalizeAccountOutboundIdentity(platform, accountType, credentials); err != nil {
		return err
	}
	allowLegacyCompatibility := false
	if s != nil && s.settingService != nil {
		_, allowLegacyCompatibility = s.settingService.GetOpenAICodexOutboundProfile(ctx)
	}
	return NormalizeOpenAIAccountUserAgentWithCompatibility(platform, credentials, allowLegacyCompatibility)
}

// UpdateAccountExtra 仅对 Extra JSONB 做 key 级合并，避免覆盖其它运行态键
// （如 model_rate_limits / passive_usage_* 等）。
func (s *adminServiceImpl) UpdateAccountExtra(ctx context.Context, id int64, updates map[string]any) error {
	if _, policyUpdateRequested := updates[OpenAIOAuthSessionPolicyExtraKey]; policyUpdateRequested {
		return errors.New("openai_oauth_session_policy must be updated through the account editor")
	}
	updates = sanitizedCodexFingerprintExtraUpdates(updates)
	updates = stripOpenAIAutoResetCreditManagedExtra(updates, true)
	delete(updates, RuntimeRecoveryGenerationExtraKey)
	delete(updates, "upstream_billing_probe_enabled")
	delete(updates, "upstream_billing_rate_sync_enabled")
	delete(updates, "upstream_billing_probe")
	delete(updates, OllamaCloudUsageSessionExtraKey)
	delete(updates, OllamaCloudUsageAutoRefreshExtraKey)
	delete(updates, OllamaCloudUsageSnapshotExtraKey)
	if err := normalizeCodexFingerprintModeUpdateExtra(updates); err != nil {
		return err
	}
	if err := ValidateEgressCountryExtra(updates); err != nil {
		return err
	}
	var loadedAccount *Account
	loadAccount := func() (*Account, error) {
		if loadedAccount != nil {
			return loadedAccount, nil
		}
		account, err := s.accountRepo.GetByID(ctx, id)
		if err != nil {
			return nil, err
		}
		loadedAccount = account
		return loadedAccount, nil
	}
	if _, exists := updates[openAILongContextBillingEnabledKey]; exists {
		account, err := loadAccount()
		if err != nil {
			return err
		}
		if err := ValidateOpenAILongContextBillingExtra(account.Platform, updates); err != nil {
			return err
		}
	}
	if _, exists := updates[OpenAIIgnoreDefaultServiceTierDowngradeExtraKey]; exists {
		account, err := loadAccount()
		if err != nil {
			return err
		}
		if err := ValidateOpenAIIgnoreDefaultServiceTierDowngradeAccountExtra(account.Platform, account.Type, updates); err != nil {
			return err
		}
		if account.IsOpenAIApiKey() && updates[OpenAIIgnoreDefaultServiceTierDowngradeExtraKey] == true {
			if err := validateOpenAITierEndpoint(account.Credentials); err != nil {
				return err
			}
		}
	}
	if _, exists := updates[OllamaCloudAllowedModelsExtraKey]; exists {
		account, err := loadAccount()
		if err != nil {
			return err
		}
		if account != nil && account.IsOllamaCloud() {
			next := *account
			next.Extra = mergeMap(nil, account.Extra)
			for key, value := range updates {
				next.Extra[key] = value
			}
			if err := validateOllamaCloudAccountModelPricingGate(s.billingService, &next); err != nil {
				return err
			}
		}
	}
	if len(updates) == 0 {
		return nil
	}
	return s.accountRepo.UpdateExtra(ctx, id, updates)
}

// BulkUpdateAccounts updates multiple accounts in one request.
// It merges credentials/extra keys instead of overwriting the whole object.
func (s *adminServiceImpl) BulkUpdateAccounts(ctx context.Context, input *BulkUpdateAccountsInput) (*BulkUpdateAccountsResult, error) {
	if _, policyUpdateRequested := input.Extra[OpenAIOAuthSessionPolicyExtraKey]; policyUpdateRequested {
		return nil, errors.New("openai_oauth_session_policy cannot be changed by bulk update")
	}
	// Managed session state may only enter through dedicated typed endpoints.
	input.Extra = sanitizedCodexFingerprintExtraUpdates(input.Extra)
	input.Extra = stripOpenAIAutoResetCreditManagedExtra(input.Extra, true)
	delete(input.Extra, RuntimeRecoveryGenerationExtraKey)
	delete(input.Extra, "upstream_billing_probe_enabled")
	delete(input.Extra, "upstream_billing_rate_sync_enabled")
	delete(input.Extra, "upstream_billing_probe")
	delete(input.Extra, OllamaCloudUsageSessionExtraKey)
	delete(input.Extra, OllamaCloudUsageAutoRefreshExtraKey)
	delete(input.Extra, OllamaCloudUsageSnapshotExtraKey)
	if err := normalizeCodexFingerprintModeUpdateExtra(input.Extra); err != nil {
		return nil, err
	}
	if err := ValidateEgressCountryExtra(input.Extra); err != nil {
		return nil, err
	}

	if len(input.AccountIDs) == 0 && input.Filters != nil {
		accountIDs, err := s.resolveBulkUpdateTargetIDs(ctx, input.Filters)
		if err != nil {
			return nil, err
		}
		input.AccountIDs = accountIDs
	}

	result := &BulkUpdateAccountsResult{
		SuccessIDs: make([]int64, 0, len(input.AccountIDs)),
		FailedIDs:  make([]int64, 0, len(input.AccountIDs)),
		Results:    make([]BulkUpdateAccountResult, 0, len(input.AccountIDs)),
	}

	if len(input.AccountIDs) == 0 {
		return result, nil
	}
	if input.GroupIDs != nil {
		if err := s.validateGroupIDsExist(ctx, *input.GroupIDs); err != nil {
			return nil, err
		}
		if err := s.ValidateAccountGroupBindings(ctx, *input.GroupIDs); err != nil {
			return nil, err
		}
	}
	openAISettings, err := normalizeBulkOpenAISettings(input)
	if err != nil {
		return nil, err
	}

	needMixedChannelCheck := input.GroupIDs != nil && !input.SkipMixedChannelCheck
	_, hasLongContextBillingUpdate := input.Extra[openAILongContextBillingEnabledKey]

	// 预取所有目标账号，供凭据守卫/代理守卫/混合渠道检查共用，避免多次 DB 查询。
	// An enabled OAuth session policy makes a bulk group change security-sensitive.
	needOAuthSessionPolicyValidation := input.GroupIDs != nil
	var cachedTargets []*Account
	if len(input.Credentials) > 0 || input.ProxyID != nil || needMixedChannelCheck || openAISettings.any() || needOAuthSessionPolicyValidation || input.RateMultiplier != nil || input.Schedulable != nil || input.Status != "" || len(input.Extra) > 0 {
		loaded, err := s.accountRepo.GetByIDs(ctx, input.AccountIDs)
		if err != nil {
			return nil, err
		}
		cachedTargets = loaded
	}
	targetsByID := make(map[int64]*Account, len(cachedTargets))
	for _, account := range cachedTargets {
		if account != nil {
			targetsByID[account.ID] = account
		}
	}
	if openAISettings.any() {
		inheritedCount, err := validateBulkOpenAISettingsTargets(input, openAISettings, targetsByID)
		if err != nil {
			return nil, err
		}
		result.LongContextInheritedCount = inheritedCount
	}
	if hasLongContextBillingUpdate {
		for _, account := range cachedTargets {
			if account == nil || account.Platform != PlatformOpenAI {
				continue
			}
			if err := ValidateOpenAILongContextBillingExtra(account.Platform, input.Extra); err != nil {
				return nil, err
			}
			break
		}
	}
	if input.GroupIDs != nil {
		updatedGroupIDs := normalizedGroupIDs(*input.GroupIDs)
		for _, account := range cachedTargets {
			if account == nil {
				continue
			}
			policy, configured, valid := account.OpenAIOAuthSessionPolicy()
			if configured && policy.Enabled && (!valid || !sameGroupIDs(policy.AllowedGroupIDs, updatedGroupIDs)) {
				return nil, errors.New("bulk group update would violate an OpenAI OAuth session-sharing whitelist")
			}
		}
	}

	// 影子账号绝不持有凭据:批量更新携带凭据时,目标中不得含影子(外审 G5,与单账号
	// UpdateAccount 守卫对齐)。覆盖显式 IDs 与 filter 解析出的 IDs(此处 AccountIDs 已解析完成)。
	if len(input.Credentials) > 0 {
		for _, acc := range cachedTargets {
			if acc != nil && acc.IsCredentialShadow() {
				return nil, infraerrors.Newf(http.StatusBadRequest, "SPARK_SHADOW_NO_CREDENTIALS",
					"spark shadow account %d cannot hold credentials; manage credentials on the parent account", acc.ID)
			}
		}
	}

	// 影子账号 proxy 恒继承母账号(与单账号 UpdateAccount 守卫对齐——外审第4轮 P1):批量携带 proxy
	// 时目标不得含影子,否则影子会获得独立 proxy、破坏继承不变量(网关按所选影子自身 proxy 出站,
	// 要等母账号下次改 proxy 才覆盖→漂移)。含影子即整体拒绝,提示从选择中剔除影子。
	if input.ProxyID != nil {
		for _, acc := range cachedTargets {
			if acc != nil && acc.IsCredentialShadow() {
				return nil, infraerrors.Newf(http.StatusBadRequest, "SPARK_SHADOW_PROXY_INHERITED",
					"spark shadow account %d proxy is inherited from its parent and cannot be set in bulk; manage it on the parent account", acc.ID)
			}
		}
	}

	// 预加载账号平台信息（混合渠道检查需要）。
	platformByID := map[int64]string{}
	if needMixedChannelCheck {
		for _, account := range cachedTargets {
			if account != nil {
				platformByID[account.ID] = account.Platform
			}
		}
	}

	// 预检查混合渠道风险：在任何写操作之前，若发现风险立即返回错误。
	if needMixedChannelCheck {
		for _, accountID := range input.AccountIDs {
			platform := platformByID[accountID]
			if platform == "" {
				continue
			}
			if err := s.checkMixedChannelRisk(ctx, accountID, platform, *input.GroupIDs); err != nil {
				return nil, err
			}
		}
	}

	if input.RateMultiplier != nil {
		if *input.RateMultiplier < 0 {
			return nil, errors.New("rate_multiplier must be >= 0")
		}

	}
	// 校验并规范化请求头覆写配置（批量路径为 JSONB 顶层 key 合并，直接校验增量即可）
	if err := NormalizeHeaderOverrideCredentials(input.Credentials); err != nil {
		return nil, err
	}
	for _, account := range cachedTargets {
		if account == nil {
			continue
		}
		if err := ValidateHeaderOverrideVariableUsage(account.Type, input.Credentials); err != nil {
			return nil, err
		}
	}
	if err := NormalizeProtocolRulesCredentials(input.Credentials); err != nil {
		return nil, err
	}
	// Bulk may mix platforms; always drop ephemeral SSO/password keys (cookie
	// only when platform is known Grok — empty platform still strips password/*).
	if input.Credentials != nil {
		input.Credentials = SanitizeStoredCredentials("", input.Credentials)
	}
	if err := normalizeBulkAccountOutboundIdentity(input.Credentials, cachedTargets); err != nil {
		return nil, err
	}
	if len(input.Credentials) > 0 {
		for _, account := range cachedTargets {
			if account == nil {
				continue
			}
			candidate := MergeCredentials(account.Credentials, maps.Clone(input.Credentials))
			if err := NormalizeCodexCLIAccountCredentials(account.Platform, account.Type, candidate); err != nil {
				return nil, err
			}
			if err := ValidateCodexCLIEnablement(ctx, account.Credentials, candidate); err != nil {
				return nil, err
			}
			if _, supplied := input.Credentials[CodexCLIConfigCredentialKey]; supplied {
				input.Credentials[CodexCLIConfigCredentialKey] = candidate[CodexCLIConfigCredentialKey]
			}
		}
	}
	if raw, supplied := input.Credentials["user_agent"]; supplied {
		for _, account := range cachedTargets {
			if account == nil || account.Platform != PlatformOpenAI {
				continue
			}
			candidate := map[string]any{"user_agent": raw}
			if err := s.normalizeOpenAIAccountUserAgent(ctx, account.Platform, account.Type, candidate); err != nil {
				return nil, err
			}
			// Keep null in the JSONB delta when the administrator clears the UA.
			input.Credentials["user_agent"] = candidate["user_agent"]
		}
	}

	// Prepare bulk updates for columns and JSONB fields.
	repoUpdates := AccountBulkUpdate{
		Credentials: input.Credentials,
		Extra:       input.Extra,
	}
	if input.Name != "" {
		repoUpdates.Name = &input.Name
	}
	if input.ProxyID != nil {
		repoUpdates.ProxyID = input.ProxyID
	}
	if input.Concurrency != nil {
		repoUpdates.Concurrency = input.Concurrency
	}
	if input.Priority != nil {
		repoUpdates.Priority = input.Priority
	}
	if input.RateMultiplier != nil {
		repoUpdates.RateMultiplier = input.RateMultiplier
	}
	if input.LoadFactor != nil {
		if *input.LoadFactor <= 0 {
			repoUpdates.LoadFactor = nil // 0 或负数表示清除
		} else if *input.LoadFactor > 10000 {
			return nil, errors.New("load_factor must be <= 10000")
		} else {
			repoUpdates.LoadFactor = input.LoadFactor
		}
	}
	if input.Status != "" {
		repoUpdates.Status = &input.Status
	}
	if input.Schedulable != nil {
		repoUpdates.Schedulable = input.Schedulable
	}

	// B2-③ 保存期无价门禁：批量路径同样不可绕过（评审收口）。先按仓库的同款合并
	// 语义（JSONB 顶层 key 合并 + 列覆盖）算出每个受影响 ollama_cloud 账号「本次
	// 请求生效后的状态」，再复用与单账号 UpdateAccount 相同的门禁与触发收窄判定。
	// 任何账号不合规即整批拒绝、不落库，错误信息点名账号与未定价模型，便于批量
	// 操作定位。
	if err := s.validateOllamaCloudPricingGateForBulkUpdate(input.AccountIDs, targetsByID, repoUpdates); err != nil {
		return nil, err
	}

	// Run bulk update for column/jsonb fields first.
	if _, err := s.accountRepo.BulkUpdate(ctx, input.AccountIDs, repoUpdates); err != nil {
		return nil, err
	}

	// 将 proxy 变更传播到每个目标账号的 spark 影子账号
	if repoUpdates.ProxyID != nil {
		var effectiveProxyID *int64
		if *repoUpdates.ProxyID != 0 {
			effectiveProxyID = repoUpdates.ProxyID
		}
		for _, accountID := range input.AccountIDs {
			if err := s.propagateProxyToShadows(ctx, accountID, effectiveProxyID); err != nil {
				return nil, err
			}
		}
	}

	// Handle group bindings per account (requires individual operations).
	for _, accountID := range input.AccountIDs {
		entry := BulkUpdateAccountResult{AccountID: accountID}

		if input.GroupIDs != nil {
			if err := s.accountRepo.BindGroups(ctx, accountID, *input.GroupIDs); err != nil {
				entry.Success = false
				entry.Error = err.Error()
				result.Failed++
				result.FailedIDs = append(result.FailedIDs, accountID)
				result.Results = append(result.Results, entry)
				continue
			}
		}

		entry.Success = true
		result.Success++
		result.SuccessIDs = append(result.SuccessIDs, accountID)
		result.Results = append(result.Results, entry)
	}

	if len(result.SuccessIDs) > 0 {
		s.invalidateAvailableModelsCache()
	}
	return result, nil
}

func (s *adminServiceImpl) validateOllamaCloudPricingGateForBulkUpdate(accountIDs []int64, targetsByID map[int64]*Account, updates AccountBulkUpdate) error {
	var failures []string
	for _, id := range accountIDs {
		current, ok := targetsByID[id]
		if !ok || !current.IsOllamaCloud() {
			continue
		}
		next := *current
		next.Credentials = mergeMap(nil, current.Credentials)
		for key, value := range updates.Credentials {
			next.Credentials[key] = value
		}
		next.Extra = mergeMap(nil, current.Extra)
		for key, value := range updates.Extra {
			next.Extra[key] = value
		}
		if updates.Status != nil {
			next.Status = *updates.Status
		}
		if updates.Schedulable != nil {
			next.Schedulable = *updates.Schedulable
		}
		if !ollamaCloudPricingGateRevalidationNeeded(current.Platform, ollamaCloudOutboundModelNames(current), ollamaCloudSchedulableBySave(current), &next) {
			continue
		}
		if err := validateOllamaCloudAccountModelPricingGate(s.billingService, &next); err != nil {
			failures = append(failures, fmt.Sprintf("#%d(%s): %s", id, current.Name, infraerrors.Message(err)))
		}
	}
	if len(failures) == 0 {
		return nil
	}
	return infraerrors.BadRequest("MODEL_PRICING_MISSING",
		fmt.Sprintf("批量更新被 ollama_cloud 保存期门禁拒绝，整批未写入（不合规账号: %s）", strings.Join(failures, "; ")))
}

func (s *adminServiceImpl) resolveBulkUpdateTargetIDs(ctx context.Context, filters *BulkUpdateAccountFilters) ([]int64, error) {
	if filters == nil {
		return nil, nil
	}

	groupID := int64(0)
	switch strings.TrimSpace(filters.Group) {
	case "":
	case "ungrouped":
		groupID = AccountListGroupUngrouped
	default:
		parsedGroupID, err := strconv.ParseInt(strings.TrimSpace(filters.Group), 10, 64)
		if err != nil {
			return nil, fmt.Errorf("invalid group filter: %w", err)
		}
		groupID = parsedGroupID
	}

	const pageSize = 500
	page := 1
	accountIDs := make([]int64, 0, pageSize)

	for {
		accounts, total, err := s.ListAccounts(
			ctx,
			page,
			pageSize,
			filters.Platform,
			filters.Type,
			filters.Status,
			filters.Search,
			groupID,
			filters.PrivacyMode,
			"",
			"",
		)
		if err != nil {
			return nil, err
		}
		for _, account := range accounts {
			accountIDs = append(accountIDs, account.ID)
		}
		if int64(len(accountIDs)) >= total || len(accounts) == 0 {
			return accountIDs, nil
		}
		page++
	}
}

func (s *adminServiceImpl) DeleteAccount(ctx context.Context, id int64) error {
	writer, ok := s.accountRepo.(OpenAIOAuthPolicyTransactionRepository)
	if !ok {
		return errors.New("account deletion requires atomic repository support")
	}
	if err := writer.RunOpenAIOAuthPolicyTransaction(ctx, func(writeCtx context.Context, repo AccountRepository) error {
		locker, ok := repo.(AccountCredentialFamilyLocker)
		if !ok {
			return errors.New("account deletion requires credential family locking")
		}
		if err := locker.LockAccountCredentialFamily(writeCtx, id); err != nil {
			return err
		}
		shadows, err := repo.ListShadowsByParent(writeCtx, id)
		if err != nil {
			return fmt.Errorf("list spark shadows for cascade delete: %w", err)
		}
		for _, shadow := range shadows {
			if err := repo.Delete(writeCtx, shadow.ID); err != nil {
				return fmt.Errorf("cascade delete spark shadow %d: %w", shadow.ID, err)
			}
		}
		return repo.Delete(writeCtx, id)
	}); err != nil {
		return err
	}
	s.invalidateAvailableModelsCache()
	return nil
}

func (s *adminServiceImpl) RefreshAccountCredentials(ctx context.Context, id int64) (*Account, error) {
	account, err := s.accountRepo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	// TODO: Implement refresh logic
	return account, nil
}

func (s *adminServiceImpl) ClearAccountError(ctx context.Context, id int64) (*Account, error) {
	writer, ok := s.accountRepo.(OpenAIOAuthPolicyTransactionRepository)
	if !ok {
		return nil, errors.New("account recovery requires atomic repository support")
	}
	var updated *Account
	var cleanupRuntime func(*Account)
	if clearer, ok := s.runtimeBlocker.(RuntimeRecoveryGenerationClearer); ok {
		cleanupRuntime = clearer.PrepareRuntimeRecoveryGenerationClear(id)
	}
	if err := writer.RunOpenAIOAuthPolicyTransaction(ctx, func(writeCtx context.Context, repo AccountRepository) error {
		recovery, ok := repo.(AccountRecoveryRepository)
		if !ok {
			return errors.New("account recovery state writer is unavailable")
		}
		current, err := repo.GetByID(writeCtx, id)
		if err != nil {
			return err
		}
		if current != nil && current.IsOllamaCloud() && current.Schedulable && !ollamaCloudSchedulableBySave(current) {
			if err := validateOllamaCloudAccountModelPricingGate(s.billingService, current); err != nil {
				return err
			}
		}

		if err := recovery.ClearAccountRecoveryState(writeCtx, id); err != nil {
			return err
		}
		updated, err = repo.GetByID(writeCtx, id)
		return err
	}); err != nil {
		return nil, err
	}
	if s.runtimeBlocker != nil {
		clearRuntime := func() {
			if cleanupRuntime != nil {
				cleanupRuntime(updated)
			} else {
				s.runtimeBlocker.ClearAccountSchedulingBlock(id)
			}
		}
		if tx := dbent.TxFromContext(ctx); tx != nil {
			tx.OnCommit(func(next dbent.Committer) dbent.Committer {
				return dbent.CommitFunc(func(commitCtx context.Context, tx *dbent.Tx) error {
					if err := next.Commit(commitCtx, tx); err != nil {
						return err
					}
					clearRuntime()
					return nil
				})
			})
		} else {
			clearRuntime()
		}
	}
	return updated, nil
}

func (s *adminServiceImpl) SetAccountError(ctx context.Context, id int64, errorMsg string) error {
	return s.accountRepo.SetError(ctx, id, errorMsg)
}

func (s *adminServiceImpl) SetAccountSchedulable(ctx context.Context, id int64, schedulable bool) (*Account, error) {
	// B2-③ 保存期无价门禁：手动启用调度（false→true）与保存路径的「启用」是同一
	// 调度准入开关，ollama_cloud 账号必须先过门禁，否则存量不合规账号可被一键放量
	// （评审收口）。判定复用 ollamaCloudSchedulableBySave（active + Schedulable），
	// 与单账号 Update 的启用语义一致；停用（true→false）属维护性操作，放行不校验。
	if schedulable {
		account, err := s.accountRepo.GetByID(ctx, id)
		if err != nil {
			return nil, err
		}
		if account.IsOllamaCloud() && !ollamaCloudSchedulableBySave(account) {
			if err := validateOllamaCloudAccountModelPricingGate(s.billingService, account); err != nil {
				return nil, err
			}
		}
	}
	if err := s.accountRepo.SetSchedulable(ctx, id, schedulable); err != nil {
		return nil, err
	}
	updated, err := s.accountRepo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	return updated, nil
}

func (s *adminServiceImpl) RevertAccountProxyFallback(ctx context.Context, id int64) error {
	writer, ok := s.accountRepo.(OpenAIOAuthPolicyTransactionRepository)
	if !ok {
		return errors.New("account proxy restoration requires atomic repository support")
	}
	return writer.RunOpenAIOAuthPolicyTransaction(ctx, func(writeCtx context.Context, repo AccountRepository) error {
		if err := repo.RevertProxyFallback(writeCtx, id); err != nil {
			return err
		}
		account, err := repo.GetByID(writeCtx, id)
		if err != nil {
			return fmt.Errorf("get account after proxy revert: %w", err)
		}
		return propagateAccountProxyToShadows(writeCtx, repo, id, account.ProxyID)
	})
}

// CreateShadow 为指定 OpenAI OAuth 母账号创建 spark 维度影子账号（一母一影）。
// 安全不变量：Credentials 恒不含 auth token（仅 model_mapping，守卫 isAllowedSparkShadowCredentialsUpdate 放行）。
func (s *adminServiceImpl) CreateShadow(ctx context.Context, parentID int64, opts ShadowOptions) (*Account, error) {
	// 1. 加载母账号并校验平台/类型
	parent, err := s.accountRepo.GetByID(ctx, parentID)
	if err != nil {
		return nil, fmt.Errorf("get parent account: %w", err)
	}
	if !parent.IsOpenAIOAuth() {
		return nil, infraerrors.New(http.StatusBadRequest, "SPARK_SHADOW_INVALID_PARENT",
			"spark shadow requires an OpenAI OAuth parent account")
	}
	// G6:母账号本身不能是影子,否则会建出二级影子——resolveCredentialAccount 只解一层,
	// 会解析到无凭据的一级影子,进入坏调度/上游失败。
	if parent.IsCredentialShadow() {
		return nil, infraerrors.New(http.StatusBadRequest, "SPARK_SHADOW_PARENT_IS_SHADOW",
			"spark shadow parent must be a real account, not another spark shadow")
	}

	// 2. 一母一影校验
	shadows, err := s.accountRepo.ListShadowsByParent(ctx, parentID)
	if err != nil {
		return nil, fmt.Errorf("check existing spark shadows: %w", err)
	}
	if len(shadows) > 0 {
		return nil, infraerrors.New(http.StatusConflict, "SPARK_SHADOW_ALREADY_EXISTS",
			"parent account already has a spark shadow account")
	}

	// 3. 解析分组。未指定 GroupIDs 时:优先**继承母账号当前分组**(影子与母同路由域,母在自定义
	// 组时该组的 spark 请求也能选到影子;G1 决策);母无分组再回落 openai-default(F4)。
	// 显式指定 GroupIDs 时,与 UpdateAccount 对齐先校验存在性(创建前),避免建出影子后再因无效组
	// 失败而留下孤儿影子(一母一影唯一索引会挡住重试)——外审 C/P1。
	groupIDs := opts.GroupIDs
	if len(groupIDs) > 0 {
		if s.groupRepo != nil {
			if err := s.validateGroupIDsExist(ctx, groupIDs); err != nil {
				return nil, err
			}
		}
	} else if len(parent.GroupIDs) > 0 {
		groupIDs = append([]int64(nil), parent.GroupIDs...)
	} else if s.groupRepo != nil {
		defaultGroupName := PlatformOpenAI + "-default"
		if groups, gerr := s.groupRepo.ListActiveByPlatform(ctx, PlatformOpenAI); gerr == nil {
			for _, g := range groups {
				if g.Name == defaultGroupName {
					groupIDs = []int64{g.ID}
					break
				}
			}
		}
	}
	if err := s.ValidateAccountGroupBindings(ctx, groupIDs); err != nil {
		return nil, err
	}
	policy, policyConfigured, policyValid := parent.OpenAIOAuthSessionPolicy()
	if policyConfigured && !policyValid {
		return nil, errors.New("parent OpenAI OAuth session-sharing policy is invalid")
	}
	if policyConfigured && policy.Enabled {
		if !sameGroupIDs(policy.AllowedGroupIDs, normalizedGroupIDs(groupIDs)) {
			return nil, errors.New("spark shadow groups must exactly match the parent OpenAI OAuth session-sharing whitelist")
		}
	}

	// 4. 构造影子账号（安全不变量：Credentials 恒不含 auth token，仅含 model_mapping）。
	// name 为空时默认 "<母账号名> (Spark)"——否则空 name 会在 ent(name NotEmpty)处变成裸 500
	// (外审 E/P2);并 rune 安全截断到 ent MaxLen(100)。
	name := strings.TrimSpace(opts.Name)
	if name == "" {
		name = parent.Name + " (Spark)"
	}
	if runes := []rune(name); len(runes) > 100 {
		name = string(runes[:100])
	}
	// 并发未指定(<=0)时继承母账号，避免 0 被限流器解读为"无限并发"（外审 F3）。
	concurrency := opts.Concurrency
	if concurrency <= 0 {
		concurrency = parent.Concurrency
	}
	// 优先级未指定(<=0)时继承母账号——前端一键创建只传 name,opts.Priority 省略即 0,而调度
	// 比较是「数值越小越优先」(openai_account_scheduler.isOpenAIAccountCandidateBetter),且 repo
	// 显式 SetPriority 会绕过 ent 默认 50,直写 0 会让影子意外抢到最高优先级(外审第5轮 P1)。
	// 与上方 Concurrency 一致采用「省略继承母账号」语义(影子的 proxy/分组/并发亦全部继承母账号)。
	priority := opts.Priority
	if priority <= 0 {
		priority = parent.Priority
	}
	shadowExtra := map[string]any{
		openAILongContextBillingEnabledKey: parent.IsOpenAILongContextBillingEnabled(),
	}
	if rawPolicy, configured := parent.Extra[OpenAIOAuthSessionPolicyExtraKey]; configured {
		// The shadow uses the same OAuth credential and must retain the same
		// whitelist/domain policy as its parent. Clone through JSON to avoid
		// sharing a mutable map with the parent account object.
		cloned, cloneErr := cloneAccountJSONMap(map[string]any{OpenAIOAuthSessionPolicyExtraKey: rawPolicy})
		if cloneErr != nil {
			return nil, fmt.Errorf("clone parent OpenAI OAuth session-sharing policy: %w", cloneErr)
		}
		shadowExtra[OpenAIOAuthSessionPolicyExtraKey] = cloned[OpenAIOAuthSessionPolicyExtraKey]
	}
	shadow := &Account{
		Name:            name,
		Platform:        PlatformOpenAI,
		Type:            AccountTypeOAuth,
		Status:          StatusActive,
		Credentials:     map[string]any{"model_mapping": defaultSparkShadowModelMapping()},
		ParentAccountID: &parentID,
		QuotaDimension:  QuotaDimensionSpark,
		ProxyID:         parent.ProxyID,
		Priority:        priority,
		Concurrency:     concurrency,
		Schedulable:     true,
		Extra:           shadowExtra,
	}

	// 5. Persist the shadow and its routes atomically whenever the repository
	// supports it. A policy-enabled parent requires that capability: compensating
	// deletion is not strong enough for an authorization boundary.
	atomicCreator := s.accountDuplicateRepo
	if atomicCreator == nil && policyConfigured {
		atomicCreator, _ = s.accountRepo.(AccountDuplicateRepository)
	}
	if policyConfigured && atomicCreator == nil {
		return nil, errors.New("OpenAI OAuth session policy requires atomic Spark shadow and group persistence")
	}
	if atomicCreator != nil {
		groups := make([]AccountGroup, 0, len(groupIDs))
		for index, groupID := range groupIDs {
			groups = append(groups, AccountGroup{GroupID: groupID, Priority: index + 1})
		}
		if err := atomicCreator.CreateWithAccountGroups(ctx, shadow, groups); err != nil {
			if existing, qerr := s.accountRepo.ListShadowsByParent(ctx, parentID); qerr == nil && len(existing) > 0 {
				return nil, infraerrors.New(http.StatusConflict, "SPARK_SHADOW_ALREADY_EXISTS",
					"parent account already has a spark shadow account")
			}
			return nil, fmt.Errorf("create spark shadow: %w", err)
		}
		return shadow, nil
	}

	// Legacy repositories without policy support retain the existing best-effort
	// compensation path. Production admin repositories always use the atomic path.
	if err := s.accountRepo.Create(ctx, shadow); err != nil {
		if existing, qerr := s.accountRepo.ListShadowsByParent(ctx, parentID); qerr == nil && len(existing) > 0 {
			return nil, infraerrors.New(http.StatusConflict, "SPARK_SHADOW_ALREADY_EXISTS",
				"parent account already has a spark shadow account")
		}
		return nil, fmt.Errorf("create spark shadow: %w", err)
	}
	if len(groupIDs) > 0 {
		if err := s.accountRepo.BindGroups(ctx, shadow.ID, groupIDs); err != nil {
			if delErr := s.accountRepo.Delete(context.WithoutCancel(ctx), shadow.ID); delErr != nil {
				slog.Error("spark_shadow_bind_groups_rollback_failed",
					"shadow_id", shadow.ID, "parent_id", parentID, "delete_err", delErr)
			}
			return nil, fmt.Errorf("bind groups for spark shadow: %w", err)
		}
		shadow.GroupIDs = groupIDs
	}

	return shadow, nil
}

// propagateProxyToShadows syncs proxyID to all spark shadow accounts of parentID.
// It is called synchronously so that proxy changes are immediately consistent;
// accountRepo.Update triggers the scheduler outbox + cache propagation internally.
// Calling this for a non-parent account is a harmless no-op.
func (s *adminServiceImpl) propagateProxyToShadows(ctx context.Context, parentID int64, proxyID *int64) error {
	return propagateAccountProxyToShadows(ctx, s.accountRepo, parentID, proxyID)
}

func propagateOpenAIOAuthSessionPolicyToShadowsWithRepo(ctx context.Context, repo AccountRepository, parent *Account, groupIDs []int64) error {
	if parent == nil || parent.IsCredentialShadow() || !parent.IsOpenAIOAuth() {
		return nil
	}

	policy, configured, valid := parent.OpenAIOAuthSessionPolicy()
	if configured && !valid {
		return errors.New("parent OpenAI OAuth session-sharing policy is invalid")
	}

	shadows, err := repo.ListShadowsByParent(ctx, parent.ID)
	if err != nil {
		return fmt.Errorf("list spark shadows for OpenAI OAuth session policy propagation: %w", err)
	}
	groupIDs = normalizedGroupIDs(groupIDs)

	for _, shadow := range shadows {
		if shadow == nil {
			continue
		}

		// When sharing is enabled, persist the restrictive policy before adding
		// any new route. When disabling sharing, remove obsolete routes first so
		// a stale shadow cannot remain reachable after its policy is removed.
		if policy.Enabled {
			if err := syncOpenAIOAuthSessionPolicyToSparkShadow(ctx, repo, parent, shadow, configured); err != nil {
				return err
			}
			if err := repo.BindGroups(ctx, shadow.ID, groupIDs); err != nil {
				return fmt.Errorf("bind groups for spark shadow %d while propagating OpenAI OAuth session policy: %w", shadow.ID, err)
			}
			continue
		}

		if err := repo.BindGroups(ctx, shadow.ID, groupIDs); err != nil {
			return fmt.Errorf("bind groups for spark shadow %d while propagating OpenAI OAuth session policy: %w", shadow.ID, err)
		}
		if err := syncOpenAIOAuthSessionPolicyToSparkShadow(ctx, repo, parent, shadow, configured); err != nil {
			return err
		}
	}
	return nil
}

func syncOpenAIOAuthSessionPolicyToSparkShadow(ctx context.Context, repo AccountRepository, parent, shadow *Account, configured bool) error {
	if shadow == nil {
		return nil
	}
	if shadow.Extra == nil {
		shadow.Extra = make(map[string]any)
	}
	if configured {
		rawPolicy := parent.Extra[OpenAIOAuthSessionPolicyExtraKey]
		cloned, err := cloneAccountJSONMap(map[string]any{OpenAIOAuthSessionPolicyExtraKey: rawPolicy})
		if err != nil {
			return fmt.Errorf("clone OpenAI OAuth session policy for spark shadow %d: %w", shadow.ID, err)
		}
		shadow.Extra[OpenAIOAuthSessionPolicyExtraKey] = cloned[OpenAIOAuthSessionPolicyExtraKey]
	} else {
		delete(shadow.Extra, OpenAIOAuthSessionPolicyExtraKey)
	}
	if err := repo.Update(ctx, shadow); err != nil {
		return fmt.Errorf("update spark shadow %d OpenAI OAuth session policy: %w", shadow.ID, err)
	}
	return nil
}

// propagateAccountProxyToShadows 把母账号的 proxy 同步到其所有 spark 影子(影子 proxy 恒继承母账号)。
// 供 AdminService 编辑路径与 CRS 同步路径共用——后者改动母账号 proxy 后必须同样传播,否则影子保留
// 旧 proxy 出现出站漂移(外审第8轮)。
func propagateAccountProxyToShadows(ctx context.Context, repo AccountRepository, parentID int64, proxyID *int64) error {
	shadows, err := repo.ListShadowsByParent(ctx, parentID)
	if err != nil {
		return fmt.Errorf("list spark shadows for proxy propagation: %w", err)
	}
	for _, shadow := range shadows {
		shadow.ProxyID = proxyID
		if err := repo.Update(ctx, shadow); err != nil {
			return fmt.Errorf("update spark shadow %d proxy: %w", shadow.ID, err)
		}
	}
	return nil
}

// checkMixedChannelRisk 检查分组中是否存在混合渠道（Antigravity + Anthropic）
// 如果存在混合，返回错误提示用户确认
func (s *adminServiceImpl) checkMixedChannelRisk(ctx context.Context, currentAccountID int64, currentAccountPlatform string, groupIDs []int64) error {
	// 判断当前账号的渠道类型（基于 platform 字段，而不是 type 字段）
	currentPlatform := getAccountPlatform(currentAccountPlatform)
	if currentPlatform == "" {
		// 不是 Antigravity 或 Anthropic，无需检查
		return nil
	}

	// 检查每个分组中的其他账号
	for _, groupID := range groupIDs {
		accounts, err := s.accountRepo.ListByGroup(ctx, groupID)
		if err != nil {
			return fmt.Errorf("get accounts in group %d: %w", groupID, err)
		}

		// 检查是否存在不同渠道的账号
		for _, account := range accounts {
			if currentAccountID > 0 && account.ID == currentAccountID {
				continue // 跳过当前账号
			}

			otherPlatform := getAccountPlatform(account.Platform)
			if otherPlatform == "" {
				continue // 不是 Antigravity 或 Anthropic，跳过
			}

			// 检测混合渠道
			if currentPlatform != otherPlatform {
				group, _ := s.groupRepo.GetByID(ctx, groupID)
				groupName := fmt.Sprintf("Group %d", groupID)
				if group != nil {
					groupName = group.Name
				}

				return &MixedChannelError{
					GroupID:         groupID,
					GroupName:       groupName,
					CurrentPlatform: currentPlatform,
					OtherPlatform:   otherPlatform,
				}
			}
		}
	}

	return nil
}

func (s *adminServiceImpl) validateGroupIDsExist(ctx context.Context, groupIDs []int64) error {
	if len(groupIDs) == 0 {
		return nil
	}
	if s.groupRepo == nil {
		return errors.New("group repository not configured")
	}

	if batchReader, ok := s.groupRepo.(groupExistenceBatchReader); ok {
		existsByID, err := batchReader.ExistsByIDs(ctx, groupIDs)
		if err != nil {
			return fmt.Errorf("check groups exists: %w", err)
		}
		for _, groupID := range groupIDs {
			if groupID <= 0 || !existsByID[groupID] {
				return fmt.Errorf("get group: %w", ErrGroupNotFound)
			}
		}
		return nil
	}

	for _, groupID := range groupIDs {
		if _, err := s.groupRepo.GetByID(ctx, groupID); err != nil {
			return fmt.Errorf("get group: %w", err)
		}
	}
	return nil
}

// ValidateAccountGroupBindings is the shared fail-closed policy boundary for
// every account path that accepts explicit group bindings.
func (s *adminServiceImpl) ValidateAccountGroupBindings(ctx context.Context, groupIDs []int64) error {
	if len(groupIDs) == 0 || s.cfg == nil || s.cfg.RunMode != config.RunModeSimple {
		return nil
	}
	if s.groupRepo == nil {
		return errors.New("group repository not configured")
	}
	seen := make(map[int64]struct{}, len(groupIDs))
	for _, groupID := range groupIDs {
		if groupID <= 0 {
			return fmt.Errorf("get group: %w", ErrGroupNotFound)
		}
		if _, ok := seen[groupID]; ok {
			continue
		}
		seen[groupID] = struct{}{}
		group, err := s.groupRepo.GetByIDLite(ctx, groupID)
		if err != nil {
			return fmt.Errorf("get group: %w", err)
		}
		if !IsGroupBindableInSimpleMode(group) {
			return infraerrors.BadRequest("SIMPLE_MODE_GROUP_NOT_BINDABLE", "composite groups cannot be bound in simple mode")
		}
	}
	return nil
}

// CheckMixedChannelRisk checks whether target groups contain mixed channels for the current account platform.
func (s *adminServiceImpl) CheckMixedChannelRisk(ctx context.Context, currentAccountID int64, currentAccountPlatform string, groupIDs []int64) error {
	return s.checkMixedChannelRisk(ctx, currentAccountID, currentAccountPlatform, groupIDs)
}

// getAccountPlatform 根据账号 platform 判断混合渠道检查用的平台标识
func getAccountPlatform(accountPlatform string) string {
	switch strings.ToLower(strings.TrimSpace(accountPlatform)) {
	case PlatformAntigravity:
		return "Antigravity"
	case PlatformAnthropic, "claude":
		return "Anthropic"
	default:
		return ""
	}
}

// MixedChannelError 混合渠道错误
type MixedChannelError struct {
	GroupID         int64
	GroupName       string
	CurrentPlatform string
	OtherPlatform   string
}

func (e *MixedChannelError) Error() string {
	return fmt.Sprintf("mixed_channel_warning: Group '%s' contains both %s and %s accounts. Using mixed channels in the same context may cause thinking block signature validation issues, which will fallback to non-thinking mode for historical messages.",
		e.GroupName, e.CurrentPlatform, e.OtherPlatform)
}

func (s *adminServiceImpl) ResetAccountQuota(ctx context.Context, id int64) error {
	account, err := s.accountRepo.GetByID(ctx, id)
	if err != nil {
		return err
	}
	// spark 影子账号不持自有配额(凭据透传母账号、spark 用量走独立 codex_* 维度由 QueryUsage 维护),
	// 通用 quota 重置对其无意义且语义不一致——明确 400 拒绝(与 OpenAI reset-credit 对影子一致)(外审第7轮 P2)。
	if account.IsCredentialShadow() {
		return infraerrors.New(http.StatusBadRequest, "SPARK_SHADOW_NO_QUOTA_RESET",
			"cannot reset quota for a spark shadow account; manage it on the parent account")
	}
	return s.accountRepo.ResetQuotaUsedAndClearRateLimitCooldown(ctx, id)
}

func (s *adminServiceImpl) resolveOpenAIOutboundIdentity(ctx context.Context, account *Account) openAIOutboundIdentity {
	var settingService *SettingService
	if s != nil {
		settingService = s.settingService
	}
	return resolveOpenAIOutboundIdentityFromSettings(ctx, account, settingService)
}

// ForceOpenAIPrivacy 强制重新设置 OpenAI OAuth 账号隐私，无论当前状态。
// 这是管理员手动入口；官方 Codex 不会在登录/刷新时 PATCH 训练开关。
func (s *adminServiceImpl) ForceOpenAIPrivacy(ctx context.Context, account *Account) string {
	if s == nil || account == nil {
		return ""
	}
	if account.IsCredentialShadow() {
		return ""
	}
	if account.Platform != PlatformOpenAI || account.Type != AccountTypeOAuth {
		return ""
	}
	if s.privacyClientFactory == nil {
		return ""
	}
	guarded, ok := s.accountRepo.(CredentialStateMutationRepository)
	if !ok {
		return ""
	}
	// A freshly created account is not yet hydrated. Acquire the complete owner
	// once, before reading its token or route; an already acquired request keeps
	// its immutable owner instead of combining it with a second proxy lookup.
	owner, err := requestCredentialAccount(ctx, account)
	if !requestCredentialOwnerBound(ctx, account) {
		owner, err = s.accountRepo.GetByID(ctx, account.ID)
	}
	if err != nil || owner == nil || owner.IsCredentialShadow() || owner.Platform != PlatformOpenAI || owner.Type != AccountTypeOAuth {
		return ""
	}
	owner = snapshotRequestCredentialAccount(owner)
	proxyURL, err := requestCredentialOwnerProxyURL(context.Background(), owner)
	if err != nil {
		return ""
	}

	token, _ := owner.Credentials["access_token"].(string)
	if token == "" {
		return ""
	}

	chatGPTAccountID, _ := owner.Credentials["chatgpt_account_id"].(string)
	var settings *SettingService
	if s != nil {
		settings = s.settingService
	}
	ctx = withManagedOpenAICodexResidency(ctx, settings)
	mode := disableOpenAITraining(ctx, s.privacyClientFactory, token, proxyURL, chatGPTAccountID, s.resolveOpenAIOutboundIdentity(ctx, owner))
	if mode == "" {
		return ""
	}

	accepted, err := guarded.ApplyCredentialStateMutation(ctx, owner, CredentialStateMutation{Extra: map[string]any{"privacy_mode": mode}})
	if err != nil {
		logger.LegacyPrintf("service.admin", "force_update_openai_privacy_mode_failed: account_id=%d err=%v", account.ID, err)
		return mode
	}
	if !accepted {
		return ""
	}
	if account.Extra == nil {
		account.Extra = make(map[string]any)
	}
	account.Extra["privacy_mode"] = mode
	return mode
}

// EnsureAntigravityPrivacy 检查 Antigravity OAuth 账号隐私状态。
// 仅当 privacy_mode 已成功设置（"privacy_set"）时跳过；
// 未设置或之前失败（"privacy_set_failed"）均会重试。
func (s *adminServiceImpl) EnsureAntigravityPrivacy(ctx context.Context, account *Account) string {
	if account.Platform != PlatformAntigravity || account.Type != AccountTypeOAuth {
		return ""
	}
	if account.Extra != nil {
		if existing, ok := account.Extra["privacy_mode"].(string); ok && existing == AntigravityPrivacySet {
			return existing
		}
	}

	token, _ := account.Credentials["access_token"].(string)
	if token == "" {
		return ""
	}

	projectID, _ := account.Credentials["project_id"].(string)

	var proxyURL string
	if account.ProxyID != nil {
		if p, err := s.proxyRepo.GetByID(ctx, *account.ProxyID); err == nil && p != nil {
			proxyURL = p.URL()
		}
	}

	mode := setAntigravityPrivacy(ctx, token, projectID, proxyURL)
	if mode == "" {
		return ""
	}

	if err := s.accountRepo.UpdateExtra(ctx, account.ID, map[string]any{"privacy_mode": mode}); err != nil {
		logger.LegacyPrintf("service.admin", "update_antigravity_privacy_mode_failed: account_id=%d err=%v", account.ID, err)
		return mode
	}
	applyAntigravityPrivacyMode(account, mode)
	return mode
}

// ForceAntigravityPrivacy 强制重新设置 Antigravity OAuth 账号隐私，无论当前状态。
func (s *adminServiceImpl) ForceAntigravityPrivacy(ctx context.Context, account *Account) string {
	if account.Platform != PlatformAntigravity || account.Type != AccountTypeOAuth {
		return ""
	}

	token, _ := account.Credentials["access_token"].(string)
	if token == "" {
		return ""
	}

	projectID, _ := account.Credentials["project_id"].(string)

	var proxyURL string
	if account.ProxyID != nil {
		if p, err := s.proxyRepo.GetByID(ctx, *account.ProxyID); err == nil && p != nil {
			proxyURL = p.URL()
		}
	}

	mode := setAntigravityPrivacy(ctx, token, projectID, proxyURL)
	if mode == "" {
		return ""
	}

	if err := s.accountRepo.UpdateExtra(ctx, account.ID, map[string]any{"privacy_mode": mode}); err != nil {
		logger.LegacyPrintf("service.admin", "force_update_antigravity_privacy_mode_failed: account_id=%d err=%v", account.ID, err)
		return mode
	}
	applyAntigravityPrivacyMode(account, mode)
	return mode
}
