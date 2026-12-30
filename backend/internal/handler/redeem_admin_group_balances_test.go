//go:build unit || !integration

package handler

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/domain"
	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

type adminGroupBalanceUserRepoStub struct {
	service.UserRepository
	users map[int64]*service.User
}

func (s *adminGroupBalanceUserRepoStub) GetByID(_ context.Context, id int64) (*service.User, error) {
	if u, ok := s.users[id]; ok {
		return u, nil
	}
	return nil, service.ErrUserNotFound
}

type adminGroupBalanceRepoStub struct {
	service.GroupBalanceRepository
	batches []service.GroupBalanceAdminBatch
	err     error
	totals  map[int64]float64
	gotIDs  []int64
}

func (s *adminGroupBalanceRepoStub) AdminLedger(_ context.Context, userID int64) ([]service.GroupBalanceAdminBatch, error) {
	if s.err != nil {
		return nil, s.err
	}
	out := make([]service.GroupBalanceAdminBatch, 0, len(s.batches))
	for _, b := range s.batches {
		if b.GroupID >= 0 {
			out = append(out, b)
		}
	}
	return out, nil
}

func (s *adminGroupBalanceRepoStub) AvailableTotalsByUserIDs(_ context.Context, userIDs []int64) (map[int64]float64, error) {
	s.gotIDs = append([]int64(nil), userIDs...)
	if s.err != nil {
		return nil, s.err
	}
	return s.totals, nil
}

func newAdminGroupBalanceTestRouter(repo *adminGroupBalanceRepoStub, users map[int64]*service.User) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := service.NewRedeemService(nil, &adminGroupBalanceUserRepoStub{users: users}, nil, nil, nil, nil, nil, nil, repo)
	h := NewRedeemHandler(svc)
	r := gin.New()
	r.GET("/admin/users/:id/group-balances", h.GetAdminUserGroupBalances)
	r.POST("/admin/users/group-balances/available", h.GetAdminGroupBalancesAvailable)
	return r
}

func TestGetAdminUserGroupBalancesReturnsFullLedgerWithNonNullSlices(t *testing.T) {
	now := time.Now().UTC().Truncate(time.Second)
	exp := now.Add(time.Hour)
	codeID := int64(88)
	repo := &adminGroupBalanceRepoStub{
		batches: []service.GroupBalanceAdminBatch{
			{ID: 3, GroupID: 10, GroupName: "Claude Base", GroupI18n: domain.GroupI18n{"zh": {Name: "Claude 专属"}}, Platform: "anthropic", GroupAvailable: true, GroupBillingType: "balance", SourceRedeemCodeID: &codeID, SourceCode: "GB-1", Amount: 100, Remaining: 50, Reserved: 5, Available: 45, ExpiresAt: &exp, CreatedAt: now},
			{ID: 4, GroupID: 10, GroupName: "Claude Base", Platform: "anthropic", GroupAvailable: true, GroupBillingType: "balance", SourceCode: "GB-2", Amount: 20, Remaining: 20, Available: 20, CreatedAt: now},
			{ID: 5, GroupID: 20, GroupName: "订阅组", Platform: "openai", GroupAvailable: false, GroupBillingType: "subscription", Amount: 30, Remaining: 5, Available: 0, CreatedAt: now},
		},
	}
	r := newAdminGroupBalanceTestRouter(repo, map[int64]*service.User{42: {ID: 42}})

	req := httptest.NewRequest(http.MethodGet, "/admin/users/42/group-balances", nil)
	req.Header.Set("Accept-Language", "zh")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	require.Equal(t, http.StatusOK, rec.Code)
	var body struct {
		Code int `json:"code"`
		Data struct {
			UserID int64 `json:"user_id"`
			Groups []struct {
				GroupID          int64  `json:"group_id"`
				GroupName        string `json:"group_name"`
				Platform         string `json:"platform"`
				GroupAvailable   bool   `json:"group_available"`
				GroupBillingType string `json:"group_billing_type"`
			} `json:"groups"`
			Batches []map[string]any `json:"batches"`
		} `json:"data"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	require.Equal(t, 0, body.Code)
	require.Equal(t, int64(42), body.Data.UserID)
	require.Len(t, body.Data.Groups, 2)
	require.Equal(t, "Claude 专属", body.Data.Groups[0].GroupName)
	require.Equal(t, "anthropic", body.Data.Groups[0].Platform)
	require.False(t, body.Data.Groups[1].GroupAvailable)
	require.Len(t, body.Data.Batches, 3)
	require.Equal(t, "GB-2", body.Data.Batches[1]["source_code"])
	require.EqualValues(t, 45, body.Data.Batches[0]["available"])

	// 空台账返回 [] 而不是 null
	emptyRepo := &adminGroupBalanceRepoStub{batches: nil}
	rEmpty := newAdminGroupBalanceTestRouter(emptyRepo, map[int64]*service.User{7: {ID: 7}})
	recEmpty := httptest.NewRecorder()
	rEmpty.ServeHTTP(recEmpty, httptest.NewRequest(http.MethodGet, "/admin/users/7/group-balances", nil))
	require.Equal(t, http.StatusOK, recEmpty.Code)
	require.Contains(t, recEmpty.Body.String(), `"groups":[]`)
	require.Contains(t, recEmpty.Body.String(), `"batches":[]`)
}

func TestGetAdminUserGroupBalancesValidationAndMissingUser(t *testing.T) {
	r := newAdminGroupBalanceTestRouter(&adminGroupBalanceRepoStub{}, map[int64]*service.User{})

	for _, path := range []string{"/admin/users/abc/group-balances", "/admin/users/0/group-balances", "/admin/users/-3/group-balances"} {
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		require.Equal(t, http.StatusBadRequest, rec.Code)
	}

	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/admin/users/999/group-balances", nil))
	require.Equal(t, http.StatusNotFound, rec.Code)
}

func TestGetAdminGroupBalancesAvailableBatchValidationAndDedupe(t *testing.T) {
	repo := &adminGroupBalanceRepoStub{totals: map[int64]float64{5: 12.5, 3: 0}}
	r := newAdminGroupBalanceTestRouter(repo, nil)

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/admin/users/group-balances/available", strings.NewReader(`{"user_ids":[5,5,3]}`))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, []int64{5, 3}, repo.gotIDs)
	require.Contains(t, rec.Body.String(), `"user_id":5,"available_balance":12.5`)
	require.Contains(t, rec.Body.String(), `"user_id":3,"available_balance":0`)

	for _, payload := range []string{`{}`, `{"user_ids":[]}`, `{"user_ids":[0]}`, `{"user_ids":[-1]}`, `{`} {
		recBad := httptest.NewRecorder()
		reqBad := httptest.NewRequest(http.MethodPost, "/admin/users/group-balances/available", strings.NewReader(payload))
		reqBad.Header.Set("Content-Type", "application/json")
		r.ServeHTTP(recBad, reqBad)
		require.Equal(t, http.StatusBadRequest, recBad.Code, payload)
	}

	tooMany := make([]string, 501)
	for i := range tooMany {
		tooMany[i] = "1"
	}
	recMany := httptest.NewRecorder()
	reqMany := httptest.NewRequest(http.MethodPost, "/admin/users/group-balances/available", strings.NewReader(`{"user_ids":[`+strings.Join(tooMany, ",")+`]}`))
	reqMany.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(recMany, reqMany)
	require.Equal(t, http.StatusBadRequest, recMany.Code)
}
