//go:build unit

package service

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"reflect"
	"strconv"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/stretchr/testify/require"
)

// 上游 7d_oi 窗口耗尽会给账号写入 model_rate_limits["claude-fable-5"]，冷却到窗口重置时间。
// 如果期间用户用重置卡让上游额度提前归零，本地原本没有任何撤销路径：请求一直在本地
// 被判为 model_rate_limited，直到旧的 rate_limit_reset_at 到期为止。
//
// 下面锁定恢复规则：只有上游**明确**回报 7d_oi 用量回落到耗尽线以下、且已有记录来自
// 窗口耗尽时，才按单 key 撤销；缺失数据、积分不足、窗口仍被拒、以及其它模型都不受影响。

type fableRecoveryRepo struct {
	sessionWindowMockRepo
	clearedScopes []string
	clearErr      error
	currentLimit  map[string]any
	mutation      *CredentialStateMutation
	accountClear  bool
}

func (r *fableRecoveryRepo) ApplyCredentialStateMutation(_ context.Context, _ *Account, mutation CredentialStateMutation) (bool, error) {
	r.mutation = &mutation
	if r.currentLimit != nil && !reflect.DeepEqual(r.currentLimit, mutation.ObservedModelRateLimit) {
		return false, nil
	}
	r.clearedScopes = append(r.clearedScopes, mutation.ClearModelRateLimitScope)
	return r.clearErr == nil, r.clearErr
}

func (r *fableRecoveryRepo) ClearAnthropicOAuthRateLimitIfObserved(_ context.Context, _ int64, _, _ time.Time) (bool, error) {
	return r.accountClear, nil
}

type anthropicRateLimitGenerationRepo struct {
	fableRecoveryRepo
	mu        sync.Mutex
	limitedAt time.Time
	resetAt   time.Time
	present   bool
}

func (r *anthropicRateLimitGenerationRepo) ClearAnthropicOAuthRateLimitIfObserved(_ context.Context, _ int64, observedLimitedAt, observedResetAt time.Time) (bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.present || !r.limitedAt.Equal(observedLimitedAt) || !r.resetAt.Equal(observedResetAt) {
		return false, nil
	}
	r.present = false
	return true, nil
}

func (r *anthropicRateLimitGenerationRepo) UpdateExtra(context.Context, int64, map[string]any) error {
	return nil
}

func (r *anthropicRateLimitGenerationRepo) UpdateSessionWindowEnd(context.Context, int64, time.Time) error {
	return nil
}

func (r *anthropicRateLimitGenerationRepo) current() (time.Time, time.Time, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.limitedAt, r.resetAt, r.present
}

type generationClaudeUsageFetcher struct {
	firstStarted chan struct{}
	releaseFirst chan struct{}
	mu           sync.Mutex
	calls        int
	response     *ClaudeUsageResponse
	err          error
}

func (f *generationClaudeUsageFetcher) FetchUsage(context.Context, string, string) (*ClaudeUsageResponse, error) {
	return nil, errors.New("unexpected legacy usage fetch")
}

func (f *generationClaudeUsageFetcher) FetchUsageWithOptions(context.Context, *ClaudeUsageFetchOptions) (*ClaudeUsageResponse, error) {
	f.mu.Lock()
	f.calls++
	call := f.calls
	f.mu.Unlock()
	if call == 1 {
		close(f.firstStarted)
		<-f.releaseFirst
	}
	return f.response, f.err
}

func newFableRecoveryAccount(reason string, extraLimits map[string]any) *Account {
	limits := map[string]any{
		anthropicFableRateLimitKey: map[string]any{
			"rate_limited_at":     time.Now().Add(-2 * time.Hour).UTC().Format(time.RFC3339),
			"rate_limit_reset_at": time.Now().Add(3 * 24 * time.Hour).UTC().Format(time.RFC3339),
			"reason":              reason,
		},
	}
	for scope, payload := range extraLimits {
		limits[scope] = payload
	}
	return &Account{
		ID:       42,
		Platform: PlatformAnthropic,
		Type:     AccountTypeOAuth,
		Extra:    map[string]any{modelRateLimitsKey: limits},
	}
}

