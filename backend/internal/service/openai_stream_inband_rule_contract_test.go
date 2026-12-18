//go:build unit

package service

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

type inbandRuleRepo struct {
	mockAccountRepoForGemini
	tempCalls       int
	modelScopes     []string
	fenceCalls      int
	modelFenceCalls int
	fenceOK         bool
	reason          string
}

func (r *inbandRuleRepo) SetTempUnschedulable(_ context.Context, _ int64, _ time.Time, reason string) error {
	r.tempCalls++
	r.reason = reason
	return nil
}
func (r *inbandRuleRepo) SetModelRateLimit(_ context.Context, _ int64, scope string, _ time.Time, _ ...string) error {
	r.modelScopes = append(r.modelScopes, scope)
	return nil
}
func (r *inbandRuleRepo) SetCredentialTempUnschedulableIfUnchanged(_ context.Context, _ *Account, _ time.Time, reason string) (bool, error) {
	r.fenceCalls++
	r.reason = reason
	return r.fenceOK, nil
}
func (r *inbandRuleRepo) SetCredentialModelRateLimitIfUnchanged(_ context.Context, _ *Account, scope string, _ time.Time, reason string) (bool, error) {
	r.modelFenceCalls++
	r.modelScopes = append(r.modelScopes, scope)
	r.reason = reason
	return r.fenceOK, nil
}

func inbandAccount(rules ...map[string]any) *Account {
	a := &Account{ID: 8307, Platform: PlatformOpenAI, Type: AccountTypeAPIKey, Status: StatusActive, Schedulable: true, Credentials: map[string]any{}}
	if len(rules) > 0 {
		list := make([]any, 0, len(rules))
		for _, rule := range rules {
			list = append(list, rule)
		}
		a.Credentials["temp_unschedulable_enabled"] = true
		a.Credentials["temp_unschedulable_rules"] = list
	}
	return a
}
func inbandRule(status int, keyword string) map[string]any {
	return map[string]any{"error_code": status, "keywords": []any{keyword}, "duration_minutes": 10, "scope": TempUnschedScopeAccount}
}
func inbandService() (*OpenAIGatewayService, *inbandRuleRepo) {
	repo := &inbandRuleRepo{fenceOK: true}
	return &OpenAIGatewayService{rateLimitService: NewRateLimitService(repo, nil, &config.Config{}, nil, nil)}, repo
}

const inband503 = `{"type":"response.failed","response":{"instructions":"keyword only in instructions","output":[{"text":"keyword only in output"}],"error":{"status_code":503,"type":"upstream_error","message":"temporarily unavailable"}}}`

func TestInbandTempRuleUsesExplicitStatusErrorFieldsAndCredentialFence(t *testing.T) {
	svc, repo := inbandService()
	account := inbandAccount(inbandRule(http.StatusServiceUnavailable, "temporarily unavailable"))
	status, handled := svc.handleOpenAIStreamTerminalAccountSideEffects(nil, account, []byte(inband503), "", nil, "gpt-5.4")
	require.Equal(t, http.StatusBadGateway, status)
	require.True(t, handled)
	require.Equal(t, 1, repo.fenceCalls)
	require.Zero(t, repo.tempCalls, "fenced account mutation must not use the unconditional fallback")
	var state TempUnschedState
	require.NoError(t, json.Unmarshal([]byte(repo.reason), &state))
	require.Equal(t, http.StatusServiceUnavailable, state.StatusCode)
	require.NotContains(t, state.ErrorMessage, "instructions")
	require.NotContains(t, state.ErrorMessage, "output")
}

func TestInbandTempRuleStaleCredentialFenceDoesNotMutate(t *testing.T) {
	svc, repo := inbandService()
	repo.fenceOK = false
	_, handled := svc.handleOpenAIStreamTerminalAccountSideEffects(nil, inbandAccount(inbandRule(503, "temporarily unavailable")), []byte(inband503), "", nil, "gpt-5.4")
	require.False(t, handled)
	require.Equal(t, 1, repo.fenceCalls)
	require.Zero(t, repo.tempCalls)
}

func TestInbandModelTempRuleUsesCredentialFencedModelWrite(t *testing.T) {
	svc, repo := inbandService()
	rule := inbandRule(http.StatusServiceUnavailable, "temporarily unavailable")
	rule["scope"] = TempUnschedScopeModel
	status, handled := svc.handleOpenAIStreamTerminalAccountSideEffects(nil, inbandAccount(rule), []byte(inband503), "", nil, "gpt-5.4")
	require.Equal(t, http.StatusBadGateway, status)
	require.True(t, handled)
	require.Equal(t, 1, repo.modelFenceCalls)
	require.Zero(t, repo.fenceCalls)
	require.Zero(t, repo.tempCalls)
	require.Equal(t, []string{"gpt-5.4"}, repo.modelScopes)
	var state TempUnschedState
	require.NoError(t, json.Unmarshal([]byte(repo.reason), &state))
	require.Equal(t, TempUnschedScopeModel, state.Scope)
	require.Equal(t, "gpt-5.4", state.Model)
}

