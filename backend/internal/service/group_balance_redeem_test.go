//go:build unit

package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/pagination"
	"github.com/stretchr/testify/require"
)

// groupBalanceGroupRepoStub 只实现分组余额码校验需要的读取能力。
type groupBalanceGroupRepoStub struct {
	groups map[int64]*Group
}

func (s *groupBalanceGroupRepoStub) Create(context.Context, *Group) error { panic("unexpected Create") }

func (s *groupBalanceGroupRepoStub) GetByID(_ context.Context, id int64) (*Group, error) {
	group, ok := s.groups[id]
	if !ok {
		return nil, errors.New("group not found")
	}
	return group, nil
}

func (s *groupBalanceGroupRepoStub) GetByIDLite(ctx context.Context, id int64) (*Group, error) {
	return s.GetByID(ctx, id)
}

func (s *groupBalanceGroupRepoStub) Update(context.Context, *Group) error { panic("unexpected Update") }

func (s *groupBalanceGroupRepoStub) Delete(context.Context, int64) error { panic("unexpected Delete") }

func (s *groupBalanceGroupRepoStub) DeleteCascade(context.Context, int64) ([]int64, error) {
	panic("unexpected DeleteCascade")
}

func (s *groupBalanceGroupRepoStub) List(context.Context, pagination.PaginationParams) ([]Group, *pagination.PaginationResult, error) {
	panic("unexpected List")
}

func (s *groupBalanceGroupRepoStub) ListWithFilters(context.Context, pagination.PaginationParams, string, string, string, *bool) ([]Group, *pagination.PaginationResult, error) {
	panic("unexpected ListWithFilters")
}

func (s *groupBalanceGroupRepoStub) ListActive(context.Context) ([]Group, error) {
	panic("unexpected ListActive")
}

func (s *groupBalanceGroupRepoStub) ListActiveByPlatform(context.Context, string) ([]Group, error) {
	panic("unexpected ListActiveByPlatform")
}

func (s *groupBalanceGroupRepoStub) ExistsByName(context.Context, string) (bool, error) {
	panic("unexpected ExistsByName")
}

func (s *groupBalanceGroupRepoStub) GetAccountCount(context.Context, int64) (int64, int64, error) {
	panic("unexpected GetAccountCount")
}

func (s *groupBalanceGroupRepoStub) DeleteAccountGroupsByGroupID(context.Context, int64) (int64, error) {
	panic("unexpected DeleteAccountGroupsByGroupID")
}

func (s *groupBalanceGroupRepoStub) GetAccountIDsByGroupIDs(context.Context, []int64) ([]int64, error) {
	panic("unexpected GetAccountIDsByGroupIDs")
}

func (s *groupBalanceGroupRepoStub) BindAccountsToGroup(context.Context, int64, []int64) error {
	panic("unexpected BindAccountsToGroup")
}

func (s *groupBalanceGroupRepoStub) UpdateSortOrders(context.Context, []GroupSortOrderUpdate) error {
	panic("unexpected UpdateSortOrders")
}

func newGroupBalanceAdminService(t *testing.T, runMode string) *adminServiceImpl {
	t.Helper()
	groupID := int64(42)
	_ = groupID
	return &adminServiceImpl{
		cfg: &config.Config{RunMode: runMode},
		groupRepo: &groupBalanceGroupRepoStub{groups: map[int64]*Group{
			42: {ID: 42, Status: StatusActive, SubscriptionType: SubscriptionTypeStandard},
			43: {ID: 43, Status: StatusDisabled, SubscriptionType: SubscriptionTypeStandard},
			44: {ID: 44, Status: StatusActive, SubscriptionType: SubscriptionTypeSubscription},
		}},
	}
}

func gbIntPtr(v int) *int     { return &v }
func gbI64Ptr(v int64) *int64 { return &v }

// 需求：指定分组时生成接口接受 group_balance 类型、目标分组、正金额和可选余额期限。
// 期限可省略或为 null（永久），有效天数范围为 1 至 36500。
func TestValidateGroupBalanceCodeInputAcceptsValidRequests(t *testing.T) {
	svc := newGroupBalanceAdminService(t, config.RunModeStandard)

	cases := []struct {
		name     string
		validity *int
		wantDays int
	}{
		{name: "permanent when validity omitted", validity: nil, wantDays: 0},
		{name: "one day", validity: gbIntPtr(1), wantDays: 1},
		{name: "maximum 36500 days", validity: gbIntPtr(36500), wantDays: 36500},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			input := &GenerateRedeemCodesInput{
				Type:         RedeemTypeGroupBalance,
				GroupID:      gbI64Ptr(42),
				Value:        10,
				ValidityDays: 0,
			}
			if tc.validity != nil {
				input.ValidityDays = *tc.validity
				input.ValidityDaysSet = true
			}
			days, err := svc.validateGroupBalanceCodeInput(context.Background(), input)
			require.NoError(t, err)
			require.Equal(t, tc.wantDays, days)
		})
	}
}

