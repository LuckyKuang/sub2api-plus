package service

import (
	"context"
	"fmt"
	"log"
	"math/rand/v2"
	"strconv"
	"strings"
	"time"

	dbent "github.com/LuckyKuang/sub2api-plus/ent"
	"github.com/LuckyKuang/sub2api-plus/internal/config"
	infraerrors "github.com/LuckyKuang/sub2api-plus/internal/pkg/errors"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/pagination"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/timezone"
	"github.com/dgraph-io/ristretto"
	"golang.org/x/sync/singleflight"
)

// MaxExpiresAt is the maximum allowed expiration date (year 2099)
// This prevents time.Time JSON serialization errors (RFC 3339 requires year <= 9999)
var MaxExpiresAt = time.Date(2099, 12, 31, 23, 59, 59, 0, time.UTC)

// MaxValidityDays is the maximum allowed validity days for subscriptions (100 years)
const MaxValidityDays = 36500

var (
	ErrSubscriptionNotFound           = infraerrors.NotFound("SUBSCRIPTION_NOT_FOUND", "subscription not found")
	ErrSubscriptionExpired            = infraerrors.Forbidden("SUBSCRIPTION_EXPIRED", "subscription has expired")
	ErrSubscriptionSuspended          = infraerrors.Forbidden("SUBSCRIPTION_SUSPENDED", "subscription is suspended")
	ErrSubscriptionAlreadyExists      = infraerrors.Conflict("SUBSCRIPTION_ALREADY_EXISTS", "subscription already exists for this user and group")
	ErrSubscriptionAssignConflict     = infraerrors.Conflict("SUBSCRIPTION_ASSIGN_CONFLICT", "subscription exists but request conflicts with existing assignment semantics")
	ErrSubscriptionNotRevoked         = infraerrors.Conflict("SUBSCRIPTION_NOT_REVOKED", "subscription is not revoked")
	ErrSubscriptionRestoreConflict    = infraerrors.Conflict("SUBSCRIPTION_RESTORE_CONFLICT", "subscription already exists for this user and group")
	ErrGroupNotSubscriptionType       = infraerrors.BadRequest("GROUP_NOT_SUBSCRIPTION_TYPE", "group is not a subscription type")
	ErrInvalidInput                   = infraerrors.BadRequest("INVALID_INPUT", "at least one subscription usage window must be selected")
	ErrDailyLimitExceeded             = infraerrors.TooManyRequests("DAILY_LIMIT_EXCEEDED", "daily usage limit exceeded")
	ErrWeeklyLimitExceeded            = infraerrors.TooManyRequests("WEEKLY_LIMIT_EXCEEDED", "weekly usage limit exceeded")
	ErrMonthlyLimitExceeded           = infraerrors.TooManyRequests("MONTHLY_LIMIT_EXCEEDED", "monthly usage limit exceeded")
	ErrFiveHourLimitExceeded          = infraerrors.TooManyRequests("GROUP_FIVE_HOUR_LIMIT_EXCEEDED", "five-hour group subscription usage limit exceeded")
	ErrGroupSubscriptionLimitExceeded = infraerrors.TooManyRequests("GROUP_SUBSCRIPTION_LIMIT_EXCEEDED", "one or more group subscription usage limits exceeded")
	ErrSubscriptionNilInput           = infraerrors.BadRequest("SUBSCRIPTION_NIL_INPUT", "subscription input cannot be nil")
	ErrAdjustWouldExpire              = infraerrors.BadRequest("ADJUST_WOULD_EXPIRE", "adjustment would result in expired subscription (remaining days must be > 0)")
	ErrInvalidAdjustment              = infraerrors.BadRequest("INVALID_ADJUSTMENT", "provide days or expires_at, and optional quota window reset times")
	ErrAdjustmentConflict             = infraerrors.BadRequest("ADJUSTMENT_CONFLICT", "days and expires_at cannot be set together")
	ErrWindowResetNotInFuture         = infraerrors.BadRequest("WINDOW_RESET_NOT_IN_FUTURE", "quota window reset time must be in the future")
	ErrWindowResetAfterExpiry         = infraerrors.BadRequest("WINDOW_RESET_AFTER_EXPIRY", "quota window reset time must be before subscription expiry")
	ErrCannotAdjustWindowsWhenExpired = infraerrors.BadRequest("CANNOT_ADJUST_WINDOWS_WHEN_EXPIRED", "cannot change quota window reset times on an expired subscription without also extending it")
	ErrDailyResetNotMidnight          = infraerrors.BadRequest("DAILY_RESET_NOT_MIDNIGHT", "daily quota reset time must be the configured timezone midnight")
	ErrExpiresAtTooFar                = infraerrors.BadRequest("EXPIRES_AT_TOO_FAR", "expiration cannot be after 2099-12-31")
)

// SubscriptionService 订阅服务
type SubscriptionService struct {
	groupRepo           GroupRepository
	userSubRepo         UserSubscriptionRepository
	billingCacheService *BillingCacheService
	entClient           *dbent.Client

	// L1 缓存：加速中间件热路径的订阅查询
	subCacheL1     *ristretto.Cache
	subCacheGroup  singleflight.Group
	subCacheTTL    time.Duration
	subCacheJitter int // 抖动百分比

	maintenanceQueue *SubscriptionMaintenanceQueue
	now              func() time.Time
}

// subscriptionUsageSnapshot is the minimum state needed to evaluate all
// subscription group quotas. It is shared by the L1 subscription path and the
// Redis-backed second eligibility check, so both enforce the same window rules.
type subscriptionUsageSnapshot struct {
	DailyUsage          float64
	WeeklyUsage         float64
	MonthlyUsage        float64
	FiveHourUsage       float64
	DailyWindowStart    *time.Time
	WeeklyWindowStart   *time.Time
	MonthlyWindowStart  *time.Time
	FiveHourWindowStart *time.Time
	StartsAt            time.Time
	ExpiresAt           time.Time
	OneTimeDailyQuota   bool
}

type subscriptionLimitViolation struct {
	err     error
	resetAt time.Time
}

func activeSubscriptionQuotaWindow(start *time.Time, duration time.Duration, now time.Time) (time.Time, bool) {
	if start == nil {
		return time.Time{}, false
	}
	resetAt := start.Add(duration)
	return resetAt, now.Before(resetAt)
}

// normalizedSubscriptionWindowStart translates the unambiguous first-window
// anchor written by older releases. Later midnight anchors can be explicit
// administrator resets and therefore remain unchanged.
func normalizedSubscriptionWindowStart(start *time.Time, startsAt time.Time) *time.Time {
	if start == nil || startsAt.IsZero() {
		return start
	}
	legacyAnchor := startOfDay(startsAt)
	if !legacyAnchor.Before(startsAt) || !start.Equal(legacyAnchor) {
		return start
	}
	normalized := startsAt
	return &normalized
}

