//go:build unit || !integration

package service

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/require"
)

// Cross-check against the vm2api verifier (JS, UTF-16 code units). The first
// case is a real Windows CLI request that vm2api rejected as fp3_mismatch.
func TestComputeClaudeCodeFingerprintMatchesVm2apiVerifier(t *testing.T) {
	cases := []struct {
		name    string
		text    string
		version string
		want    string
	}{
		{"chinese first message", "纽约明天天气如何", "2.1.258", "94b"},
		{"chinese first message other version", "纽约明天天气如何", "2.1.22", "83a"},
		{"mixed cjk and ascii", "中文abc", "2.1.258", "e3d"},
		{"ascii unchanged", "hello world, this is a test message", "2.1.258", "2d2"},
		{"split surrogate pair becomes U+FFFD", "ab😀cd😀ef ghijklmnopqrstuvwxyz", "2.1.258", "93a"},
		{"empty text pads with zeros", "", "2.1.258", "1e2"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			body, err := json.Marshal(map[string]any{
				"messages": []any{
					map[string]any{"role": "user", "content": []any{map[string]any{"type": "text", "text": tc.text}}},
				},
			})
			require.NoError(t, err)
			require.Equal(t, tc.want, computeClaudeCodeFingerprint(body, tc.version))
		})
	}
}

func TestSyncBillingHeaderVersionChinesePromptMatchesVm2api(t *testing.T) {
	body := []byte(`{"system":[{"type":"text","text":"x-anthropic-billing-header: cc_version=2.1.341.abc; cc_entrypoint=cli;"}],` +
		`"messages":[{"role":"user","content":[{"type":"text","text":"纽约明天天气如何"}]}]}`)
	out := syncBillingHeaderVersion(body, "claude-cli/2.1.258 (external, cli)")
	require.Contains(t, string(out), "cc_version=2.1.258.94b;")
}
