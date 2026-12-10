//go:build unit

package service

import (
	"context"
	"errors"
	"strconv"
	"testing"
	"time"

	dbent "github.com/LuckyKuang/sub2api-plus/ent"
	"github.com/LuckyKuang/sub2api-plus/ent/paymentauditlog"
	"github.com/LuckyKuang/sub2api-plus/internal/payment"
	"github.com/shopspring/decimal"
	"github.com/stretchr/testify/require"
)

// Cover enablement and invalid rates without persisting an invalid pair. A failed
// save must also preserve the prior settings when the switch is already enabled.
func TestAffiliateOrderRateSettings(t *testing.T) {
	ctx := context.Background()
	for _, tc := range []struct {
		name    string
		enabled bool
		rate    string
		valid   bool
	}{
		{"off and blank", false, "", true},
		{"on and blank", true, "", false},
		{"zero", true, "0", false},
		{"negative", true, "-7", false},
		{"malformed", true, "NaN", false},
		{"exponent", true, "1e-8", false},
		{"excess precision", true, "7.0000000000001", false},
		{"positive", true, "7.12", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			repo := &paymentFulfillmentSettingRepoStub{values: map[string]string{}}
			svc := NewSettingService(repo, nil)
			err := svc.UpdateSettings(ctx, &SystemSettings{AffiliateOrderRequired: tc.enabled, AffiliateCNYPerUSD: tc.rate})
			if tc.valid {
				require.NoError(t, err)
				require.Equal(t, strconv.FormatBool(tc.enabled), repo.values[SettingKeyAffiliateOrderRequired])
				require.Equal(t, tc.rate, repo.values[SettingKeyAffiliateCNYPerUSD])
				return
			}
			require.ErrorContains(t, err, "AFFILIATE_CNY_PER_USD_INVALID")
			require.Empty(t, repo.values)
		})
	}
}

// After a confirmed gateway refund, local settlement may fail once. A later
// confirmation must finish the refund using the recorded gateway outcome.
func TestAffiliateRefundResumesLocalSettlement(t *testing.T) {
	ctx := context.Background()
	client := newPaymentConfigServiceTestClient(t)
	order := createRefundableOrder(t, ctx, client, "affiliate-rebate-retry", 100, 100, 0, "CNY")
	_, err := client.PaymentOrder.UpdateOneID(order.ID).SetStatus(OrderStatusRefunding).Save(ctx)
	require.NoError(t, err)
	var attempts int
	svc := refundServiceForIncentive(client)
	svc.affiliateService = NewAffiliateService(&paymentFulfillmentAffiliateRepoStub{
		reverseOrder: func(orderID int64, fraction decimal.Decimal) error {
			require.Equal(t, order.ID, orderID)
			require.Equal(t, "0.3", fraction.String())
			attempts++
			if attempts == 1 {
				return errors.New("temporary ledger write failure")
			}
			return nil
		},
	}, nil, nil, nil)
	plan := &RefundPlan{OrderID: order.ID, Order: order, RefundAmount: 30, GatewayAmount: 30}
	pending, err := svc.finishRefund(ctx, plan, &payment.RefundResponse{Status: payment.ProviderStatusSuccess, RefundID: "rf1"})
	require.NoError(t, err)
	require.False(t, pending.Success)
	got, err := client.PaymentOrder.Get(ctx, order.ID)
	require.NoError(t, err)
	require.Equal(t, OrderStatusRefundPending, got.Status)
	result, err := svc.QueryAndFinalizeRefund(ctx, order.ID)
	require.NoError(t, err)
	require.True(t, result.Success)
	got, err = client.PaymentOrder.Get(ctx, order.ID)
	require.NoError(t, err)
	require.Equal(t, OrderStatusPartiallyRefunded, got.Status)
	_, err = svc.QueryAndFinalizeRefund(ctx, order.ID)
	require.Error(t, err)
	require.Equal(t, 2, attempts)
}