// subscriptionUsageLimitError returns a 429-compatible domain error with the
// next reset time. An expired five-hour window is treated as unused before the
// request reaches upstream; the atomic billing statement starts the successor
// window only when a positive final cost is known.
func subscriptionUsageLimitError(group *Group, snapshot subscriptionUsageSnapshot, now time.Time) error {
	if group == nil {
		return nil
	}
	violations := make([]subscriptionLimitViolation, 0, 4)
	appendViolation := func(enabled bool, usage float64, limit *float64, start *time.Time, duration time.Duration, err error) {
		if !enabled || limit == nil || usage < *limit {
			return
		}
		resetAt, active := activeSubscriptionQuotaWindow(start, duration, now)
		if active {
			violations = append(violations, subscriptionLimitViolation{err: err, resetAt: resetAt})
		}
	}

	dailyDuration := subscriptionDayDuration
	var dailyResetAt time.Time
	var dailyActive bool
	if snapshot.OneTimeDailyQuota && snapshot.DailyWindowStart != nil {
		dailyResetAt = snapshot.ExpiresAt
		dailyActive = now.Before(dailyResetAt)
	} else {
		dailyResetAt, dailyActive = activeSubscriptionQuotaWindow(normalizedSubscriptionWindowStart(snapshot.DailyWindowStart, snapshot.StartsAt), dailyDuration, now)
	}
	if group.HasDailyLimit() && snapshot.DailyUsage >= *group.DailyLimitUSD && dailyActive {
		violations = append(violations, subscriptionLimitViolation{err: ErrDailyLimitExceeded, resetAt: dailyResetAt})
	}

	appendViolation(group.HasWeeklyLimit(), snapshot.WeeklyUsage, group.WeeklyLimitUSD, normalizedSubscriptionWindowStart(snapshot.WeeklyWindowStart, snapshot.StartsAt), 7*subscriptionDayDuration, ErrWeeklyLimitExceeded)
	appendViolation(group.HasMonthlyLimit(), snapshot.MonthlyUsage, group.MonthlyLimitUSD, normalizedSubscriptionWindowStart(snapshot.MonthlyWindowStart, snapshot.StartsAt), 30*subscriptionDayDuration, ErrMonthlyLimitExceeded)
	appendViolation(group.HasFiveHourLimit(), snapshot.FiveHourUsage, group.FiveHourLimitUSD, snapshot.FiveHourWindowStart, subscriptionFiveHourDuration, ErrFiveHourLimitExceeded)

	if len(violations) == 0 {
		return nil
	}
	selected := violations[0]
	for _, violation := range violations[1:] {
		// All exceeded windows must become available before the request can
		// succeed. Returning the earliest reset would make clients retry while a
		// different window is still exhausted.
		if violation.resetAt.After(selected.resetAt) {
			selected = violation
		}
	}
	if len(violations) > 1 {
		return withWindowResetsMetadata(ErrGroupSubscriptionLimitExceeded, selected.resetAt)
	}
	return withWindowResetsMetadata(selected.err, selected.resetAt)
}

func subscriptionUsageSnapshotFromSubscription(sub *UserSubscription) subscriptionUsageSnapshot {
	if sub == nil {
		return subscriptionUsageSnapshot{}
	}
	return subscriptionUsageSnapshot{
		DailyUsage:          sub.DailyUsageUSD,
		WeeklyUsage:         sub.WeeklyUsageUSD,
		MonthlyUsage:        sub.MonthlyUsageUSD,
		FiveHourUsage:       sub.FiveHourUsageUSD,
		DailyWindowStart:    sub.DailyWindowStart,
		WeeklyWindowStart:   sub.WeeklyWindowStart,
		MonthlyWindowStart:  sub.MonthlyWindowStart,
		FiveHourWindowStart: sub.FiveHourWindowStart,
		StartsAt:            sub.StartsAt,
		ExpiresAt:           sub.ExpiresAt,
		OneTimeDailyQuota:   sub.HasOneTimeDailyQuota(),
	}
}

// NewSubscriptionService 创建订阅服务
func NewSubscriptionService(groupRepo GroupRepository, userSubRepo UserSubscriptionRepository, billingCacheService *BillingCacheService, entClient *dbent.Client, cfg *config.Config) *SubscriptionService {
	svc := &SubscriptionService{
		groupRepo:           groupRepo,
		userSubRepo:         userSubRepo,
		billingCacheService: billingCacheService,
		entClient:           entClient,
		now:                 time.Now,
	}
	svc.initSubCache(cfg)
	svc.initMaintenanceQueue(cfg)
	if billingCacheService != nil {
		billingCacheService.RegisterSubscriptionInvalidationHandler(svc.InvalidateSubCacheSync)
	}
	svc.StartSubCacheInvalidationSubscriber(context.Background())
	return svc
}

func (s *SubscriptionService) initMaintenanceQueue(cfg *config.Config) {
	if cfg == nil {
		return
	}
	mc := cfg.SubscriptionMaintenance
	if mc.WorkerCount <= 0 || mc.QueueSize <= 0 {
		return
	}
	s.maintenanceQueue = NewSubscriptionMaintenanceQueue(mc.WorkerCount, mc.QueueSize)
}

// Stop stops the maintenance worker pool.
func (s *SubscriptionService) Stop() {
	if s == nil {
		return
	}
	if s.maintenanceQueue != nil {
		s.maintenanceQueue.Stop()
	}
}

// initSubCache 初始化订阅 L1 缓存
func (s *SubscriptionService) initSubCache(cfg *config.Config) {
	if cfg == nil {
		return
	}
	sc := cfg.SubscriptionCache
	if sc.L1Size <= 0 || sc.L1TTLSeconds <= 0 {
		return
	}
	cache, err := ristretto.NewCache(&ristretto.Config{
		NumCounters: int64(sc.L1Size) * 10,
		MaxCost:     int64(sc.L1Size),
		BufferItems: 64,
	})
	if err != nil {
		log.Printf("Warning: failed to init subscription L1 cache: %v", err)
		return
	}
	s.subCacheL1 = cache
	s.subCacheTTL = time.Duration(sc.L1TTLSeconds) * time.Second
	s.subCacheJitter = sc.JitterPercent
}

// subCacheKey 生成订阅缓存 key（热路径，避免 fmt.Sprintf 开销）
func subCacheKey(userID, groupID int64) string {
	return "sub:" + strconv.FormatInt(userID, 10) + ":" + strconv.FormatInt(groupID, 10)
}

// jitteredTTL 为 TTL 添加抖动，避免集中过期
func (s *SubscriptionService) jitteredTTL(ttl time.Duration) time.Duration {
	if ttl <= 0 || s.subCacheJitter <= 0 {
		return ttl
	}
	pct := s.subCacheJitter
	if pct > 100 {
		pct = 100
	}
	delta := float64(pct) / 100
	factor := 1 - delta + rand.Float64()*(2*delta)
	if factor <= 0 {
		return ttl
	}
	return time.Duration(float64(ttl) * factor)
}

// InvalidateSubCache 失效指定用户+分组的订阅 L1 缓存
func (s *SubscriptionService) InvalidateSubCache(userID, groupID int64) {
	if s.subCacheL1 == nil {
		return
	}
	s.subCacheL1.Del(subCacheKey(userID, groupID))
}

// InvalidateSubCacheSync 失效订阅 L1 缓存并等待 Ristretto 删除操作生效。
func (s *SubscriptionService) InvalidateSubCacheSync(userID, groupID int64) {
	s.invalidateSubCacheKeySync(subCacheKey(userID, groupID))
}

func (s *SubscriptionService) invalidateSubCacheKeySync(key string) {
	if s.subCacheL1 == nil {
		return
	}
	s.subCacheL1.Del(key)
	s.subCacheL1.Wait()
}

// StartSubCacheInvalidationSubscriber 启动跨实例订阅 L1 缓存失效订阅。
func (s *SubscriptionService) StartSubCacheInvalidationSubscriber(ctx context.Context) {
	if s.billingCacheService == nil || s.subCacheL1 == nil {
		return
	}
	if err := s.billingCacheService.SubscribeSubscriptionCacheInvalidation(ctx, func(cacheKey string) {
		s.invalidateSubCacheKeySync(cacheKey)
	}); err != nil {
		log.Printf("Warning: failed to start subscription cache invalidation subscriber: %v", err)
	}
}

func (s *SubscriptionService) invalidateSubscriptionCaches(userID, groupID int64) error {
	s.InvalidateSubCacheSync(userID, groupID)
	if s.billingCacheService == nil {
		return nil
	}

	cacheCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := s.billingCacheService.InvalidateSubscriptionAndNotify(cacheCtx, userID, groupID); err != nil {
		return fmt.Errorf("invalidate subscription caches: %w", err)
	}
	return nil
}

// invalidateSubscriptionCachesAsync removes the current process's L1 entry
// immediately, then performs the Redis/PubSub work off the request path. It
// is used only after a committed mutation; transaction-owned callers use the
// synchronous helper after their outer transaction commits.
func (s *SubscriptionService) invalidateSubscriptionCachesAsync(userID, groupID int64) {
	s.InvalidateSubCacheSync(userID, groupID)
	if s.billingCacheService == nil {
		return
	}
	go func() {
		if err := s.invalidateSubscriptionCaches(userID, groupID); err != nil {
			log.Printf("Warning: invalidate subscription caches asynchronously: %v", err)
		}
	}()
}

