//go:build unit

package service

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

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

type legacyHydrationMutationCache struct {
	*openAISnapshotCacheStub
	onGet func(int64)
}

func (c *legacyHydrationMutationCache) GetAccount(ctx context.Context, accountID int64) (*Account, error) {
	if c.onGet != nil {
		c.onGet(accountID)
	}
	return c.openAISnapshotCacheStub.GetAccount(ctx, accountID)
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
	require.NoError(t, err)
	require.Equal(t, accounts[0].ID, bound, "WS wait rejection must preserve the eligible HTTP owner")
	require.Empty(t, svc.cache.(*schedulerTestGatewayCache).deletedSessions)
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

	selection, err := svc.selectAccountWithLoadAwareness(ctx, &groupID, PlatformOpenAI, session, "gpt-6.3-astra", nil, false, "", "", true, OpenAIUpstreamTransportResponsesWebsocketV2Ingress)
	require.NoError(t, err)
	require.NotNil(t, selection)
	require.Equal(t, accounts[2].ID, selection.Account.ID)
	bound, err := svc.getStickySessionAccountID(ctx, &groupID, session)
	require.NoError(t, err)
	require.Equal(t, accounts[2].ID, bound, "an eligible final account may bind through the eager selector")
	require.Empty(t, svc.cache.(*schedulerTestGatewayCache).deletedSessions)
}

func TestLegacySchedulingStickyAcquireTransportLossAllowsEligibleRebind(t *testing.T) {
	accounts := legacyContractAccounts()
	accounts[0].Extra["openai_oauth_responses_websockets_v2_mode"] = OpenAIWSIngressModeHTTPBridge
	accounts = append(accounts, Account{ID: 38103, Platform: PlatformOpenAI, Type: AccountTypeOAuth, Status: StatusActive, Schedulable: true, Concurrency: 1, GroupIDs: []int64{38100},
		Extra: map[string]any{"openai_oauth_responses_websockets_v2_mode": OpenAIWSIngressModeHTTPBridge}})
	var released []int64
	cache := legacyAcquireMutationCache{schedulerTestConcurrencyCache: schedulerTestConcurrencyCache{
		acquireResults: map[int64]bool{accounts[0].ID: true}, releasedIDs: &released,
	}, onAcquire: func(int64) {
		accounts[0].Extra["openai_oauth_responses_websockets_v2_mode"] = OpenAIWSIngressModeOff
	}}
	svc := legacyContractServiceWithSnapshot(t, accounts, true, cache)
	ctx := context.Background()
	groupID := int64(38100)
	const session = "sticky-acquire-transport-rebind"
	require.NoError(t, svc.BindStickySession(ctx, &groupID, session, accounts[0].ID))

	selection, err := svc.selectAccountWithLoadAwareness(ctx, &groupID, PlatformOpenAI, session, "gpt-6.3-astra", nil, false, "", "", true, OpenAIUpstreamTransportResponsesWebsocketV2Ingress)
	require.NoError(t, err)
	require.NotNil(t, selection)
	require.Equal(t, accounts[2].ID, selection.Account.ID)
	require.Equal(t, []int64{accounts[0].ID}, released)
	bound, err := svc.getStickySessionAccountID(ctx, &groupID, session)
	require.NoError(t, err)
	require.Equal(t, accounts[2].ID, bound)
	require.Empty(t, svc.cache.(*schedulerTestGatewayCache).deletedSessions)
}

