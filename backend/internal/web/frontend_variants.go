//go:build embed

package web

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/frontendflavor"
	"github.com/LuckyKuang/sub2api-plus/internal/server/middleware"
	"github.com/gin-gonic/gin"
)

type frontendVariant struct {
	fs         fs.FS
	fileServer http.Handler
	baseHTML   []byte
	cache      *HTMLCache
}

// FrontendDefaultProvider is implemented by the settings service. It is kept
// separate so embedded-frontend tests and legacy callers can use a simple
// public-settings provider only.
type FrontendDefaultProvider interface {
	GetFrontendDefault(ctx context.Context) string
}

func loadFrontendVariant(flavor string) (*frontendVariant, error) {
	distFS, err := fs.Sub(frontendFS, "dist/"+flavor)
	if err != nil {
		return nil, err
	}
	file, err := distFS.Open("index.html")
	if err != nil {
		return nil, err
	}
	baseHTML, readErr := io.ReadAll(file)
	_ = file.Close()
	if readErr != nil {
		return nil, readErr
	}
	cache := NewHTMLCache()
	cache.SetBaseHTML(baseHTML)
	return &frontendVariant{
		fs:         distFS,
		fileServer: http.FileServer(http.FS(distFS)),
		baseHTML:   baseHTML,
		cache:      cache,
	}, nil
}

func (s *FrontendServer) selectVariant(c *gin.Context) (string, *frontendVariant) {
	if s != nil {
		if raw, err := c.Cookie(frontendflavor.CookieName); err == nil {
			if flavor := frontendflavor.Normalize(raw); flavor != "" {
				if variant := s.variants[flavor]; variant != nil {
					return flavor, variant
				}
			}
		}
		if provider, ok := s.settings.(FrontendDefaultProvider); ok {
			if flavor := frontendflavor.Normalize(provider.GetFrontendDefault(c.Request.Context())); flavor != "" {
				if variant := s.variants[flavor]; variant != nil {
					return flavor, variant
				}
			}
		}
		for _, flavor := range []string{frontendflavor.React, frontendflavor.Vue} {
			if variant := s.variants[flavor]; variant != nil {
				return flavor, variant
			}
		}
	}
	return "", nil
}

func splitFrontendAssetPath(requestPath string) (string, string, bool) {
	for _, flavor := range []string{frontendflavor.Vue, frontendflavor.React} {
		prefix := "/__frontend/" + flavor + "/"
		if strings.HasPrefix(requestPath, prefix) {
			assetPath := strings.TrimPrefix(requestPath, prefix)
			assetPath = strings.TrimPrefix(path.Clean("/"+assetPath), "/")
			if assetPath == "." {
				assetPath = ""
			}
			return flavor, assetPath, true
		}
	}
	return "", "", false
}

func (v *frontendVariant) fileExists(cleanPath string) bool {
	if v == nil || v.fs == nil || cleanPath == "" {
		return false
	}
	file, err := v.fs.Open(cleanPath)
	if err != nil {
		return false
	}
	_ = file.Close()
	return true
}

func (s *FrontendServer) tryServeVariantOverride(c *gin.Context, flavor, cleanPath string) bool {
	if s == nil || s.overrideDir == "" {
		return false
	}
	candidates := []string{}
	if flavor == frontendflavor.React {
		candidates = append(candidates, filepath.Join(s.overrideDir, frontendflavor.React, filepath.Clean("/"+cleanPath)))
	}
	candidates = append(candidates, filepath.Join(s.overrideDir, filepath.Clean("/"+cleanPath)))
	for _, filePath := range candidates {
		info, err := os.Stat(filePath)
		if err != nil || info.IsDir() {
			continue
		}
		c.File(filePath)
		c.Abort()
		return true
	}
	return false
}

func addVaryCookie(header http.Header) {
	values := strings.Split(header.Get("Vary"), ",")
	for _, value := range values {
		if strings.EqualFold(strings.TrimSpace(value), "Cookie") {
			return
		}
	}
	if header.Get("Vary") == "" {
		header.Set("Vary", "Cookie")
		return
	}
	header.Set("Vary", header.Get("Vary")+", Cookie")
}

func (s *FrontendServer) serveVariantIndexHTML(c *gin.Context, flavor string, variant *frontendVariant) {
	if variant == nil {
		c.String(http.StatusNotFound, "Frontend not found")
		c.Abort()
		return
	}
	c.Header("X-Frontend-Flavor", flavor)
	addVaryCookie(c.Writer.Header())
	nonce := middleware.GetNonceFromContext(c)
	if cached := variant.cache.Get(); cached != nil {
		etag := cached.etagForNonce(nonce)
		if match := c.GetHeader("If-None-Match"); match == etag {
			applyHTMLNoCacheHeaders(c.Writer.Header())
			c.Status(http.StatusNotModified)
			c.Abort()
			return
		}
		content := replaceNoncePlaceholder(cached.Content, nonce)
		c.Header("ETag", etag)
		applyHTMLNoCacheHeaders(c.Writer.Header())
		c.Data(http.StatusOK, "text/html; charset=utf-8", content)
		c.Abort()
		return
	}

	if s == nil || s.settings == nil {
		applyHTMLNoCacheHeaders(c.Writer.Header())
		c.Data(http.StatusOK, "text/html; charset=utf-8", variant.baseHTML)
		c.Abort()
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 2*time.Second)
	defer cancel()
	settings, err := s.settings.GetPublicSettingsForInjection(ctx)
	if err != nil {
		applyHTMLNoCacheHeaders(c.Writer.Header())
		c.Data(http.StatusOK, "text/html; charset=utf-8", variant.baseHTML)
		c.Abort()
		return
	}
	settingsJSON, err := json.Marshal(settings)
	if err != nil {
		applyHTMLNoCacheHeaders(c.Writer.Header())
		c.Data(http.StatusOK, "text/html; charset=utf-8", variant.baseHTML)
		c.Abort()
		return
	}
	rendered := injectSettingsHTML(variant.baseHTML, settingsJSON)
	variant.cache.Set(rendered, settingsJSON)
	content := replaceNoncePlaceholder(rendered, nonce)
	if cached := variant.cache.Get(); cached != nil {
		c.Header("ETag", cached.etagForNonce(nonce))
	}
	applyHTMLNoCacheHeaders(c.Writer.Header())
	c.Data(http.StatusOK, "text/html; charset=utf-8", content)
	c.Abort()
}

func injectSettingsHTML(baseHTML, settingsJSON []byte) []byte {
	script := []byte(`<script nonce="` + NonceHTMLPlaceholder + `">window.__APP_CONFIG__=` + string(settingsJSON) + `;</script>`)
	headClose := []byte("</head>")
	result := bytes.Replace(baseHTML, headClose, append(script, headClose...), 1)
	result = injectSiteTitle(result, settingsJSON)
	result = injectSiteFavicon(result, settingsJSON)
	return result
}
