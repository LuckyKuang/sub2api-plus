package service

import (
	"context"
	"fmt"
	"regexp"
	"strings"

	dbent "github.com/LuckyKuang/sub2api-plus/ent"
	"github.com/shopspring/decimal"
)

var affiliateFXPattern = regexp.MustCompile(`^[0-9]{1,12}(\.[0-9]{1,12})?$`)

func parseAffiliateCNYPerUSD(value string) decimal.Decimal {
	if !affiliateFXPattern.MatchString(value) {
		return decimal.Zero
	}
	rate, err := decimal.NewFromString(value)
	if err != nil || !rate.IsPositive() {
		return decimal.Zero
	}
	return rate
}

type affiliateOrderPolicy struct {
	orderRequired bool
	fx            decimal.Decimal
}

func (s *AffiliateService) orderPolicy(ctx context.Context) (affiliateOrderPolicy, error) {
	if s == nil || s.settingService == nil {
		return affiliateOrderPolicy{}, nil
	}
	values, err := s.settingService.settingRepo.GetMultiple(ctx, []string{SettingKeyAffiliateOrderRequired, SettingKeyAffiliateCNYPerUSD})
	if err != nil {
		return affiliateOrderPolicy{}, fmt.Errorf("load affiliate order rebate settings: %w", err)
	}
	return affiliateOrderPolicy{
		orderRequired: values[SettingKeyAffiliateOrderRequired] == "true",
		fx:            parseAffiliateCNYPerUSD(values[SettingKeyAffiliateCNYPerUSD]),
	}, nil
}

func orderRebatePrincipal(order *dbent.PaymentOrder) (decimal.Decimal, string) {
	currency := order.AffiliateCurrency
	if order.AffiliatePrincipal != nil {
		principal := decimal.NewFromFloat(*order.AffiliatePrincipal)
		if order.OrderSource != OrderSourceRedeem && order.AffiliateFee != nil {
			paidPrincipal := decimal.NewFromFloat(order.PayAmount).Sub(decimal.NewFromFloat(*order.AffiliateFee))
			principal = decimal.Min(principal, paidPrincipal)
		}
		return principal, currency
	}
	// Legacy online orders with no fee still carry an unambiguous paid principal.
	if order.OrderSource != OrderSourceRedeem && order.FeeRate == 0 {
		currency = strings.TrimSpace(order.Currency)
		if currency == "" {
			if snapshot := psOrderProviderSnapshot(order); snapshot != nil {
				currency = strings.TrimSpace(snapshot.Currency)
			}
		}
		return decimal.NewFromFloat(order.PayAmount), currency
	}
	return decimal.Zero, currency
}

func (s *AffiliateService) settleOrderRebate(ctx context.Context, client *dbent.Client, order *dbent.PaymentOrder, policy affiliateOrderPolicy) error {
	if s == nil || s.repo == nil || order == nil {
		return nil
	}
	base := decimal.Zero
	detail := map[string]any{}
	reason := "no inviter bound or rebate amount <= 0"
	if policy.orderRequired {
		principal, currency := orderRebatePrincipal(order)
		detail["mode"] = "effective_order"
		detail["currency"] = currency
		detail["principal"] = principal.String()
		switch {
		case !principal.IsPositive():
			reason = "missing_paid_principal"
		case currency == "USD":
			base = principal
		case currency == "CNY" && policy.fx.IsPositive():
			detail["cnyPerUSD"] = policy.fx.String()
			base = principal.DivRound(policy.fx, 20)
		case currency == "CNY":
			reason = "invalid_cny_per_usd"
		default:
			reason = "unsupported_rebate_currency"
		}
	} else {
		base = decimal.NewFromFloat(affiliateRebateBaseAmount(order))
		if !base.IsPositive() {
			return nil
		}
	}
	baseFloat := base.InexactFloat64()
	claimed, err := tryClaimAffiliateRebateAudit(ctx, client, order.ID, baseFloat)
	if err != nil || !claimed {
		return err
	}
	var rebate float64
	if base.IsPositive() {
		rebate, err = s.accrueInviteRebate(ctx, order.UserID, base, &order.ID, policy.orderRequired, detail)
		if err != nil {
			return err
		}
	}
	detail["baseAmount"] = baseFloat
	if policy.orderRequired {
		detail["usdBase"] = base.String()
	}
	if rebate <= 0 {
		if _, ok := detail["reason"]; !ok {
			detail["reason"] = reason
		}
		return updateClaimedAffiliateRebateAudit(ctx, client, order.ID, "AFFILIATE_REBATE_SKIPPED", detail)
	}
	detail["rebateAmount"] = rebate
	return updateClaimedAffiliateRebateAudit(ctx, client, order.ID, "AFFILIATE_REBATE_APPLIED", detail)
}