func TestLegacySchedulingFallbackWaitSkipsTransportLostCandidate(t *testing.T) {
	accounts := legacyContractAccounts()
	accounts[0].Extra["openai_oauth_responses_websockets_v2_mode"] = OpenAIWSIngressModeHTTPBridge
	accounts = append(accounts, Account{ID: 38103, Platform: PlatformOpenAI, Type: AccountTypeOAuth, Status: StatusActive, Schedulable: true, Concurrency: 1, GroupIDs: []int64{38100},
		Extra: map[string]any{"openai_oauth_responses_websockets_v2_mode": OpenAIWSIngressModeHTTPBridge}})
	concurrency := schedulerTestConcurrencyCache{
		acquireResults: map[int64]bool{accounts[0].ID: false, accounts[2].ID: false},
		loadMap: map[int64]*AccountLoadInfo{
			accounts[0].ID: {AccountID: accounts[0].ID, LoadRate: 100},
			accounts[2].ID: {AccountID: accounts[2].ID, LoadRate: 100},
		},
	}
	svc := legacyContractService(t, accounts, true, concurrency)
	snapshotAccounts := make([]*Account, 0, len(accounts))
	accountsByID := make(map[int64]*Account, len(accounts))
	for i := range accounts {
		snapshotAccounts = append(snapshotAccounts, &accounts[i])
		accountsByID[accounts[i].ID] = &accounts[i]
	}
	snapshotCache := &legacyHydrationMutationCache{openAISnapshotCacheStub: &openAISnapshotCacheStub{
		snapshotAccounts: snapshotAccounts, accountsByID: accountsByID,
	}, onGet: func(id int64) {
		if id == accounts[0].ID {
			accounts[0].Extra["openai_oauth_responses_websockets_v2_mode"] = OpenAIWSIngressModeOff
		}
	}}
	svc.schedulerSnapshot = NewSchedulerSnapshotService(snapshotCache, nil, svc.accountRepo, nil, svc.cfg)
	ctx := context.Background()
	groupID := int64(38100)
	const session = "fallback-wait-transport-skip"

	selection, err := svc.selectAccountWithLoadAwareness(ctx, &groupID, PlatformOpenAI, session, "gpt-6.3-astra", nil, false, "", "", true, OpenAIUpstreamTransportResponsesWebsocketV2Ingress)
	require.NoError(t, err)
	require.NotNil(t, selection)
	require.Equal(t, accounts[2].ID, selection.Account.ID)
	require.NotNil(t, selection.WaitPlan)
	require.Empty(t, svc.cache.(*schedulerTestGatewayCache).sessionBindings, "a batch wait plan does not bind")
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

type legacyTransportTTLCache struct {
	schedulerTestGatewayCache
	refreshes int
}

func (c *legacyTransportTTLCache) RefreshSessionTTL(context.Context, int64, string, time.Duration) error {
	c.refreshes++
	return nil
}

// docs/protocols/OPENAI_RESPONSES.md requires rejected WS candidates to
// preserve the HTTP owner and TTL, even after a concurrent rebind. A rejected
// acquired slot must be released. A subsequent HTTP hit still refreshes TTL.
func TestLegacySchedulingRejectedWSKeepsHTTPBindingAndTTL(t *testing.T) {
	for _, batch := range []bool{false, true} {
		for _, stage := range []string{"initial", "acquire", "wait", "concurrent"} {
			t.Run(fmt.Sprintf("batch=%t/%s", batch, stage), func(t *testing.T) {
				ctx := context.Background()
				groupID := int64(38100)
				const session = "transport-race"
				accounts := legacyContractAccounts()
				const mode = "openai_oauth_responses_websockets_v2_mode"
				if stage != "initial" {
					accounts[0].Extra[mode] = OpenAIWSIngressModeHTTPBridge
				}
				var svc *OpenAIGatewayService
				var released []int64
				expected := accounts[0].ID
				cache := legacyAcquireMutationCache{schedulerTestConcurrencyCache: schedulerTestConcurrencyCache{
					acquireResults: map[int64]bool{accounts[0].ID: stage != "wait"}, releasedIDs: &released,
				}}
				loseTransport := func(id int64) {
					if id != accounts[0].ID || accounts[0].Extra[mode] == OpenAIWSIngressModeOff {
						return
					}
					accounts[0].Extra[mode] = OpenAIWSIngressModeOff
					if stage == "concurrent" {
						expected = accounts[1].ID
						require.NoError(t, svc.BindStickySession(ctx, &groupID, session, expected))
					}
				}
				if stage == "wait" {
					cache.onWait = loseTransport
				} else {
					cache.onAcquire = loseTransport
				}
				svc = legacyContractServiceWithSnapshot(t, accounts, batch, cache)
				svc.cfg.Gateway.Scheduling.StickySessionMaxWaiting = 1
				bindings := &legacyTransportTTLCache{}
				svc.cache = bindings
				require.NoError(t, svc.BindStickySession(ctx, &groupID, session, accounts[0].ID))
				selection, _, err := svc.SelectAccountWithScheduler(ctx, &groupID, "", session, "gpt-6.3-astra", nil, OpenAIUpstreamTransportResponsesWebsocketV2Ingress, false)
				require.ErrorIs(t, err, ErrNoAvailableAccounts)
				require.Nil(t, selection)
				require.Empty(t, bindings.deletedSessions)
				require.Zero(t, bindings.refreshes)
				bound, err := svc.getStickySessionAccountID(ctx, &groupID, session)
				require.NoError(t, err)
				require.Equal(t, expected, bound)
				if stage == "acquire" || stage == "concurrent" {
					require.Equal(t, []int64{accounts[0].ID}, released)
				} else {
					require.Empty(t, released)
				}
				cache.acquireResults[expected] = true
				httpSelection, _, err := svc.SelectAccountWithScheduler(ctx, &groupID, "", session, "gpt-6.3-astra", nil, OpenAIUpstreamTransportHTTPSSE, false)
				require.NoError(t, err)
				require.Equal(t, expected, httpSelection.Account.ID)
				require.Positive(t, bindings.refreshes)
				if httpSelection.ReleaseFunc != nil {
					httpSelection.ReleaseFunc()
				}
			})
		}
	}
}
