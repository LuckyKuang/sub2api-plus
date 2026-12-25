//go:build unit || !integration

package service

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func TestMapCodexOutboundMetadataSyncsExistingOriginatorOnly(t *testing.T) {
	svc := &OpenAIGatewayService{}
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest("POST", "/v1/responses", nil)
	account := &Account{ID: 501, Platform: PlatformOpenAI, Type: AccountTypeOAuth,
		Credentials: map[string]any{"chatgpt_account_id": "workspace-1", "user_agent": "codex-tui/0.180.0 (Ubuntu 24.04; x86_64) xterm-256color"}}

	body := []byte(`{"client_metadata":{"originator":"codex_cli_rs","session_id":"client-session","x-codex-turn-metadata":"{\"sampling_request_id\":\"11111111-1111-7111-8111-111111111111\",\"predecessor_response_ids\":[],\"sandbox\":\"workspace-write\",\"unknown\":9007199254740993}"}}`)
	mapped, changed, err := svc.mapCodexOutboundMetadata(context.Background(), c, account, body)
	require.NoError(t, err)
	require.True(t, changed)
	require.Equal(t, "codex-tui", gjson.GetBytes(mapped, "client_metadata.originator").String())
	// Opaque sampling metadata survives byte-for-byte semantics: empty array
	// stays present, unknown siblings and large integers are preserved.
	embedded := gjson.GetBytes(mapped, "client_metadata.x-codex-turn-metadata").String()
	require.True(t, gjson.Get(embedded, "predecessor_response_ids").IsArray())
	require.Equal(t, "11111111-1111-7111-8111-111111111111", gjson.Get(embedded, "sampling_request_id").String())
	require.Equal(t, "workspace-write", gjson.Get(embedded, "sandbox").String())
	require.Equal(t, int64(9007199254740993), gjson.Get(embedded, "unknown").Int())

	// Absent originator is never synthesized.
	absent := []byte(`{"client_metadata":{"session_id":"client-session"}}`)
	mappedAbsent, _, err := svc.mapCodexOutboundMetadata(context.Background(), c, account, absent)
	require.NoError(t, err)
	require.False(t, gjson.GetBytes(mappedAbsent, "client_metadata.originator").Exists())

	// Object path matches the raw path.
	object := map[string]any{"client_metadata": map[string]any{"originator": "codex_cli_rs"}}
	changed, err = applyCodexAccountIdentityClientMetadataMap(context.Background(), object, account, 0, "codex-tui")
	require.NoError(t, err)
	require.True(t, changed)
	metadata, _ := object["client_metadata"].(map[string]any)
	require.Equal(t, "codex-tui", metadata["originator"])
}

