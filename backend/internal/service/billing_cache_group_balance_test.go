//go:build unit

package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
	"github.com/stretchr/testify/require"
)

// groupBalanceEligibilityRepoStub 只提供准入判断读取的可用余额。
type groupBalanceEligibilityRepoStub struct {
	available float64
	err       error
	calls     int
}

func (s *groupBalanceEligibilityRepoStub) IssueGrant(context.Context, *GroupBalanceGrant) (*GroupBalanceGrant, error) {
	return nil, errors.New("unexpected IssueGrant")
}

func (s *groupBalanceEligibilityRepoStub) Available(context.Context, int64, int64) (float64, error) {
	s.calls++
	return s.available, s.err
}

func (s *groupBalanceEligibilityRepoStub) Summaries(context.Context, int64) ([]GroupBalanceSummary, error) {
	return nil, errors.New("unexpected Summaries")
}

func (s *groupBalanceEligibilityRepoStub) Reserve(context.Context, GroupBalanceReserveParams) (float64, error) {
	return 0, errors.New("unexpected Reserve")
}

func (s *groupBalanceEligibilityRepoStub) Release(context.Context, string, int64) error {
	return nil
}

func (s *groupBalanceEligibilityRepoStub) Renew(context.Context, string, int64, time.Duration) error {
	return nil
}

func (s *groupBalanceEligibilityRepoStub) ReleaseExpired(context.Context, time.Duration) error {
	return nil
}

func (s *groupBalanceEligibilityRepoStub) ExpiriesByRedeemCodeIDs(context.Context, []int64) (map[int64]*time.Time, error) {
	return nil, nil
}

// 需求：分组余额正数可独立用于该组，符合其他准入条件的请求允许使用该组余额。
func TestCheckBillingEligibility_AllowsGroupBalanceWithoutGeneralBalance(t *testing.T) {
	cache := &balanceEligibilityCacheStub{balance: 0}
	repo := &groupBalanceEligibilityRepoStub{available: 5}
	cfg := &config.Config{}
	svc := NewBillingCacheService(cache, nil, nil, nil, nil, nil, cfg, nil, repo)
	t.Cleanup(svc.Stop)

	err := svc.CheckBillingEligibility(context.Background(),
		&User{ID: 1}, nil, &Group{ID: 42, Status: StatusActive}, nil, "")
	require.NoError(t, err)
	require.Equal(t, 1, repo.calls, "group balance must be consulted when the general balance is insufficient")
}

// 需求：没有可用分组余额时沿用原通用余额判断。
func TestCheckBillingEligibility_RejectsWhenGroupBalanceEmpty(t *testing.T) {
	cache := &balanceEligibilityCacheStub{balance: 0}
	repo := &groupBalanceEligibilityRepoStub{available: 0}
	svc := NewBillingCacheService(cache, nil, nil, nil, nil, nil, &config.Config{}, nil, repo)
	t.Cleanup(svc.Stop)

	err := svc.CheckBillingEligibility(context.Background(),
		&User{ID: 1}, nil, &Group{ID: 42, Status: StatusActive}, nil, "")
	require.ErrorIs(t, err, ErrInsufficientBalance)
}

// 需求：订阅路径应用各自既有计费规则，分组余额不参与。
func TestCheckBillingEligibility_IgnoresGroupBalanceForSubscriptionGroup(t *testing.T) {
	cache := &balanceEligibilityCacheStub{balance: 0}
	repo := &groupBalanceEligibilityRepoStub{available: 5}
	svc := NewBillingCacheService(cache, nil, nil, nil, nil, nil, &config.Config{}, nil, repo)
	t.Cleanup(svc.Stop)

	err := svc.CheckBillingEligibility(context.Background(),
		&User{ID: 1}, nil, &Group{ID: 42, SubscriptionType: SubscriptionTypeSubscription}, nil, "")
	require.ErrorIs(t, err, ErrInsufficientBalance)
	require.Equal(t, 0, repo.calls, "subscription billing must not consult group balance")
}

// 需求：通用余额充足时不需要额外的分组余额读取。
func TestCheckBillingEligibility_SkipsGroupBalanceWhenGeneralBalanceSufficient(t *testing.T) {
	cache := &balanceEligibilityCacheStub{balance: 10}
	repo := &groupBalanceEligibilityRepoStub{available: 0}
	svc := NewBillingCacheService(cache, nil, nil, nil, nil, nil, &config.Config{}, nil, repo)
	t.Cleanup(svc.Stop)

	err := svc.CheckBillingEligibility(context.Background(),
		&User{ID: 1}, nil, &Group{ID: 42, Status: StatusActive}, nil, "")
	require.NoError(t, err)
	require.Equal(t, 0, repo.calls)
}
