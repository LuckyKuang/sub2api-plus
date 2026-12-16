//go:build unit

package service

import (
	"context"
	"errors"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/ingress"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

type clientDisconnectRiskRepoStub struct {
	mu           sync.Mutex
	begins       []ClientDisconnectRiskBegin
	finalizes    []ClientDisconnectRiskFinalize
	sequence     int64
	beginGate    <-chan struct{}
	beginStarted chan<- struct{}
	finalResult  ClientDisconnectRiskResult
	beginErr     error
	finalizeErr  error
}

func (r *clientDisconnectRiskRepoStub) Begin(_ context.Context, input ClientDisconnectRiskBegin) (int64, error) {
	if r.beginStarted != nil {
		r.beginStarted <- struct{}{}
	}
	if r.beginGate != nil {
		<-r.beginGate
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.beginErr != nil {
		return 0, r.beginErr
	}
	r.sequence++
	r.begins = append(r.begins, input)
	return r.sequence, nil
}

func TestClientDisconnectRiskLifecycle_FinalizeWaitsForAcceptedSequence(t *testing.T) {
	gate := make(chan struct{})
	started := make(chan struct{}, 1)
	repo := &clientDisconnectRiskRepoStub{beginGate: gate, beginStarted: started}
	service := NewClientDisconnectRiskService(repo, nil, nil)
	lifecycle := service.NewLifecycle(7, 11, RoleUser, "request-concurrent", "session-test", "test")

	acceptedDone := make(chan struct{})
	go func() {
		lifecycle.Accepted(context.Background())
		close(acceptedDone)
	}()
	<-started
	finalizedDone := make(chan struct{})
	go func() {
		lifecycle.Disconnected(context.Background())
		close(finalizedDone)
	}()
	close(gate)
	<-acceptedDone
	<-finalizedDone

	require.Len(t, repo.begins, 1)
	require.Len(t, repo.finalizes, 1)
	require.Positive(t, repo.finalizes[0].Sequence)
}

func (r *clientDisconnectRiskRepoStub) Finalize(_ context.Context, input ClientDisconnectRiskFinalize) (ClientDisconnectRiskResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.finalizes = append(r.finalizes, input)
	if r.finalizeErr != nil {
		return ClientDisconnectRiskResult{}, r.finalizeErr
	}
	return r.finalResult, nil
}

func (r *clientDisconnectRiskRepoStub) ClearUser(context.Context, int64) error { return nil }
func (r *clientDisconnectRiskRepoStub) ListEvents(context.Context, ClientDisconnectRiskEventFilter) ([]ClientDisconnectRiskEvent, int64, error) {
	return nil, 0, nil
}

type clientDisconnectRiskSettingRepoStub struct {
	settingGetAllRepoStub
	getAll func(context.Context) (map[string]string, error)
}

func (s *clientDisconnectRiskSettingRepoStub) GetAll(ctx context.Context) (map[string]string, error) {
	return s.getAll(ctx)
}

func TestClientDisconnectSessionScope(t *testing.T) {
	scope := ClientDisconnectSessionScope("session-a", 11)
	require.Equal(t, scope, ClientDisconnectSessionScope(" session-a ", 99), "a valid session owns the scope independently of the API key")
	require.NotEqual(t, scope, ClientDisconnectSessionScope("session-b", 11))
	require.Equal(t, "sessionless:key:11", ClientDisconnectSessionScope("", 11))
	require.Equal(t, "sessionless:key:11", ClientDisconnectSessionScope("bad\nsession", 11))
	require.Len(t, scope, len("session:")+64)
}

// Requirement: finalizing a client disconnect must not let the canceled request
// context cancel the independent, bounded settings read used for enforcement.
func TestClientDisconnectRiskSettingsFor_CanceledRequestContextStillReadsSettings(t *testing.T) {
	var readErr error
	var hasDeadline bool
	settingRepo := &clientDisconnectRiskSettingRepoStub{
		getAll: func(ctx context.Context) (map[string]string, error) {
			readErr = ctx.Err()
			_, hasDeadline = ctx.Deadline()
			if readErr != nil {
				return nil, readErr
			}
			return map[string]string{
				SettingKeyClientDisconnectConsecutiveBanEnabled:    "true",
				SettingKeyClientDisconnectConsecutiveBanThreshold:  "25",
				SettingKeyClientDisconnectConsecutiveBanGeneration: "7",
			}, nil
		},
	}
	service := NewClientDisconnectRiskService(
		&clientDisconnectRiskRepoStub{},
		NewSettingService(settingRepo, &config.Config{}),
		nil,
	)

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	got := service.settingsFor(ctx)

	require.True(t, got.enabled)
	require.Equal(t, 25, got.threshold)
	require.Equal(t, int64(7), got.generation)
	require.NoError(t, readErr, "the settings repository must not receive the canceled request context")
	require.True(t, hasDeadline, "the independent settings read must remain bounded")
}

func TestClientDisconnectRiskSettingsFor_ReadFailureKeepsSafeDefaults(t *testing.T) {
	settingRepo := &clientDisconnectRiskSettingRepoStub{
		getAll: func(context.Context) (map[string]string, error) {
			return nil, errors.New("settings unavailable")
		},
	}
	service := NewClientDisconnectRiskService(
		&clientDisconnectRiskRepoStub{},
		NewSettingService(settingRepo, &config.Config{}),
		nil,
	)

	got := service.settingsFor(context.Background())

	require.False(t, got.enabled)
	require.Equal(t, 10, got.threshold)
	require.Equal(t, int64(1), got.generation)
}

func TestClientDisconnectRiskLifecycle_CanceledFinalizeAfterCacheInvalidationKeepsEnforcement(t *testing.T) {
	settingRepo := &clientDisconnectRiskSettingRepoStub{
		getAll: func(ctx context.Context) (map[string]string, error) {
			if err := ctx.Err(); err != nil {
				return nil, err
			}
			return map[string]string{
				SettingKeyClientDisconnectConsecutiveBanEnabled:    "true",
				SettingKeyClientDisconnectConsecutiveBanThreshold:  "25",
				SettingKeyClientDisconnectConsecutiveBanGeneration: "7",
			}, nil
		},
	}
	repo := &clientDisconnectRiskRepoStub{}
	service := NewClientDisconnectRiskService(repo, NewSettingService(settingRepo, &config.Config{}), nil)
	lifecycle := service.NewLifecycle(7, 11, RoleUser, "request-canceled-finalize", "session-test", "openai_responses")
	lifecycle.Accepted(context.Background())

	// Runtime setting updates invalidate the cache and may race an in-flight request.
	service.settings.Store(nil)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	lifecycle.Disconnected(ctx)

	require.Len(t, repo.finalizes, 1)
	require.True(t, repo.finalizes[0].Enforce, "a canceled client request must not disable consecutive-disconnect enforcement")
	require.Equal(t, 25, repo.finalizes[0].Threshold)
}

func TestClientDisconnectRiskLifecycle_DeduplicatesFinalOutcome(t *testing.T) {
	repo := &clientDisconnectRiskRepoStub{}
	service := NewClientDisconnectRiskService(repo, nil, nil)
	lifecycle := service.NewLifecycle(7, 11, RoleUser, "request-1", "session-test", "test")
	require.NotNil(t, lifecycle)

	lifecycle.Accepted(context.Background())
	lifecycle.Disconnected(context.Background())
	lifecycle.Completed(context.Background())
	lifecycle.Neutral(context.Background())

	require.Len(t, repo.begins, 1)
	require.Len(t, repo.finalizes, 1)
	require.Equal(t, ClientDisconnectOutcomeDisconnected, repo.finalizes[0].Outcome)
	require.Equal(t, 10, repo.finalizes[0].Threshold)
	require.False(t, repo.finalizes[0].Enforce, "automatic banning must default to disabled")
	require.Equal(t, "session-test", repo.begins[0].SessionID)
	require.Equal(t, ClientDisconnectSessionScope("session-test", 11), repo.begins[0].SessionScope)
	require.Equal(t, repo.begins[0].SessionScope, repo.finalizes[0].SessionScope)
}

func TestClientDisconnectRiskLifecycle_RetriesBeginDuringFinalization(t *testing.T) {
	repo := &clientDisconnectRiskRepoStub{beginErr: errors.New("temporary begin failure")}
	service := NewClientDisconnectRiskService(repo, nil, nil)
	lifecycle := service.NewLifecycle(7, 11, RoleUser, "request-retry-begin", "session-test", "test")

	lifecycle.Accepted(context.Background())
	repo.beginErr = nil
	lifecycle.Disconnected(context.Background())

	require.Len(t, repo.begins, 1)
	require.Len(t, repo.finalizes, 1)
	require.Equal(t, ClientDisconnectOutcomeDisconnected, repo.finalizes[0].Outcome)
}

func TestClientDisconnectRiskLifecycle_RetriesOriginalFinalOutcome(t *testing.T) {
	repo := &clientDisconnectRiskRepoStub{finalizeErr: errors.New("temporary finalize failure")}
	service := NewClientDisconnectRiskService(repo, nil, nil)
	lifecycle := service.NewLifecycle(7, 11, RoleUser, "request-retry-finalize", "session-test", "test")

	lifecycle.Accepted(context.Background())
	lifecycle.Disconnected(context.Background())
	repo.finalizeErr = nil
	lifecycle.Neutral(context.Background())

	require.Len(t, repo.finalizes, 2)
	require.Equal(t, ClientDisconnectOutcomeDisconnected, repo.finalizes[0].Outcome)
	require.Equal(t, ClientDisconnectOutcomeDisconnected, repo.finalizes[1].Outcome)
}

func TestClientDisconnectRiskLifecycle_AdministratorIsAuditedButNotEnforced(t *testing.T) {
	repo := &clientDisconnectRiskRepoStub{}
	service := NewClientDisconnectRiskService(repo, nil, nil)
	lifecycle := service.NewLifecycle(7, 11, RoleAdmin, "request-1", "session-test", "test")
	require.NotNil(t, lifecycle)
	lifecycle.Accepted(context.Background())
	lifecycle.Disconnected(context.Background())
	require.Len(t, repo.begins, 1)
	require.Len(t, repo.finalizes, 1)
	require.False(t, repo.finalizes[0].Enforce)
}

type clientDisconnectRiskAuthInvalidatorStub struct {
	mu            sync.Mutex
	userIDs       []int64
	contextErrors []error
}

func (s *clientDisconnectRiskAuthInvalidatorStub) InvalidateAuthCacheByKey(context.Context, string) {}
func (s *clientDisconnectRiskAuthInvalidatorStub) InvalidateAuthCacheByGroupID(context.Context, int64) {
}
func (s *clientDisconnectRiskAuthInvalidatorStub) InvalidateAuthCacheByUserID(ctx context.Context, userID int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.userIDs = append(s.userIDs, userID)
	s.contextErrors = append(s.contextErrors, ctx.Err())
}

func TestClientDisconnectRiskLifecycle_AutoBanInvalidatesUserAuthCache(t *testing.T) {
	repo := &clientDisconnectRiskRepoStub{finalResult: ClientDisconnectRiskResult{
		ConsecutiveCount: 10,
		AutoBanned:       true,
	}}
	invalidator := &clientDisconnectRiskAuthInvalidatorStub{}
	service := NewClientDisconnectRiskService(repo, nil, invalidator)
	lifecycle := service.NewLifecycle(7, 11, RoleUser, "request-ban", "session-test", "test")

	lifecycle.Accepted(context.Background())
	canceledCtx, cancel := context.WithCancel(context.Background())
	cancel()
	lifecycle.Disconnected(canceledCtx)

	require.Equal(t, []int64{7}, invalidator.userIDs)
	require.Equal(t, []error{nil}, invalidator.contextErrors)
}

func TestFinalizeClientDisconnectForwardResult_IncompleteResultDoesNotResetStreak(t *testing.T) {
	repo := &clientDisconnectRiskRepoStub{}
	riskService := NewClientDisconnectRiskService(repo, nil, nil)
	lifecycle := riskService.NewLifecycle(7, 11, RoleUser, "request-incomplete", "session-test", "test")
	ctx := WithClientDisconnectLifecycle(context.Background(), lifecycle)
	lifecycle.Accepted(ctx)

	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest("POST", "/v1/responses", nil)
	finalizeClientDisconnectForwardResult(ctx, c, &OpenAIForwardResult{
		Stream:                true,
		OpenAIWSMode:          true,
		UpstreamTerminalEvent: "response.incomplete",
	}, nil)
	lifecycle.Neutral(ctx)

	require.Len(t, repo.finalizes, 1)
	require.Equal(t, ClientDisconnectOutcomeNeutral, repo.finalizes[0].Outcome)
}

func TestFinalizeClientDisconnectForwardResult_DisconnectWithResultMarksPartialUsage(t *testing.T) {
	repo := &clientDisconnectRiskRepoStub{}
	riskService := NewClientDisconnectRiskService(repo, nil, nil)
	lifecycle := riskService.NewLifecycle(7, 11, RoleUser, "request-partial", "session-test", "test")
	ctx := WithClientDisconnectLifecycle(context.Background(), lifecycle)
	lifecycle.Accepted(ctx)

	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest("POST", "/v1/responses", nil)
	finalizeClientDisconnectForwardResult(ctx, c, &OpenAIForwardResult{ClientDisconnect: true}, context.Canceled)

	require.Len(t, repo.finalizes, 1)
	require.Equal(t, ClientDisconnectOutcomeDisconnected, repo.finalizes[0].Outcome)
	require.Equal(t, "client_disconnected", repo.finalizes[0].CompletionStatus)
	require.Equal(t, "partial", repo.finalizes[0].UsageSource)
	require.False(t, repo.finalizes[0].UsageMissing)
}

func TestGatewayIngressDeadlineIsNeutralForClientDisconnectRisk(t *testing.T) {
	repo := &clientDisconnectRiskRepoStub{}
	risk := NewClientDisconnectRiskService(repo, nil, nil)
	lifecycle := risk.NewLifecycle(7, 11, RoleUser, "gateway-deadline", "session-test", "test")
	parent := context.Background()
	lifecycle.Accepted(parent)
	ctx, stop := ingress.ArmDeadline(parent, time.Now().Add(-time.Second), func() {})
	defer stop()
	lifecycle.DisconnectedWithExactUsage(context.WithoutCancel(ctx))
	require.Len(t, repo.finalizes, 1)
	require.Equal(t, ClientDisconnectOutcomeNeutral, repo.finalizes[0].Outcome)
	require.Equal(t, "upstream_exact", repo.finalizes[0].UsageSource)
	require.False(t, repo.finalizes[0].UsageMissing)
}

func TestFinalizeClientDisconnectForwardResult_NonStreamCancellationMarksExactUsageDisconnect(t *testing.T) {
	repo := &clientDisconnectRiskRepoStub{}
	riskService := NewClientDisconnectRiskService(repo, nil, nil)
	lifecycle := riskService.NewLifecycle(7, 11, RoleUser, "request-non-stream", "session-test", "test")
	ctx := WithClientDisconnectLifecycle(context.Background(), lifecycle)
	lifecycle.Accepted(ctx)

	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	requestCtx, cancel := context.WithCancel(context.Background())
	c.Request = httptest.NewRequest("POST", "/v1/responses", nil).WithContext(requestCtx)
	cancel()
	result := &OpenAIForwardResult{Stream: false}
	finalizeClientDisconnectForwardResult(ctx, c, result, nil)

	require.True(t, result.ClientDisconnect)
	require.Equal(t, UsageSourceUpstreamExact, result.ClientDisconnectUsageSource)
	require.Len(t, repo.finalizes, 1)
	require.Equal(t, ClientDisconnectOutcomeDisconnected, repo.finalizes[0].Outcome)
	require.Equal(t, UsageSourceUpstreamExact, repo.finalizes[0].UsageSource)
	require.False(t, repo.finalizes[0].UsageMissing)
}

func TestFinalizeClientDisconnectForwardResult_StreamCompletionIgnoresLateContextCancellation(t *testing.T) {
	repo := &clientDisconnectRiskRepoStub{}
	riskService := NewClientDisconnectRiskService(repo, nil, nil)
	lifecycle := riskService.NewLifecycle(7, 11, RoleUser, "request-stream-complete", "session-test", "test")
	ctx := WithClientDisconnectLifecycle(context.Background(), lifecycle)
	lifecycle.Accepted(ctx)

	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	requestCtx, cancel := context.WithCancel(context.Background())
	c.Request = httptest.NewRequest("POST", "/v1/responses", nil).WithContext(requestCtx)
	cancel()
	result := &OpenAIForwardResult{Stream: true}
	finalizeClientDisconnectForwardResult(ctx, c, result, nil)

	require.False(t, result.ClientDisconnect)
	require.Len(t, repo.finalizes, 1)
	require.Equal(t, ClientDisconnectOutcomeCompleted, repo.finalizes[0].Outcome)
}

func TestFinalizeUnbilledClientDisconnectRequest_CancellationWinsOverSuccess(t *testing.T) {
	repo := &clientDisconnectRiskRepoStub{}
	riskService := NewClientDisconnectRiskService(repo, nil, nil)
	lifecycle := riskService.NewLifecycle(7, 11, RoleUser, "request-count-tokens", "session-test", "count_tokens")
	requestCtx, cancel := context.WithCancel(WithClientDisconnectLifecycle(context.Background(), lifecycle))
	lifecycle.Accepted(requestCtx)
	cancel()

	finalizeUnbilledClientDisconnectRequest(requestCtx, true)
	lifecycle.Neutral(requestCtx)

	require.Len(t, repo.finalizes, 1)
	require.Equal(t, ClientDisconnectOutcomeDisconnected, repo.finalizes[0].Outcome)
	require.True(t, repo.finalizes[0].UsageMissing)
}

func TestFinalizeUnbilledClientDisconnectRequest_CompletedResetsStreak(t *testing.T) {
	repo := &clientDisconnectRiskRepoStub{}
	riskService := NewClientDisconnectRiskService(repo, nil, nil)
	lifecycle := riskService.NewLifecycle(7, 11, RoleUser, "request-count-tokens", "session-test", "count_tokens")
	requestCtx := WithClientDisconnectLifecycle(context.Background(), lifecycle)
	lifecycle.Accepted(requestCtx)

	finalizeUnbilledClientDisconnectRequest(requestCtx, true)
	lifecycle.Neutral(requestCtx)

	require.Len(t, repo.finalizes, 1)
	require.Equal(t, ClientDisconnectOutcomeCompleted, repo.finalizes[0].Outcome)
}