// AssignSubscriptionInput 分配订阅输入
type AssignSubscriptionInput struct {
	UserID       int64
	GroupID      int64
	ValidityDays int
	AssignedBy   int64
	Notes        string
}

// AssignSubscription 分配订阅给用户（不允许重复分配）
func (s *SubscriptionService) AssignSubscription(ctx context.Context, input *AssignSubscriptionInput) (*UserSubscription, error) {
	sub, _, err := s.assignSubscriptionWithReuse(ctx, input)
	if err != nil {
		return nil, err
	}
	return sub, nil
}

// AssignOrExtendSubscription 分配或续期订阅（用于兑换码等场景）
// 如果用户已有同分组的订阅：
//   - 未过期：从当前过期时间累加天数
//   - 已过期：从当前时间开始计算新的过期时间，并激活订阅
//
// 如果没有订阅：创建新订阅
func (s *SubscriptionService) AssignOrExtendSubscription(ctx context.Context, input *AssignSubscriptionInput) (*UserSubscription, bool, error) {
	return s.assignOrExtendSubscription(ctx, input, false)
}

func (s *SubscriptionService) assignOrExtendSubscription(ctx context.Context, input *AssignSubscriptionInput, deferCacheInvalidation bool) (*UserSubscription, bool, error) {
	// 检查分组是否存在且为订阅类型
	group, err := s.groupRepo.GetByID(ctx, input.GroupID)
	if err != nil {
		return nil, false, fmt.Errorf("group not found: %w", err)
	}
	if !group.IsSubscriptionType() {
		return nil, false, ErrGroupNotSubscriptionType
	}

	// 查询是否已有订阅
	existingSub, err := s.userSubRepo.GetByUserIDAndGroupID(ctx, input.UserID, input.GroupID)
	if err != nil {
		// 不存在记录是正常情况，其他错误需要返回
		existingSub = nil
	}

	validityDays := input.ValidityDays
	if validityDays <= 0 {
		validityDays = 30
	}
	if validityDays > MaxValidityDays {
		validityDays = MaxValidityDays
	}

	// 已有订阅，执行续期（在事务中完成所有更新）
	if existingSub != nil {
		if err := s.updateExistingSubscriptionTerm(ctx, existingSub.ID, validityDays, input.Notes, false); err != nil {
			return nil, false, err
		}

		// 失效订阅缓存
		s.maybeInvalidateAssignmentCaches(input.UserID, input.GroupID, deferCacheInvalidation)

		// 返回更新后的订阅
		sub, err := s.userSubRepo.GetByID(ctx, existingSub.ID)
		return sub, true, err // true 表示是续期
	}

	// 没有订阅，创建新订阅
	sub, err := s.createSubscription(ctx, input)
	if err != nil {
		return nil, false, err
	}

	// 失效订阅缓存
	s.maybeInvalidateAssignmentCaches(input.UserID, input.GroupID, deferCacheInvalidation)

	return sub, false, nil // false 表示是新建
}

func (s *SubscriptionService) maybeInvalidateAssignmentCaches(userID, groupID int64, deferred bool) {
	// Payment fulfillment and redemption own an outer transaction and perform a synchronous
	// invalidation after commit. Invalidating inside that transaction can reload
	// the pre-commit subscription into cache.
	if deferred {
		return
	}

	s.invalidateSubscriptionCachesAsync(userID, groupID)
}

func (s *SubscriptionService) updateExistingSubscriptionTerm(
	ctx context.Context,
	subscriptionID int64,
	validityDays int,
	notes string,
	assignmentSemantics bool,
) error {
	return s.withSubscriptionUpdateTx(ctx, func(txCtx context.Context) error {
		existingSub, err := s.userSubRepo.GetByIDForUpdate(txCtx, subscriptionID)
		if err != nil {
			return fmt.Errorf("lock subscription for renewal: %w", err)
		}
		if assignmentSemantics && existingSub.Status == SubscriptionStatusSuspended {
			return nil
		}

		now := time.Now()
		if s.now != nil {
			now = s.now()
		}
		isExpired := !existingSub.ExpiresAt.After(now)
		if assignmentSemantics {
			isExpired = existingSub.Status == SubscriptionStatusExpired ||
				(existingSub.Status != SubscriptionStatusSuspended && !existingSub.ExpiresAt.After(now))
		}
		newExpiresAt := existingSub.ExpiresAt.AddDate(0, 0, validityDays)
		if isExpired {
			newExpiresAt = now.AddDate(0, 0, validityDays)
		}
		if newExpiresAt.After(MaxExpiresAt) {
			newExpiresAt = MaxExpiresAt
		}
		if assignmentSemantics && strings.TrimSpace(existingSub.Notes) == strings.TrimSpace(notes) {
			notes = ""
		}

		if isExpired {
			renewed := renewedSubscriptionTerm(existingSub, notes, now, newExpiresAt)
			if err := s.userSubRepo.Update(txCtx, renewed); err != nil {
				return fmt.Errorf("renew expired subscription: %w", err)
			}
			return nil
		}

		// 更新过期时间
		if err := s.userSubRepo.ExtendExpiry(txCtx, existingSub.ID, newExpiresAt); err != nil {
			return fmt.Errorf("extend subscription: %w", err)
		}

		// 如果订阅被暂停，恢复为 active 状态
		if existingSub.Status != SubscriptionStatusActive {
			if err := s.userSubRepo.UpdateStatus(txCtx, existingSub.ID, SubscriptionStatusActive); err != nil {
				return fmt.Errorf("update subscription status: %w", err)
			}
		}

		// 追加备注
		if notes != "" {
			if err := s.userSubRepo.UpdateNotes(txCtx, existingSub.ID, appendSubscriptionNotes(existingSub.Notes, notes)); err != nil {
				return fmt.Errorf("update subscription notes: %w", err)
			}
		}

		return nil
	})
}

func (s *SubscriptionService) withSubscriptionUpdateTx(ctx context.Context, fn func(context.Context) error) error {
	if dbent.TxFromContext(ctx) != nil {
		return fn(ctx)
	}
	if s.entClient == nil {
		return fn(ctx)
	}

	tx, err := s.entClient.Tx(ctx)
	if err != nil {
		return fmt.Errorf("begin transaction: %w", err)
	}
	txCtx := dbent.NewTxContext(ctx, tx)

	if err := fn(txCtx); err != nil {
		_ = tx.Rollback()
		return err
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit transaction: %w", err)
	}
	return nil
}

func renewedSubscriptionTerm(existingSub *UserSubscription, notes string, startsAt, expiresAt time.Time) *UserSubscription {
	renewed := *existingSub
	dailyWindowStart := timezone.StartOfDay(startsAt)
	periodicWindowStart := startsAt
	renewed.StartsAt = startsAt
	renewed.ExpiresAt = expiresAt
	renewed.Status = SubscriptionStatusActive
	renewed.DailyWindowStart = &dailyWindowStart
	renewed.WeeklyWindowStart = &periodicWindowStart
	renewed.MonthlyWindowStart = &periodicWindowStart
	renewed.DailyUsageUSD = 0
	renewed.WeeklyUsageUSD = 0
	renewed.MonthlyUsageUSD = 0
	renewed.Notes = appendSubscriptionNotes(existingSub.Notes, notes)
	return &renewed
}

func appendSubscriptionNotes(existingNotes, newNotes string) string {
	if newNotes == "" {
		return existingNotes
	}
	if existingNotes == "" {
		return newNotes
	}
	return existingNotes + "\n" + newNotes
}