// Check each order source, fee and currency boundaries, disabled non-order
// accrual, and retry after a rate change. The rebate and audit are committed once.
func TestAffiliateOrderSettlement(t *testing.T) {
	ctx := context.Background()
	for _, tc := range []struct {
		name, source, orderType, currency, rate, skip string
		principal                                     *float64
		fee, paid, expected                           float64
	}{
		{"CNY balance", OrderSourcePayment, "balance", "CNY", "7", "", ptr(700.0), 14, 714, 10},
		{"CNY subscription", OrderSourcePayment, "subscription", "CNY", "7", "", ptr(350.0), 7, 357, 5},
		{"CNY balance redeem", OrderSourceRedeem, "balance", "CNY", "7", "", ptr(84.0), 0, 100, 1.2},
		{"USD subscription redeem", OrderSourceRedeem, "subscription", "USD", "7", "", ptr(20.0), 0, 99, 2},
		{"rounded paid below quote", OrderSourcePayment, "balance", "USD", "7", "", ptr(100.0), 2, 101.99, 9.999},
		{"unknown currency", OrderSourcePayment, "balance", "HKD", "7", "unsupported_rebate_currency", ptr(100.0), 0, 100, 0},
		{"unconfirmed redeem", OrderSourceRedeem, "balance", "CNY", "7", "missing_paid_principal", nil, 0, 100, 0},
		{"invalid configuration", OrderSourcePayment, "balance", "CNY", "", "invalid_cny_per_usd", ptr(700.0), 0, 700, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			client := newPaymentConfigServiceTestClient(t)
			ensurePaymentAuditOrderActionUniqueIndex(t, ctx, client)
			inviter := int64(11)
			repo := &paymentFulfillmentAffiliateRepoStub{
				inviterSummary: &AffiliateSummary{UserID: inviter},
				inviteeSummary: &AffiliateSummary{UserID: 22, InviterID: &inviter},
			}
			settings := &paymentFulfillmentSettingRepoStub{values: map[string]string{
				SettingKeyAffiliateOrderRequired: "true", SettingKeyAffiliateCNYPerUSD: tc.rate,
				SettingKeyAffiliateEnabled: "true", SettingKeyAffiliateRebateRate: "10",
			}}
			svc := NewAffiliateService(repo, NewSettingService(settings, nil), nil, nil)
			amount, err := svc.AccrueInviteRebate(ctx, 22, 100)
			require.NoError(t, err)
			require.Zero(t, amount)
			order := &dbent.PaymentOrder{
				ID: 1, UserID: 22, OrderSource: tc.source, OrderType: tc.orderType,
				AffiliateCurrency: tc.currency, AffiliatePrincipal: tc.principal, AffiliateFee: &tc.fee,
				PayAmount: tc.paid, Amount: 2000, BonusAmount: 100, CompletedAt: ptr(time.Now()),
			}
			for _, rate := range []string{tc.rate, "99"} {
				settings.values[SettingKeyAffiliateCNYPerUSD] = rate
				policy, err := svc.orderPolicy(ctx)
				require.NoError(t, err)
				tx, err := client.Tx(ctx)
				require.NoError(t, err)
				require.NoError(t, svc.settleOrderRebate(dbent.NewTxContext(ctx, tx), tx.Client(), order, policy))
				require.NoError(t, tx.Commit())
			}
			log, err := client.PaymentAuditLog.Query().Where(paymentauditlog.OrderIDEQ("1")).Only(ctx)
			require.NoError(t, err)
			if tc.skip != "" {
				require.Empty(t, repo.accrueCalls)
				require.Equal(t, "AFFILIATE_REBATE_SKIPPED", log.Action)
				require.Contains(t, log.Detail, tc.skip)
				return
			}
			require.Equal(t, "AFFILIATE_REBATE_APPLIED", log.Action)
			require.Len(t, repo.accrueCalls, 1)
			require.Equal(t, tc.expected, repo.accrueCalls[0].amount)
			require.Equal(t, order.ID, *repo.accrueCalls[0].sourceOrderID)
		})
	}
}
