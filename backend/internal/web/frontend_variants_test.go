//go:build embed

package web

import (
	"context"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/frontendflavor"
	"github.com/LuckyKuang/sub2api-plus/internal/server/middleware"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

type frontendSelectionProvider struct {
	defaultFlavor string
	called        int
}

func (p *frontendSelectionProvider) GetPublicSettingsForInjection(context.Context) (any, error) {
	p.called++
	return map[string]string{"site_name": "Gateway"}, nil
}

func (p *frontendSelectionProvider) GetFrontendDefault(context.Context) string {
	return p.defaultFlavor
}

func frontendRouter(server *FrontendServer) *gin.Engine {
	router := gin.New()
	router.Use(func(c *gin.Context) {
		c.Set(middleware.CSPNonceKey, "frontend-test-nonce")
		c.Next()
	})
	router.Use(server.Middleware())
	return router
}

func frontendGetWithCookieName(router http.Handler, path, cookieName, cookie string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodGet, path, nil)
	if cookie != "" {
		req.AddCookie(&http.Cookie{Name: cookieName, Value: cookie})
	}
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	return w
}

func frontendGet(router http.Handler, path, cookie string) *httptest.ResponseRecorder {
	return frontendGetWithCookieName(router, path, frontendflavor.CookieName, cookie)
}

func TestFrontendVariantIgnoresLegacyFrontendCookie(t *testing.T) {
	gin.SetMode(gin.TestMode)
	provider := &frontendSelectionProvider{defaultFlavor: frontendflavor.React}
	server, err := NewFrontendServer(provider)
	require.NoError(t, err)

	w := frontendGetWithCookieName(frontendRouter(server), "/keys", "sub2api_frontend", frontendflavor.Vue)
	require.Equal(t, http.StatusOK, w.Code)
	require.Equal(t, frontendflavor.React, w.Header().Get("X-Frontend-Flavor"))
	require.Contains(t, w.Body.String(), "data-product-ui")
}

func TestFrontendVariantSelectionPriority(t *testing.T) {
	gin.SetMode(gin.TestMode)
	for _, tc := range []struct {
		name          string
		defaultFlavor string
		cookie        string
		want          string
	}{
		{name: "vue_default", defaultFlavor: frontendflavor.Vue, want: frontendflavor.Vue},
		{name: "react_default", defaultFlavor: frontendflavor.React, want: frontendflavor.React},
		{name: "cookie_overrides_default", defaultFlavor: frontendflavor.React, cookie: frontendflavor.Vue, want: frontendflavor.Vue},
		{name: "react_cookie", defaultFlavor: frontendflavor.Vue, cookie: frontendflavor.React, want: frontendflavor.React},
		{name: "invalid_cookie_uses_default", defaultFlavor: frontendflavor.React, cookie: "svelte", want: frontendflavor.React},
		{name: "invalid_default_uses_react", defaultFlavor: "svelte", want: frontendflavor.React},
	} {
		t.Run(tc.name, func(t *testing.T) {
			provider := &frontendSelectionProvider{defaultFlavor: tc.defaultFlavor}
			server, err := NewFrontendServer(provider)
			require.NoError(t, err)
			w := frontendGet(frontendRouter(server), "/keys", tc.cookie)
			require.Equal(t, http.StatusOK, w.Code)
			require.Equal(t, tc.want, w.Header().Get("X-Frontend-Flavor"))
			require.Contains(t, strings.ToLower(w.Header().Get("Vary")), "cookie")
			if tc.want == frontendflavor.React {
				require.Contains(t, w.Body.String(), "data-product-ui")
			} else {
				require.NotContains(t, w.Body.String(), "data-product-ui")
			}
		})
	}
}

func TestFrontendVariantAssetIsolationAndFallback(t *testing.T) {
	gin.SetMode(gin.TestMode)
	provider := &frontendSelectionProvider{defaultFlavor: frontendflavor.Vue}
	server, err := NewFrontendServer(provider)
	require.NoError(t, err)
	router := frontendRouter(server)

	entries, err := fs.ReadDir(server.variants[frontendflavor.React].fs, "assets")
	require.NoError(t, err)
	assetPath := ""
	for _, entry := range entries {
		candidate := "assets/" + entry.Name()
		if !entry.IsDir() && isFingerprintedEmbeddedAssetPath(candidate) {
			assetPath = candidate
			break
		}
	}
	require.NotEmpty(t, assetPath)
	w := frontendGet(router, "/__frontend/react/"+assetPath, "")
	require.Equal(t, http.StatusOK, w.Code)
	require.Equal(t, frontendflavor.React, w.Header().Get("X-Frontend-Flavor"))
	require.Equal(t, staticAssetsCacheControl, w.Header().Get("Cache-Control"))

	w = frontendGet(router, "/__frontend/react/", frontendflavor.Vue)
	require.Equal(t, http.StatusOK, w.Code)
	require.Equal(t, frontendflavor.React, w.Header().Get("X-Frontend-Flavor"))
	require.Contains(t, w.Body.String(), "data-product-ui")

	w = frontendGet(router, "/logo.svg", frontendflavor.React)
	require.Equal(t, http.StatusOK, w.Code)
	require.Equal(t, frontendflavor.React, w.Header().Get("X-Frontend-Flavor"))
	require.Contains(t, strings.ToLower(w.Header().Get("Vary")), "cookie")

	w = frontendGet(router, "/__frontend/react/definitely-missing.js", "")
	require.Equal(t, http.StatusNotFound, w.Code)
	require.NotContains(t, w.Header().Get("Content-Type"), "text/html")

	delete(server.variants, frontendflavor.React)
	provider.defaultFlavor = frontendflavor.React
	w = frontendGet(router, "/keys", frontendflavor.React)
	require.Equal(t, http.StatusOK, w.Code)
	require.Equal(t, frontendflavor.Vue, w.Header().Get("X-Frontend-Flavor"))
}

func TestFrontendVariantCachesAreIndependent(t *testing.T) {
	gin.SetMode(gin.TestMode)
	provider := &frontendSelectionProvider{defaultFlavor: frontendflavor.Vue}
	server, err := NewFrontendServer(provider)
	require.NoError(t, err)
	router := frontendRouter(server)

	require.Equal(t, http.StatusOK, frontendGet(router, "/keys", frontendflavor.Vue).Code)
	require.Equal(t, 1, provider.called)
	require.Equal(t, http.StatusOK, frontendGet(router, "/keys", frontendflavor.React).Code)
	require.Equal(t, 2, provider.called)
	require.Equal(t, http.StatusOK, frontendGet(router, "/keys", frontendflavor.Vue).Code)
	require.Equal(t, 2, provider.called)
}