func fableUsageHeaders(utilization string, rejected bool) http.Header {
	headers := http.Header{}
	headers.Set("anthropic-ratelimit-unified-5h-status", "allowed")
	if rejected {
		headers.Set("anthropic-ratelimit-unified-7d_oi-status", "rejected")
	}
	if utilization != "" {
		headers.Set("anthropic-ratelimit-unified-7d_oi-utilization", utilization)
	}
	headers.Set("anthropic-ratelimit-unified-7d_oi-reset", strconv.FormatInt(time.Now().Add(7*24*time.Hour).Unix(), 10))
	return headers
}

func TestPassiveUsageClearsExhaustedFableLimitAfterQuotaReset(t *testing.T) {
	ctx := context.Background()
	repo := &fableRecoveryRepo{}
	svc := &RateLimitService{accountRepo: repo}
	account := newFableRecoveryAccount(anthropicFableWindowReason, nil)

	require.True(t, account.isModelRateLimitedWithContext(ctx, "claude-fable-5-2"),
		"前提：窗口耗尽后 Fable 请求被本地拦截")

	// 重置卡生效：上游回报该窗口 0%。
	svc.samplePassiveUsageFromHeaders(ctx, account, fableUsageHeaders("0", false))

	require.Equal(t, []string{anthropicFableRateLimitKey}, repo.clearedScopes,
		"必须只按 claude-fable-5 这一个 scope 撤销")
	require.False(t, account.isModelRateLimitedWithContext(ctx, "claude-fable-5-2"),
		"本实例的账号快照要同步解除，否则当前实例仍会继续跳过该账号")
}

func TestPassiveUsageKeepsFableLimitWhenUtilizationMissing(t *testing.T) {
	ctx := context.Background()
	repo := &fableRecoveryRepo{}
	svc := &RateLimitService{accountRepo: repo}
	account := newFableRecoveryAccount(anthropicFableWindowReason, nil)

	// 缺失不等于 0：上游没给 7d_oi 用量时不得撤销。
	svc.samplePassiveUsageFromHeaders(ctx, account, fableUsageHeaders("", false))

	require.Empty(t, repo.clearedScopes)
	require.True(t, account.isModelRateLimitedWithContext(ctx, "claude-fable-5-2"))
}

func TestPassiveUsageKeepsFableLimitWhileWindowStillRejected(t *testing.T) {
	ctx := context.Background()
	repo := &fableRecoveryRepo{}
	svc := &RateLimitService{accountRepo: repo}
	account := newFableRecoveryAccount(anthropicFableWindowReason, nil)

	// 窗口仍是 rejected 时，即使 utilization 因为口径差异低于 1.0 也不能撤销。
	svc.samplePassiveUsageFromHeaders(ctx, account, fableUsageHeaders("0.5", true))

	require.Empty(t, repo.clearedScopes)
	require.True(t, account.isModelRateLimitedWithContext(ctx, "claude-fable-5-2"))
}

func TestPassiveUsageKeepsFableLimitWhenUtilizationStillHigh(t *testing.T) {
	ctx := context.Background()
	repo := &fableRecoveryRepo{}
	svc := &RateLimitService{accountRepo: repo}
	account := newFableRecoveryAccount(anthropicFableWindowReason, nil)

	svc.samplePassiveUsageFromHeaders(ctx, account, fableUsageHeaders("0.98", false))

	require.Empty(t, repo.clearedScopes, "利用率仍接近耗尽线时不撤销")
}

