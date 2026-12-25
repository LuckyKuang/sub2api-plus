//go:build unit || !integration

package repository

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/alicebob/miniredis/v2"
	"github.com/redis/go-redis/v9"
	"github.com/stretchr/testify/require"
)

func TestGatewayCacheLiveCallIdentityAndController(t *testing.T) {
	redisServer := miniredis.RunT(t)
	client := redis.NewClient(&redis.Options{Addr: redisServer.Addr()})
	cache, ok := NewGatewayCache(client).(service.LiveCallStore)
	require.True(t, ok)
	otherInstance, ok := NewGatewayCache(client).(service.LiveCallStore)
	require.True(t, ok)
	record := &service.LiveCallRecord{
		CallID:                "call_secret",
		CallHash:              HashLiveCallID("call_secret"),
		AccountID:             11,
		APIKeyID:              22,
		UserID:                33,
		GroupID:               44,
		LeaseID:               "lease",
		Model:                 "gpt-live-test",
		AttestationCiphertext: "encrypted-attestation",
		CreatedAt:             time.Now(),
		ExpiresAt:             time.Now().Add(time.Hour),
		Controller:            service.LiveControllerPending,
		OutboundSnapshot:      &service.LiveOutboundSnapshot{Owner: "owner-v2:principal", SessionID: "01912345-6789-7abc-8def-0123456789ab", ThreadID: "01912345-7000-7abc-8def-0123456789ab", UserAgent: "codex_cli_rs/0.163.0 (Ubuntu 24.04; x86_64) xterm-256color", Originator: "codex_cli_rs", Version: "0.163.0"},
		Outbound:              &service.OutboundMetadata{Transport: service.OutboundNative, Evidence: "gateway_send", UserAgent: "codex_cli_rs/0.163.0 (Ubuntu 24.04; x86_64) xterm-256color", Originator: "codex_cli_rs", ClientVersion: "0.163.0"},
		PricingSnapshot:       json.RawMessage(`{"version":1,"public_model":"gpt-live-test","policy_version":7,"pricing_state":"non_billable_live"}`),
	}
	require.NoError(t, cache.SaveLiveCall(context.Background(), record, time.Hour))

	loaded, err := otherInstance.GetLiveCall(context.Background(), record.CallHash)
	require.NoError(t, err)
	require.Equal(t, record.CallID, loaded.CallID)
	require.Equal(t, record.AccountID, loaded.AccountID)
	require.Equal(t, record.AttestationCiphertext, loaded.AttestationCiphertext)
	require.Equal(t, record.OutboundSnapshot, loaded.OutboundSnapshot)
	require.Equal(t, record.Outbound, loaded.Outbound)
	require.Equal(t, record.PricingSnapshot, loaded.PricingSnapshot,
		"a background observer on another instance needs the admitted pricing evidence")

	claimed, err := cache.ClaimLiveController(context.Background(), record.CallHash, service.LiveControllerObserver, "observer-1")
	require.NoError(t, err)
	require.True(t, claimed)
	loaded, err = otherInstance.GetLiveCall(context.Background(), record.CallHash)
	require.NoError(t, err)
	require.Equal(t, record.PricingSnapshot, loaded.PricingSnapshot,
		"controller handoff must preserve the create-time pricing evidence")
	claimed, err = cache.ClaimLiveController(context.Background(), record.CallHash, service.LiveControllerProxy, "proxy-1")
	require.NoError(t, err)
	require.True(t, claimed)
	controller, err := cache.GetLiveController(context.Background(), record.CallHash)
	require.NoError(t, err)
	require.Equal(t, service.LiveControllerProxy, controller)

	released, err := cache.ReleaseLiveController(context.Background(), record.CallHash, "proxy-1")
	require.NoError(t, err)
	require.True(t, released)
	closed, err := cache.MarkLiveCallClosed(context.Background(), record.CallHash, time.Hour)
	require.NoError(t, err)
	require.True(t, closed)
	closed, err = cache.MarkLiveCallClosed(context.Background(), record.CallHash, time.Hour)
	require.NoError(t, err)
	require.False(t, closed)

	// Records written before this field existed remain readable without
	// inventing admission evidence from the current policy.
	require.NoError(t, client.HDel(context.Background(), liveCallKey(record.CallHash), "pricing_snapshot").Err())
	loaded, err = otherInstance.GetLiveCall(context.Background(), record.CallHash)
	require.NoError(t, err)
	require.Nil(t, loaded.PricingSnapshot)
}
