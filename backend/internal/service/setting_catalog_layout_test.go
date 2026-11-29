//go:build unit

package service

import (
	"context"
	"testing"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
	"github.com/stretchr/testify/require"
)

// Both site-wide catalog policies reach admin reads, public reads and first paint.
func TestCatalogLayoutSettings(t *testing.T) {
	for _, tc := range []struct{ stored, want string }{
		{"", "card"}, {"card", "card"}, {"list", "list"}, {"both", "both"}, {"LIST", "card"}, {"unknown", "card"},
	} {
		t.Run("stored_"+tc.stored, func(t *testing.T) {
			ctx := context.Background()
			values := map[string]string{SettingKeyAvailableChannelsLayout: tc.stored, SettingKeyModelPlazaLayout: tc.stored}
			admin := NewSettingService(&settingGetAllRepoStub{values: values}, &config.Config{})
			settings, err := admin.GetAllSettings(ctx)
			require.NoError(t, err)
			require.Equal(t, tc.want, settings.AvailableChannelsLayout)
			require.Equal(t, tc.want, settings.ModelPlazaLayout)

			public := NewSettingService(&settingPublicRepoStub{values: values}, &config.Config{})
			view, err := public.GetPublicSettings(ctx)
			require.NoError(t, err)
			require.Equal(t, tc.want, view.AvailableChannelsLayout)
			require.Equal(t, tc.want, view.ModelPlazaLayout)
			injected, err := public.GetPublicSettingsForInjection(ctx)
			require.NoError(t, err)
			require.Equal(t, tc.want, injected.(*PublicSettingsInjectionPayload).AvailableChannelsLayout)
			require.Equal(t, tc.want, injected.(*PublicSettingsInjectionPayload).ModelPlazaLayout)
		})
	}
}

func TestCatalogLayoutFreshInstallDefaultsAndPersistence(t *testing.T) {
	ctx := context.Background()
	fresh := &forwardedIPMigrationRepoStub{values: map[string]string{}}
	require.NoError(t, NewSettingService(fresh, &config.Config{}).InitializeDefaultSettings(ctx))
	require.Equal(t, "card", fresh.values[SettingKeyAvailableChannelsLayout])
	require.Equal(t, "card", fresh.values[SettingKeyModelPlazaLayout])
	repo := &settingUpdateRepoStub{}
	svc := NewSettingService(repo, &config.Config{})
	for _, tc := range []struct{ channels, plaza, wantChannels, wantPlaza string }{
		{"card", "both", "card", "both"},
		{"list", "card", "list", "card"},
		{"both", "list", "both", "list"},
		{"", "unknown", "card", "card"},
	} {
		require.NoError(t, svc.UpdateSettings(ctx, &SystemSettings{AvailableChannelsLayout: tc.channels, ModelPlazaLayout: tc.plaza}))
		require.Equal(t, tc.wantChannels, repo.updates[SettingKeyAvailableChannelsLayout])
		require.Equal(t, tc.wantPlaza, repo.updates[SettingKeyModelPlazaLayout])
	}
}
