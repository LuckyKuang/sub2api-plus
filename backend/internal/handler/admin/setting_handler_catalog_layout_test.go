//go:build unit

package admin

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/stretchr/testify/require"
)

func TestUpdateSettingsCatalogLayouts(t *testing.T) {
	h, repo := newStepUpSwitchTestHandler(t, map[string]string{})
	for _, tc := range []struct{ channels, plaza string }{
		{"card", "list"}, {"list", "both"}, {"both", "card"},
	} {
		rec := doUpdateSettings(t, h, map[string]any{"available_channels_layout": tc.channels, "model_plaza_layout": tc.plaza}, nil)
		require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
		require.Equal(t, tc.channels, repo.values[service.SettingKeyAvailableChannelsLayout])
		require.Equal(t, tc.plaza, repo.values[service.SettingKeyModelPlazaLayout])
		var body struct {
			Data struct {
				AvailableChannelsLayout string `json:"available_channels_layout"`
				ModelPlazaLayout        string `json:"model_plaza_layout"`
			} `json:"data"`
		}
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
		require.Equal(t, tc.channels, body.Data.AvailableChannelsLayout)
		require.Equal(t, tc.plaza, body.Data.ModelPlazaLayout)
	}
	for _, key := range []string{"available_channels_layout", "model_plaza_layout"} {
		for _, invalid := range []any{"", "LIST", "table", 42} {
			before := make(map[string]string, len(repo.values))
			for name, value := range repo.values {
				before[name] = value
			}
			rec := doUpdateSettings(t, h, map[string]any{key: invalid, "site_name": "Must not save"}, nil)
			require.Equal(t, http.StatusBadRequest, rec.Code, rec.Body.String())
			require.Equal(t, before, repo.values)
		}
	}
}

func TestCatalogLayoutSettingsAudit(t *testing.T) {
	before := &service.SystemSettings{AvailableChannelsLayout: "card", ModelPlazaLayout: "card"}
	after := &service.SystemSettings{AvailableChannelsLayout: "list", ModelPlazaLayout: "both"}
	require.Equal(t, []string{"available_channels_layout", "model_plaza_layout"}, diffSettings(before, after, nil, nil, UpdateSettingsRequest{}))
	require.Empty(t, diffSettings(after, after, nil, nil, UpdateSettingsRequest{}))
}

func TestUpdateSettingsOmittedCatalogLayoutDoesNotRewriteStorage(t *testing.T) {
	for _, tc := range []struct{ channels, plaza string }{
		{"unknown", "unknown"}, {"list", "both"},
	} {
		h, repo := newStepUpSwitchTestHandler(t, map[string]string{
			service.SettingKeyAvailableChannelsLayout: tc.channels,
			service.SettingKeyModelPlazaLayout:        tc.plaza,
		})
		for _, body := range []map[string]any{
			{"site_name": "Unrelated save"},
			{"available_channels_layout": nil, "model_plaza_layout": nil},
		} {
			rec := doUpdateSettings(t, h, body, nil)
			require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
			require.Equal(t, tc.channels, repo.values[service.SettingKeyAvailableChannelsLayout])
			require.Equal(t, tc.plaza, repo.values[service.SettingKeyModelPlazaLayout])
		}
	}
}
