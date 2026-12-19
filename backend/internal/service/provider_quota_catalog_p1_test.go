//go:build unit

package service

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/tlsfingerprint"
	"github.com/shopspring/decimal"
	"github.com/stretchr/testify/require"
)

func TestNormalizeZhipuTeamIDs(t *testing.T) {
	for _, tc := range []struct{ raw, prefix, want string }{
		{"", "org-", ""}, {"   ", "org-", ""}, {"org-", "org-", ""}, {"ORG-  ", "org-", ""},
		{"proj_", "proj_", ""}, {"team", "org-", "org-team"}, {" org-team ", "org-", "org-team"},
		{"ORG-Team", "org-", "org-Team"}, {"proj", "proj_", "proj_proj"}, {"PROJ_One", "proj_", "proj_One"},
	} {
		t.Run(tc.raw+"/"+tc.prefix, func(t *testing.T) {
			require.Equal(t, tc.want, normalizeZhipuPrefixedID(tc.raw, tc.prefix))
		})
	}
}

type p1ZhipuQuotaUpstream struct {
	lastReq *http.Request
	body    string
}

func (u *p1ZhipuQuotaUpstream) Do(req *http.Request, _ string, _ int64, _ int) (*http.Response, error) {
	u.lastReq = req.Clone(req.Context())
	return &http.Response{StatusCode: http.StatusOK, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(u.body))}, nil
}

func (u *p1ZhipuQuotaUpstream) DoWithTLS(req *http.Request, proxyURL string, accountID int64, concurrency int, _ *tlsfingerprint.Profile) (*http.Response, error) {
	return u.Do(req, proxyURL, accountID, concurrency)
}

type p1ZhipuQuotaRepo struct {
	AccountRepository
	account *Account
}

func (r *p1ZhipuQuotaRepo) GetByID(context.Context, int64) (*Account, error) {
	return r.account, nil
}

func (r *p1ZhipuQuotaRepo) UpdateExtra(context.Context, int64, map[string]any) error {
	return nil
}

func (r *p1ZhipuQuotaRepo) UpdateCNControlExtraIfUnchanged(context.Context, *Account, map[string]any) (bool, error) {
	return true, nil
}

func TestZhipuQuotaTeamAndPersonalWireAuthentication(t *testing.T) {
	const responseBody = `{"code":200,"success":true,"data":{"level":"max","limits":[{"type":"CREDIT_LIMIT","unit":3,"number":5,"usage":100,"currentValue":5,"remaining":400,"percentage":1}]}}`
	for _, tc := range []struct {
		name, org, project, wantURL, wantOrg, wantProject string
	}{
		{name: "bare IDs", org: "team", project: "project", wantURL: "https://open.bigmodel.cn/api/monitor/usage/quota/limit?type=2", wantOrg: "org-team", wantProject: "proj_project"},
		{name: "prefixed IDs", org: "ORG-team", project: "PROJ_project", wantURL: "https://open.bigmodel.cn/api/monitor/usage/quota/limit?type=2", wantOrg: "org-team", wantProject: "proj_project"},
		{name: "prefix-only project omits header", org: "team", project: "proj_", wantURL: "https://open.bigmodel.cn/api/monitor/usage/quota/limit?type=2", wantOrg: "org-team"},
		{name: "prefix-only organization stays personal", org: "org-", project: "project", wantURL: "https://open.bigmodel.cn/api/monitor/usage/quota/limit"},
		{name: "personal", wantURL: "https://open.bigmodel.cn/api/monitor/usage/quota/limit"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			account := &Account{ID: 157, Platform: PlatformZhipu, Type: AccountTypeAPIKey, Status: StatusActive,
				Credentials: map[string]any{"account_mode": AccountModeCoding, "api_key": "raw-key", "base_url": "https://open.bigmodel.cn/api/coding/paas/v4", "zhipu_organization": tc.org, "zhipu_project": tc.project}}
			upstream := &p1ZhipuQuotaUpstream{body: responseBody}
			svc := NewCNProviderQuotaService(&p1ZhipuQuotaRepo{account: account}, nil, upstream, nil)
			result, err := svc.QueryUsage(context.Background(), account.ID)
			require.NoError(t, err)
			require.True(t, result.Success)
			require.True(t, result.Persisted)
			require.NotNil(t, upstream.lastReq)
			require.Equal(t, tc.wantURL, upstream.lastReq.URL.String())
			require.Equal(t, "raw-key", upstream.lastReq.Header.Get("Authorization"), "Zhipu quota auth must remain the raw key")
			require.Equal(t, tc.wantOrg, upstream.lastReq.Header.Get("bigmodel-organization"))
			require.Equal(t, tc.wantProject, upstream.lastReq.Header.Get("bigmodel-project"))
		})
	}
}