func TestPassiveUsageKeepsCreditsRequiredLimit(t *testing.T) {
	ctx := context.Background()
	repo := &fableRecoveryRepo{}
	svc := &RateLimitService{accountRepo: repo}
	account := newFableRecoveryAccount(anthropicFableCreditsRequiredReason, nil)

	// 积分不足（credits required）与窗口耗尽语义不同，不能被窗口用量顺手清掉。
	svc.samplePassiveUsageFromHeaders(ctx, account, fableUsageHeaders("0", false))

	require.Empty(t, repo.clearedScopes)
	require.True(t, account.isModelRateLimitedWithContext(ctx, "claude-fable-5-2"))
}

func TestFableWindowRecoveryKeepsConcurrentScopeReplacement(t *testing.T) {
	for _, reason := range []string{anthropicFableCreditsRequiredReason, "admin_threshold", anthropicFableWindowReason} {
		t.Run(reason, func(t *testing.T) {
			account := newFableRecoveryAccount(anthropicFableWindowReason, nil)
			limits := account.Extra[modelRateLimitsKey].(map[string]any)
			observed := limits[anthropicFableRateLimitKey].(map[string]any)
			// The observation still has the old exhausted-window record while
			// storage has received a newer rejection or administrator decision.
			replacement := map[string]any{
				"reason": reason, "rate_limit_reset_at": observed["rate_limit_reset_at"],
				"rate_limited_at": time.Now().UTC().Format(time.RFC3339),
			}
			repo := &fableRecoveryRepo{currentLimit: replacement}
			require.False(t, recoverAnthropicFableWindowLimit(context.Background(), repo, account, 0))
			require.Empty(t, repo.clearedScopes)
			require.NotNil(t, repo.mutation)
			require.Equal(t, anthropicFableRateLimitKey, repo.mutation.ClearModelRateLimitScope)
			require.Equal(t, observed, repo.mutation.ObservedModelRateLimit)
			require.True(t, account.isRateLimitActiveForKey(anthropicFableRateLimitKey), "rejected CAS must preserve the local snapshot")
		})
	}
}

func TestFableWindowRecoveryRejectsInvalidUtilization(t *testing.T) {
	for _, raw := range []string{"NaN", "+Inf", "-Inf", "-0.1"} {
		t.Run(raw, func(t *testing.T) {
			repo := &fableRecoveryRepo{}
			account := newFableRecoveryAccount(anthropicFableWindowReason, nil)
			headers := fableUsageHeaders(raw, false)
			headers.Set("anthropic-ratelimit-unified-5h-utilization", raw)
			headers.Set("anthropic-ratelimit-unified-7d-utilization", raw)
			(&RateLimitService{accountRepo: repo}).samplePassiveUsageFromHeaders(context.Background(), account, headers)
			require.Empty(t, repo.clearedScopes)
			require.Nil(t, repo.mutation)
			require.True(t, account.isRateLimitActiveForKey(anthropicFableRateLimitKey))
			for _, call := range repo.updateExtraCalls {
				require.NotContains(t, call.Updates, "session_window_utilization")
				require.NotContains(t, call.Updates, "passive_usage_7d_utilization")
				require.NotContains(t, call.Updates, "passive_usage_7d_oi_utilization")
			}
		})
	}
	for _, utilization := range []float64{math.NaN(), math.Inf(1), math.Inf(-1), -1} {
		repo := &fableRecoveryRepo{}
		account := newFableRecoveryAccount(anthropicFableWindowReason, nil)
		(&AccountUsageService{accountRepo: repo}).syncActiveToPassive(context.Background(), account, &UsageInfo{
			FiveHour: &UsageProgress{Utilization: utilization}, SevenDay: &UsageProgress{Utilization: utilization}, SevenDayFable: &UsageProgress{Utilization: utilization},
		})
		require.Empty(t, repo.updateExtraCalls)
		require.Empty(t, repo.clearedScopes)
		require.Nil(t, repo.mutation)
		require.True(t, account.isRateLimitActiveForKey(anthropicFableRateLimitKey))
	}
}

