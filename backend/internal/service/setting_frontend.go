package service

import (
	"context"
	"time"

	infraerrors "github.com/LuckyKuang/sub2api-plus/internal/pkg/errors"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/frontendflavor"
)

// GetFrontendDefault reads the persisted default on each request so every
// instance observes changes. React is the fallback for invalid or unavailable settings.
func (s *SettingService) GetFrontendDefault(ctx context.Context) string {
	if s == nil || s.settingRepo == nil {
		return frontendflavor.React
	}
	dbCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
	defer cancel()
	raw, err := s.settingRepo.GetValue(dbCtx, SettingKeyFrontendDefault)
	flavor := frontendflavor.Normalize(raw)
	if err != nil || flavor == "" {
		return frontendflavor.React
	}
	return flavor
}

// SetFrontendDefault updates the global default and invalidates frontend HTML
// caches through the existing settings callback.
func (s *SettingService) SetFrontendDefault(ctx context.Context, value string) error {
	flavor := frontendflavor.Normalize(value)
	if flavor == "" {
		return infraerrors.BadRequest("INVALID_FRONTEND_FLAVOR", "frontend must be vue or react")
	}
	if s == nil || s.settingRepo == nil {
		return infraerrors.InternalServer("FRONTEND_SETTING_UNAVAILABLE", "frontend setting is unavailable")
	}
	if err := s.settingRepo.Set(ctx, SettingKeyFrontendDefault, flavor); err != nil {
		return err
	}
	if s.onUpdate != nil {
		s.onUpdate()
	}
	return nil
}