func TestParseZhipuQuotaResetTimeBoundaries(t *testing.T) {
	now := time.Date(2026, 12, 6, 6, 1, 52, 0, time.UTC)
	body := func(stamp string) []byte {
		return []byte(`{"error":{"code":"1310","message":"您的限额将在 ` + stamp + ` 重置。"}}`)
	}
	got := parseZhipuQuotaResetTime(body("2026-12-07 18:05:04"), now)
	require.NotNil(t, got)
	require.True(t, time.Date(2026, 12, 7, 10, 5, 4, 0, time.UTC).Equal(*got))
	require.NotNil(t, parseZhipuQuotaResetTime(body(now.Add(35*24*time.Hour).In(zhipuQuotaResetZone).Format("2006-01-02 15:04:05")), now))
	for _, invalid := range [][]byte{
		body(now.Add(-time.Second).In(zhipuQuotaResetZone).Format("2006-01-02 15:04:05")),
		body(now.Add(35*24*time.Hour + time.Second).In(zhipuQuotaResetZone).Format("2006-01-02 15:04:05")),
		body("2026-13-45 99:00:00"),
		[]byte(`{"error":{"code":"1305","message":"您的限额将在 2026-12-07 18:05:04 重置。"}}`),
		[]byte("您已达到每周/每月使用上限。"),
	} {
		require.Nil(t, parseZhipuQuotaResetTime(invalid, now))
	}
	plain := []byte("您已达到每周/每月使用上限，您的限额将在 2026-12-07 18:05:04 重置。")
	require.NotNil(t, parseZhipuQuotaResetTime(plain, now))
}

type p1MutationRepo struct {
	rateLimitAccountRepoStub
	applied  bool
	err      error
	owner    *Account
	mutation CredentialStateMutation
}

func (r *p1MutationRepo) ApplyCredentialStateMutation(_ context.Context, owner *Account, mutation CredentialStateMutation) (bool, error) {
	r.owner = owner
	r.mutation = mutation
	if r.err != nil {
		return false, r.err
	}
	if !r.applied {
		return false, nil
	}
	return r.rateLimitAccountRepoStub.ApplyCredentialStateMutation(context.Background(), owner, mutation)
}

func TestZhipuStatedResetUsesConditionalOwnerWriteAndNotifyOrder(t *testing.T) {
	reset := time.Now().Add(30 * time.Hour).Truncate(time.Second)
	body := []byte(`{"error":{"code":"1308","message":"您的限额将在 ` + reset.In(zhipuQuotaResetZone).Format("2006-01-02 15:04:05") + ` 重置。"}}`)
	for _, tc := range []struct {
		name       string
		applied    bool
		err        error
		wantNotify int
	}{
		{name: "success", applied: true, wantNotify: 1},
		{name: "stale owner", applied: false},
		{name: "write failure", err: errors.New("write failed")},
	} {
		t.Run(tc.name, func(t *testing.T) {
			account := &Account{ID: 12, Platform: PlatformZhipu, Type: AccountTypeAPIKey,
				Credentials: map[string]any{"api_key": "key", "account_mode": AccountModeCoding}}
			bindCNQuotaTestSnapshot(account)
			repo := &p1MutationRepo{applied: tc.applied, err: tc.err}
			blocker := &runtimeBlockRecorder{}
			svc := NewRateLimitService(repo, nil, &config.Config{}, nil, nil)
			svc.SetAccountRuntimeBlocker(blocker)
			require.Equal(t, tc.applied && tc.err == nil, svc.cooldownZhipuQuotaToStatedReset(context.Background(), account, body))
			require.NotNil(t, repo.owner)
			require.Equal(t, account.ID, repo.owner.ID)
			require.Equal(t, account.Credentials, repo.owner.Credentials)
			require.True(t, repo.mutation.ExtendRateLimitOnly)
			require.True(t, repo.mutation.RateLimitUntil.Equal(reset))
			require.Len(t, blocker.accounts, tc.wantNotify)
			if tc.wantNotify == 0 {
				require.Zero(t, repo.rateLimitedCalls)
			}
		})
	}
}

