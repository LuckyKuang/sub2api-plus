package service

import (
	"context"
	"sync"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/domain"
	infraerrors "github.com/LuckyKuang/sub2api-plus/internal/pkg/errors"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/logger"
)

// 分组余额记录状态。预留行在结算或释放后保留，使重放解析到同一结果而不是二次分配。
const (
	GroupBalanceStatusReserved = "reserved"
	GroupBalanceStatusSettled  = "settled"
	GroupBalanceStatusReleased = "released"
)

// GroupBalanceMaxValidityDays 是分组余额期限的上限（天）。每一天为 24 小时。
const GroupBalanceMaxValidityDays = 36500

const (
	groupBalanceLeaseDuration = 15 * time.Minute
	groupBalanceLeaseInterval = time.Minute
)

var (
	ErrGroupBalanceGroupUnavailable   = infraerrors.BadRequest("GROUP_BALANCE_GROUP_UNAVAILABLE", "group is unavailable for group balance")
	ErrGroupBalanceGroupRequired      = infraerrors.BadRequest("GROUP_BALANCE_GROUP_REQUIRED", "group_id is required for group_balance type")
	ErrGroupBalanceGroupForbidden     = infraerrors.Forbidden("GROUP_BALANCE_GROUP_FORBIDDEN", "you do not have access to this group")
	ErrGroupBalanceValueInvalid       = infraerrors.BadRequest("GROUP_BALANCE_VALUE_INVALID", "group_balance value must be a positive amount with at most 8 decimal places")
	ErrGroupBalanceValidityInvalid    = infraerrors.BadRequest("GROUP_BALANCE_VALIDITY_INVALID", "validity_days must be an integer between 1 and 36500, or 0 for a permanent balance")
	ErrGroupBalanceOrderForbidden     = infraerrors.BadRequest("GROUP_BALANCE_ORDER_FORBIDDEN", "group_balance codes cannot generate orders")
	ErrGroupBalanceSimpleMode         = infraerrors.BadRequest("GROUP_BALANCE_SIMPLE_MODE", "group_balance codes are unavailable in simple mode")
	ErrGroupBalanceImmutable          = infraerrors.BadRequest("GROUP_BALANCE_IMMUTABLE", "group and balance validity of a group_balance code cannot be changed after issuance")
	ErrGroupBalanceServiceUnavailable = infraerrors.ServiceUnavailable("GROUP_BALANCE_SERVICE_UNAVAILABLE", "group balance service is unavailable")
)

// GroupBalanceBatch 是一笔发放批次在某分组下的可用金额与到期时间。
// 永久批次的 ExpiresAt 为 nil。
type GroupBalanceBatch struct {
	GrantID          int64      `json:"-"`
	AvailableBalance float64    `json:"available_balance"`
	ExpiresAt        *time.Time `json:"expires_at"`
}

// GroupBalanceSummary 是用户在某分组的可用分组余额汇总。
type GroupBalanceSummary struct {
	GroupID          int64
	GroupName        string
	GroupI18n        domain.GroupI18n
	AvailableBalance float64
	Batches          []GroupBalanceBatch
}

// GroupBalanceGrant 是一笔已发放的分组余额记录。
type GroupBalanceGrant struct {
	ID                 int64
	UserID             int64
	GroupID            int64
	SourceRedeemCodeID *int64
	SourceCode         string
	Amount             float64
	Remaining          float64
	Reserved           float64
	ExpiresAt          *time.Time
	CreatedAt          time.Time
}

// GroupBalanceAdminBatch 是管理端查看的一笔分组余额批次完整台账记录（含已用完、已过期与分组不可用批次）。
type GroupBalanceAdminBatch struct {
	ID                 int64
	GroupID            int64
	GroupName          string
	GroupI18n          domain.GroupI18n
	Platform           string
	GroupAvailable     bool
	GroupBillingType   string // balance 或 subscription
	SourceRedeemCodeID *int64
	SourceCode         string
	Amount             float64
	Remaining          float64
	Reserved           float64
	Available          float64
	ExpiresAt          *time.Time
	CreatedAt          time.Time
}

