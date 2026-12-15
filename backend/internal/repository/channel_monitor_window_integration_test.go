//go:build integration

package repository

import (
	"context"
	"testing"

	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/LuckyKuang/sub2api-plus/migrations"
	"github.com/stretchr/testify/require"
)

// docs/CHANNEL_MONITOR.md: upgrade preserves existing monitors as all-day,
// rejects malformed windows and round-trips both overnight and cleared settings.
func TestChannelMonitorWindowUpgrade(t *testing.T) {
	ctx := context.Background()
	tx, err := integrationDB.BeginTx(ctx, nil)
	require.NoError(t, err)
	defer tx.Rollback()
	_, err = tx.ExecContext(ctx, `CREATE TEMP TABLE channel_monitors(id int); INSERT INTO channel_monitors VALUES (1)`)
	require.NoError(t, err)
	sql, err := migrations.FS.ReadFile("327_channel_monitor_daily_window.sql")
	require.NoError(t, err)
	_, err = tx.ExecContext(ctx, string(sql))
	require.NoError(t, err)
	var window string
	require.NoError(t, tx.QueryRowContext(ctx, "SELECT daily_window FROM channel_monitors WHERE id=1").Scan(&window))
	require.Empty(t, window)
	_, err = tx.ExecContext(ctx, "UPDATE channel_monitors SET daily_window='08:00-08:00'")
	require.ErrorContains(t, err, "check constraint")
}

func TestChannelMonitorWindowPersistence(t *testing.T) {
	ctx := context.Background()
	repo := NewChannelMonitorRepository(integrationEntClient, integrationDB)
	m := &service.ChannelMonitor{
		Name: "window", Provider: "openai", Endpoint: "https://example.test", APIKey: "test",
		PrimaryModel: "model", IntervalSeconds: 60, DailyWindow: "08:00-18:00",
	}
	require.NoError(t, repo.Create(ctx, m))
	t.Cleanup(func() { require.NoError(t, repo.Delete(ctx, m.ID)) })
	loaded, err := repo.GetByID(ctx, m.ID)
	require.NoError(t, err)
	require.Equal(t, "08:00-18:00", loaded.DailyWindow)
	for _, window := range []string{"22:00-06:00", ""} {
		loaded.DailyWindow = window
		require.NoError(t, repo.Update(ctx, loaded))
		loaded, err = repo.GetByID(ctx, m.ID)
		require.NoError(t, err)
		require.Equal(t, window, loaded.DailyWindow)
		require.Nil(t, loaded.LastCheckedAt)
	}
}