func kimiP1Account() *Account {
	account := &Account{ID: 21, Platform: PlatformKimi, Type: AccountTypeAPIKey,
		Credentials: map[string]any{"api_key": "key", "account_mode": AccountModeCoding},
		Extra: map[string]any{
			cnExtraKey(PlatformKimi, cnExtraSuffix5hUsed):     10,
			cnExtraKey(PlatformKimi, cnExtraSuffixWeeklyUsed): "89.9",
		}}
	bindCNQuotaTestSnapshot(account)
	return account
}

var kimiP1Overload = []byte(`{"error":{"type":"engine_overloaded_error","message":"The engine is currently overloaded, please try again later"}}`)

func TestKimiOverloadUsageGuard(t *testing.T) {
	require.True(t, kimiOverloadUsageBelowGuard(kimiP1Account()))
	for _, tc := range []struct {
		name   string
		mutate func(*Account)
		want   bool
	}{
		{name: "missing snapshot", mutate: func(a *Account) { a.Extra = nil }},
		{name: "no known windows", mutate: func(a *Account) { a.Extra = map[string]any{} }},
		{name: "exactly ninety", mutate: func(a *Account) { a.Extra[cnExtraKey(PlatformKimi, cnExtraSuffixWeeklyUsed)] = 90 }},
		{name: "one exhausted", mutate: func(a *Account) { a.Extra[cnExtraKey(PlatformKimi, cnExtraSuffixWeeklyUsed)] = 100 }},
		{name: "invalid observation", mutate: func(a *Account) { a.Extra[cnExtraKey(PlatformKimi, cnExtraSuffixWeeklyUsed)] = "unknown" }},
		{name: "all below", mutate: func(a *Account) { a.Extra[cnExtraKey(PlatformKimi, cnExtraSuffixWeeklyUsed)] = 0 }, want: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			account := kimiP1Account()
			tc.mutate(account)
			require.Equal(t, tc.want, kimiOverloadUsageBelowGuard(account))
		})
	}
}

func TestKimiOverloadShortCooldownAndForbiddenCases(t *testing.T) {
	account := kimiP1Account()
	svc := NewRateLimitService(&p1MutationRepo{applied: true}, nil, &config.Config{}, nil, nil)
	require.True(t, svc.cooldownKimiEngineOverload(context.Background(), account, kimiP1Overload, http.Header{}))
	require.True(t, isReviewedKimiEngineOverload(account, kimiP1Overload, http.Header{}))
	require.False(t, isReviewedKimiEngineOverload(account, []byte(`{"error":{"type":"rate_limit_error","message":"The engine is currently overloaded"}}`), http.Header{}))
	require.False(t, isReviewedKimiEngineOverload(account, kimiP1Overload, http.Header{"Anthropic-Ratelimit-Unified-Reset": []string{"123"}}))
	other := kimiP1Account()
	other.Platform = PlatformZhipu
	require.False(t, isReviewedKimiEngineOverload(other, kimiP1Overload, http.Header{}))
	require.False(t, isReviewedKimiEngineOverload(account, []byte(`{"error":{"type":"engine_overloaded_error","message":"The engine is currently overloaded, quota will reset"}}`), http.Header{}))

	repo := &p1MutationRepo{applied: false}
	svc = NewRateLimitService(repo, nil, &config.Config{}, nil, nil)
	require.False(t, svc.cooldownKimiEngineOverload(context.Background(), account, kimiP1Overload, http.Header{}))
	require.Zero(t, repo.rateLimitedCalls)
	current := snapshotRequestCredentialAccount(account)
	current.Credentials["api_key"] = "rotated"
	bindCNQuotaTestSnapshot(current)
	stale := &p1MutationRepo{applied: false}
	require.False(t, NewRateLimitService(stale, nil, &config.Config{}, nil, nil).
		cooldownKimiEngineOverload(context.Background(), account, kimiP1Overload, http.Header{}))
	require.Zero(t, stale.rateLimitedCalls)
}