// GroupBalanceAdminGroupItem 是管理端台账涉及的分组概要，供筛选下拉使用。
type GroupBalanceAdminGroupItem struct {
	GroupID          int64
	GroupName        string
	GroupI18n        domain.GroupI18n
	Platform         string
	GroupAvailable   bool
	GroupBillingType string
}

// GroupBalanceAdminLedger 是某用户的分组余额完整台账及涉及分组。
type GroupBalanceAdminLedger struct {
	UserID  int64
	Groups  []GroupBalanceAdminGroupItem
	Batches []GroupBalanceAdminBatch
}

// GroupBalanceReserveParams 描述一次上游副作用前的分组资金预留。
type GroupBalanceReserveParams struct {
	UserID    int64
	GroupID   int64
	RequestID string
	APIKeyID  int64
	// Amount 是本次请求的估价上限；实际预留可能更少（受可用余额约束）。
	Amount float64
}

// GroupBalanceSettlement 是一次结算对分组资金的占用结果。
type GroupBalanceSettlement struct {
	// GroupAmount 由分组余额承担的部分。
	GroupAmount float64
	// ReleasedAmount 预留中未使用、已回到原批次的部分。
	ReleasedAmount float64
	// ReservedAmount 本次结算前该请求已确认的预留总额（分组部分）。
	ReservedAmount float64
}

// GroupBalanceRepository 是分组余额的持久化能力。
//
// 发放、预留、增额与结算都必须在调用方的事务内执行；实现依赖 context 中的
// Ent 事务或显式传入的 SQL 事务，以保证与兑换码核销、扣费去重和用量落库原子提交。
type GroupBalanceRepository interface {
	// IssueGrant 发放一笔分组余额。同一来源兑换码最多成功一次。
	IssueGrant(ctx context.Context, grant *GroupBalanceGrant) (*GroupBalanceGrant, error)
	// Available 返回用户在某分组当前可用（未过期、未占用）的分组余额。
	Available(ctx context.Context, userID, groupID int64) (float64, error)
	// Summaries 返回用户仍有可用金额的分组余额汇总。
	Summaries(ctx context.Context, userID int64) ([]GroupBalanceSummary, error)
	// Reserve 在上游副作用前预留分组资金，返回实际预留金额。
	Reserve(ctx context.Context, params GroupBalanceReserveParams) (float64, error)
	// Release 释放一次预留（幂等）；已结算或已释放的批次不受影响。
	Release(ctx context.Context, requestID string, apiKeyID int64) error
	Renew(ctx context.Context, requestID string, apiKeyID int64, maxIdle time.Duration) error
	ReleaseExpired(ctx context.Context, maxIdle time.Duration) error
	// ExpiriesByRedeemCodeIDs 返回已核销分组码发放批次的到期时间（永久批次为 nil）。
	ExpiriesByRedeemCodeIDs(ctx context.Context, codeIDs []int64) (map[int64]*time.Time, error)
	// AdminLedger 返回指定用户的全部发放批次台账（不按用户端可用口径过滤），供管理端对账。
	AdminLedger(ctx context.Context, userID int64) ([]GroupBalanceAdminBatch, error)
	// AvailableTotalsByUserIDs 按用户汇总当前可消费的分组余额，仅统计未过期且处于启用余额计费分组的批次。
	AvailableTotalsByUserIDs(ctx context.Context, userIDs []int64) (map[int64]float64, error)
}

// GroupBalanceReservation 是一次在线请求的分组资金预留句柄。
//
// 生命周期与 InflightReservation 一致：handler 持有一个引用，计费任务通过
// Acquire 再取一个引用，最后一个引用归零时释放仍未结算的预留。结算会先把预留
// 行置为终态，因此释放对已结算请求是幂等的空操作。
type GroupBalanceReservation struct {
	repo      GroupBalanceRepository
	requestID string
	apiKeyID  int64
	userID    int64
	groupID   int64
	amount    float64

	mu          sync.Mutex
	refs        int
	handlerOnce sync.Once
	stopRenewal chan struct{}
}