// createSubscription 创建新订阅（内部方法）
func (s *SubscriptionService) createSubscription(ctx context.Context, input *AssignSubscriptionInput) (*UserSubscription, error) {
	validityDays := input.ValidityDays
	if validityDays <= 0 {
		validityDays = 30
	}
	if validityDays > MaxValidityDays {
		validityDays = MaxValidityDays
	}

	now := time.Now()
	expiresAt := now.AddDate(0, 0, validityDays)
	if expiresAt.After(MaxExpiresAt) {
		expiresAt = MaxExpiresAt
	}

	sub := &UserSubscription{
		UserID:     input.UserID,
		GroupID:    input.GroupID,
		StartsAt:   now,
		ExpiresAt:  expiresAt,
		Status:     SubscriptionStatusActive,
		AssignedAt: now,
		Notes:      input.Notes,
		CreatedAt:  now,
		UpdatedAt:  now,
	}
	// 只有当 AssignedBy > 0 时才设置（0 表示系统分配，如兑换码）
	if input.AssignedBy > 0 {
		sub.AssignedBy = &input.AssignedBy
	}

	if err := s.userSubRepo.Create(ctx, sub); err != nil {
		return nil, err
	}

	// 重新获取完整订阅信息（包含关联）
	return s.userSubRepo.GetByID(ctx, sub.ID)
}

// BulkAssignSubscriptionInput 批量分配订阅输入
type BulkAssignSubscriptionInput struct {
	UserIDs      []int64
	GroupID      int64
	ValidityDays int
	AssignedBy   int64
	Notes        string
}

// BulkAssignResult 批量分配结果
type BulkAssignResult struct {
	SuccessCount  int
	CreatedCount  int
	ReusedCount   int
	FailedCount   int
	Subscriptions []UserSubscription
	Errors        []string
	Statuses      map[int64]string
}

// BulkAssignSubscription 批量分配订阅
func (s *SubscriptionService) BulkAssignSubscription(ctx context.Context, input *BulkAssignSubscriptionInput) (*BulkAssignResult, error) {
	result := &BulkAssignResult{
		Subscriptions: make([]UserSubscription, 0),
		Errors:        make([]string, 0),
		Statuses:      make(map[int64]string),
	}

	for _, userID := range input.UserIDs {
		sub, reused, err := s.assignSubscriptionWithReuse(ctx, &AssignSubscriptionInput{
			UserID:       userID,
			GroupID:      input.GroupID,
			ValidityDays: input.ValidityDays,
			AssignedBy:   input.AssignedBy,
			Notes:        input.Notes,
		})
		if err != nil {
			result.FailedCount++
			result.Errors = append(result.Errors, fmt.Sprintf("user %d: %v", userID, err))
			result.Statuses[userID] = "failed"
		} else {
			result.SuccessCount++
			result.Subscriptions = append(result.Subscriptions, *sub)
			if reused {
				result.ReusedCount++
				result.Statuses[userID] = "reused"
			} else {
				result.CreatedCount++
				result.Statuses[userID] = "created"
			}
		}
	}

	return result, nil
}

func (s *SubscriptionService) assignSubscriptionWithReuse(ctx context.Context, input *AssignSubscriptionInput) (*UserSubscription, bool, error) {
	// 检查分组是否存在且为订阅类型
	group, err := s.groupRepo.GetByID(ctx, input.GroupID)
	if err != nil {
		return nil, false, fmt.Errorf("group not found: %w", err)
	}
	if !group.IsSubscriptionType() {
		return nil, false, ErrGroupNotSubscriptionType
	}

	// 检查是否已存在订阅；若已存在，则按幂等成功返回现有订阅
	exists, err := s.userSubRepo.ExistsByUserIDAndGroupID(ctx, input.UserID, input.GroupID)
	if err != nil {
		return nil, false, err
	}
	if exists {
		sub, getErr := s.userSubRepo.GetByUserIDAndGroupID(ctx, input.UserID, input.GroupID)
		if getErr != nil {
			return nil, false, getErr
		}
		now := time.Now()
		if sub.Status == SubscriptionStatusExpired ||
			(sub.Status != SubscriptionStatusSuspended && !sub.ExpiresAt.After(now)) {
			validityDays := normalizeAssignValidityDays(input.ValidityDays)
			if err := s.updateExistingSubscriptionTerm(ctx, sub.ID, validityDays, input.Notes, true); err != nil {
				return nil, false, err
			}
			s.maybeInvalidateAssignmentCaches(input.UserID, input.GroupID, false)
			renewed, getErr := s.userSubRepo.GetByID(ctx, sub.ID)
			return renewed, true, getErr
		}
		if conflictReason, conflict := detectAssignSemanticConflict(sub, input); conflict {
			return nil, false, ErrSubscriptionAssignConflict.WithMetadata(map[string]string{
				"conflict_reason": conflictReason,
			})
		}
		return sub, true, nil
	}

	sub, err := s.createSubscription(ctx, input)
	if err != nil {
		return nil, false, err
	}

	// 失效本实例和其他实例的订阅缓存。
	s.invalidateSubscriptionCachesAsync(input.UserID, input.GroupID)

	return sub, false, nil
}

func detectAssignSemanticConflict(existing *UserSubscription, input *AssignSubscriptionInput) (string, bool) {
	if existing == nil || input == nil {
		return "", false
	}

	normalizedDays := normalizeAssignValidityDays(input.ValidityDays)
	if !existing.StartsAt.IsZero() {
		expectedExpiresAt := existing.StartsAt.AddDate(0, 0, normalizedDays)
		if expectedExpiresAt.After(MaxExpiresAt) {
			expectedExpiresAt = MaxExpiresAt
		}
		if !existing.ExpiresAt.Equal(expectedExpiresAt) {
			return "validity_days_mismatch", true
		}
	}

	existingNotes := strings.TrimSpace(existing.Notes)
	inputNotes := strings.TrimSpace(input.Notes)
	if existingNotes != inputNotes {
		return "notes_mismatch", true
	}

	return "", false
}

func normalizeAssignValidityDays(days int) int {
	if days <= 0 {
		days = 30
	}
	if days > MaxValidityDays {
		days = MaxValidityDays
	}
	return days
}

// RevokeSubscription 撤销订阅
func (s *SubscriptionService) RevokeSubscription(ctx context.Context, subscriptionID int64) error {
	// 先获取订阅信息用于失效缓存
	sub, err := s.userSubRepo.GetByID(ctx, subscriptionID)
	if err != nil {
		return err
	}

	if err := s.userSubRepo.Delete(ctx, subscriptionID); err != nil {
		return err
	}

	if err := s.invalidateSubscriptionCaches(sub.UserID, sub.GroupID); err != nil {
		return err
	}

	return nil
}

// RestoreSubscription 恢复已撤销订阅
func (s *SubscriptionService) RestoreSubscription(ctx context.Context, subscriptionID int64) (*UserSubscription, error) {
	sub, err := s.userSubRepo.GetByIDIncludeDeleted(ctx, subscriptionID)
	if err != nil {
		return nil, err
	}
	if sub.DeletedAt == nil {
		return nil, ErrSubscriptionNotRevoked
	}

	exists, err := s.userSubRepo.ExistsActiveByUserIDAndGroupID(ctx, sub.UserID, sub.GroupID)
	if err != nil {
		return nil, err
	}
	if exists {
		return nil, ErrSubscriptionRestoreConflict
	}

	restoredStatus := sub.Status
	now := time.Now()
	if restoredStatus == SubscriptionStatusActive && !sub.ExpiresAt.After(now) {
		restoredStatus = SubscriptionStatusExpired
	}

	restored, err := s.userSubRepo.Restore(ctx, subscriptionID, restoredStatus)
	if err != nil {
		return nil, err
	}

	if err := s.invalidateSubscriptionCaches(restored.UserID, restored.GroupID); err != nil {
		return nil, err
	}
	return restored, nil
}

// SubscriptionAdjustment is an administrator change to expiry and/or the next
// quota-window reset times. Days and ExpiresAt are mutually exclusive. Window
// fields are next-reset instants; usage is preserved.
type SubscriptionAdjustment struct {
	Days            *int
	ExpiresAt       *time.Time
	FiveHourResetAt *time.Time
	DailyResetAt    *time.Time
	WeeklyResetAt   *time.Time
	MonthlyResetAt  *time.Time
}

