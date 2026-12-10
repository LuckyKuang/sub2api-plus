package service

import (
	"crypto/rand"
	"encoding/hex"
	"time"
)

type RedeemCode struct {
	ID        int64
	Code      string
	Type      string
	Value     float64
	Status    string
	UsedBy    *int64
	UsedAt    *time.Time
	Notes     string
	CreatedAt time.Time
	ExpiresAt *time.Time

	GenerateOrder        bool
	OrderCurrency        string
	OrderPlanID          *int64
	OrderAmount          float64
	OrderPlanName        string
	AffiliatePrincipal   *float64
	AffiliateCurrency    string
	AffiliateConfirmedBy *int64

	GroupID      *int64
	ValidityDays int

	// BalanceExpiresAt 是 group_balance 发放批次的余额到期时间；永久批次为 nil。
	// 与码自身的 ExpiresAt（码截止时间）语义独立。
	BalanceExpiresAt *time.Time

	User  *User
	Group *Group
}

func (r *RedeemCode) IsUsed() bool {
	return r.Status == StatusUsed
}

func (r *RedeemCode) IsExpired() bool {
	return r.IsExpiredAt(time.Now())
}

func (r *RedeemCode) IsExpiredAt(now time.Time) bool {
	if r == nil {
		return false
	}
	if r.Status == StatusExpired {
		return true
	}
	return r.Status == StatusUnused && r.ExpiresAt != nil && !r.ExpiresAt.After(now)
}

func (r *RedeemCode) CanUse() bool {
	return r.Status == StatusUnused && !r.IsExpired()
}

func GenerateRedeemCode() (string, error) {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}
