//go:build unit

package handler

import (
	"context"
	"testing"

	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/stretchr/testify/require"
)

func TestForceCacheBillingForFinalBoundAccount(t *testing.T) {
	state := NewFailoverState(3, true)
	state.SetBoundAccountID(101)
	state.ForceCacheBilling = true

	// A -> B -> A: the final owner already reported its own cache usage.
	require.False(t, state.ForceCacheBillingFor(101))
	// A -> B -> C: forcing remains applicable for a different final owner.
	require.True(t, state.ForceCacheBillingFor(202))
	// The original snapshot cannot be replaced by a later rebind.
	state.SetBoundAccountID(303)
	require.False(t, state.ForceCacheBillingFor(101))

	state.ForceCacheBilling = false
	require.False(t, state.ForceCacheBillingFor(202))
}

func TestForceCacheBillingCapturesPrefetchedBoundOwner(t *testing.T) {
	state := NewFailoverState(3, true)
	ctx := service.WithPrefetchedStickySession(context.Background(), 101, 7, true)
	state.HandleFailoverError(ctx, nil, 202, service.PlatformAnthropic, 0, newTestFailoverErr(500, false, false))
	require.True(t, state.ForceCacheBilling)
	require.False(t, state.ForceCacheBillingFor(101))
	require.True(t, state.ForceCacheBillingFor(303))
}

func TestForceCacheBillingForNoBinding(t *testing.T) {
	state := NewFailoverState(3, false)
	state.SetBoundAccountID(101)
	state.ForceCacheBilling = true
	require.True(t, state.ForceCacheBillingFor(101), "without a binding the existing force behavior is unchanged")

	state = NewFailoverState(3, true)
	state.ForceCacheBilling = true
	require.True(t, state.ForceCacheBillingFor(101), "unknown original owner retains the conservative existing behavior")
}