func (a SubscriptionAdjustment) hasExpiryChange() bool {
	return a.Days != nil || a.ExpiresAt != nil
}

func (a SubscriptionAdjustment) hasWindowChange() bool {
	return a.FiveHourResetAt != nil || a.DailyResetAt != nil || a.WeeklyResetAt != nil || a.MonthlyResetAt != nil
}

func (s *SubscriptionService) currentTime() time.Time {
	if s != nil && s.now != nil {
		return s.now()
	}
	return time.Now()
}

// ExtendSubscription 调整订阅时长（正数延长，负数缩短）
func (s *SubscriptionService) ExtendSubscription(ctx context.Context, subscriptionID int64, days int) (*UserSubscription, error) {
	return s.AdjustSubscription(ctx, subscriptionID, SubscriptionAdjustment{Days: &days})
}

func (s *SubscriptionService) AdjustSubscription(ctx context.Context, subscriptionID int64, adjustment SubscriptionAdjustment) (*UserSubscription, error) {
	if adjustment.Days != nil && adjustment.ExpiresAt != nil {
		return nil, ErrAdjustmentConflict
	}
	if !adjustment.hasExpiryChange() && !adjustment.hasWindowChange() {
		return nil, ErrInvalidAdjustment
	}
	if adjustment.Days != nil {
		days := *adjustment.Days
		if days == 0 || days < -MaxValidityDays || days > MaxValidityDays {
			return nil, infraerrors.BadRequest("INVALID_ADJUSTMENT_DAYS", "days must be nonzero and between -36500 and 36500")
		}
	}

	err := s.withSubscriptionUpdateTx(ctx, func(txCtx context.Context) error {
		sub, err := s.userSubRepo.GetByIDForUpdate(txCtx, subscriptionID)
		if err != nil {
			return ErrSubscriptionNotFound
		}

		now := s.currentTime()
		isExpired := !sub.ExpiresAt.After(now)
		newExpiresAt := sub.ExpiresAt

		if adjustment.Days != nil {
			days := *adjustment.Days
			if isExpired && days < 0 {
				return infraerrors.BadRequest("CANNOT_SHORTEN_EXPIRED", "cannot shorten an expired subscription")
			}
			if isExpired {
				newExpiresAt = now.AddDate(0, 0, days)
			} else {
				newExpiresAt = sub.ExpiresAt.AddDate(0, 0, days)
			}
			if newExpiresAt.After(MaxExpiresAt) {
				newExpiresAt = MaxExpiresAt
			}
		} else if adjustment.ExpiresAt != nil {
			newExpiresAt = adjustment.ExpiresAt.UTC()
			if newExpiresAt.After(MaxExpiresAt) {
				return ErrExpiresAtTooFar
			}
		}

		if adjustment.hasExpiryChange() && !newExpiresAt.After(now) {
			return ErrAdjustWouldExpire
		}
		if isExpired && adjustment.hasWindowChange() && !newExpiresAt.After(now) {
			return ErrCannotAdjustWindowsWhenExpired
		}

		if err := validateWindowResetAt(adjustment.FiveHourResetAt, now, newExpiresAt); err != nil {
			return err
		}
		if err := validateWindowResetAt(adjustment.WeeklyResetAt, now, newExpiresAt); err != nil {
			return err
		}
		if err := validateWindowResetAt(adjustment.MonthlyResetAt, now, newExpiresAt); err != nil {
			return err
		}
		dailyStart, err := dailyWindowStartFromResetAt(adjustment.DailyResetAt, now, newExpiresAt)
		if err != nil {
			return err
		}

		if adjustment.hasExpiryChange() {
			if err := s.userSubRepo.ExtendExpiry(txCtx, subscriptionID, newExpiresAt); err != nil {
				return err
			}
			if sub.Status == SubscriptionStatusExpired {
				if err := s.userSubRepo.UpdateStatus(txCtx, subscriptionID, SubscriptionStatusActive); err != nil {
					return err
				}
			}
		}

		var fiveHourStart, weeklyStart, monthlyStart *time.Time
		if adjustment.FiveHourResetAt != nil {
			start := avoidLegacyMidnightAnchor(adjustment.FiveHourResetAt.Add(-subscriptionFiveHourDuration), sub.StartsAt)
			fiveHourStart = &start
		}
		if adjustment.WeeklyResetAt != nil {
			start := avoidLegacyMidnightAnchor(adjustment.WeeklyResetAt.Add(-7*24*time.Hour), sub.StartsAt)
			weeklyStart = &start
		}
		if adjustment.MonthlyResetAt != nil {
			start := avoidLegacyMidnightAnchor(adjustment.MonthlyResetAt.Add(-30*24*time.Hour), sub.StartsAt)
			monthlyStart = &start
		}
		if fiveHourStart != nil || dailyStart != nil || weeklyStart != nil || monthlyStart != nil {
			if err := s.userSubRepo.UpdateQuotaWindowStarts(txCtx, subscriptionID, fiveHourStart, dailyStart, weeklyStart, monthlyStart); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}

	sub, err := s.userSubRepo.GetByID(ctx, subscriptionID)
	if err != nil {
		return nil, err
	}
	s.invalidateSubscriptionCachesAsync(sub.UserID, sub.GroupID)
	return sub, nil
}

func validateWindowResetAt(resetAt *time.Time, now, expiresAt time.Time) error {
	if resetAt == nil {
		return nil
	}
	if !resetAt.After(now) {
		return ErrWindowResetNotInFuture
	}
	if !resetAt.Before(expiresAt) {
		return ErrWindowResetAfterExpiry
	}
	return nil
}

func dailyWindowStartFromResetAt(resetAt *time.Time, now, expiresAt time.Time) (*time.Time, error) {
	if resetAt == nil {
		return nil, nil
	}
	midnight := timezone.StartOfDay(*resetAt)
	if !resetAt.In(timezone.Location()).Equal(midnight) {
		return nil, ErrDailyResetNotMidnight
	}
	if err := validateWindowResetAt(&midnight, now, expiresAt); err != nil {
		return nil, err
	}
	start := midnight.AddDate(0, 0, -1)
	return &start, nil
}

func avoidLegacyMidnightAnchor(start, startsAt time.Time) time.Time {
	legacy := startOfDay(startsAt)
	if legacy.Before(startsAt) && start.Equal(legacy) {
		// PostgreSQL timestamps retain microseconds, so a nanosecond marker
		// would disappear when persisted and re-enable legacy normalization.
		return start.Add(time.Microsecond)
	}
	return start
}

// GetByID 根据ID获取订阅
func (s *SubscriptionService) GetByID(ctx context.Context, id int64) (*UserSubscription, error) {
	return s.userSubRepo.GetByID(ctx, id)
}

// GetActiveSubscription 获取用户对特定分组的有效订阅
// 使用 L1 缓存 + singleflight 加速中间件热路径。
// 返回缓存对象的浅拷贝，调用方可安全修改字段而不会污染缓存或触发 data race。
func (s *SubscriptionService) GetActiveSubscription(ctx context.Context, userID, groupID int64) (*UserSubscription, error) {
	key := subCacheKey(userID, groupID)

	// L1 缓存命中：返回浅拷贝
	if s.subCacheL1 != nil {
		if v, ok := s.subCacheL1.Get(key); ok {
			if sub, ok := v.(*UserSubscription); ok {
				cp := *sub
				return &cp, nil
			}
		}
	}

	// singleflight 防止并发击穿
	value, err, _ := s.subCacheGroup.Do(key, func() (any, error) {
		sub, err := s.userSubRepo.GetActiveByUserIDAndGroupID(ctx, userID, groupID)
		if err != nil {
			return nil, err // 直接透传 repo 已翻译的错误（NotFound → ErrSubscriptionNotFound，其他错误原样返回）
		}
		// 写入 L1 缓存
		if s.subCacheL1 != nil {
			_ = s.subCacheL1.SetWithTTL(key, sub, 1, s.jitteredTTL(s.subCacheTTL))
		}
		return sub, nil
	})
	if err != nil {
		return nil, err
	}
	// singleflight 返回的也是缓存指针，需要浅拷贝
	sub, ok := value.(*UserSubscription)
	if !ok || sub == nil {
		return nil, ErrSubscriptionNotFound
	}
	cp := *sub
	return &cp, nil
}

// ListUserSubscriptions 获取用户的所有订阅
func (s *SubscriptionService) ListUserSubscriptions(ctx context.Context, userID int64) ([]UserSubscription, error) {
	subs, err := s.userSubRepo.ListByUserID(ctx, userID)
	if err != nil {
		return nil, err
	}
	normalizeExpiredWindows(subs)
	normalizeSubscriptionStatus(subs)
	return subs, nil
}

// ListActiveUserSubscriptions 获取用户的所有有效订阅
func (s *SubscriptionService) ListActiveUserSubscriptions(ctx context.Context, userID int64) ([]UserSubscription, error) {
	subs, err := s.userSubRepo.ListActiveByUserID(ctx, userID)
	if err != nil {
		return nil, err
	}
	normalizeExpiredWindows(subs)
	return subs, nil
}

// ListGroupSubscriptions 获取分组的所有订阅
func (s *SubscriptionService) ListGroupSubscriptions(ctx context.Context, groupID int64, page, pageSize int) ([]UserSubscription, *pagination.PaginationResult, error) {
	params := pagination.PaginationParams{Page: page, PageSize: pageSize}
	subs, pag, err := s.userSubRepo.ListByGroupID(ctx, groupID, params)
	if err != nil {
		return nil, nil, err
	}
	normalizeExpiredWindows(subs)
	normalizeSubscriptionStatus(subs)
	return subs, pag, nil
}

// List 获取所有订阅（分页，支持筛选和排序）
func (s *SubscriptionService) List(ctx context.Context, page, pageSize int, userID, groupID *int64, status, platform, sortBy, sortOrder string) ([]UserSubscription, *pagination.PaginationResult, error) {
	params := pagination.PaginationParams{Page: page, PageSize: pageSize}
	subs, pag, err := s.userSubRepo.List(ctx, params, userID, groupID, status, platform, sortBy, sortOrder)
	if err != nil {
		return nil, nil, err
	}
	normalizeExpiredWindows(subs)
	normalizeSubscriptionStatus(subs)
	return subs, pag, nil
}

// normalizeExpiredWindows 将已过期窗口的数据清零（仅影响返回数据，不影响数据库）
// 这确保前端显示正确的当前窗口状态，而不是过期窗口的历史数据
func normalizeExpiredWindows(subs []UserSubscription) {
	normalizeExpiredWindowsAt(subs, time.Now())
}

func normalizeExpiredWindowsAt(subs []UserSubscription, now time.Time) {
	for i := range subs {
		normalizeSubscriptionWindowsAt(&subs[i], now)
	}
}

func normalizeSubscriptionWindowsAt(sub *UserSubscription, now time.Time) {
	// 日窗口过期：清零展示数据
	if sub.canAutomaticallyResetDailyAt(now) {
		sub.DailyWindowStart = nil
		sub.DailyUsageUSD = 0
	}
	// 周窗口过期：清零展示数据
	if sub.canAutomaticallyResetWeeklyAt(now) {
		sub.WeeklyWindowStart = nil
		sub.WeeklyUsageUSD = 0
	}
	if sub.NeedsFiveHourReset() {
		sub.FiveHourWindowStart = nil
		sub.FiveHourUsageUSD = 0
	}
	// 月窗口过期：清零展示数据
	if sub.canAutomaticallyResetMonthlyAt(now) {
		sub.MonthlyWindowStart = nil
		sub.MonthlyUsageUSD = 0
	}
}

// normalizeSubscriptionStatus 根据实际过期时间修正状态（仅影响返回数据，不影响数据库）
// 这确保前端显示正确的状态，即使定时任务尚未更新数据库
func normalizeSubscriptionStatus(subs []UserSubscription) {
	now := time.Now()
	for i := range subs {
		sub := &subs[i]
		if sub.Status == SubscriptionStatusActive && !sub.ExpiresAt.After(now) {
			sub.Status = SubscriptionStatusExpired
		}
	}
}

// startOfDay 返回给定时间所在日期的零点（保持原时区）
func startOfDay(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, t.Location())
}

// CheckAndActivateWindow 检查并激活窗口（首次使用时）
func (s *SubscriptionService) CheckAndActivateWindow(ctx context.Context, sub *UserSubscription) error {
	return s.checkAndActivateWindowAt(ctx, sub, s.now())
}

func (s *SubscriptionService) checkAndActivateWindowAt(ctx context.Context, sub *UserSubscription, now time.Time) error {
	if sub.IsWindowActivated() {
		return nil
	}

	return s.userSubRepo.ActivateWindows(ctx, sub.ID, timezone.StartOfDay(now), now)
}

// AdminResetQuota manually resets the selected usage windows. Calendar windows
// are anchored to the administrator action time so manual resets retain the
// same term-aligned semantics as automatic windows. The variadic final flag
// keeps the internal five-hour reset API backward compatible.
func (s *SubscriptionService) AdminResetQuota(ctx context.Context, subscriptionID int64, resetDaily, resetWeekly, resetMonthly bool, resetFiveHourArg ...bool) (*UserSubscription, error) {
	resetFiveHour := len(resetFiveHourArg) > 0 && resetFiveHourArg[0]
	if !resetDaily && !resetWeekly && !resetMonthly && !resetFiveHour {
		return nil, ErrInvalidInput
	}
	sub, err := s.userSubRepo.GetByID(ctx, subscriptionID)
	if err != nil {
		return nil, err
	}
	now := s.now()
	dailyStart := timezone.StartOfDay(now)
	if atomicRepo, ok := s.userSubRepo.(AtomicSubscriptionUsageWindowsResetRepository); ok {
		if err := atomicRepo.ResetUsageWindowsAtomically(ctx, sub.ID, resetDaily, resetWeekly, resetMonthly, resetFiveHour, dailyStart, now); err != nil {
			return nil, err
		}
	} else {
		// Compatibility fallback for third-party repository implementations. The
		// built-in repository always takes the atomic branch above.
		if resetDaily || resetWeekly || resetMonthly {
			if err := s.userSubRepo.ResetUsageWindows(ctx, sub.ID, resetDaily, resetWeekly, resetMonthly, dailyStart, now); err != nil {
				return nil, err
			}
		}
		if resetFiveHour {
			fiveHourRepo, ok := s.userSubRepo.(FiveHourSubscriptionQuotaRepository)
			if !ok {
				return nil, fmt.Errorf("five-hour quota reset is not supported by the configured subscription repository")
			}
			if err := fiveHourRepo.ResetFiveHourUsage(ctx, sub.ID, now); err != nil {
				return nil, err
			}
		}
	}
	// Invalidate both the local and remote L1 snapshots after the committed
	// reset. Cache invalidation failure must not report a database reset as a
	// failed admin action; the shared cache has a short TTL and logs the issue.
	if err := s.invalidateSubscriptionCaches(sub.UserID, sub.GroupID); err != nil {
		log.Printf("Warning: invalidate subscription caches after admin reset: %v", err)
	}
	// Return the refreshed subscription from DB
	return s.userSubRepo.GetByID(ctx, subscriptionID)
}

// CheckAndResetWindows 检查并重置过期的窗口
func (s *SubscriptionService) CheckAndResetWindows(ctx context.Context, sub *UserSubscription) error {
	now := s.now()
	needsInvalidateCache := false

	// 日窗口按配置时区的日历日刷新；周/月窗口继续使用滚动期限。
	if windowStart, ok := sub.automaticDailyWindowStartAt(now); ok {
		expectedWindowStart := sub.DailyWindowStart
		if err := s.userSubRepo.ResetDailyUsage(ctx, sub.ID, expectedWindowStart, windowStart); err != nil {
			return err
		}
		sub.DailyWindowStart = &windowStart
		sub.DailyUsageUSD = 0
		needsInvalidateCache = true
	}

	// 周窗口重置（7天）
	if windowStart, ok := sub.automaticWindowStartAt(sub.WeeklyWindowStart, 7*24*time.Hour, now); ok {
		expectedWindowStart := sub.WeeklyWindowStart
		if err := s.userSubRepo.ResetWeeklyUsage(ctx, sub.ID, expectedWindowStart, windowStart); err != nil {
			return err
		}
		sub.WeeklyWindowStart = &windowStart
		sub.WeeklyUsageUSD = 0
		needsInvalidateCache = true
	}

	// 月窗口重置（30天）
	if windowStart, ok := sub.automaticWindowStartAt(sub.MonthlyWindowStart, 30*24*time.Hour, now); ok {
		expectedWindowStart := sub.MonthlyWindowStart
		if err := s.userSubRepo.ResetMonthlyUsage(ctx, sub.ID, expectedWindowStart, windowStart); err != nil {
			return err
		}
		sub.MonthlyWindowStart = &windowStart
		sub.MonthlyUsageUSD = 0
		needsInvalidateCache = true
	}

	// 如果有窗口被重置，失效缓存以保持一致性
	if needsInvalidateCache {
		if err := s.invalidateSubscriptionCaches(sub.UserID, sub.GroupID); err != nil {
			log.Printf("Warning: invalidate subscription caches after window maintenance: %v", err)
		}
	}

	return nil
}

// EnsureWindowMaintenance advances expired usage windows before a request is
// allowed to proceed. It returns a fresh database snapshot because a competing
// request may have won one of the conditional resets.
func (s *SubscriptionService) EnsureWindowMaintenance(ctx context.Context, sub *UserSubscription) (*UserSubscription, error) {
	if sub == nil {
		return nil, ErrSubscriptionNilInput
	}
	if !sub.IsWindowActivated() {
		if err := s.CheckAndActivateWindow(ctx, sub); err != nil {
			return nil, err
		}
	}
	if err := s.CheckAndResetWindows(ctx, sub); err != nil {
		return nil, err
	}

	// GetByID bypasses the service caches. This prevents a stale loser of the
	// CAS from validating limits against zeroed in-memory usage.
	refreshed, err := s.userSubRepo.GetByID(ctx, sub.ID)
	if err != nil {
		return nil, err
	}
	s.InvalidateSubCacheSync(sub.UserID, sub.GroupID)
	return refreshed, nil
}

// CheckUsageLimits 检查使用限额（返回错误如果超限）
// 用于中间件的快速预检查，additionalCost 通常为 0
func (s *SubscriptionService) CheckUsageLimits(ctx context.Context, sub *UserSubscription, group *Group, additionalCost float64) error {
	snapshot := subscriptionUsageSnapshotFromSubscription(sub)
	if additionalCost > 0 {
		snapshot.DailyUsage += additionalCost
		snapshot.WeeklyUsage += additionalCost
		snapshot.MonthlyUsage += additionalCost
		snapshot.FiveHourUsage += additionalCost
	}
	return subscriptionUsageLimitError(group, snapshot, s.now())
}

// ValidateAndCheckLimits 合并验证+限额检查（中间件热路径专用）
// 仅做内存检查，不触发 DB 写入。调用方必须在放行请求前同步完成窗口维护。
// 返回 needsMaintenance 表示是否需要执行窗口维护并回读数据库快照。
func (s *SubscriptionService) ValidateAndCheckLimits(sub *UserSubscription, group *Group) (needsMaintenance bool, err error) {
	now := s.now()
	// 1. 验证订阅状态
	if sub.Status == SubscriptionStatusExpired {
		return false, ErrSubscriptionExpired
	}
	if sub.Status == SubscriptionStatusSuspended {
		return false, ErrSubscriptionSuspended
	}
	if !sub.ExpiresAt.After(now) {
		return false, ErrSubscriptionExpired
	}

	// 2. 内存中修正过期窗口的用量，确保预检查不会误拒绝用户。
	//    调用方随后同步推进 DB 窗口，并用回读快照重新校验。
	if sub.canAutomaticallyResetDailyAt(now) {
		sub.DailyUsageUSD = 0
		needsMaintenance = true
	}
	if sub.canAutomaticallyResetWeeklyAt(now) {
		sub.WeeklyUsageUSD = 0
		needsMaintenance = true
	}
	if sub.canAutomaticallyResetMonthlyAt(now) {
		sub.MonthlyUsageUSD = 0
		needsMaintenance = true
	}
	if sub.NeedsFiveHourReset() {
		// 5 小时窗口仅在首笔实际计费时由原子账单 SQL 滚动，不在请求前写库。
		sub.FiveHourUsageUSD = 0
	}
	if !sub.IsWindowActivated() {
		needsMaintenance = true
	}

	// 3. 检查用量限额。达到 limit 即拒绝（不是仅超过），并将准确窗口
	// 重置时间附加到错误 metadata，供中间件/网关生成 Retry-After。
	return needsMaintenance, subscriptionUsageLimitError(group, subscriptionUsageSnapshotFromSubscription(sub), now)
}

// DoWindowMaintenance 异步执行窗口维护（激活+重置）
// 使用独立 context，不受请求取消影响。
// 注意：此方法仅在 ValidateAndCheckLimits 返回 needsMaintenance=true 时调用，
// 而 IsExpired()=true 的订阅在 ValidateAndCheckLimits 中已被拦截返回错误，
// 因此进入此方法的订阅一定未过期，无需处理过期状态同步。
func (s *SubscriptionService) DoWindowMaintenance(sub *UserSubscription) {
	if s == nil {
		return
	}
	if s.maintenanceQueue != nil {
		err := s.maintenanceQueue.TryEnqueue(func() {
			s.doWindowMaintenance(sub)
		})
		if err != nil {
			log.Printf("Subscription maintenance enqueue failed: %v", err)
		}
		return
	}

	s.doWindowMaintenance(sub)
}

func (s *SubscriptionService) doWindowMaintenance(sub *UserSubscription) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// 激活窗口（首次使用时）
	if !sub.IsWindowActivated() {
		if err := s.CheckAndActivateWindow(ctx, sub); err != nil {
			log.Printf("Failed to activate subscription windows: %v", err)
		}
	}

	// 重置过期窗口
	if err := s.CheckAndResetWindows(ctx, sub); err != nil {
		log.Printf("Failed to reset subscription windows: %v", err)
	}

	// 失效 L1 缓存，确保后续请求拿到更新后的数据
	s.InvalidateSubCache(sub.UserID, sub.GroupID)
}