func TestGeminiSubsecondRetryHints(t *testing.T) {
	now := time.Unix(1_700_000_000, 500_000_000)
	for _, tc := range []struct {
		name, message string
		want          int64
	}{
		{name: "250ms rounds up", message: "Please retry in 250ms", want: 1_700_000_001},
		{name: "500ms exact", message: "Please retry in 0.5s", want: 1_700_000_001},
		{name: "one ns", message: "Please retry in 1ns", want: 1_700_000_001},
		{name: "zero", message: "Please retry in 0ms"},
		{name: "negative", message: "Please retry in -1ms"},
		{name: "seconds are not subsecond", message: "Please retry in 2s"},
		{name: "embedded", message: "prefix Please retry in 250ms", want: 1_700_000_001},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got := parseGeminiSubsecondRetryResetTimeAt([]byte(`{"error":{"message":"`+tc.message+`"}}`), now)
			if tc.want == 0 {
				require.Nil(t, got)
			} else {
				require.NotNil(t, got)
				require.Equal(t, tc.want, *got)
			}
		})
	}
	got := parseGeminiSubsecondRetryResetTimeAt([]byte(`{"error":{"message":"Please retry in 2h"}}`), now)
	require.Nil(t, got, "the subsecond parser must not accept ordinary seconds")
	// Direct parser cap is exercised with a subsecond unit whose value exceeds the cap.
	got = parseGeminiSubsecondRetryResetTimeAt([]byte(`{"error":{"message":"Please retry in 999999999999ms"}}`), now)
	require.NotNil(t, got)
	require.Equal(t, now.Add(geminiRetryInfoMaxDelay).Unix()+1, *got)
}

