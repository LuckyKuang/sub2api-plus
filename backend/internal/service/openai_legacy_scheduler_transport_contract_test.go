//go:build unit

package service

import (
	"context"
	"errors"
	"fmt"
	"testing"

	"github.com/stretchr/testify/require"
)

func legacyContractService(t *testing.T, accounts []Account, batch bool, concurrency ConcurrencyCache) *OpenAIGatewayService {
	t.Helper()
	cfg := newSchedulerTestOpenAIWSV2Config()
	cfg.Gateway.Scheduling.LoadBatchEnabled = batch
	cfg.Gateway.OpenAIWS.ModeRouterV2Enabled = true
	return &OpenAIGatewayService{cfg: cfg, cache: &schedulerTestGatewayCache{},
		concurrencyService: NewConcurrencyService(concurrency), accountRepo: schedulerTestOpenAIAccountRepo{accounts: accounts}}
}

func legacyContractServiceWithSnapshot(t *testing.T, accounts []Account, batch bool, concurrency ConcurrencyCache) *OpenAIGatewayService {
	t.Helper()
	svc := legacyContractService(t, accounts, batch, concurrency)
	snapshotAccounts := make([]*Account, 0, len(accounts))
	accountsByID := make(map[int64]*Account, len(accounts))
	for i := range accounts {
		snapshotAccounts = append(snapshotAccounts, &accounts[i])
		accountsByID[accounts[i].ID] = &accounts[i]
	}
	svc.schedulerSnapshot = NewSchedulerSnapshotService(&openAISnapshotCacheStub{
		snapshotAccounts: snapshotAccounts, accountsByID: accountsByID,
	}, nil, svc.accountRepo, nil, svc.cfg)
	return svc
}

func legacyContractAccounts() []Account {
	const mode = "openai_oauth_responses_websockets_v2_mode"
	return []Account{
		{ID: 38101, Platform: PlatformOpenAI, Type: AccountTypeOAuth, Status: StatusActive, Schedulable: true, Concurrency: 1, GroupIDs: []int64{38100},
			Extra: map[string]any{mode: OpenAIWSIngressModeOff}},
		{ID: 38102, Platform: PlatformOpenAI, Type: AccountTypeOAuth, Status: StatusActive, Schedulable: true, Concurrency: 1, GroupIDs: []int64{38100},
			Extra: map[string]any{mode: OpenAIWSIngressModeOff}},
	}
}

func TestLegacySchedulingRejectedWSCandidatesNeverBindHTTPFallback(t *testing.T) {
	resetOpenAIAdvancedSchedulerSettingCacheForTest()
	for _, tc := range []struct {
		name    string
		batch   bool
		loadErr error
	}{
		{"batch", true, nil},
		{"batch_load_fallback", true, errors.New("load unavailable")},
		{"non_batch", false, nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			accounts := legacyContractAccounts()
			svc := legacyContractService(t, accounts, tc.batch, schedulerTestConcurrencyCache{loadBatchErr: tc.loadErr})
			ctx := context.Background()
			groupID := int64(38100)
			const session = "shared-http-ws-session"
			selectFor := func(transport OpenAIUpstreamTransport) (*AccountSelectionResult, error) {
				selection, _, err := svc.SelectAccountWithScheduler(ctx, &groupID, "", session, "gpt-6.3-astra", nil, transport, false)
				if selection != nil && selection.ReleaseFunc != nil {
					selection.ReleaseFunc()
				}
				return selection, err
			}
			_, err := selectFor(OpenAIUpstreamTransportResponsesWebsocketV2Ingress)
			require.Error(t, err)
			require.Empty(t, svc.cache.(*schedulerTestGatewayCache).sessionBindings)

			require.NoError(t, svc.BindStickySession(ctx, &groupID, session, accounts[1].ID))
			bound, err := svc.getStickySessionAccountID(ctx, &groupID, session)
			require.NoError(t, err)
			require.Equal(t, accounts[1].ID, bound)
			for range 3 {
				_, err = selectFor(OpenAIUpstreamTransportResponsesWebsocketV2Ingress)
				require.Error(t, err)
				bound, err = svc.getStickySessionAccountID(ctx, &groupID, session)
				require.NoError(t, err)
				require.Equal(t, accounts[1].ID, bound, "a rejected WS probe must preserve the HTTP owner")
				httpSelection, err := selectFor(OpenAIUpstreamTransportHTTPSSE)
				require.NoError(t, err)
				require.Equal(t, accounts[1].ID, httpSelection.Account.ID)
				bound, err := svc.getStickySessionAccountID(ctx, &groupID, session)
				require.NoError(t, err)
				require.Equal(t, accounts[1].ID, bound, "repeated rejected probes must preserve the original HTTP owner")
			}

			accounts[0].Extra["openai_oauth_responses_websockets_v2_mode"] = OpenAIWSIngressModeHTTPBridge
			selection, err := selectFor(OpenAIUpstreamTransportResponsesWebsocketV2Ingress)
			require.NoError(t, err)
			require.Equal(t, accounts[0].ID, selection.Account.ID)
			bound, err = svc.getStickySessionAccountID(ctx, &groupID, session)
			require.NoError(t, err)
			require.Equal(t, accounts[1].ID, bound, "WS selection must not publish before admission")
		})
	}
}