// RecordUsage 记录使用量到订阅
func (s *SubscriptionService) RecordUsage(ctx context.Context, subscriptionID int64, costUSD float64) error {
	return s.userSubRepo.IncrementUsage(ctx, subscriptionID, costUSD)
}

// SubscriptionProgress 订阅进度
type SubscriptionProgress struct {
	ID            int64                `json:"id"`
	GroupName     string               `json:"group_name"`
	ExpiresAt     time.Time            `json:"expires_at"`
	ExpiresInDays int                  `json:"expires_in_days"`
	Daily         *UsageWindowProgress `json:"daily,omitempty"`
	Weekly        *UsageWindowProgress `json:"weekly,omitempty"`
	Monthly       *UsageWindowProgress `json:"monthly,omitempty"`
	FiveHour      *UsageWindowProgress `json:"five_hour,omitempty"`
}

// UsageWindowProgress 使用窗口进度
type UsageWindowProgress struct {
	LimitUSD        float64   `json:"limit_usd"`
	UsedUSD         float64   `json:"used_usd"`
	RemainingUSD    float64   `json:"remaining_usd"`
	Percentage      float64   `json:"percentage"`
	WindowStart     time.Time `json:"window_start"`
	ResetsAt        time.Time `json:"resets_at"`
	ResetsInSeconds int64     `json:"resets_in_seconds"`
}

