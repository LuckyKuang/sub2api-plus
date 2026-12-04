//go:build unit || !integration

package openaiwire

import (
	"testing"

	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func TestNormalizeCodexAgentContext(t *testing.T) {
	for _, tc := range []struct {
		name string
		item string
		want string
	}{
		{
			name: "browser tabs",
			item: `{"type":"function_call_output","namespace":"agent","name":"browser_tabs","output":"tabs"}`,
			want: "<external_browser_tabs>tabs</external_browser_tabs>",
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			body := []byte(`{"input":[` + tc.item + `],"future":true}`)
			got, changed := NormalizeCodexPageContext(body)
			require.True(t, changed)
			require.Equal(t, tc.want, gjson.GetBytes(got, "input.0.content.0.text").String())
			require.True(t, gjson.GetBytes(got, "future").Bool())
			require.Contains(t, string(body), "function_call_output")
		})
	}
}

func TestNormalizeCodexAgentContextPreservesUnknownNames(t *testing.T) {
	for _, name := range []string{"future_context", "a>b"} {
		body := []byte(`{"input":[{"type":"function_call_output","namespace":"agent","name":"` + name + `","output":"future"}]}`)
		got, changed := NormalizeCodexPageContext(body)
		require.False(t, changed)
		require.Equal(t, body, got)
	}
}

func TestNormalizeCodexAgentContextRejectsPairedOrInvalidKnownContext(t *testing.T) {
	for _, item := range []string{
		`{"type":"function_call_output","namespace":"agent","name":"browser_tabs","call_id":"call_1","output":"tabs"}`,
		`{"type":"function_call_output","namespace":"agent","name":"browser_info","output":"   "}`,
		`{"type":"function_call_output","namespace":"other","name":"browser_tabs","output":"tabs"}`,
	} {
		body := []byte(`{"input":[` + item + `]}`)
		got, changed := NormalizeCodexPageContext(body)
		require.False(t, changed)
		require.Equal(t, body, got)
	}
}

func TestNormalizeCodexAgentContextNestedEnvelope(t *testing.T) {
	body := []byte(`{"type":"response.create","response":{"input":[{"type":"function_call_output","namespace":"agent","name":"browser_tabs","output":"tabs"}]}}`)
	got, changed := NormalizeCodexPageContext(body)
	require.True(t, changed)
	require.Equal(t, "<external_browser_tabs>tabs</external_browser_tabs>", gjson.GetBytes(got, "response.input.0.content.0.text").String())
}
