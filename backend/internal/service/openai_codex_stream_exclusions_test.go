//go:build unit

package service

import (
	"net/http"
	"strconv"
	"testing"

	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

// Oracle: openai/codex rust-v0.177.4 core/src/client.rs build_responses_headers
// and with_default_stream_exclusions. The official client declares
// x-codex-exclude on every Responses request and adds
// x-codex-exclude-stream-fields with one fixed default in both the HTTP and the
// WebSocket handshake. Reasoning replay only needs the ciphertext on the
// finished item, so the exclusion never removes continuation material.
func TestCodexStreamExclusionDefaultsMatchOfficialClient(t *testing.T) {
	// Literal official values. A drift here must be a reviewed change with new
	// baseline evidence, never a silent edit.
	require.Equal(t, "x-codex-exclude", openAICodexExcludeHeader)
	require.Equal(t, "x-codex-exclude-stream-fields", openAICodexExcludeStreamFieldsHeader)
	require.Equal(t, "tools", openAICodexExcludeTools)
	require.Equal(t, "delta.sequence_number,reasoning.added.encrypted_content", openAICodexExcludeStreamFields)
}

func TestEnsureCodexStreamExclusionsFillsOnlyMissingValues(t *testing.T) {
	tests := []struct {
		name       string
		exclude    string
		stream     string
		wantExc    string
		wantStrm   string
		deliberate string
	}{
		{name: "empty map takes both defaults", wantExc: "tools", wantStrm: "delta.sequence_number,reasoning.added.encrypted_content"},
		{name: "whitespace counts as absent", exclude: "   ", stream: "\t", wantExc: "tools", wantStrm: "delta.sequence_number,reasoning.added.encrypted_content"},
		{name: "official client values survive", exclude: "tools,usage.attribution", stream: "delta.sequence_number,reasoning.added.encrypted_content", wantExc: "tools,usage.attribution", wantStrm: "delta.sequence_number,reasoning.added.encrypted_content"},
		{name: "explicit empty stream exclusion survives", stream: " ", wantExc: "tools", wantStrm: "delta.sequence_number,reasoning.added.encrypted_content"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			headers := make(http.Header)
			if tc.exclude != "" {
				headers.Set(openAICodexExcludeHeader, tc.exclude)
			}
			if tc.stream != "" {
				headers.Set(openAICodexExcludeStreamFieldsHeader, tc.stream)
			}
			ensureOpenAICodexStreamExclusions(headers)
			require.Equal(t, tc.wantExc, headers.Get(openAICodexExcludeHeader))
			require.Equal(t, tc.wantStrm, headers.Get(openAICodexExcludeStreamFieldsHeader))
		})
	}
}

func TestEnsureCodexStreamExclusionsIgnoresNilHeader(t *testing.T) {
	require.NotPanics(t, func() { ensureOpenAICodexStreamExclusions(nil) })
}

// Codex stream exclusions belong to the OpenAI Responses surface only; compatible
// upstreams keep their own protocol declarations.
func TestCodexStreamExclusionsApplyOnlyToOpenAIPlatform(t *testing.T) {
	require.False(t, codexStreamExclusionsApplyTo(nil))
	require.True(t, codexStreamExclusionsApplyTo(&Account{Platform: PlatformOpenAI}))
	for _, platform := range []string{PlatformAnthropic, PlatformGemini, PlatformGrok, PlatformDeepseek} {
		require.False(t, codexStreamExclusionsApplyTo(&Account{Platform: platform}), platform)
	}
}

// The final HTTP request and the WebSocket handshake must both carry the
// official declarations for every credentialed Codex account kind, in the
// transparent and the passthrough builder alike.
func TestCodexStreamExclusionsOnWire(t *testing.T) {
	for _, kind := range []string{AccountTypeOAuth, AccountTypeSetupToken, AccountTypeAPIKey} {
		for _, passthrough := range []bool{false, true} {
			t.Run(kind+"/passthrough="+boolSuffix(passthrough), func(t *testing.T) {
				svc := &OpenAIGatewayService{cfg: codexTransportTestConfig()}
				account := &Account{ID: 87, Platform: PlatformOpenAI, Type: kind, Credentials: map[string]any{"api_key": "fixture", "access_token": "fixture", "chatgpt_account_id": "owner-87"}}
				body := []byte(`{"model":"gpt-6.1-sol","stream":true,"input":"hello"}`)
				c := newOpenAIRejectedFieldTestContext(body)
				headers := captureCodexProtocolHeaders(t, svc, c, account, body, passthrough)
				require.Len(t, headers, 2)
				for _, h := range headers {
					require.Equal(t, "tools", h.Get(openAICodexExcludeHeader))
					require.Equal(t, "delta.sequence_number,reasoning.added.encrypted_content", h.Get(openAICodexExcludeStreamFieldsHeader))
				}
			})
		}
	}
}