// GetSubscriptionProgress 获取订阅使用进度
func (s *SubscriptionService) GetSubscriptionProgress(ctx context.Context, subscriptionID int64) (*SubscriptionProgress, error) {
	sub, err := s.userSubRepo.GetByID(ctx, subscriptionID)
	if err != nil || sub == nil {
		return nil, ErrSubscriptionNotFound
	}
	// 与列表使用相同的展示窗口，但不修改仓库返回的对象。
	snapshot := *sub
	normalizeSubscriptionWindowsAt(&snapshot, time.Now())
	return s.ProgressForSubscription(ctx, &snapshot)
}

// ProgressForSubscription 根据传入的订阅快照计算进度。列表已处理过期窗口并预加载分组，
// 不能再次读取原始订阅，否则进度会展示上个窗口的用量。
func (s *SubscriptionService) ProgressForSubscription(ctx context.Context, sub *UserSubscription) (*SubscriptionProgress, error) {
	if sub == nil {
		return nil, ErrSubscriptionNotFound
	}
	group := sub.Group
	if group == nil {
		var err error
		group, err = s.groupRepo.GetByID(ctx, sub.GroupID)
		if err != nil {
			return nil, err
		}
		if group == nil {
			return nil, ErrGroupNotFound
		}
	}
	return s.calculateProgress(sub, group), nil
}

