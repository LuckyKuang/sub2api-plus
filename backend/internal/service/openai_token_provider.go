package service

import (
	"context"
	"errors"
	"log/slog"
	"math/rand/v2"
	"strings"
	"sync/atomic"
	"time"
)

const (
	openAITokenRefreshSkew    = 3 * time.Minute
	openAITokenCacheSkew      = 5 * time.Minute
	openAILockInitialWait     = 20 * time.Millisecond
	openAILockMaxWait         = 120 * time.Millisecond
	openAILockMaxAttempts     = 5
	openAILockJitterRatio     = 0.2
	openAILockWarnThresholdMs = 250
	// openAITokenForceRefreshWindow is far beyond any token lifetime, so the
	// shared refresh path's NeedsRefresh check becomes unconditional. Used by
	// the upstream-401 same-account recovery.
	openAITokenForceRefreshWindow = 100 * 365 * 24 * time.Hour
)

// OpenAITokenRuntimeMetrics is a snapshot of refresh and lock contention metrics.
type OpenAITokenRuntimeMetrics struct {
	RefreshRequests    int64
	RefreshSuccess     int64
	RefreshFailure     int64
	LockAcquireFailure int64
	LockContention     int64
	LockWaitSamples    int64
	LockWaitTotalMs    int64
	LockWaitHit        int64
	LockWaitMiss       int64
	LastObservedUnixMs int64
}

type openAITokenRuntimeMetricsStore struct {
	refreshRequests    atomic.Int64
	refreshSuccess     atomic.Int64
	refreshFailure     atomic.Int64
	lockAcquireFailure atomic.Int64
	lockContention     atomic.Int64
	lockWaitSamples    atomic.Int64
	lockWaitTotalMs    atomic.Int64
	lockWaitHit        atomic.Int64
	lockWaitMiss       atomic.Int64
	lastObservedUnixMs atomic.Int64
}

func (m *openAITokenRuntimeMetricsStore) snapshot() OpenAITokenRuntimeMetrics {
	if m == nil {
		return OpenAITokenRuntimeMetrics{}
	}
	return OpenAITokenRuntimeMetrics{
		RefreshRequests:    m.refreshRequests.Load(),
		RefreshSuccess:     m.refreshSuccess.Load(),
		RefreshFailure:     m.refreshFailure.Load(),
		LockAcquireFailure: m.lockAcquireFailure.Load(),
		LockContention:     m.lockContention.Load(),
		LockWaitSamples:    m.lockWaitSamples.Load(),
		LockWaitTotalMs:    m.lockWaitTotalMs.Load(),
		LockWaitHit:        m.lockWaitHit.Load(),
		LockWaitMiss:       m.lockWaitMiss.Load(),
		LastObservedUnixMs: m.lastObservedUnixMs.Load(),
	}
}

func (m *openAITokenRuntimeMetricsStore) touchNow() {
	if m == nil {
		return
	}
	m.lastObservedUnixMs.Store(time.Now().UnixMilli())
}

// OpenAITokenCache token cache interface.
type OpenAITokenCache = GeminiTokenCache

// OpenAITokenProvider manages access_token for OpenAI OAuth accounts.
type OpenAITokenProvider struct {
	accountRepo        AccountRepository
	tokenCache         OpenAITokenCache
	openAIOAuthService *OpenAIOAuthService
	runtimeBlocker     AccountRuntimeBlocker
	metrics            *openAITokenRuntimeMetricsStore
	refreshAPI         *OAuthRefreshAPI
	executor           OAuthRefreshExecutor
	refreshPolicy      ProviderRefreshPolicy
}

func NewOpenAITokenProvider(
	accountRepo AccountRepository,
	tokenCache OpenAITokenCache,
	openAIOAuthService *OpenAIOAuthService,
) *OpenAITokenProvider {
	return &OpenAITokenProvider{
		accountRepo:        accountRepo,
		tokenCache:         tokenCache,
		openAIOAuthService: openAIOAuthService,
		metrics:            &openAITokenRuntimeMetricsStore{},
		refreshPolicy:      OpenAIProviderRefreshPolicy(),
	}
}

// SetRefreshAPI injects unified OAuth refresh API and executor.
func (p *OpenAITokenProvider) SetRefreshAPI(api *OAuthRefreshAPI, executor OAuthRefreshExecutor) {
	p.refreshAPI = api
	p.executor = executor
}