func TestGeminiSubsecondHintDispatchUsesCredentialFenceBeforeLegacySecondsParser(t *testing.T) {
	for _, tc := range []struct {
		message string
		delay   time.Duration
	}{
		{message: "Please retry in 250ms", delay: 250 * time.Millisecond},
		{message: "Please retry in 0.5s", delay: 500 * time.Millisecond},
	} {
		t.Run(tc.message, func(t *testing.T) {
			account := &Account{ID: 31, Platform: PlatformGemini, Type: AccountTypeAPIKey, Credentials: map[string]any{"api_key": "k"}}
			repo := &p1MutationRepo{applied: true}
			svc := &GeminiMessagesCompatService{accountRepo: repo}
			before := time.Now()
			svc.handleGeminiUpstreamError(context.Background(), account, http.StatusTooManyRequests, nil, []byte(`{"error":{"message":"`+tc.message+`"}}`))
			require.NotNil(t, repo.owner, "subsecond hints must use the acquired credential owner")
			require.NotNil(t, repo.mutation.RateLimitUntil)
			require.True(t, repo.mutation.ExtendRateLimitOnly)
			require.Zero(t, repo.mutation.RateLimitUntil.Nanosecond())
			require.False(t, repo.mutation.RateLimitUntil.Before(before.Add(tc.delay)))
			require.False(t, repo.mutation.RateLimitUntil.After(before.Add(tc.delay+time.Second)))
		})
	}

	t.Run("stale owner does not fall back", func(t *testing.T) {
		account := &Account{ID: 31, Platform: PlatformGemini, Type: AccountTypeAPIKey, Credentials: map[string]any{"api_key": "k"}}
		repo := &p1MutationRepo{applied: false}
		svc := &GeminiMessagesCompatService{accountRepo: repo}
		svc.handleGeminiUpstreamError(context.Background(), account, http.StatusTooManyRequests, nil, []byte(`{"error":{"message":"Please retry in 0.5s"}}`))
		require.NotNil(t, repo.owner)
		require.NotNil(t, repo.mutation.RateLimitUntil)
		require.Zero(t, repo.rateLimitedCalls)
	})

	t.Run("structured reset keeps priority", func(t *testing.T) {
		account := &Account{ID: 31, Platform: PlatformGemini, Type: AccountTypeAPIKey, Credentials: map[string]any{"api_key": "k"}}
		repo := &p1MutationRepo{applied: true}
		svc := &GeminiMessagesCompatService{accountRepo: repo}
		before := time.Now()
		svc.handleGeminiUpstreamError(context.Background(), account, http.StatusTooManyRequests, nil, []byte(`{"error":{"message":"Please retry in 250ms","details":[{"metadata":{"quotaResetDelay":"30s"}}]}}`))
		require.Nil(t, repo.owner, "a higher-priority structured reset keeps the existing write path")
		require.Equal(t, 1, repo.rateLimitedCalls)
		require.WithinDuration(t, before.Add(30*time.Second), repo.lastRateLimitedAt, 2*time.Second)
	})
}

func TestGeminiAIStudioHintScopeAndOwnerWrite(t *testing.T) {
	for _, tc := range []struct {
		name    string
		account *Account
		want    bool
	}{
		{name: "AI Studio API key", account: &Account{Platform: PlatformGemini, Type: AccountTypeAPIKey, Credentials: map[string]any{"api_key": "k"}}, want: true},
		{name: "third party", account: &Account{Platform: PlatformGemini, Type: AccountTypeAPIKey, Credentials: map[string]any{"api_key": "k", "base_url": "https://relay.example"}}},
		{name: "Vertex", account: &Account{Platform: PlatformGemini, Type: AccountTypeServiceAccount, Credentials: map[string]any{"project_id": "p"}}},
		{name: "OAuth", account: &Account{Platform: PlatformGemini, Type: AccountTypeOAuth, Credentials: map[string]any{}}},
	} {
		require.Equal(t, tc.want, tc.account.IsGeminiAIStudioAPIKey(), tc.name)
	}
	account := &Account{ID: 31, Platform: PlatformGemini, Type: AccountTypeAPIKey, Credentials: map[string]any{"api_key": "k"}}
	repo := &p1MutationRepo{applied: false}
	svc := &GeminiMessagesCompatService{accountRepo: repo}
	require.False(t, svc.applyGeminiCredentialRateLimit(context.Background(), account, time.Now().Add(time.Second), "test"))
	require.Zero(t, repo.rateLimitedCalls, "a failed owner fence must not fall back to an unconditional write")
}

func TestClaudeBillingMarkerRemovalIsLeadingAndSinglePass(t *testing.T) {
	marker := claudeCodeBillingHeaderPrefix + ": cc_entrypoint=cli;"
	for _, tc := range []struct{ name, input, want string }{
		{name: "leading LF", input: marker + "\nkeep", want: "keep"},
		{name: "leading CRLF", input: marker + "\r\nkeep", want: "keep"},
		{name: "marker only", input: marker, want: ""},
		{name: "ordinary text", input: "keep\n" + marker, want: "keep\n" + marker},
		{name: "embedded lookalike", input: "prefix " + marker + "\nkeep", want: "prefix " + marker + "\nkeep"},
		{name: "second marker retained", input: marker + "\n" + marker + "\nkeep", want: marker + "\nkeep"},
	} {
		require.Equal(t, tc.want, stripClaudeBillingHeaderLine(tc.input), tc.name)
	}
}