func newGroupBalanceReservation(repo GroupBalanceRepository, requestID string, apiKeyID, userID, groupID int64, amount float64) *GroupBalanceReservation {
	if repo == nil || requestID == "" || amount <= 0 {
		return nil
	}
	r := &GroupBalanceReservation{
		repo:        repo,
		requestID:   requestID,
		apiKeyID:    apiKeyID,
		userID:      userID,
		groupID:     groupID,
		amount:      amount,
		refs:        1,
		stopRenewal: make(chan struct{}),
	}
	go r.renew()
	return r
}

// UserID 返回预留所属用户。
func (r *GroupBalanceReservation) UserID() int64 {
	if r == nil {
		return 0
	}
	return r.userID
}

// GroupID 返回预留所属分组。
func (r *GroupBalanceReservation) GroupID() int64 {
	if r == nil {
		return 0
	}
	return r.groupID
}

// APIKeyID 返回预留所属 API Key。
func (r *GroupBalanceReservation) APIKeyID() int64 {
	if r == nil {
		return 0
	}
	return r.apiKeyID
}

// addAmount 记录一次成功的追加预留。
func (r *GroupBalanceReservation) addAmount(delta float64) {
	if r == nil || delta <= 0 {
		return
	}
	r.mu.Lock()
	r.amount += delta
	r.mu.Unlock()
}

// RequestID 返回预留的请求标识，结算时用于定位本次请求的分配。
func (r *GroupBalanceReservation) RequestID() string {
	if r == nil {
		return ""
	}
	return r.requestID
}

// Amount 返回预留金额。
func (r *GroupBalanceReservation) Amount() float64 {
	if r == nil {
		return 0
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.amount
}

// Acquire 为异步计费任务增加引用；返回的 done 幂等，必须在任务结束时调用。
func (r *GroupBalanceReservation) Acquire() func() {
	if r == nil {
		return func() {}
	}
	r.mu.Lock()
	if r.refs == 0 {
		r.mu.Unlock()
		return func() {}
	}
	r.refs++
	r.mu.Unlock()
	var once sync.Once
	return func() { once.Do(r.decRef) }
}

// HandlerDone handler 结束：归还 handler 引用（幂等）。
func (r *GroupBalanceReservation) HandlerDone() {
	if r == nil {
		return
	}
	r.handlerOnce.Do(r.decRef)
}

func (r *GroupBalanceReservation) decRef() {
	r.mu.Lock()
	r.refs--
	if r.refs > 0 {
		r.mu.Unlock()
		return
	}
	close(r.stopRenewal)
	r.mu.Unlock()
	r.releaseNow()
}

func (r *GroupBalanceReservation) renew() {
	ticker := time.NewTicker(groupBalanceLeaseInterval)
	defer ticker.Stop()
	for {
		select {
		case <-r.stopRenewal:
			return
		case <-ticker.C:
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			err := r.repo.Renew(ctx, r.requestID, r.apiKeyID, groupBalanceLeaseDuration)
			cancel()
			if err != nil {
				logger.LegacyPrintf("service.group_balance", "Warning: group balance reservation renewal failed for request %s (api_key_id=%d): %v", r.requestID, r.apiKeyID, err)
			}
		}
	}
}

func (r *GroupBalanceReservation) releaseNow() {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := r.repo.Release(ctx, r.requestID, r.apiKeyID); err != nil {
		logger.LegacyPrintf("service.group_balance", "Warning: group balance reservation release failed for request %s (api_key_id=%d): %v", r.requestID, r.apiKeyID, err)
	}
}

type ctxKeyGroupBalanceReservation struct{}

// WithGroupBalanceReservation 把预留句柄挂到 context 上，供计费任务交接。
func WithGroupBalanceReservation(ctx context.Context, r *GroupBalanceReservation) context.Context {
	return context.WithValue(ctx, ctxKeyGroupBalanceReservation{}, r)
}

// GroupBalanceReservationFromContext 读取 context 中的分组预留句柄（可能为 nil）。
func GroupBalanceReservationFromContext(ctx context.Context) *GroupBalanceReservation {
	if ctx == nil {
		return nil
	}
	r, _ := ctx.Value(ctxKeyGroupBalanceReservation{}).(*GroupBalanceReservation)
	return r
}