// calculateProgress 根据已加载的订阅和分组数据计算使用进度（纯内存计算，无 DB 查询）
func (s *SubscriptionService) calculateProgress(sub *UserSubscription, group *Group) *SubscriptionProgress {
	progress := &SubscriptionProgress{
		ID:            sub.ID,
		GroupName:     group.Name,
		ExpiresAt:     sub.ExpiresAt,
		ExpiresInDays: sub.DaysRemaining(),
	}

	// 日进度
	if group.HasDailyLimit() && sub.DailyWindowStart != nil {
		limit := *group.DailyLimitUSD
		resetsAt := sub.DailyWindowStart.Add(24 * time.Hour)
		if dailyResetTime := sub.DailyResetTime(); dailyResetTime != nil {
			resetsAt = *dailyResetTime
		}
		progress.Daily = &UsageWindowProgress{
			LimitUSD:        limit,
			UsedUSD:         sub.DailyUsageUSD,
			RemainingUSD:    limit - sub.DailyUsageUSD,
			Percentage:      (sub.DailyUsageUSD / limit) * 100,
			WindowStart:     *sub.DailyWindowStart,
			ResetsAt:        resetsAt,
			ResetsInSeconds: int64(time.Until(resetsAt).Seconds()),
		}
		if progress.Daily.RemainingUSD < 0 {
			progress.Daily.RemainingUSD = 0
		}
		if progress.Daily.Percentage > 100 {
			progress.Daily.Percentage = 100
		}
		if progress.Daily.ResetsInSeconds < 0 {
			progress.Daily.ResetsInSeconds = 0
		}
	}

	// 周进度
	if group.HasWeeklyLimit() && sub.WeeklyWindowStart != nil {
		limit := *group.WeeklyLimitUSD
		resetsAt := sub.WeeklyWindowStart.Add(7 * 24 * time.Hour)
		if weeklyResetTime := sub.WeeklyResetTime(); weeklyResetTime != nil {
			resetsAt = *weeklyResetTime
		}
		progress.Weekly = &UsageWindowProgress{
			LimitUSD:        limit,
			UsedUSD:         sub.WeeklyUsageUSD,
			RemainingUSD:    limit - sub.WeeklyUsageUSD,
			Percentage:      (sub.WeeklyUsageUSD / limit) * 100,
			WindowStart:     *sub.WeeklyWindowStart,
			ResetsAt:        resetsAt,
			ResetsInSeconds: int64(time.Until(resetsAt).Seconds()),
		}
		if progress.Weekly.RemainingUSD < 0 {
			progress.Weekly.RemainingUSD = 0
		}
		if progress.Weekly.Percentage > 100 {
			progress.Weekly.Percentage = 100
		}
		if progress.Weekly.ResetsInSeconds < 0 {
			progress.Weekly.ResetsInSeconds = 0
		}
	}

	// 月进度
	if group.HasMonthlyLimit() && sub.MonthlyWindowStart != nil {
		limit := *group.MonthlyLimitUSD
		resetsAt := sub.MonthlyWindowStart.Add(30 * 24 * time.Hour)
		if monthlyResetTime := sub.MonthlyResetTime(); monthlyResetTime != nil {
			resetsAt = *monthlyResetTime
		}
		progress.Monthly = &UsageWindowProgress{
			LimitUSD:        limit,
			UsedUSD:         sub.MonthlyUsageUSD,
			RemainingUSD:    limit - sub.MonthlyUsageUSD,
			Percentage:      (sub.MonthlyUsageUSD / limit) * 100,
			WindowStart:     *sub.MonthlyWindowStart,
			ResetsAt:        resetsAt,
			ResetsInSeconds: int64(time.Until(resetsAt).Seconds()),
		}
		if progress.Monthly.RemainingUSD < 0 {
			progress.Monthly.RemainingUSD = 0
		}
		if progress.Monthly.Percentage > 100 {
			progress.Monthly.Percentage = 100
		}
		if progress.Monthly.ResetsInSeconds < 0 {
			progress.Monthly.ResetsInSeconds = 0
		}
	}

	// 5 小时进度。过期窗口不展示为一个新窗口，避免客户端每次刷新都看到
	// 变化的虚假 reset 时间；下一笔成功的实际计费会原子开启新窗口。
	if group.HasFiveHourLimit() && sub.FiveHourWindowStart != nil && !sub.NeedsFiveHourReset() {
		limit := *group.FiveHourLimitUSD
		resetsAt := sub.FiveHourWindowStart.Add(subscriptionFiveHourDuration)
		progress.FiveHour = &UsageWindowProgress{
			LimitUSD:        limit,
			UsedUSD:         sub.FiveHourUsageUSD,
			RemainingUSD:    limit - sub.FiveHourUsageUSD,
			Percentage:      (sub.FiveHourUsageUSD / limit) * 100,
			WindowStart:     *sub.FiveHourWindowStart,
			ResetsAt:        resetsAt,
			ResetsInSeconds: int64(time.Until(resetsAt).Seconds()),
		}
		if progress.FiveHour.RemainingUSD < 0 {
			progress.FiveHour.RemainingUSD = 0
		}
		if progress.FiveHour.Percentage > 100 {
			progress.FiveHour.Percentage = 100
		}
		if progress.FiveHour.ResetsInSeconds < 0 {
			progress.FiveHour.ResetsInSeconds = 0
		}
	}

	return progress
}

// GetUserSubscriptionsWithProgress 获取用户所有订阅及进度
func (s *SubscriptionService) GetUserSubscriptionsWithProgress(ctx context.Context, userID int64) ([]SubscriptionProgress, error) {
	subs, err := s.ListActiveUserSubscriptions(ctx, userID)
	if err != nil {
		return nil, err
	}

	progresses := make([]SubscriptionProgress, 0, len(subs))
	for i := range subs {
		sub := &subs[i]
		group := sub.Group
		if group == nil {
			continue
		}
		progresses = append(progresses, *s.calculateProgress(sub, group))
	}

	return progresses, nil
}

// ValidateSubscription 验证订阅是否有效
func (s *SubscriptionService) ValidateSubscription(ctx context.Context, sub *UserSubscription) error {
	if sub.Status == SubscriptionStatusExpired {
		return ErrSubscriptionExpired
	}
	if sub.Status == SubscriptionStatusSuspended {
		return ErrSubscriptionSuspended
	}
	if sub.IsExpired() {
		// 更新状态
		_ = s.userSubRepo.UpdateStatus(ctx, sub.ID, SubscriptionStatusExpired)
		return ErrSubscriptionExpired
	}
	return nil
}