// SetRefreshPolicy injects caller-side refresh policy.
func (p *OpenAITokenProvider) SetRefreshPolicy(policy ProviderRefreshPolicy) {
	p.refreshPolicy = policy
}

func (p *OpenAITokenProvider) SetAccountRuntimeBlocker(blocker AccountRuntimeBlocker) {
	p.runtimeBlocker = blocker
}

func (p *OpenAITokenProvider) SnapshotRuntimeMetrics() OpenAITokenRuntimeMetrics {
	if p == nil {
		return OpenAITokenRuntimeMetrics{}
	}
	p.ensureMetrics()
	return p.metrics.snapshot()
}

func (p *OpenAITokenProvider) ensureMetrics() {
	if p != nil && p.metrics == nil {
		p.metrics = &openAITokenRuntimeMetricsStore{}
	}
}

// GetAccessToken returns a valid access_token.
func (p *OpenAITokenProvider) GetAccessToken(ctx context.Context, account *Account) (token string, tokenErr error) {
	concurrentEvidence := false
	defer func() {
		if tokenErr == nil && !concurrentEvidence {
			recordRequestCredentialOwner(ctx, account, token)
		}
	}()
	p.ensureMetrics()
	if account == nil {
		return "", errors.New("account is nil")
	}
	if account.Platform != PlatformOpenAI || account.Type != AccountTypeOAuth {
		return "", errors.New("not an openai oauth account")
	}

	cacheKey := OpenAITokenCacheKey(account)
	quotaOwner := openAIQuotaTokenOwnerFromContext(ctx)
	acceptCachedToken := func(token string) bool {
		// The cache key identifies a row, so a quota snapshot may only use a
		// cached token already proven to belong to its captured grant.
		return strings.TrimSpace(token) != "" && (quotaOwner == nil || token == account.GetOpenAIAccessToken())
	}

	// 1) Try cache first.
	if p.tokenCache != nil {
		if token, err := p.tokenCache.GetAccessToken(ctx, cacheKey); err == nil && acceptCachedToken(token) {
			slog.Debug("openai_token_cache_hit", "account_id", account.ID)
			if p.accountRepo != nil && strings.TrimSpace(token) != strings.TrimSpace(account.GetOpenAIAccessToken()) {
				concurrentEvidence = true
				return p.concurrentRefreshToken(ctx, account, token)
			}
			return token, nil
		} else if err != nil {
			slog.Warn("openai_token_cache_get_failed", "account_id", account.ID, "error", err)
		}
	}

	slog.Debug("openai_token_cache_miss", "account_id", account.ID)

	// 2) Refresh if needed (pre-expiry skew).
	expiresAt := account.GetCredentialAsTime("expires_at")
	needsRefresh := !account.IsOpenAIPersonalAccessToken() && (expiresAt == nil || time.Until(*expiresAt) <= openAITokenRefreshSkew)
	if needsRefresh && strings.TrimSpace(account.GetOpenAIRefreshToken()) == "" {
		if expiresAt != nil && !time.Now().Before(*expiresAt) {
			const reason = "openai access_token expired and refresh_token is missing"
			// 永久故障：缺失 refresh_token 时账号无法自愈，必须立即从调度池剔除，
			// 否则会被反复选中、每次都在 token 阶段直接返回错误，对用户呈现持续 502。
			if err := p.disableAccountMissingRefreshToken(ctx, account, reason); err != nil {
				return "", NewProviderCredentialFailure("credential_state_unavailable", err)
			}
			return "", NewAccountCredentialFailure("account_credential_expired", errors.New(reason))
		}
		needsRefresh = false
	}
	refreshFailed := false

	if needsRefresh && p.refreshAPI != nil && p.executor != nil {
		p.metrics.refreshRequests.Add(1)
		p.metrics.touchNow()

		result, err := p.refreshAPI.RefreshIfNeeded(ctx, account, p.executor, openAITokenRefreshSkew)
		if err != nil {
			var failure *CredentialFailureError
			if errors.As(err, &failure) || errors.Is(err, errOpenAIQuotaTokenOwnerChanged) || p.refreshPolicy.OnRefreshError == ProviderRefreshErrorReturn || ctx.Err() != nil {
				return "", err
			}
			slog.Warn("openai_token_refresh_failed", "account_id", account.ID, "error", err)
			p.metrics.refreshFailure.Add(1)
			refreshFailed = true
		} else if result.LockHeld {
			if p.refreshPolicy.OnLockHeld == ProviderLockHeldWaitForCache {
				p.metrics.lockContention.Add(1)
				p.metrics.touchNow()
				token, waitErr := p.waitForTokenAfterLockRace(ctx, cacheKey)
				if waitErr != nil {
					return "", waitErr
				}
				if acceptCachedToken(token) {
					if quotaOwner != nil {
						if err := quotaOwner.validateRepository(ctx, p.accountRepo, account.ID); err != nil {
							return "", err
						}
					}
					slog.Debug("openai_token_cache_hit_after_wait", "account_id", account.ID)
					concurrentEvidence = true
					return p.concurrentRefreshToken(ctx, account, token)
				}
			}
		} else if result.Refreshed {
			if quotaOwner != nil {
				if err := quotaOwner.validate(result.Account); err != nil {
					return "", err
				}
			}
			p.metrics.refreshSuccess.Add(1)
			account = result.Account
			expiresAt = account.GetCredentialAsTime("expires_at")
		} else {
			if quotaOwner != nil {
				if err := quotaOwner.validate(result.Account); err != nil {
					return "", err
				}
			}
			account = result.Account
			expiresAt = account.GetCredentialAsTime("expires_at")
		}
	} else if needsRefresh && p.tokenCache != nil {
		// Backward-compatible test path when refreshAPI is not injected.
		p.metrics.refreshRequests.Add(1)
		p.metrics.touchNow()
		locked, lockErr := p.tokenCache.AcquireRefreshLock(ctx, cacheKey, 30*time.Second)
		if lockErr == nil && locked {
			defer func() { _ = p.tokenCache.ReleaseRefreshLock(ctx, cacheKey) }()
		} else if lockErr != nil {
			p.metrics.lockAcquireFailure.Add(1)
			p.metrics.touchNow()
			slog.Warn("openai_token_lock_failed", "account_id", account.ID, "error", lockErr)
		} else {
			p.metrics.lockContention.Add(1)
			p.metrics.touchNow()
			token, waitErr := p.waitForTokenAfterLockRace(ctx, cacheKey)
			if waitErr != nil {
				return "", waitErr
			}
			if acceptCachedToken(token) {
				if quotaOwner != nil {
					if err := quotaOwner.validateRepository(ctx, p.accountRepo, account.ID); err != nil {
						return "", err
					}
				}
				slog.Debug("openai_token_cache_hit_after_wait", "account_id", account.ID)
				concurrentEvidence = true
				return p.concurrentRefreshToken(ctx, account, token)
			}
		}
	}

	accessToken := account.GetCredential("access_token")
	if strings.TrimSpace(accessToken) == "" {
		return "", errors.New("access_token not found in credentials")
	}

	// 3) Populate cache with TTL.
	if p.tokenCache != nil {
		latestAccount, isStale := CheckTokenVersion(ctx, account, p.accountRepo)
		if quotaOwner != nil {
			if err := quotaOwner.validate(latestAccount); err != nil {
				return "", err
			}
		}
		if isStale && latestAccount != nil {
			if !sameOpenAIRefreshOwner(account, latestAccount) {
				return "", NewProviderCredentialFailure("openai_oauth_owner_changed", nil)
			}
			slog.Debug("openai_token_version_stale_use_latest", "account_id", account.ID)
			account = latestAccount
			accessToken = latestAccount.GetOpenAIAccessToken()
			if strings.TrimSpace(accessToken) == "" {
				return "", errors.New("access_token not found after version check")
			}
		} else {
			ttl := 30 * time.Minute
			if refreshFailed {
				if p.refreshPolicy.FailureTTL > 0 {
					ttl = p.refreshPolicy.FailureTTL
				} else {
					ttl = time.Minute
				}
				slog.Debug("openai_token_cache_short_ttl", "account_id", account.ID, "reason", "refresh_failed")
			} else if expiresAt != nil {
				until := time.Until(*expiresAt)
				switch {
				case until > openAITokenCacheSkew:
					ttl = until - openAITokenCacheSkew
				case until > 0:
					ttl = until
				default:
					ttl = time.Minute
				}
			}
			if err := p.tokenCache.SetAccessToken(ctx, cacheKey, accessToken, ttl); err != nil {
				slog.Warn("openai_token_cache_set_failed", "account_id", account.ID, "error", err)
			}
		}
	}

	return accessToken, nil
}

