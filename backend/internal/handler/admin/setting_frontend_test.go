//go:build unit

package admin

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/frontendflavor"
	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

type frontendHandlerRepoStub struct {
	values map[string]string
}

func (s *frontendHandlerRepoStub) Get(_ context.Context, key string) (*service.Setting, error) {
	value, ok := s.values[key]
	if !ok {
		return nil, service.ErrSettingNotFound
	}
	return &service.Setting{Key: key, Value: value}, nil
}
func (s *frontendHandlerRepoStub) GetValue(_ context.Context, key string) (string, error) {
	value, ok := s.values[key]
	if !ok {
		return "", service.ErrSettingNotFound
	}
	return value, nil
}
func (s *frontendHandlerRepoStub) Set(_ context.Context, key, value string) error {
	s.values[key] = value
	return nil
}
func (s *frontendHandlerRepoStub) GetMultiple(context.Context, []string) (map[string]string, error) {
	panic("unexpected GetMultiple")
}
func (s *frontendHandlerRepoStub) SetMultiple(context.Context, map[string]string) error {
	panic("unexpected SetMultiple")
}
func (s *frontendHandlerRepoStub) GetAll(context.Context) (map[string]string, error) {
	panic("unexpected GetAll")
}
func (s *frontendHandlerRepoStub) Delete(context.Context, string) error {
	panic("unexpected Delete")
}

type frontendHandlerEnvelope struct {
	Code int `json:"code"`
	Data struct {
		DefaultFrontend    string   `json:"default_frontend"`
		OverrideFrontend   string   `json:"override_frontend"`
		EffectiveFrontend  string   `json:"effective_frontend"`
		AvailableFrontends []string `json:"available_frontends"`
	} `json:"data"`
}

func newFrontendHandlerRouter() (*gin.Engine, *frontendHandlerRepoStub) {
	repo := &frontendHandlerRepoStub{values: map[string]string{}}
	svc := service.NewSettingService(repo, nil)
	handler := NewSettingHandler(svc, nil, nil, nil, nil, nil, nil)
	router := gin.New()
	router.GET("/api/v1/admin/settings/frontend", handler.GetFrontendSelection)
	router.POST("/api/v1/admin/settings/frontend/preference", handler.SetFrontendPreference)
	router.PUT("/api/v1/admin/settings/frontend/default", handler.SetFrontendDefault)
	return router, repo
}

func frontendRequest(t *testing.T, router http.Handler, method, path, body string, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, bytes.NewBufferString(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	for key, value := range headers {
		req.Header.Set(key, value)
	}
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	return w
}

func decodeFrontendEnvelope(t *testing.T, w *httptest.ResponseRecorder) frontendHandlerEnvelope {
	t.Helper()
	var envelope frontendHandlerEnvelope
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &envelope))
	require.Zero(t, envelope.Code)
	return envelope
}

func TestFrontendHandlerSelectionAndPreferenceCookie(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router, _ := newFrontendHandlerRouter()

	initial := decodeFrontendEnvelope(t, frontendRequest(t, router, http.MethodGet, "/api/v1/admin/settings/frontend", "", nil))
	require.Equal(t, frontendflavor.React, initial.Data.DefaultFrontend)
	require.Empty(t, initial.Data.OverrideFrontend)
	require.Equal(t, frontendflavor.React, initial.Data.EffectiveFrontend)
	require.Equal(t, []string{frontendflavor.Vue, frontendflavor.React}, initial.Data.AvailableFrontends)

	w := frontendRequest(t, router, http.MethodPost, "/api/v1/admin/settings/frontend/preference", `{"frontend":"react"}`, map[string]string{"X-Forwarded-Proto": "https"})
	require.Equal(t, http.StatusOK, w.Code)
	cookies := w.Result().Cookies()
	require.Len(t, cookies, 1)
	cookie := cookies[0]
	require.Equal(t, frontendflavor.CookieName, cookie.Name)
	require.Equal(t, frontendflavor.React, cookie.Value)
	require.Equal(t, "/", cookie.Path)
	require.True(t, cookie.HttpOnly)
	require.True(t, cookie.Secure)
	require.Equal(t, http.SameSiteLaxMode, cookie.SameSite)
	require.Positive(t, cookie.MaxAge)
	require.Equal(t, frontendflavor.React, decodeFrontendEnvelope(t, w).Data.EffectiveFrontend)

	w = frontendRequest(t, router, http.MethodPost, "/api/v1/admin/settings/frontend/preference", `{"frontend":"default"}`, nil)
	require.Equal(t, http.StatusOK, w.Code)
	cookies = w.Result().Cookies()
	require.Len(t, cookies, 1)
	require.Equal(t, "", cookies[0].Value)
	require.Negative(t, cookies[0].MaxAge)
}

func TestFrontendHandlerIgnoresLegacyFrontendCookie(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router, _ := newFrontendHandlerRouter()

	req := httptest.NewRequest(http.MethodGet, "/api/v1/admin/settings/frontend", nil)
	req.AddCookie(&http.Cookie{Name: "sub2api_frontend", Value: frontendflavor.Vue})
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)

	selection := decodeFrontendEnvelope(t, w)
	require.Empty(t, selection.Data.OverrideFrontend)
	require.Equal(t, frontendflavor.React, selection.Data.EffectiveFrontend)
}

func TestFrontendHandlerGlobalDefaultAndValidation(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router, repo := newFrontendHandlerRouter()

	w := frontendRequest(t, router, http.MethodPut, "/api/v1/admin/settings/frontend/default", `{"frontend":"react"}`, nil)
	require.Equal(t, http.StatusOK, w.Code)
	require.Equal(t, frontendflavor.React, repo.values[service.SettingKeyFrontendDefault])
	require.Equal(t, frontendflavor.React, decodeFrontendEnvelope(t, w).Data.EffectiveFrontend)

	for _, tc := range []struct{ method, path, body string }{
		{http.MethodPost, "/api/v1/admin/settings/frontend/preference", `{"frontend":"svelte"}`},
		{http.MethodPut, "/api/v1/admin/settings/frontend/default", `{"frontend":"default"}`},
		{http.MethodPut, "/api/v1/admin/settings/frontend/default", `{}`},
	} {
		w := frontendRequest(t, router, tc.method, tc.path, tc.body, nil)
		require.Equal(t, http.StatusBadRequest, w.Code, tc.body)
	}
	require.Equal(t, frontendflavor.React, repo.values[service.SettingKeyFrontendDefault])
}

func TestFrontendHandlerAllowsExplicitVueRollback(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router, repo := newFrontendHandlerRouter()

	w := frontendRequest(t, router, http.MethodPut, "/api/v1/admin/settings/frontend/default", `{"frontend":"vue"}`, nil)
	require.Equal(t, http.StatusOK, w.Code)
	require.Equal(t, frontendflavor.Vue, repo.values[service.SettingKeyFrontendDefault])
	require.Equal(t, frontendflavor.Vue, decodeFrontendEnvelope(t, w).Data.EffectiveFrontend)
}