// 需求：分组缺失、不存在、已停用或采用订阅计费，或金额为零、负数、超范围、
// 超过八位小数，或期限为 0、负数、小数或超过 36500 时必须整批拒绝。
func TestValidateGroupBalanceCodeInputRejectsInvalidRequests(t *testing.T) {
	svc := newGroupBalanceAdminService(t, config.RunModeStandard)

	cases := []struct {
		name  string
		input *GenerateRedeemCodesInput
		want  error
	}{
		{
			name:  "missing group",
			input: &GenerateRedeemCodesInput{Type: RedeemTypeGroupBalance, Value: 10},
			want:  ErrGroupBalanceGroupRequired,
		},
		{
			name:  "unknown group",
			input: &GenerateRedeemCodesInput{Type: RedeemTypeGroupBalance, GroupID: gbI64Ptr(999), Value: 10},
			want:  ErrGroupBalanceGroupUnavailable,
		},
		{
			name:  "disabled group",
			input: &GenerateRedeemCodesInput{Type: RedeemTypeGroupBalance, GroupID: gbI64Ptr(43), Value: 10},
			want:  ErrGroupBalanceGroupUnavailable,
		},
		{
			name:  "subscription group",
			input: &GenerateRedeemCodesInput{Type: RedeemTypeGroupBalance, GroupID: gbI64Ptr(44), Value: 10},
			want:  ErrGroupBalanceGroupUnavailable,
		},
		{
			name:  "zero value",
			input: &GenerateRedeemCodesInput{Type: RedeemTypeGroupBalance, GroupID: gbI64Ptr(42), Value: 0},
			want:  ErrGroupBalanceValueInvalid,
		},
		{
			name:  "negative value",
			input: &GenerateRedeemCodesInput{Type: RedeemTypeGroupBalance, GroupID: gbI64Ptr(42), Value: -1},
			want:  ErrGroupBalanceValueInvalid,
		},
		{
			name:  "value beyond storage range",
			input: &GenerateRedeemCodesInput{Type: RedeemTypeGroupBalance, GroupID: gbI64Ptr(42), Value: 1e12},
			want:  ErrGroupBalanceValueInvalid,
		},
		{
			name:  "value with nine decimal places",
			input: &GenerateRedeemCodesInput{Type: RedeemTypeGroupBalance, GroupID: gbI64Ptr(42), Value: 0.000000001},
			want:  ErrGroupBalanceValueInvalid,
		},
		{
			name: "explicit zero validity",
			input: &GenerateRedeemCodesInput{
				Type: RedeemTypeGroupBalance, GroupID: gbI64Ptr(42), Value: 10,
				ValidityDays: 0, ValidityDaysSet: true,
			},
			want: ErrGroupBalanceValidityInvalid,
		},
		{
			name: "negative validity",
			input: &GenerateRedeemCodesInput{
				Type: RedeemTypeGroupBalance, GroupID: gbI64Ptr(42), Value: 10,
				ValidityDays: -3, ValidityDaysSet: true,
			},
			want: ErrGroupBalanceValidityInvalid,
		},
		{
			name: "validity above maximum",
			input: &GenerateRedeemCodesInput{
				Type: RedeemTypeGroupBalance, GroupID: gbI64Ptr(42), Value: 10,
				ValidityDays: 36501, ValidityDaysSet: true,
			},
			want: ErrGroupBalanceValidityInvalid,
		},
		{
			name: "order generation forbidden",
			input: &GenerateRedeemCodesInput{
				Type: RedeemTypeGroupBalance, GroupID: gbI64Ptr(42), Value: 10, GenerateOrder: true,
			},
			want: ErrGroupBalanceOrderForbidden,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := svc.validateGroupBalanceCodeInput(context.Background(), tc.input)
			require.ErrorIs(t, err, tc.want)
		})
	}
}

// 需求：简易模式下分组码的生成不可用。
func TestValidateGroupBalanceCodeInputRejectsSimpleMode(t *testing.T) {
	svc := newGroupBalanceAdminService(t, config.RunModeSimple)
	_, err := svc.validateGroupBalanceCodeInput(context.Background(), &GenerateRedeemCodesInput{
		Type: RedeemTypeGroupBalance, GroupID: gbI64Ptr(42), Value: 10,
	})
	require.ErrorIs(t, err, ErrGroupBalanceSimpleMode)
}

// 需求：限期余额从实际核销时刻起算，每一天为 24 小时；永久余额无到期时刻。
func TestGroupBalanceExpiresAt(t *testing.T) {
	redeemedAt := time.Date(2026, 6, 1, 10, 0, 0, 0, time.UTC)

	require.Nil(t, groupBalanceExpiresAt(0, redeemedAt), "permanent balance must have no expiry")

	sevenDays := groupBalanceExpiresAt(7, redeemedAt)
	require.NotNil(t, sevenDays)
	require.True(t, time.Date(2026, 6, 8, 10, 0, 0, 0, time.UTC).Equal(*sevenDays))
	require.Equal(t, time.UTC, sevenDays.Location())
}

// 需求：金额精度内的最小正值有效。
func TestValidateGroupBalanceValueAcceptsMinimumPositive(t *testing.T) {
	require.NoError(t, validateGroupBalanceValue(0.00000001))
	require.NoError(t, validateGroupBalanceValue(10.12345678))
}