type legacyAcquireMutationCache struct {
	schedulerTestConcurrencyCache
	onAcquire func(int64)
	onWait    func(int64)
}

func (c legacyAcquireMutationCache) AcquireAccountSlot(ctx context.Context, id int64, max int, requestID string) (bool, error) {
	if c.onAcquire != nil {
		c.onAcquire(id)
	}
	return c.schedulerTestConcurrencyCache.AcquireAccountSlot(ctx, id, max, requestID)
}

func (c legacyAcquireMutationCache) GetAccountWaitingCount(ctx context.Context, id int64) (int, error) {
	if c.onWait != nil {
		c.onWait(id)
	}
	return c.schedulerTestConcurrencyCache.GetAccountWaitingCount(ctx, id)
}

func TestLegacySchedulingSnapshotLossDuringAcquisitionReleasesWithoutRebind(t *testing.T) {
	for _, batch := range []bool{false, true} {
		loadErrors := []error{nil}
		if batch {
			loadErrors = append(loadErrors, errors.New("load unavailable"))
		}
		for _, loadErr := range loadErrors {
			for _, acquired := range []bool{true, false} {
				name := fmt.Sprintf("batch=%t/load_error=%t/acquired=%t", batch, loadErr != nil, acquired)
				t.Run(name, func(t *testing.T) {
					accounts := legacyContractAccounts()
					accounts[0].Extra["openai_oauth_responses_websockets_v2_mode"] = OpenAIWSIngressModeHTTPBridge
					var released []int64
					acquireCalls := 0
					cache := legacyAcquireMutationCache{schedulerTestConcurrencyCache: schedulerTestConcurrencyCache{
						loadBatchErr: loadErr, acquireResults: map[int64]bool{accounts[0].ID: acquired}, releasedIDs: &released,
					}, onAcquire: func(int64) {
						acquireCalls++
						accounts[0].Extra["openai_oauth_responses_websockets_v2_mode"] = OpenAIWSIngressModeOff
					}}
					svc := legacyContractServiceWithSnapshot(t, accounts, batch, cache)
					ctx := context.Background()
					groupID := int64(38100)
					const session = "snapshot-loss"
					require.NoError(t, svc.BindStickySession(ctx, &groupID, session, accounts[1].ID))
					_, _, err := svc.SelectAccountWithScheduler(ctx, &groupID, "", session, "gpt-6.3-astra", nil, OpenAIUpstreamTransportResponsesWebsocketV2Ingress, false)
					require.NotZero(t, acquireCalls, "the snapshot must change during slot acquisition")
					require.ErrorIs(t, err, ErrNoAvailableAccounts)
					if acquired {
						require.NotEmpty(t, released)
						for _, id := range released {
							require.Equal(t, accounts[0].ID, id, "every rejected acquisition must release its slot")
						}
					} else {
						require.Empty(t, released)
					}
					bound, err := svc.getStickySessionAccountID(ctx, &groupID, session)
					require.NoError(t, err)
					require.Equal(t, accounts[1].ID, bound)
				})
			}
		}
	}
}

