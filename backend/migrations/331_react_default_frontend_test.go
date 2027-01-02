//go:build unit

package migrations

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestReactDefaultFrontendMigrationSQL(t *testing.T) {
	content, err := FS.ReadFile("331_react_default_frontend.sql")
	require.NoError(t, err)

	sql := strings.Join(strings.Fields(string(content)), " ")
	require.Contains(t, sql, "UPDATE settings")
	require.Contains(t, sql, "SET value = 'react'")
	require.Contains(t, sql, "WHERE key = 'frontend_default'")
	require.Contains(t, sql, "lower(btrim(value)) = 'vue'")
}