func TestGeminiCatalogSkipsMappedAccounts(t *testing.T) {
	groupID := int64(8)
	mapped := Account{ID: 1, Platform: PlatformGemini, Type: AccountTypeAPIKey, Priority: 1,
		Credentials: map[string]any{"api_key": "mapped", "model_mapping": map[string]any{"public": "gemini-upstream"}}}
	unmapped := Account{ID: 2, Platform: PlatformGemini, Type: AccountTypeAPIKey, Priority: 9,
		Credentials: map[string]any{"api_key": "unmapped"}}
	svc := newGeminiModelsEndpointsTestService([]Account{mapped, unmapped}, nil)
	selected, err := svc.SelectAccountForModelsEndpoints(context.Background(), &groupID)
	require.NoError(t, err)
	require.Equal(t, unmapped.ID, selected.ID)

	svc = newGeminiModelsEndpointsTestService([]Account{mapped}, nil)
	_, err = svc.SelectAccountForModelsEndpoints(context.Background(), &groupID)
	require.Error(t, err, "all-mapped groups must not leak an undeclared upstream catalog")
}

func TestGeminiTierAuditEquivalenceIsExact(t *testing.T) {
	for _, tc := range []struct {
		sent, response string
		want           bool
	}{
		{"gemini-4-neon-xhigh", "gemini-4-neon", true},
		{"models/Gemini-4-Neon-High", "models/gemini-4-neon", true},
		{"gemini-4-neon-high", "gemini-4-neon-low", false},
		{"gemini-4-carbon-high", "gemini-4-neon", false},
		{"gemini-4-neon", "gemini-4-neon-high", false},
		{"grok-4-high", "grok-4", false},
		{"gemini-high", "gemini", false},
	} {
		require.Equal(t, tc.want, isGeminiThinkingTierBaseResponse(tc.sent, tc.response), tc.sent+" -> "+tc.response)
	}
	mismatch := upstreamModelMismatch("gemini-4-neon-high", "gemini-4-neon")
	require.NotNil(t, mismatch)
	require.False(t, *mismatch)
}

func TestClaudeImageFallbackAndDeclarationPriority(t *testing.T) {
	for _, model := range []string{"claude-sonnet-4-6", "anthropic/claude-sonnet-4-6", "us.anthropic.claude-sonnet-4-6-v1:0", "eu.anthropic.claude-3-haiku-20240307-v1:0"} {
		require.True(t, isClaudeCodexImageInputFallbackModel(model), model)
	}
	for _, model := range []string{"gpt-4.1", "claude-", "not-claude-sonnet", "us.gpt-4.1"} {
		require.False(t, isClaudeCodexImageInputFallbackModel(model), model)
	}
	account := &Account{Platform: PlatformAnthropic, Type: AccountTypeAPIKey, Credentials: map[string]any{
		"model_mapping": map[string]any{},
	}}
	account.SetUpstreamModelMetadataSnapshot(UpstreamModelMetadataSnapshot{Models: map[string]UpstreamModelMetadata{
		"claude-sonnet-4-6": {InputModalities: []string{"text"}},
	}})
	require.False(t, accountCodexModelSupportsImageInput(account, "claude-sonnet-4-6"), "explicit text-only metadata outranks name inference")
}

