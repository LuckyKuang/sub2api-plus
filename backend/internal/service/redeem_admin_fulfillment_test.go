//go:build unit

package service

import (
	"context"
	"testing"
	"time"

	"github.com/LuckyKuang/sub2api-plus/ent/paymentorder"
	"github.com/stretchr/testify/require"
)

func TestAdminFulfillmentBypassesLimitAndKeepsRedeemAffiliate(t *testing.T) {
	ctx := context.Background()
	client := newPaymentConfigServiceTestClient(t)
	userID := int64(42)
	inviterID := int64(9001)
	code := &RedeemCode{
		ID: 102, Code: "ADMIN-SUCCESS", Type: RedeemTypeBalance, Value: 20, Status: StatusUnused,
	}
	redeemRepo := &paymentFulfillmentRedeemRepo{
		paymentOrderLifecycleRedeemRepo: paymentOrderLifecycleRedeemRepo{
			codesByCode: map[string]*RedeemCode{code.Code: code},
		},
	}
	userRepo := &mockUserRepo{getByIDUser: &User{ID: userID}}
	userRepo.updateBalanceFn = func(context.Context, int64, float64) error { return nil }
	cache := &paymentFulfillmentRedeemCacheStub{count: redeemMaxFailedAttempts}
	affiliateRepo := &paymentFulfillmentAffiliateRepoStub{
		inviteeSummary: &AffiliateSummary{
			UserID: userID, AffCode: "INVITEE", InviterID: &inviterID, CreatedAt: time.Now().Add(-time.Hour),
		},
		inviterSummary: &AffiliateSummary{
			UserID: inviterID, AffCode: "INVITER", CreatedAt: time.Now().Add(-2 * time.Hour),
		},
	}
	settingSvc := NewSettingService(&paymentFulfillmentSettingRepoStub{values: map[string]string{
		SettingKeyAffiliateEnabled:           "true",
		SettingKeyAffiliateRebateRate:        "10",
		SettingKeyAffiliateRebateFreezeHours: "0",
	}}, nil)
	affiliateSvc := NewAffiliateService(affiliateRepo, settingSvc, nil, nil)
	svc := NewRedeemService(redeemRepo, userRepo, nil, cache, nil, client, nil, affiliateSvc, nil)

	result, err := svc.RedeemForAdminFulfillment(ctx, userID, code.Code)

	require.NoError(t, err)
	require.NotNil(t, result)
	require.Zero(t, cache.getCalls)
	require.Zero(t, cache.incrementCalls)
	require.Equal(t, 1, cache.acquireCalls)
	require.Equal(t, 1, cache.releaseCalls)
	require.Len(t, redeemRepo.useCalls, 1)
	require.Len(t, affiliateRepo.accrueCalls, 1)
	require.Equal(t, inviterID, affiliateRepo.accrueCalls[0].inviterID)
	require.Equal(t, userID, affiliateRepo.accrueCalls[0].inviteeUserID)
	require.InDelta(t, 2, affiliateRepo.accrueCalls[0].amount, 1e-8)
	require.Nil(t, affiliateRepo.accrueCalls[0].sourceOrderID)
}

// The same redemption entry point must link a rebate to its committed order.
// A gift code leaves no order or rebate, and a repeated redemption pays once.
func TestAffiliateRedeemSettlesOnlyAnOrderWithConfirmedPrincipal(t *testing.T) {
	ctx := context.Background()
	client := newPaymentConfigServiceTestClient(t)
	ensurePaymentAuditOrderActionUniqueIndex(t, ctx, client)
	user, err := client.User.Create().SetUsername("redeemer").SetEmail("order-redeemer@example.com").SetPasswordHash("hash").Save(ctx)
	require.NoError(t, err)
	inviterID := int64(9001)
	paid := &RedeemCode{
		ID: 1, Code: "PAID", Type: RedeemTypeBalance, Value: 100, Status: StatusUnused, GenerateOrder: true,
		OrderAmount: 100, OrderCurrency: "CNY", AffiliatePrincipal: ptr(84.0), AffiliateCurrency: "CNY", AffiliateConfirmedBy: &inviterID,
	}
	gift := &RedeemCode{ID: 2, Code: "GIFT", Type: RedeemTypeBalance, Value: 100, Status: StatusUnused}
	codeRepo := &paymentFulfillmentRedeemRepo{paymentOrderLifecycleRedeemRepo: paymentOrderLifecycleRedeemRepo{
		codesByCode: map[string]*RedeemCode{paid.Code: paid, gift.Code: gift},
	}}
	userRepo := &mockUserRepo{getByIDUser: &User{ID: user.ID}}
	userRepo.updateBalanceFn = func(context.Context, int64, float64) error { return nil }
	settings := NewSettingService(&paymentFulfillmentSettingRepoStub{values: map[string]string{
		SettingKeyAffiliateEnabled: "true", SettingKeyAffiliateOrderRequired: "true",
		SettingKeyAffiliateCNYPerUSD: "7", SettingKeyAffiliateRebateRate: "10",
	}}, nil)
	repo := &paymentFulfillmentAffiliateRepoStub{inviteeSummary: &AffiliateSummary{UserID: user.ID, InviterID: &inviterID}}
	svc := NewRedeemService(codeRepo, userRepo, nil, nil, nil, client, nil, NewAffiliateService(repo, settings, nil, nil), nil)
	_, err = svc.Redeem(ctx, user.ID, gift.Code)
	require.NoError(t, err)
	require.Empty(t, repo.accrueCalls)
	_, err = svc.Redeem(ctx, user.ID, paid.Code)
	require.NoError(t, err)
	_, err = svc.Redeem(ctx, user.ID, paid.Code)
	require.ErrorIs(t, err, ErrRedeemCodeUsed)
	order, err := client.PaymentOrder.Query().Where(paymentorder.UserIDEQ(user.ID)).Only(ctx)
	require.NoError(t, err)
	require.Equal(t, OrderStatusCompleted, order.Status)
	require.Len(t, repo.accrueCalls, 1)
	require.Equal(t, 1.2, repo.accrueCalls[0].amount)
	require.Equal(t, order.ID, *repo.accrueCalls[0].sourceOrderID)
}