// ForceRefreshToken performs a same-account credential recovery for the
// upstream-401 path: it drops the cached access token and refreshes the
// credential even when the stored token is not near expiry (the upstream
// rejected it, e.g. after server-side revocation). Returns the new access
// token. When another worker holds the refresh lock, the token it commits is
// awaited from the cache instead. When the shared refresh path decides that no
// refresh is necessary, the recovery fails instead of replaying the credential
// the upstream just rejected.
// rejectedToken is the exact bearer used on the failed attempt, which can
// differ from the account-selection snapshot after a concurrent refresh.
func (p *OpenAITokenProvider) ForceRefreshToken(ctx context.Context, account *Account, rejectedToken string) (string, error) {
	p.ensureMetrics()
	if p == nil {
		return "", errors.New("openai token provider is nil")
	}
	if account == nil {
		return "", errors.New("account is nil")
	}
	if account.Platform != PlatformOpenAI || account.Type != AccountTypeOAuth {
		return "", errors.New("not an openai oauth account")
	}
	if account.IsOpenAIPersonalAccessToken() {
		return "", errors.New("personal access tokens have no refresh lifecycle")
	}
	if strings.TrimSpace(account.GetOpenAIRefreshToken()) == "" {
		return "", errors.New("no refresh token available")
	}
	if p.refreshAPI == nil || p.executor == nil {
		return "", errors.New("token refresh is not configured")
	}
	cacheKey := OpenAITokenCacheKey(account)
	rejectedToken = strings.TrimSpace(rejectedToken)
	// The upstream rejected the cached credential; never replay it.
	if p.tokenCache != nil {
		if err := p.tokenCache.DeleteAccessToken(ctx, cacheKey); err != nil {
			slog.Warn("openai_token_force_refresh_cache_delete_failed", "account_id", account.ID, "error", err)
		}
	}
	p.metrics.refreshRequests.Add(1)
	p.metrics.touchNow()
	// A window far beyond any token lifetime makes NeedsRefresh unconditional,
	// turning the shared refresh path into a force refresh.
	result, err := p.refreshAPI.RefreshIfNeeded(ctx, account, p.executor, openAITokenForceRefreshWindow)
	if err != nil {
		p.metrics.refreshFailure.Add(1)
		return "", err
	}
	if result != nil && result.LockHeld {
		token, waitErr := p.waitForTokenAfterLockRace(ctx, cacheKey)
		if waitErr != nil {
			return "", waitErr
		}
		if strings.TrimSpace(token) == "" || strings.TrimSpace(token) == rejectedToken {
			return "", errors.New("concurrent refresh committed no token")
		}
		p.metrics.refreshSuccess.Add(1)
		return p.concurrentRefreshToken(ctx, account, token)
	}
	if result == nil || result.Account == nil {
		return "", errors.New("token refresh returned no account")
	}
	token := strings.TrimSpace(result.Account.GetOpenAIAccessToken())
	if token == rejectedToken {
		// The shared refresh path decided no refresh was necessary (e.g. the
		// account carries no expires_at, so the window comparison is skipped).
		// Retrying with that token would replay the credential the upstream
		// just rejected, so report the recovery as failed and let the caller
		// fail over instead.
		return "", errors.New("credential was not refreshed; refusing to retry with the rejected token")
	}
	if token == "" {
		return "", errors.New("refreshed account has no access token")
	}
	p.metrics.refreshSuccess.Add(1)
	recordRequestCredentialOwner(ctx, result.Account, token)
	return token, nil
}