func TestBalanceTransitionUsesCommittedQuantizedGeneralDeduction(t *testing.T) {
	for _, tc := range []struct {
		name, before, after string
		cost, group         float64
		threshold           float64
		want                bool
	}{
		{name: "subscale rounds up and crosses", before: "10", after: "9.99992187", cost: 0.000078125, threshold: 10, want: true},
		{name: "crossing starts exactly at threshold", before: "10", after: "9.99", cost: 0.01, threshold: 10, want: true},
		{name: "fully covered by group", before: "10", after: "10", cost: 1, group: 1, threshold: 10},
		{name: "landing exactly on threshold", before: "12", after: "10", cost: 2, threshold: 10},
		{name: "already below", before: "9.5", after: "9.4", cost: 0.1, threshold: 10},
		{name: "partial group coverage", before: "12", after: "11", cost: 2, group: 1, threshold: 10},
		{name: "partial coverage crosses", before: "10.5", after: "9.5", cost: 2, group: 1, threshold: 10, want: true},
		{name: "overdraft from threshold", before: "0.5", after: "-0.5", cost: 1, threshold: 0.5, want: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			before, _ := decimal.NewFromString(tc.before)
			after, _ := decimal.NewFromString(tc.after)
			committed := after.InexactFloat64()
			p := &postUsageBillingParams{User: &User{Balance: 999}, Cost: &CostBreakdown{ActualCost: tc.cost}}
			oldBalance, newBalance := resolveBalanceTransition(p, &UsageBillingApplyResult{NewBalance: &committed, GroupBalanceCost: tc.group})
			require.Equal(t, before.InexactFloat64(), oldBalance)
			require.Equal(t, after.InexactFloat64(), newBalance)
			require.Equal(t, tc.want, crossedDownward(oldBalance, newBalance, tc.threshold))
		})
	}
}

func TestBalanceTransitionReplayAndReplenishment(t *testing.T) {
	threshold := 10.0
	steps := []struct {
		old, new     float64
		deduction    string
		wantNewAlert bool
	}{
		{old: 12, new: 10, deduction: "land"},
		{old: 10, new: 9.99992187, deduction: "first", wantNewAlert: true},
		{old: 10, new: 9.99992187, deduction: "first"},
		{old: 9.5, new: 9.4, deduction: "below"},
		{old: 12, new: 9.99, deduction: "recharged", wantNewAlert: true},
	}
	seen := make(map[string]struct{})
	alerts := 0
	for _, step := range steps {
		fired := false
		if crossedDownward(step.old, step.new, threshold) {
			key := balanceLowReminderKey(step.deduction)
			if _, exists := seen[key]; !exists {
				seen[key] = struct{}{}
				alerts++
				fired = true
			}
		}
		require.Equal(t, step.wantNewAlert, fired, step.deduction)
	}
	require.Equal(t, 2, alerts, "landing and replay stay silent; replenishment permits a new crossing")
}