func TestFableWindowRecoveryRequiresConditionalRepository(t *testing.T) {
	account := newFableRecoveryAccount(anthropicFableWindowReason, nil)
	require.False(t, recoverAnthropicFableWindowLimit(context.Background(), &sessionWindowMockRepo{}, account, 0))
	require.True(t, account.isRateLimitActiveForKey(anthropicFableRateLimitKey))
}

func TestPassiveUsageKeepsOtherModelLimitsWhenRecoveringFable(t *testing.T) {
	ctx := context.Background()
	repo := &fableRecoveryRepo{}
	svc := &RateLimitService{accountRepo: repo}
	otherLimit := map[string]any{
		"rate_limited_at":     time.Now().Add(-time.Hour).UTC().Format(time.RFC3339),
		"rate_limit_reset_at": time.Now().Add(6 * time.Hour).UTC().Format(time.RFC3339),
		"reason":              anthropicFableWindowReason,
	}
	account := newFableRecoveryAccount(anthropicFableWindowReason, map[string]any{
		"claude-opus-4-1": otherLimit,
	})

	svc.samplePassiveUsageFromHeaders(ctx, account, fableUsageHeaders("0", false))

	require.Equal(t, []string{anthropicFableRateLimitKey}, repo.clearedScopes)
	require.False(t, account.isRateLimitActiveForKey(anthropicFableRateLimitKey))
	require.True(t, account.isRateLimitActiveForKey("claude-opus-4-1"),
		"其它模型的限流必须原样保留")
}

func TestPassiveUsageKeepsLimitWhenClearFails(t *testing.T) {
	ctx := context.Background()
	repo := &fableRecoveryRepo{clearErr: errors.New("db unavailable")}
	svc := &RateLimitService{accountRepo: repo}
	account := newFableRecoveryAccount(anthropicFableWindowReason, nil)

	svc.samplePassiveUsageFromHeaders(ctx, account, fableUsageHeaders("0", false))

	require.Equal(t, []string{anthropicFableRateLimitKey}, repo.clearedScopes)
	require.True(t, account.isModelRateLimitedWithContext(ctx, "claude-fable-5-2"),
		"写库失败时不能只改内存快照，否则本实例放行而调度快照仍拦截")
}

// 主动用量刷新（管理端「刷新额度」）是另一个观测点：上游 usage API 明确给出
// 已回落的 7d_oi 用量时同样要撤销；API 没给这个窗口时保持原状。
func TestSyncActiveToPassiveClearsExhaustedFableLimit(t *testing.T) {
	ctx := context.Background()
	repo := &fableRecoveryRepo{}
	svc := &AccountUsageService{accountRepo: repo}

	t.Run("api reports recovery", func(t *testing.T) {
		account := newFableRecoveryAccount(anthropicFableWindowReason, nil)
		usage := &UsageInfo{SevenDayFable: &UsageProgress{Utilization: 3}}

		svc.syncActiveToPassive(ctx, account, usage)

		require.Equal(t, []string{anthropicFableRateLimitKey}, repo.clearedScopes)
		require.False(t, account.isRateLimitActiveForKey(anthropicFableRateLimitKey))
	})

	t.Run("api omits the fable window", func(t *testing.T) {
		repo.clearedScopes = nil
		account := newFableRecoveryAccount(anthropicFableWindowReason, nil)
		usage := &UsageInfo{SevenDayFable: nil}

		svc.syncActiveToPassive(ctx, account, usage)

		require.Empty(t, repo.clearedScopes, "上游未下发该窗口时不能当成 0")
		require.True(t, account.isRateLimitActiveForKey(anthropicFableRateLimitKey))
	})
}

func anthropicUsageResponse(t *testing.T, raw string) *ClaudeUsageResponse {
	t.Helper()
	var response ClaudeUsageResponse
	require.NoError(t, json.Unmarshal([]byte(raw), &response))
	return &response
}

