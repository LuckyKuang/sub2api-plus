//go:build unit

package middleware

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

type groupBalanceEligibilityRepoStub struct {
	available float64
	err       error
	calls     int
}

func (s *groupBalanceEligibilityRepoStub) IssueGrant(context.Context, *service.GroupBalanceGrant) (*service.GroupBalanceGrant, error) {
	return nil, errors.New("unexpected IssueGrant")
}

func (s *groupBalanceEligibilityRepoStub) Available(context.Context, int64, int64) (float64, error) {
	s.calls++
	return s.available, s.err
}

func (s *groupBalanceEligibilityRepoStub) Summaries(context.Context, int64) ([]service.GroupBalanceSummary, error) {
	return nil, errors.New("unexpected Summaries")
}

func (s *groupBalanceEligibilityRepoStub) Reserve(context.Context, service.GroupBalanceReserveParams) (float64, error) {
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

func (s *groupBalanceEligibilityRepoStub) AdminLedger(context.Context, int64) ([]service.GroupBalanceAdminBatch, error) {
	return nil, errors.New("unexpected AdminLedger")
}

func (s *groupBalanceEligibilityRepoStub) AvailableTotalsByUserIDs(context.Context, []int64) (map[int64]float64, error) {
	return nil, errors.New("unexpected AvailableTotalsByUserIDs")
}

func newGroupBalanceAuthService(t *testing.T, repo service.APIKeyRepository, balanceRepo service.GroupBalanceRepository) *service.APIKeyService {
	t.Helper()
	cfg := &config.Config{}
	billing := service.NewBillingCacheService(nil, nil, nil, nil, nil, nil, cfg, nil, balanceRepo)
	t.Cleanup(billing.Stop)
	svc := service.NewAPIKeyService(repo, nil, nil, nil, nil, nil, cfg)
	svc.SetBillingCacheService(billing)
	return svc
}

func groupBalanceAuthFixture(user *service.User, group *service.Group) (*service.APIKey, *stubApiKeyRepo) {
	apiKey := &service.APIKey{
		ID:      201,
		UserID:  user.ID,
		Key:     "sk-group-balance",
		Status:  service.StatusActive,
		User:    user,
		GroupID: &group.ID,
		Group:   group,
	}
	repo := &stubApiKeyRepo{getByKey: func(_ context.Context, key string) (*service.APIKey, error) {
		if key != apiKey.Key {
			return nil, service.ErrAPIKeyNotFound
		}
		clone := *apiKey
		userClone := *user
		clone.User = &userClone
		return &clone, nil
	}}
	return apiKey, repo
}

func TestAPIKeyAuthAllowsGroupBalanceWhenGeneralBalanceIsZero(t *testing.T) {
	gin.SetMode(gin.TestMode)
	user := &service.User{ID: 10, Role: service.RoleUser, Status: service.StatusActive, Balance: 0, Concurrency: 3}
	group := &service.Group{ID: 42, Status: service.StatusActive, SubscriptionType: service.SubscriptionTypeStandard}
	apiKey, repo := groupBalanceAuthFixture(user, group)
	balanceRepo := &groupBalanceEligibilityRepoStub{available: 5}
	cfg := &config.Config{RunMode: config.RunModeStandard}
	router := newAuthTestRouter(newGroupBalanceAuthService(t, repo, balanceRepo), nil, cfg)

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/t", nil)
	req.Header.Set("x-api-key", apiKey.Key)
	router.ServeHTTP(w, req)

	require.Equal(t, http.StatusOK, w.Code)
	require.Equal(t, 1, balanceRepo.calls)
}

func TestAPIKeyAuthRejectsZeroGeneralBalanceWithoutGroupBalance(t *testing.T) {
	gin.SetMode(gin.TestMode)
	user := &service.User{ID: 10, Role: service.RoleUser, Status: service.StatusActive, Balance: 0, Concurrency: 3}
	group := &service.Group{ID: 42, Status: service.StatusActive, SubscriptionType: service.SubscriptionTypeStandard}
	apiKey, repo := groupBalanceAuthFixture(user, group)
	balanceRepo := &groupBalanceEligibilityRepoStub{available: 0}
	cfg := &config.Config{RunMode: config.RunModeStandard}
	router := newAuthTestRouter(newGroupBalanceAuthService(t, repo, balanceRepo), nil, cfg)

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/t", nil)
	req.Header.Set("x-api-key", apiKey.Key)
	router.ServeHTTP(w, req)

	require.Equal(t, http.StatusForbidden, w.Code)
	requireAPIKeyAuthError(t, w, "INSUFFICIENT_BALANCE", "Insufficient account balance")
}

func TestAPIKeyAuthSkipsGroupBalanceWhenGeneralBalanceCovers(t *testing.T) {
	gin.SetMode(gin.TestMode)
	user := &service.User{ID: 10, Role: service.RoleUser, Status: service.StatusActive, Balance: 5, Concurrency: 3}
	group := &service.Group{ID: 42, Status: service.StatusActive, SubscriptionType: service.SubscriptionTypeStandard}
	apiKey, repo := groupBalanceAuthFixture(user, group)
	balanceRepo := &groupBalanceEligibilityRepoStub{available: 5}
	cfg := &config.Config{RunMode: config.RunModeStandard}
	router := newAuthTestRouter(newGroupBalanceAuthService(t, repo, balanceRepo), nil, cfg)

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/t", nil)
	req.Header.Set("x-api-key", apiKey.Key)
	router.ServeHTTP(w, req)

	require.Equal(t, http.StatusOK, w.Code)
	require.Zero(t, balanceRepo.calls)
}

func TestAPIKeyAuthRejectsGroupBalanceForSubscriptionGroup(t *testing.T) {
	gin.SetMode(gin.TestMode)
	user := &service.User{ID: 10, Role: service.RoleUser, Status: service.StatusActive, Balance: 0, Concurrency: 3}
	group := &service.Group{ID: 42, Status: service.StatusActive, SubscriptionType: service.SubscriptionTypeSubscription}
	apiKey, repo := groupBalanceAuthFixture(user, group)
	balanceRepo := &groupBalanceEligibilityRepoStub{available: 5}
	cfg := &config.Config{RunMode: config.RunModeStandard}
	router := newAuthTestRouter(newGroupBalanceAuthService(t, repo, balanceRepo), nil, cfg)

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/t", nil)
	req.Header.Set("x-api-key", apiKey.Key)
	router.ServeHTTP(w, req)

	require.Equal(t, http.StatusForbidden, w.Code)
	require.Zero(t, balanceRepo.calls)
}

func TestAPIKeyAuthRejectsWhenGroupBalanceLookupFails(t *testing.T) {
	gin.SetMode(gin.TestMode)
	user := &service.User{ID: 10, Role: service.RoleUser, Status: service.StatusActive, Balance: 0, Concurrency: 3}
	group := &service.Group{ID: 42, Status: service.StatusActive, SubscriptionType: service.SubscriptionTypeStandard}
	apiKey, repo := groupBalanceAuthFixture(user, group)
	balanceRepo := &groupBalanceEligibilityRepoStub{err: errors.New("database unavailable")}
	cfg := &config.Config{RunMode: config.RunModeStandard}
	router := newAuthTestRouter(newGroupBalanceAuthService(t, repo, balanceRepo), nil, cfg)

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/t", nil)
	req.Header.Set("x-api-key", apiKey.Key)
	router.ServeHTTP(w, req)

	require.Equal(t, http.StatusForbidden, w.Code)
	requireAPIKeyAuthError(t, w, "INSUFFICIENT_BALANCE", "Insufficient account balance")
}

func TestGoogleAPIKeyAuthAllowsGroupBalanceWhenGeneralBalanceIsZero(t *testing.T) {
	gin.SetMode(gin.TestMode)
	user := &service.User{ID: 10, Role: service.RoleUser, Status: service.StatusActive, Balance: 0, Concurrency: 3}
	group := &service.Group{ID: 42, Status: service.StatusActive, SubscriptionType: service.SubscriptionTypeStandard}
	apiKey, repo := groupBalanceAuthFixture(user, group)
	balanceRepo := &groupBalanceEligibilityRepoStub{available: 5}
	cfg := &config.Config{RunMode: config.RunModeStandard}
	apiKeyService := newGroupBalanceAuthService(t, repo, balanceRepo)
	r := gin.New()
	r.Use(APIKeyAuthWithSubscriptionGoogle(apiKeyService, nil, cfg))
	r.GET("/v1beta/test", func(c *gin.Context) { c.JSON(http.StatusOK, gin.H{"ok": true}) })

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/v1beta/test", nil)
	req.Header.Set("Authorization", "Bearer "+apiKey.Key)
	r.ServeHTTP(rec, req)

	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, 1, balanceRepo.calls)
}