func TestClineRecommendedModelsMergeFailureAndCustomRelay(t *testing.T) {
	account := &Account{ID: 41, Platform: PlatformCline, Type: AccountTypeAPIKey, Credentials: map[string]any{"api_key": "secret"}}
	proxyID := int64(9)
	account.ProxyID = &proxyID
	account.Proxy = &Proxy{ID: proxyID, Protocol: "http", Host: "proxy.example", Port: 8080, Status: StatusActive}
	newRequest := func(target string) *http.Request {
		req, _ := http.NewRequest(http.MethodGet, target, nil)
		req.Header.Set("Authorization", "Bearer secret")
		return req.WithContext(WithAccountOutboundIdentity(context.Background(), account))
	}
	primary := `{"data":[{"id":"primary"},{"id":"cline-pass/shared"}]}`
	recommended := `{"clinePass":[{"id":"cline-pass/shared"},{"id":"cline-pass/new"},{"id":""}],"free":[{"id":"cline-free/new"}]}`
	upstream := &httpUpstreamRecorder{responses: []*http.Response{
		{StatusCode: http.StatusOK, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(primary))},
		{StatusCode: http.StatusOK, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(recommended))},
	}}
	svc := &AccountTestService{httpUpstream: upstream, cfg: upstreamModelSyncTestConfig()}
	_, err := svc.readUpstreamModelsResponse(newRequest("https://api.cline.bot/api/v1/models"), account)
	require.NoError(t, err)
	got := svc.appendClineRecommendedModels(newRequest("https://api.cline.bot/api/v1/models"), account, []string{"primary", "cline-pass/shared"})
	require.Equal(t, []string{"cline-free/new", "cline-pass/new", "cline-pass/shared", "primary"}, got)
	require.Len(t, upstream.requests, 2)
	require.Equal(t, clineRecommendedModelsURL, upstream.requests[1].URL.String())
	require.Equal(t, "Bearer secret", upstream.requests[1].Header.Get("Authorization"))
	require.Equal(t, account.Proxy.URL(), upstream.lastProxyURL, "supplemental discovery must reuse the owner's strict proxy")
	require.NotEmpty(t, upstream.requests[0].Header.Get("User-Agent"))
	require.Equal(t, upstream.requests[0].Header.Get("User-Agent"), upstream.requests[1].Header.Get("User-Agent"), "supplemental discovery must reuse the owner's identity")

	upstream = &httpUpstreamRecorder{responses: []*http.Response{{StatusCode: http.StatusBadGateway, Header: http.Header{}, Body: io.NopCloser(strings.NewReader("failed"))}}}
	svc = &AccountTestService{httpUpstream: upstream, cfg: upstreamModelSyncTestConfig()}
	require.Equal(t, []string{"primary"}, svc.appendClineRecommendedModels(newRequest("https://api.cline.bot/api/v1/models"), account, []string{"primary"}))

	limitedCfg := upstreamModelSyncTestConfig()
	limitedCfg.Gateway.ModelsListReadMaxBytes = 4
	upstream = &httpUpstreamRecorder{responses: []*http.Response{{StatusCode: http.StatusOK, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(recommended))}}}
	svc = &AccountTestService{httpUpstream: upstream, cfg: limitedCfg}
	require.Equal(t, []string{"primary"}, svc.appendClineRecommendedModels(newRequest("https://api.cline.bot/api/v1/models"), account, []string{"primary"}), "oversized supplemental responses preserve the primary list")

	upstream = &httpUpstreamRecorder{}
	svc = &AccountTestService{httpUpstream: upstream, cfg: upstreamModelSyncTestConfig()}
	require.Equal(t, []string{"primary"}, svc.appendClineRecommendedModels(newRequest("https://relay.example/api/v1/models"), account, []string{"primary"}))
	require.Empty(t, upstream.requests, "custom relays must make zero supplemental calls")
}

// The official catalog can be empty before a successful supplement. Invalid
// primary JSON must stop discovery, and an empty merged catalog must still fail.
func TestClineDiscoveryEmptyPrimaryCatalog(t *testing.T) {
	for _, tc := range []struct {
		name, primary, supplement string
		calls                     int
		success                   bool
	}{
		{"recommended only", `{"data":[]}`, `{"free":[{"id":"free/new"}]}`, 2, true},
		{"empty merged", `{"data":[]}`, `{"free":[]}`, 2, false},
		{"primary error envelope", `{"error":{"message":"failed"}}`, `{"free":[{"id":"free/new"}]}`, 1, false},
		{"invalid primary", `{"data":`, `{"free":[{"id":"free/new"}]}`, 1, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			account := &Account{ID: 41, Platform: PlatformCline, Type: AccountTypeAPIKey, Credentials: map[string]any{"api_key": "test-key"}}
			upstream := &httpUpstreamRecorder{responses: []*http.Response{
				{StatusCode: http.StatusOK, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(tc.primary))},
				{StatusCode: http.StatusOK, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(tc.supplement))},
			}}
			svc := &AccountTestService{httpUpstream: upstream, cfg: upstreamModelSyncTestConfig()}
			models, _, _, err := svc.fetchUpstreamModelList(context.Background(), account)
			require.Len(t, upstream.requests, tc.calls)
			if !tc.success {
				require.Error(t, err)
				require.Empty(t, models)
				return
			}
			require.NoError(t, err)
			require.Equal(t, []string{"free/new"}, models)
			require.Equal(t, clineRecommendedModelsURL, upstream.requests[1].URL.String())
			for _, header := range []string{"Authorization", "User-Agent"} {
				require.NotEmpty(t, upstream.requests[0].Header.Get(header))
				require.Equal(t, upstream.requests[0].Header.Get(header), upstream.requests[1].Header.Get(header))
			}
		})
	}
}