func TestRecoverAnthropicOAuthAccountRateLimitRequiresExplicitRecoveredWindows(t *testing.T) {
	limitedAt := time.Now().Add(-time.Hour)
	resetAt := time.Now().Add(24 * time.Hour)
	account := &Account{
		ID:               42,
		Platform:         PlatformAnthropic,
		Type:             AccountTypeOAuth,
		RateLimitedAt:    &limitedAt,
		RateLimitResetAt: &resetAt,
	}
	repo := &fableRecoveryRepo{accountClear: true}

	response := anthropicUsageResponse(t, `{"five_hour":{"utilization":0},"seven_day":{"utilization":0}}`)
	require.True(t, recoverAnthropicOAuthAccountRateLimit(t.Context(), repo, account, response))
	require.Nil(t, account.RateLimitedAt)
	require.Nil(t, account.RateLimitResetAt)

	for name, raw := range map[string]string{
		"missing five hour":          `{"seven_day":{"utilization":0}}`,
		"missing seven day":          `{"five_hour":{"utilization":0}}`,
		"null five hour":             `{"five_hour":null,"seven_day":{"utilization":0}}`,
		"null seven day":             `{"five_hour":{"utilization":0},"seven_day":null}`,
		"null five hour utilization": `{"five_hour":{"utilization":null},"seven_day":{"utilization":0}}`,
		"null seven day utilization": `{"five_hour":{"utilization":0},"seven_day":{"utilization":null}}`,
		"five hour still exhausted":  `{"five_hour":{"utilization":100},"seven_day":{"utilization":0}}`,
		"seven day still exhausted":  `{"five_hour":{"utilization":0},"seven_day":{"utilization":100}}`,
	} {
		t.Run(name, func(t *testing.T) {
			limitedAt := time.Now().Add(-time.Hour)
			resetAt := time.Now().Add(24 * time.Hour)
			account := &Account{ID: 42, Platform: PlatformAnthropic, Type: AccountTypeOAuth, RateLimitedAt: &limitedAt, RateLimitResetAt: &resetAt}
			require.False(t, recoverAnthropicOAuthAccountRateLimit(t.Context(), repo, account, anthropicUsageResponse(t, raw)))
			require.NotNil(t, account.RateLimitResetAt)
		})
	}
}

// Account-level recovery scenarios: a fresh explicit healthy result clears the
// observed generation; cached, failed, missing or exhausted observations do not.
// A newer 429 written during an overlapping query must survive both callers.
func TestRecoverAnthropicOAuthAccountRateLimitDoesNotClearNewerGeneration(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		oldLimitedAt := time.Now().Add(-2 * time.Hour).UTC()
		oldResetAt := time.Now().Add(24 * time.Hour).UTC()
		newLimitedAt := oldLimitedAt.Add(time.Minute)
		newResetAt := oldResetAt.Add(time.Minute)
		repo := &anthropicRateLimitGenerationRepo{limitedAt: oldLimitedAt, resetAt: oldResetAt, present: true}
		fetcher := &generationClaudeUsageFetcher{
			firstStarted: make(chan struct{}), releaseFirst: make(chan struct{}),
			response: anthropicUsageResponse(t, `{"five_hour":{"utilization":0},"seven_day":{"utilization":0}}`),
		}
		svc := NewAccountUsageService(repo, nil, fetcher, nil, nil, nil, nil, nil, NewUsageCache(), nil, nil)
		oldAccount := &Account{ID: 42, Platform: PlatformAnthropic, Type: AccountTypeOAuth,
			Credentials: map[string]any{"access_token": "token"}, RateLimitedAt: &oldLimitedAt, RateLimitResetAt: &oldResetAt}
		newAccount := &Account{ID: 42, Platform: PlatformAnthropic, Type: AccountTypeOAuth,
			Credentials: map[string]any{"access_token": "token"}, RateLimitedAt: &newLimitedAt, RateLimitResetAt: &newResetAt}
		errs := make(chan error, 2)
		go func() { _, err := svc.GetUsageForAccount(t.Context(), oldAccount); errs <- err }()
		<-fetcher.firstStarted
		repo.mu.Lock()
		repo.limitedAt, repo.resetAt = newLimitedAt, newResetAt
		repo.mu.Unlock()
		go func() { _, err := svc.GetUsageForAccount(t.Context(), newAccount); errs <- err }()
		// Advance virtual time past the bounded jitter, then wait until the
		// second caller is blocked on the same flight before releasing it.
		time.Sleep(apiQueryMaxJitter)
		synctest.Wait()
		close(fetcher.releaseFirst)
		for range 2 {
			require.NoError(t, <-errs)
		}
		synctest.Wait()
		limitedAt, resetAt, present := repo.current()
		require.True(t, present, "an earlier usage query must not clear a newer 429 generation")
		require.Equal(t, newLimitedAt, limitedAt)
		require.Equal(t, newResetAt, resetAt)
		require.Equal(t, &newLimitedAt, newAccount.RateLimitedAt)
		require.Equal(t, &newResetAt, newAccount.RateLimitResetAt)
		require.Equal(t, 1, fetcher.calls, "overlapping queries retain singleflight deduplication")
	})
}

