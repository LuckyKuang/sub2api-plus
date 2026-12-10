package service

import (
	"context"
	"math"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
	"github.com/shopspring/decimal"
)

// maxGroupBalanceValue 是单枚分组余额码的金额上限，对应 group_balance_grants.amount
// 的 NUMERIC(20,8) 整数部分容量。
const maxGroupBalanceValue = 1e12

// optionalPositiveInt64 把 0 或负数视为未提供。
func optionalPositiveInt64(value int64) *int64 {
	if value <= 0 {
		return nil
	}
	return &value
}

// ensureGroupBalanceGroupEligible 判定分组当前是否可作为分组余额的消费目标。
// 软删除的分组不会被仓储返回，因此这里只校验状态与计费模式。
func ensureGroupBalanceGroupEligible(group *Group) error {
	if group == nil || group.ID <= 0 {
		return ErrGroupBalanceGroupUnavailable
	}
	if group.Status != StatusActive || group.IsSubscriptionType() {
		return ErrGroupBalanceGroupUnavailable
	}
	return nil
}

// validateGroupBalanceValue 校验金额为正数、在存储范围内且最多八位小数。
func validateGroupBalanceValue(value float64) error {
	if math.IsNaN(value) || math.IsInf(value, 0) || value <= 0 || value >= maxGroupBalanceValue {
		return ErrGroupBalanceValueInvalid
	}
	if decimal.NewFromFloat(value).Exponent() < -8 {
		return ErrGroupBalanceValueInvalid
	}
	return nil
}

// resolveGroupBalanceValidityDays 把请求中的 validity_days 解析为余额有效天数。
// 省略或 null 表示永久（0）；显式值必须是 1..36500 的整数天。
func resolveGroupBalanceValidityDays(input *GenerateRedeemCodesInput) (int, error) {
	if input == nil || !input.ValidityDaysSet {
		return 0, nil
	}
	days := input.ValidityDays
	if days < 1 || days > GroupBalanceMaxValidityDays {
		return 0, ErrGroupBalanceValidityInvalid
	}
	return days, nil
}

// validateGroupBalanceCodeInput 校验整批分组余额码的生成条件并返回余额有效天数。
func (s *adminServiceImpl) validateGroupBalanceCodeInput(ctx context.Context, input *GenerateRedeemCodesInput) (int, error) {
	if input == nil {
		return 0, ErrGroupBalanceValueInvalid
	}
	if s.cfg != nil && s.cfg.RunMode == config.RunModeSimple {
		return 0, ErrGroupBalanceSimpleMode
	}
	if input.GenerateOrder {
		return 0, ErrGroupBalanceOrderForbidden
	}
	if input.GroupID == nil || *input.GroupID <= 0 {
		return 0, ErrGroupBalanceGroupRequired
	}
	if err := validateGroupBalanceValue(input.Value); err != nil {
		return 0, err
	}
	days, err := resolveGroupBalanceValidityDays(input)
	if err != nil {
		return 0, err
	}
	group, err := s.groupRepo.GetByID(ctx, *input.GroupID)
	if err != nil {
		return 0, ErrGroupBalanceGroupUnavailable
	}
	if err := ensureGroupBalanceGroupEligible(group); err != nil {
		return 0, err
	}
	return days, nil
}