// A downstream official client already declares these headers; the gateway must
// forward the declaration instead of rewriting it to its own value.
func TestCodexStreamExclusionsPreserveClientDeclaration(t *testing.T) {
	svc := &OpenAIGatewayService{cfg: codexTransportTestConfig()}
	account := &Account{ID: 88, Platform: PlatformOpenAI, Type: AccountTypeOAuth, Credentials: map[string]any{"access_token": "fixture", "chatgpt_account_id": "owner-88"}}
	body := []byte(`{"model":"gpt-6.1-sol","stream":true,"input":"hello"}`)
	c := newOpenAIRejectedFieldTestContext(body)
	c.Request.Header.Set(openAICodexExcludeHeader, "tools,usage.attribution")
	headers := captureCodexProtocolHeaders(t, svc, c, account, body, true)
	for _, h := range headers {
		require.Equal(t, "tools,usage.attribution", h.Get(openAICodexExcludeHeader))
		require.Equal(t, "delta.sequence_number,reasoning.added.encrypted_content", h.Get(openAICodexExcludeStreamFieldsHeader))
	}
}

func boolSuffix(v bool) string {
	if v {
		return "true"
	}
	return "false"
}

// x-codex-exclude-stream-fields omits the ciphertext on the added event and the
// sequence numbers on text deltas. Continuation material still arrives on the
// finished item, so the compat bridge must keep the signature from there.
func TestCodexStreamExclusionsKeepContinuationCiphertext(t *testing.T) {
	sse := bufferedItemsSSE(bufferedHostedItemsCreated,
		`{"type":"response.output_item.added","output_index":0,"item":{"type":"reasoning","id":"rs_1","summary":[]}}`,
		`{"type":"response.reasoning_summary_text.delta","output_index":0,"summary_index":0,"delta":"plan"}`,
		`{"type":"response.output_item.done","output_index":0,"item":{"type":"reasoning","id":"rs_1","summary":[{"type":"summary_text","text":"plan"}],"encrypted_content":"ENC_FINISHED"}}`,
		bufferedHostedItemsCompleted)
	out := forwardBufferedHostedItems(t, "/v1/messages", bufferedHostedItemsThinkingBody, sse)
	var got []string
	for _, block := range gjson.Get(out, "content").Array() {
		got = append(got, block.Get("type").String()+" "+strconv.Quote(block.Get("thinking").String())+" "+block.Get("signature").String())
	}
	require.Equal(t, []string{`thinking "plan" ENC_FINISHED`}, got, out)
}

// The added-event fallback still works when a peer omits the finished item's
// ciphertext, so the exclusion never narrows an existing recovery path.
func TestCodexStreamExclusionsKeepAddedEventFallback(t *testing.T) {
	sse := bufferedItemsSSE(bufferedHostedItemsCreated,
		`{"type":"response.output_item.added","output_index":0,"item":{"type":"reasoning","id":"rs_1","summary":[],"encrypted_content":"ENC_ADDED"}}`,
		`{"type":"response.reasoning_summary_text.delta","output_index":0,"summary_index":0,"delta":"plan"}`,
		`{"type":"response.output_item.done","output_index":0,"item":{"type":"reasoning","id":"rs_1","summary":[{"type":"summary_text","text":"plan"}]}}`,
		bufferedHostedItemsCompleted)
	out := forwardBufferedHostedItems(t, "/v1/messages", bufferedHostedItemsThinkingBody, sse)
	var got []string
	for _, block := range gjson.Get(out, "content").Array() {
		got = append(got, block.Get("type").String()+" "+strconv.Quote(block.Get("thinking").String())+" "+block.Get("signature").String())
	}
	require.Equal(t, []string{`thinking "plan" ENC_ADDED`}, got, out)
}