func TestAnthropicOAuthUsageRecoveryUsesOnlyFreshResults(t *testing.T) {
	for _, tc := range []struct {
		name      string
		raw       string
		cached    bool
		fetchErr  bool
		wantClear bool
	}{
		{name: "fresh recovered windows", raw: `{"five_hour":{"utilization":0},"seven_day":{"utilization":0}}`, wantClear: true},
		{name: "cached recovery cannot clear", raw: `{"five_hour":{"utilization":0},"seven_day":{"utilization":0}}`, cached: true},
		{name: "missing window cannot clear", raw: `{"five_hour":{"utilization":0}}`},
		{name: "exhausted window cannot clear", raw: `{"five_hour":{"utilization":0},"seven_day":{"utilization":100}}`},
		{name: "fetch failure cannot clear", raw: `{}`, fetchErr: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				limitedAt, resetAt := time.Now().Add(-time.Hour), time.Now().Add(time.Hour)
				repo := &anthropicRateLimitGenerationRepo{limitedAt: limitedAt, resetAt: resetAt, present: true}
				account := &Account{ID: 42, Platform: PlatformAnthropic, Type: AccountTypeOAuth,
					Credentials: map[string]any{"access_token": "token"}, RateLimitedAt: &limitedAt, RateLimitResetAt: &resetAt}
				response := anthropicUsageResponse(t, tc.raw)
				fetcher := &generationClaudeUsageFetcher{firstStarted: make(chan struct{}), releaseFirst: make(chan struct{}), response: response}
				close(fetcher.releaseFirst)
				if tc.fetchErr {
					fetcher.err = errors.New("usage temporarily unavailable")
				}
				cache := NewUsageCache()
				if tc.cached {
					cache.apiCache.Store(account.ID, &apiUsageCache{response: response, timestamp: time.Now()})
				}
				svc := NewAccountUsageService(repo, nil, fetcher, nil, nil, nil, nil, nil, cache, nil, nil)
				_, err := svc.GetUsageForAccount(t.Context(), account)
				if tc.fetchErr {
					require.Error(t, err)
				} else {
					require.NoError(t, err)
				}
				_, _, present := repo.current()
				require.Equal(t, !tc.wantClear, present)
				if tc.wantClear {
					require.Nil(t, account.RateLimitedAt)
					require.Nil(t, account.RateLimitResetAt)
				} else {
					require.Equal(t, &limitedAt, account.RateLimitedAt)
					require.Equal(t, &resetAt, account.RateLimitResetAt)
				}
				if tc.cached {
					require.Zero(t, fetcher.calls)
				} else {
					require.Equal(t, 1, fetcher.calls)
				}
			})
		})
	}
}