func TestLegacySchedulingStickyWaitPlanRejectsHydratedTransportLoss(t *testing.T) {
	accounts := legacyContractAccounts()
	accounts[0].Extra["openai_oauth_responses_websockets_v2_mode"] = OpenAIWSIngressModeHTTPBridge
	waitCalls := 0
	cache := legacyAcquireMutationCache{schedulerTestConcurrencyCache: schedulerTestConcurrencyCache{
		acquireResults: map[int64]bool{accounts[0].ID: false},
	}, onWait: func(int64) {
		waitCalls++
		accounts[0].Extra["openai_oauth_responses_websockets_v2_mode"] = OpenAIWSIngressModeOff
	}}
	svc := legacyContractServiceWithSnapshot(t, accounts, true, cache)
	svc.cfg.Gateway.Scheduling.StickySessionMaxWaiting = 1
	ctx := context.Background()
	groupID := int64(38100)
	const session = "sticky-wait-transport-loss"
	require.NoError(t, svc.BindStickySession(ctx, &groupID, session, accounts[0].ID))

	selection, _, err := svc.SelectAccountWithScheduler(ctx, &groupID, "", session, "gpt-6.3-astra", nil, OpenAIUpstreamTransportResponsesWebsocketV2Ingress, false)
	require.NotZero(t, waitCalls, "the snapshot must change while planning the sticky wait")
	require.ErrorIs(t, err, ErrNoAvailableAccounts)
	require.Nil(t, selection)
	bound, err := svc.getStickySessionAccountID(ctx, &groupID, session)
	require.True(t, err == nil || errors.Is(err, ErrStickySessionNotFound))
	require.Zero(t, bound, "a transport-incompatible sticky owner is a hard invalidation")
}

func TestLegacySchedulingStickyWaitTransportLossAllowsEligibleRebind(t *testing.T) {
	accounts := legacyContractAccounts()
	accounts[0].Extra["openai_oauth_responses_websockets_v2_mode"] = OpenAIWSIngressModeHTTPBridge
	accounts = append(accounts, Account{ID: 38103, Platform: PlatformOpenAI, Type: AccountTypeOAuth, Status: StatusActive, Schedulable: true, Concurrency: 1, GroupIDs: []int64{38100},
		Extra: map[string]any{"openai_oauth_responses_websockets_v2_mode": OpenAIWSIngressModeHTTPBridge}})
	cache := legacyAcquireMutationCache{schedulerTestConcurrencyCache: schedulerTestConcurrencyCache{
		acquireResults: map[int64]bool{accounts[0].ID: false},
	}, onWait: func(int64) {
		accounts[0].Extra["openai_oauth_responses_websockets_v2_mode"] = OpenAIWSIngressModeOff
	}}
	svc := legacyContractServiceWithSnapshot(t, accounts, true, cache)
	svc.cfg.Gateway.Scheduling.StickySessionMaxWaiting = 1
	ctx := context.Background()
	groupID := int64(38100)
	const session = "sticky-wait-transport-rebind"
	require.NoError(t, svc.BindStickySession(ctx, &groupID, session, accounts[0].ID))

	selection, err := svc.selectAccountWithLoadAwareness(ctx, &groupID, PlatformOpenAI, session, "gpt-6.3-astra", nil, false, "", true, OpenAIUpstreamTransportResponsesWebsocketV2Ingress)
	require.NoError(t, err)
	require.NotNil(t, selection)
	require.Equal(t, accounts[2].ID, selection.Account.ID)
	bound, err := svc.getStickySessionAccountID(ctx, &groupID, session)
	require.NoError(t, err)
	require.Equal(t, accounts[2].ID, bound, "an eligible final account may replace a hard-invalidated owner")
}

func TestLegacySchedulingFinalTransportCheckProtectsExistingBinding(t *testing.T) {
	ctx := context.Background()
	groupID := int64(38100)
	accounts := legacyContractAccounts()
	svc := legacyContractService(t, accounts, false, schedulerTestConcurrencyCache{})
	account := &accounts[0]
	require.NoError(t, svc.bindLegacyStickyCandidate(ctx, &groupID, "rejected", account, OpenAIUpstreamTransportResponsesWebsocketV2Ingress))
	require.Empty(t, svc.cache.(*schedulerTestGatewayCache).sessionBindings)
	require.NoError(t, svc.bindLegacyStickyCandidate(ctx, &groupID, "accepted", account, OpenAIUpstreamTransportHTTPSSE))
	bound, err := svc.getStickySessionAccountID(ctx, &groupID, "accepted")
	require.NoError(t, err)
	require.Equal(t, account.ID, bound)

	// A late transport rejection neither rewrites nor deletes the HTTP owner.
	require.NoError(t, svc.bindLegacyStickyCandidate(ctx, &groupID, "accepted", &accounts[1], OpenAIUpstreamTransportResponsesWebsocketV2Ingress))
	bound, err = svc.getStickySessionAccountID(ctx, &groupID, "accepted")
	require.NoError(t, err)
	require.Equal(t, account.ID, bound)
}
