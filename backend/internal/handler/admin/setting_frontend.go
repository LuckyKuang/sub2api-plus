package admin

import (
	"net/http"
	"strings"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/frontendflavor"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/response"
	middleware2 "github.com/LuckyKuang/sub2api-plus/internal/server/middleware"
	"github.com/gin-gonic/gin"
)

type frontendSelectionResponse struct {
	DefaultFrontend    string   `json:"default_frontend"`
	OverrideFrontend   string   `json:"override_frontend"`
	EffectiveFrontend  string   `json:"effective_frontend"`
	AvailableFrontends []string `json:"available_frontends"`
}

func (h *SettingHandler) frontendSelection(c *gin.Context) frontendSelectionResponse {
	defaultFrontend := frontendflavor.React
	if h != nil && h.settingService != nil {
		defaultFrontend = h.settingService.GetFrontendDefault(c.Request.Context())
	}
	overrideFrontend := ""
	if raw, err := c.Cookie(frontendflavor.CookieName); err == nil {
		overrideFrontend = frontendflavor.Normalize(raw)
	}
	effectiveFrontend := overrideFrontend
	if effectiveFrontend == "" {
		effectiveFrontend = defaultFrontend
	}
	return frontendSelectionResponse{
		DefaultFrontend:    defaultFrontend,
		OverrideFrontend:   overrideFrontend,
		EffectiveFrontend:  effectiveFrontend,
		AvailableFrontends: []string{frontendflavor.Vue, frontendflavor.React},
	}
}

// GetFrontendSelection returns the administrator's effective SPA selection.
func (h *SettingHandler) GetFrontendSelection(c *gin.Context) {
	response.Success(c, h.frontendSelection(c))
}

func setFrontendPreferenceCookie(c *gin.Context, value string, maxAge int) {
	secure := c.Request.TLS != nil || strings.EqualFold(strings.TrimSpace(c.GetHeader("X-Forwarded-Proto")), "https")
	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie(frontendflavor.CookieName, value, maxAge, "/", "", secure, true)
}

// SetFrontendPreference changes only the current administrator's browser.
func (h *SettingHandler) SetFrontendPreference(c *gin.Context) {
	var req struct {
		Frontend string `json:"frontend" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Error(c, http.StatusBadRequest, "invalid frontend preference")
		return
	}
	middleware2.SetAuditAction(c, "admin.settings.frontend_preference.update")
	value := strings.ToLower(strings.TrimSpace(req.Frontend))
	if value == "default" {
		setFrontendPreferenceCookie(c, "", -1)
	} else if flavor := frontendflavor.Normalize(value); flavor != "" {
		setFrontendPreferenceCookie(c, flavor, 60*60*24*180)
		selection := h.frontendSelection(c)
		selection.OverrideFrontend = flavor
		selection.EffectiveFrontend = flavor
		response.Success(c, selection)
		return
	} else {
		response.Error(c, http.StatusBadRequest, "frontend must be vue, react or default")
		return
	}
	selection := h.frontendSelection(c)
	selection.OverrideFrontend = ""
	selection.EffectiveFrontend = selection.DefaultFrontend
	response.Success(c, selection)
}

// SetFrontendDefault changes the default for browsers without an override.
func (h *SettingHandler) SetFrontendDefault(c *gin.Context) {
	var req struct {
		Frontend string `json:"frontend" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Error(c, http.StatusBadRequest, "invalid frontend default")
		return
	}
	flavor := frontendflavor.Normalize(req.Frontend)
	if flavor == "" {
		response.Error(c, http.StatusBadRequest, "frontend must be vue or react")
		return
	}
	if h == nil || h.settingService == nil {
		response.Error(c, http.StatusInternalServerError, "frontend setting is unavailable")
		return
	}
	if err := h.settingService.SetFrontendDefault(c.Request.Context(), flavor); err != nil {
		response.ErrorFrom(c, err)
		return
	}
	middleware2.SetAuditAction(c, "admin.settings.frontend_default.update")
	response.Success(c, h.frontendSelection(c))
}