func TestOpenAIWSSessionAttributionBoundary(t *testing.T) {
	trusted := "wss://chatgpt.com/backend-api/codex/responses"
	hostOverride := http.Header{"Host": {"upstream.example"}}
	for _, tc := range []struct {
		name    string
		isTurn  bool
		target  string
		headers http.Header
		allowed bool
	}{
		{"trusted_turn", true, trusted, nil, true},
		{"prewarm", false, trusted, nil, false},
		{"non_official", true, "wss://example.com/backend-api/codex/responses", nil, false},
		{"wrong_port", true, "wss://chatgpt.com:8443/backend-api/codex/responses", nil, false},
		{"userinfo", true, "wss://user@chatgpt.com/backend-api/codex/responses", nil, false},
		{"host_override", true, trusted, hostOverride, false},
		{"plain_http", true, "https://chatgpt.com/backend-api/codex/responses", nil, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			require.Equal(t, tc.allowed, openAIWSSessionAttributionAllowed(tc.isTurn, tc.target, tc.headers))
		})
	}

	body := []byte(`{"type":"response.create","client_metadata":{"ws_request_header_oai_client_session":"session-token","nested":{"ws_request_header_oai_client_session":"keep"}}}`)
	kept := sanitizeOpenAIWSSessionAttributionBytes(body, true)
	require.Equal(t, "session-token", gjson.GetBytes(kept, "client_metadata.ws_request_header_oai_client_session").String())
	require.Equal(t, "keep", gjson.GetBytes(kept, "client_metadata.nested.ws_request_header_oai_client_session").String())
	dropped := sanitizeOpenAIWSSessionAttributionBytes(body, false)
	require.False(t, gjson.GetBytes(dropped, "client_metadata.ws_request_header_oai_client_session").Exists())
	require.Equal(t, "keep", gjson.GetBytes(dropped, "client_metadata.nested.ws_request_header_oai_client_session").String())

	invalid := []string{
		`{"client_metadata":{"ws_request_header_oai_client_session":123}}`,
		`{"client_metadata":{"ws_request_header_oai_client_session":"` + strings.Repeat("a", 129) + `"}}`,
		`{"client_metadata":{"ws_request_header_oai_client_session":"` + strings.Repeat("a", 128) + `"}}`,
	}
	require.False(t, gjson.GetBytes(sanitizeOpenAIWSSessionAttributionBytes([]byte(invalid[0]), true), "client_metadata.ws_request_header_oai_client_session").Exists())
	require.False(t, gjson.GetBytes(sanitizeOpenAIWSSessionAttributionBytes([]byte(invalid[1]), true), "client_metadata.ws_request_header_oai_client_session").Exists())
	require.True(t, gjson.GetBytes(sanitizeOpenAIWSSessionAttributionBytes([]byte(invalid[2]), true), "client_metadata.ws_request_header_oai_client_session").Exists())

	payload := map[string]any{"client_metadata": map[string]any{"ws_request_header_oai_client_session": "session-token"}}
	sanitizeOpenAIWSSessionAttributionMap(payload, false)
	metadata, _ := payload["client_metadata"].(map[string]any)
	require.NotContains(t, metadata, "ws_request_header_oai_client_session")
}

func TestOpenAIWSInheritedTurnMetadataDropsSamplingFields(t *testing.T) {
	raw := `{"window_id":"window-1","installation_id":"install-1","sampling_request_id":"11111111-1111-7111-8111-111111111111","predecessor_response_ids":["resp_0123456789abcdef0123456789abcdef"]}`
	inherited := openAIWSInheritableTurnMetadata(raw)
	require.Equal(t, "window-1", gjson.Get(inherited, "window_id").String())
	require.Equal(t, "install-1", gjson.Get(inherited, "installation_id").String())
	require.False(t, gjson.Get(inherited, "sampling_request_id").Exists())
	require.False(t, gjson.Get(inherited, "predecessor_response_ids").Exists())
	require.Equal(t, `{"window_id":"window-1"}`, openAIWSInheritableTurnMetadata(`{"window_id":"window-1"}`))
}

func TestSetOpenAIWSTurnMetadataKeepsCompleteBodyMetadata(t *testing.T) {
	payload := map[string]any{
		"client_metadata": map[string]any{
			"x-codex-turn-metadata": `{"sampling_request_id":"11111111-1111-7111-8111-111111111111","predecessor_response_ids":[]}`,
		},
	}
	setOpenAIWSTurnMetadata(payload, `{"window_id":"short"}`)
	metadata, _ := payload["client_metadata"].(map[string]any)
	require.Equal(t, `{"sampling_request_id":"11111111-1111-7111-8111-111111111111","predecessor_response_ids":[]}`,
		metadata["x-codex-turn-metadata"])

	empty := map[string]any{"type": "response.create"}
	setOpenAIWSTurnMetadata(empty, `{"window_id":"short"}`)
	emptyMetadata, _ := empty["client_metadata"].(map[string]any)
	require.Equal(t, `{"window_id":"short"}`, emptyMetadata["x-codex-turn-metadata"])
}
