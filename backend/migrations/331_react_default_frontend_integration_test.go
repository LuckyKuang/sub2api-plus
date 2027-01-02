//go:build integration

package migrations

import (
	"context"
	"database/sql"
	"os"
	"testing"

	_ "github.com/lib/pq"
	"github.com/stretchr/testify/require"
)

func TestReactDefaultFrontendMigrationSwitchesOnlyLegacyVueDefault(t *testing.T) {
	dsn := os.Getenv("SUB2API_TEST_POSTGRES_DSN")
	if dsn == "" {
		t.Skip("requires isolated PostgreSQL")
	}
	db, err := sql.Open("postgres", dsn)
	require.NoError(t, err)
	defer func() { _ = db.Close() }()

	ctx := context.Background()
	tx, err := db.BeginTx(ctx, nil)
	require.NoError(t, err)
	defer func() { _ = tx.Rollback() }()

	_, err = tx.ExecContext(ctx, `
		CREATE TEMP TABLE settings (
			key TEXT PRIMARY KEY,
			value TEXT NOT NULL,
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		) ON COMMIT DROP;
		INSERT INTO settings (key, value, updated_at) VALUES
			('frontend_default', 'vue', '2026-01-01T00:00:00Z'),
			('other_setting', 'vue', '2026-01-01T00:00:00Z');`)
	require.NoError(t, err)

	migration, err := FS.ReadFile("331_react_default_frontend.sql")
	require.NoError(t, err)
	for attempt := 0; attempt < 2; attempt++ {
		_, err = tx.ExecContext(ctx, string(migration))
		require.NoError(t, err)
		for key, want := range map[string]string{"frontend_default": "react", "other_setting": "vue"} {
			var got string
			require.NoError(t, tx.QueryRowContext(ctx, "SELECT value FROM settings WHERE key = $1", key).Scan(&got))
			require.Equal(t, want, got, "attempt %d key %s", attempt+1, key)
		}
	}

	// A case/whitespace variant that the service previously normalized to Vue
	// must also migrate; an explicit React choice is preserved.
	_, err = tx.ExecContext(ctx, `UPDATE settings SET value = '  VUE ' WHERE key = 'frontend_default'`)
	require.NoError(t, err)
	_, err = tx.ExecContext(ctx, string(migration))
	require.NoError(t, err)
	var got string
	require.NoError(t, tx.QueryRowContext(ctx, "SELECT value FROM settings WHERE key = 'frontend_default'").Scan(&got))
	require.Equal(t, "react", got)

	_, err = tx.ExecContext(ctx, `UPDATE settings SET value = 'react' WHERE key = 'frontend_default'`)
	require.NoError(t, err)
	_, err = tx.ExecContext(ctx, string(migration))
	require.NoError(t, err)
	require.NoError(t, tx.QueryRowContext(ctx, "SELECT value FROM settings WHERE key = 'frontend_default'").Scan(&got))
	require.Equal(t, "react", got)
}
