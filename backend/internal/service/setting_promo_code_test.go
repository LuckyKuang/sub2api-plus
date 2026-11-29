//go:build unit

package service

import (
	"context"
	"testing"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
	"github.com/stretchr/testify/require"
)

func TestPromoCodeRequiresExplicitEnablement(t *testing.T) {
	ctx := context.Background()
	fresh := &forwardedIPMigrationRepoStub{values: map[string]string{}}
	require.NoError(t, NewSettingService(fresh, &config.Config{}).InitializeDefaultSettings(ctx))
	require.Equal(t, "false", fresh.values[SettingKeyPromoCodeEnabled])

	for _, tc := range []struct {
		name    string
		values  map[string]string
		enabled bool
	}{
		{"missing", nil, false},
		{"malformed", map[string]string{SettingKeyPromoCodeEnabled: "TRUE"}, false},
		{"disabled", map[string]string{SettingKeyPromoCodeEnabled: "false"}, false},
		{"enabled", map[string]string{SettingKeyPromoCodeEnabled: "true"}, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			admin := NewSettingService(&settingGetAllRepoStub{values: tc.values}, &config.Config{})
			settings, err := admin.GetAllSettings(ctx)
			require.NoError(t, err)
			require.Equal(t, tc.enabled, settings.PromoCodeEnabled)

			svc := NewSettingService(&forwardedIPMigrationRepoStub{values: tc.values}, &config.Config{})
			require.Equal(t, tc.enabled, svc.IsPromoCodeEnabled(ctx))
			public, err := svc.GetPublicSettings(ctx)
			require.NoError(t, err)
			require.Equal(t, tc.enabled, public.PromoCodeEnabled)
			injected, err := svc.GetPublicSettingsForInjection(ctx)
			require.NoError(t, err)
			require.Equal(t, tc.enabled, injected.(*PublicSettingsInjectionPayload).PromoCodeEnabled)
		})
	}
}