// A lock winner may have refreshed after account ownership or proxy changed.
// Verify its durable grant before a waiting request uses the cached token.
func (p *OpenAITokenProvider) concurrentRefreshToken(ctx context.Context, selected *Account, token string) (string, error) {
	if p.accountRepo == nil {
		return "", NewProviderCredentialFailure("openai_oauth_state_unavailable", nil)
	}
	current, err := p.accountRepo.GetByID(ctx, selected.ID)
	if err != nil || !sameOpenAIRefreshOwner(selected, current) {
		return "", NewProviderCredentialFailure("openai_oauth_owner_changed", err)
	}
	if strings.TrimSpace(token) != strings.TrimSpace(current.GetOpenAIAccessToken()) {
		return "", NewProviderCredentialFailure("openai_oauth_cache_conflict", nil)
	}
	recordRequestCredentialOwner(ctx, current, token)
	return token, nil
}

// disableAccountMissingRefreshToken 在请求路径上发现 OpenAI OAuth 账号
// 凭证已过期且 refresh_token 缺失时，将账号标记为 error 状态。
// 这是一种永久性故障：仅靠后续请求或 TokenRefreshService 不会自愈
// （NeedsRefresh 也会因 refresh_token 为空直接跳过），
// 必须主动剔除以避免账号被持续选中导致用户端反复 502。
// 使用有界请求 context；条件写入不会覆盖并发刷新或重新授权。
func (p *OpenAITokenProvider) disableAccountMissingRefreshToken(ctx context.Context, account *Account, reason string) error {
	if p == nil || p.accountRepo == nil || account == nil {
		return nil
	}
	repo, ok := p.accountRepo.(credentialFailureRepository)
	if !ok {
		return errors.New("conditional credential repository is unavailable")
	}
	bgCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	applied, err := repo.SetCredentialErrorIfUnchanged(bgCtx, account, reason)
	if err != nil {
		slog.Warn("openai_token_provider.set_error_failed",
			"account_id", account.ID,
			"error", err,
		)
		return err
	}
	if !applied {
		return nil
	}
	if p.runtimeBlocker != nil {
		p.runtimeBlocker.BlockAccountScheduling(account, time.Time{}, "missing_refresh_token")
	}
	p.evictAccessToken(bgCtx, account)
	slog.Warn("openai_token_provider.account_disabled_missing_refresh_token",
		"account_id", account.ID,
		"reason", reason,
	)
	return nil
}

