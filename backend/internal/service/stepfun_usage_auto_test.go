//go:build unit

package service

import (
	"context"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
	"github.com/stretchr/testify/require"
)

// Model transport triggers a lookup after response close. Two gateways share
// the same hourly lease, including a failed attempt and an idle interval.
func TestStepFunAPIKeyAutomaticUsageFromInference(t *testing.T) {
	a := stepFunTestAccount("apikey", "cn")
	a.Credentials["base_url"] = "https://api.stepfun.com/step_plan/v1"
	a.Credentials["stepfun_usage_query"] = "auto"
	const modelURL = "https://api.stepfun.com/step_plan/v1/chat/completions"
	const usageURL = "https://api.stepfun.com/step_plan/v1/usage"
	repo := &kimiQuotaTestRepo{fakeCNProbeAccountRepo: fakeCNProbeAccountRepo{account: a}}
	var mu sync.Mutex
	now := time.Date(2026, 12, 4, 9, 0, 0, 0, time.UTC)
	expires := make(map[string]time.Time)
	var attempts int
	var claims []time.Duration
	claim := func(_ context.Context, key string, ttl time.Duration) (bool, error) {
		mu.Lock()
		defer mu.Unlock()
		claims = append(claims, ttl)
		if now.Before(expires[key]) {
			return false, nil
		}
		expires[key] = now.Add(ttl)
		return true, nil
	}
	upstream := nativeControlOwnerUpstream{respond: func(req *http.Request) (*http.Response, error) {
		if req.URL.String() == usageURL {
			mu.Lock()
			defer mu.Unlock()
			attempts++
			if attempts == 1 {
				return &http.Response{StatusCode: http.StatusTooManyRequests, Body: io.NopCloser(strings.NewReader("rate limited"))}, nil
			}
			return nativeControlReply(stepTokenUsageFixture), nil
		}
		return nativeControlReply(`{"choices":[]}`), nil
	}}
	newGateway := func() *OpenAIGatewayService {
		quota := NewCNProviderQuotaService(repo, nil, upstream, &config.Config{})
		quota.claimStepFunUsageWindow = claim
		return &OpenAIGatewayService{httpUpstream: upstream, cnProviderQuotaService: quota}
	}
	first, second := newGateway(), newGateway()
	request := func(gateway *OpenAIGatewayService, target string) *http.Response {
		t.Helper()
		ctx := WithAccountOutboundIdentity(context.Background(), a)
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, target, strings.NewReader(`{"model":"step-5"}`))
		require.NoError(t, err)
		resp, err := gateway.doOpenAIUpstreamPrepared(req, "", a)
		require.NoError(t, err)
		require.Equal(t, http.StatusOK, resp.StatusCode)
		return resp
	}
	waitForQuota := func() {
		t.Helper()
		generation := cnQuotaGeneration(a)
		require.Eventually(t, func() bool {
			_, one := first.cnProviderQuotaService.stepFunUsageInFlight.Load(generation)
			_, two := second.cnProviderQuotaService.stepFunUsageInFlight.Load(generation)
			return !one && !two
		}, time.Second, time.Millisecond)
	}
	assertAttempts := func(want int) {
		t.Helper()
		waitForQuota()
		mu.Lock()
		defer mu.Unlock()
		require.Equal(t, want, attempts)
	}
	advance := func(d time.Duration) {
		mu.Lock()
		defer mu.Unlock()
		now = now.Add(d)
	}

	probe := request(first, "https://api.stepfun.com/step_plan/v1/models")
	require.NoError(t, probe.Body.Close())
	assertAttempts(0)
	resp := request(first, modelURL)
	assertAttempts(0)
	peerResp := request(second, modelURL)
	require.NoError(t, resp.Body.Close())
	require.NoError(t, peerResp.Body.Close())
	assertAttempts(1)
	advance(59*time.Minute + 59*time.Second)
	require.NoError(t, request(first, modelURL).Body.Close())
	assertAttempts(1)
	advance(time.Second)
	assertAttempts(1)
	require.NoError(t, request(second, modelURL).Body.Close())
	assertAttempts(2)
	advance(3 * time.Hour)
	assertAttempts(2)
	require.NoError(t, request(first, modelURL).Body.Close())
	assertAttempts(3)
	mu.Lock()
	defer mu.Unlock()
	for _, ttl := range claims {
		require.Equal(t, time.Hour, ttl)
	}
}
