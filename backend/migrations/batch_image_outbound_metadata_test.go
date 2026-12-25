//go:build unit || !integration

package migrations

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestBatchImageOutboundMetadataPreservesLegacyJobs(t *testing.T) {
	content, err := FS.ReadFile("329_batch_image_outbound_metadata.sql")
	require.NoError(t, err)
	sql := strings.ToUpper(string(content))
	require.Contains(t, sql, "ADD COLUMN IF NOT EXISTS OUTBOUND_METADATA JSONB")
	require.NotContains(t, sql, "UPDATE BATCH_IMAGE_JOBS")
	require.NotContains(t, sql, " DEFAULT ")
	require.Contains(t, sql, "JSONB_TYPEOF(OUTBOUND_METADATA) = 'OBJECT'")
	require.Contains(t, sql, "'NATIVE'")
	require.Contains(t, sql, "'GATEWAY_SEND'")
}