func (p *OpenAITokenProvider) blockAccountScheduling(account *Account, reason string) {
	if p.runtimeBlocker != nil {
		p.runtimeBlocker.BlockAccountScheduling(account, time.Time{}, reason)
	}
}

func (p *OpenAITokenProvider) evictAccessToken(ctx context.Context, account *Account) {
	if p.tokenCache != nil {
		if err := p.tokenCache.DeleteAccessToken(ctx, OpenAITokenCacheKey(account)); err != nil {
			slog.Warn("openai_token_provider.cache_delete_failed", "account_id", account.ID, "error", err)
		}
	}
}

func (p *OpenAITokenProvider) waitForTokenAfterLockRace(ctx context.Context, cacheKey string) (string, error) {
	wait := openAILockInitialWait
	totalWaitMs := int64(0)
	for i := 0; i < openAILockMaxAttempts; i++ {
		actualWait := jitterLockWait(wait)
		timer := time.NewTimer(actualWait)
		select {
		case <-ctx.Done():
			if !timer.Stop() {
				select {
				case <-timer.C:
				default:
				}
			}
			return "", ctx.Err()
		case <-timer.C:
		}

		waitMs := actualWait.Milliseconds()
		if waitMs < 0 {
			waitMs = 0
		}
		totalWaitMs += waitMs
		p.metrics.lockWaitSamples.Add(1)
		p.metrics.lockWaitTotalMs.Add(waitMs)
		p.metrics.touchNow()

		token, err := p.tokenCache.GetAccessToken(ctx, cacheKey)
		if err == nil && strings.TrimSpace(token) != "" {
			p.metrics.lockWaitHit.Add(1)
			if totalWaitMs >= openAILockWarnThresholdMs {
				slog.Warn("openai_token_lock_wait_high", "wait_ms", totalWaitMs, "attempts", i+1)
			}
			return token, nil
		}

		if wait < openAILockMaxWait {
			wait *= 2
			if wait > openAILockMaxWait {
				wait = openAILockMaxWait
			}
		}
	}

	p.metrics.lockWaitMiss.Add(1)
	if totalWaitMs >= openAILockWarnThresholdMs {
		slog.Warn("openai_token_lock_wait_high", "wait_ms", totalWaitMs, "attempts", openAILockMaxAttempts)
	}
	return "", nil
}

func jitterLockWait(base time.Duration) time.Duration {
	if base <= 0 {
		return 0
	}
	minFactor := 1 - openAILockJitterRatio
	maxFactor := 1 + openAILockJitterRatio
	factor := minFactor + rand.Float64()*(maxFactor-minFactor)
	return time.Duration(float64(base) * factor)
}