func TestInbandModelTempRuleStaleCredentialFenceDoesNotMutate(t *testing.T) {
	svc, repo := inbandService()
	repo.fenceOK = false
	rule := inbandRule(http.StatusServiceUnavailable, "temporarily unavailable")
	rule["scope"] = TempUnschedScopeModel
	_, handled := svc.handleOpenAIStreamTerminalAccountSideEffects(nil, inbandAccount(rule), []byte(inband503), "", nil, "gpt-5.4")
	require.False(t, handled)
	require.Equal(t, 1, repo.modelFenceCalls)
	require.Zero(t, repo.tempCalls)
}

type inbandUnfencedRepo struct {
	mockAccountRepoForGemini
	tempCalls  int
	modelCalls int
}

func (r *inbandUnfencedRepo) SetTempUnschedulable(context.Context, int64, time.Time, string) error {
	r.tempCalls++
	return nil
}
func (r *inbandUnfencedRepo) SetModelRateLimit(context.Context, int64, string, time.Time, ...string) error {
	r.modelCalls++
	return nil
}

func TestInbandTempRuleNeverFallsBackToUnfencedWrites(t *testing.T) {
	repo := &inbandUnfencedRepo{}
	svc := &OpenAIGatewayService{rateLimitService: NewRateLimitService(repo, nil, &config.Config{}, nil, nil)}
	for _, scope := range []string{TempUnschedScopeAccount, TempUnschedScopeModel} {
		rule := inbandRule(http.StatusServiceUnavailable, "temporarily unavailable")
		rule["scope"] = scope
		_, handled := svc.handleOpenAIStreamTerminalAccountSideEffects(nil, inbandAccount(rule), []byte(inband503), "", nil, "gpt-5.4")
		require.False(t, handled, scope+" rule must not mutate without a credential fence")
	}
	require.Zero(t, repo.tempCalls)
	require.Zero(t, repo.modelCalls)
}

func TestInbandTempRulePoolModeRequiresCustomErrorCodes(t *testing.T) {
	for _, customErrorCodes := range []bool{false, true} {
		t.Run(map[bool]string{false: "pool_only", true: "pool_with_custom_codes"}[customErrorCodes], func(t *testing.T) {
			svc, repo := inbandService()
			account := inbandAccount(inbandRule(http.StatusServiceUnavailable, "temporarily unavailable"))
			account.Credentials["pool_mode"] = true
			account.Credentials["custom_error_codes_enabled"] = customErrorCodes
			_, handled := svc.handleOpenAIStreamTerminalAccountSideEffects(nil, account, []byte(inband503), "", nil, "gpt-5.4")
			require.Equal(t, customErrorCodes, handled)
			if customErrorCodes {
				require.Equal(t, 1, repo.fenceCalls)
			} else {
				require.Zero(t, repo.fenceCalls)
				require.Zero(t, repo.tempCalls)
			}
		})
	}
}

func TestInbandTempRuleFallbackStatusAndNegativeCases(t *testing.T) {
	for _, tc := range []struct {
		name    string
		payload string
		rules   []map[string]any
		matched bool
	}{
		{"mapped_502", `{"error":{"message":"connection reset"}}`, []map[string]any{inbandRule(502, "connection reset")}, true},
		{"disabled", inband503, nil, false},
		{"keyword_mismatch", inband503, []map[string]any{inbandRule(503, "quota exhausted")}, false},
		{"instructions_only", strings.Replace(inband503, "temporarily unavailable", "other", 1), []map[string]any{inbandRule(503, "temporarily unavailable")}, false},
		{"request_scoped", `{"error":{"status_code":400,"type":"invalid_request_error","message":"temporarily unavailable"}}`, []map[string]any{inbandRule(400, "temporarily unavailable")}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			svc, repo := inbandService()
			_, handled := svc.handleOpenAIStreamTerminalAccountSideEffects(nil, inbandAccount(tc.rules...), []byte(tc.payload), "", nil, "gpt-5.4")
			require.Equal(t, tc.matched, handled)
			if !tc.matched {
				require.Zero(t, repo.fenceCalls)
				require.Zero(t, repo.tempCalls)
			}
		})
	}
}

func TestInbandTempRuleAppliesThroughHTTP200StreamReader(t *testing.T) {
	gin.SetMode(gin.TestMode)
	svc, repo := inbandService()
	account := inbandAccount(inbandRule(503, "temporarily unavailable"))
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/responses", nil)
	resp := &http.Response{StatusCode: http.StatusOK, Header: http.Header{"Content-Type": {"text/event-stream"}},
		Body: io.NopCloser(strings.NewReader("data: " + inband503 + "\n\n"))}
	_, err := svc.handleStreamingResponsePassthrough(c.Request.Context(), resp, c, account, time.Now(), "gpt-5.4", "gpt-5.4")
	var failover *UpstreamFailoverError
	require.True(t, errors.As(err, &failover))
	require.Equal(t, 1, repo.fenceCalls)
}
