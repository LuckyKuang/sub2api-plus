//go:build unit || !integration

package service

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

const codexNamedContextFixture = `{"type":"function_call_output","namespace":"agent","name":"notifications","output":"Alice mentioned you."}`

func TestCodexNamedToolOutputNamespaceIsContextMetadata(t *testing.T) {
	// Official additional_context.rs emits this namespace as the source of
	// unsolicited context; it is not a tool declaration/call namespace to flatten.
	for _, keepCalls := range []bool{false, true} {
		body := []byte(`{"input":[` + codexNamedContextFixture + `,{"type":"message","namespace":"legacy","role":"user","content":"review"}]}`)
		out, err := stripOpenAIResponsesInputNamespaces(body, keepCalls)
		require.NoError(t, err)
		require.JSONEq(t, codexNamedContextFixture, gjson.GetBytes(out, "input.0").Raw)
		require.False(t, gjson.GetBytes(out, "input.1.namespace").Exists())
	}
}

// Named additional context needs no previous tool call or response anchor:
// openai/codex 6d8f311b00e823052622eac2b463919ad86a666d.
func TestCodexNamedToolOutputIsSelfContainedContext(t *testing.T) {
	body := []byte(`{"model":"gpt-6.1-sol","input":[` + codexNamedContextFixture + `,{"type":"message","role":"user","content":"review this"}]}`)
	var decoded map[string]any
	require.NoError(t, json.Unmarshal(body, &decoded))
	require.Equal(t, FunctionCallOutputValidation{}, ValidateFunctionCallOutputContext(decoded))
	require.Equal(t, FunctionCallOutputValidation{}, ValidateFunctionCallOutputContextBytes(body))
	require.Equal(t, ToolContinuationSignals{}, AnalyzeToolContinuationSignals(decoded))
	require.Equal(t, ToolCallOutputContextCoverage{}, AnalyzeToolCallOutputContextCoverageBytes(body))
	require.False(t, shouldInferIngressFunctionCallOutputPreviousResponseID(true, 2,
		AnalyzeToolContinuationSignals(decoded), "", "resp_previous"))
	fullInput := []json.RawMessage{json.RawMessage(codexNamedContextFixture), json.RawMessage(`{"type":"message","role":"user","content":"review this"}`)}
	require.False(t, openAIWSRawItemsHasFunctionCallOutput(fullInput), "named context cannot force closure of a reconnectable socket")
	require.False(t, openAIWSRawPayloadHasToolCallOutput(body))
	retry, replayable, err := buildOpenAIWSCurrentTurnRetryPayload(body, fullInput, true, "gpt-6.1-sol")
	require.NoError(t, err)
	require.True(t, replayable, "a complete context/user turn can be replayed after owner failover")
	require.Equal(t, "agent", gjson.GetBytes(retry, "input.0.namespace").String())
	require.False(t, gjson.GetBytes(retry, "input.0.call_id").Exists())
}

func TestCodexNamedToolOutputDoesNotSupplyOrdinaryCallCoverage(t *testing.T) {
	for _, extra := range []struct {
		name, input string
		validation  FunctionCallOutputValidation
		coverage    ToolCallOutputContextCoverage
	}{
		{"ordinary missing call", `,{"type":"function_call_output","output":"ordinary result"}`, FunctionCallOutputValidation{HasFunctionCallOutput: true, HasFunctionCallOutputMissingCallID: true}, ToolCallOutputContextCoverage{HasFunctionCallOutput: true}},
		{"unmatched paired output", `,{"type":"function_call_output","call_id":"call_1","output":"result"}`, FunctionCallOutputValidation{HasFunctionCallOutput: true}, ToolCallOutputContextCoverage{HasFunctionCallOutput: true}},
		{"referenced paired output", `,{"type":"function_call_output","call_id":"call_1","output":"result"},{"type":"item_reference","id":"call_1"}`, FunctionCallOutputValidation{HasFunctionCallOutput: true, HasItemReferenceForAllCallIDs: true}, ToolCallOutputContextCoverage{HasFunctionCallOutput: true, ContextCoversAllCallIDs: true}},
	} {
		t.Run(extra.name, func(t *testing.T) {
			body := []byte(`{"input":[` + codexNamedContextFixture + extra.input + `]}`)
			var decoded map[string]any
			require.NoError(t, json.Unmarshal(body, &decoded))
			require.Equal(t, extra.validation, ValidateFunctionCallOutputContext(decoded))
			require.Equal(t, extra.validation, ValidateFunctionCallOutputContextBytes(body))
			require.Equal(t, extra.coverage, AnalyzeToolCallOutputContextCoverageBytes(body))
			require.True(t, openAIWSRawPayloadHasToolCallOutput(body), "ordinary replies retain the socket continuation boundary")
		})
	}
}

func TestCodexNamedToolOutputForwardPreservesOfficialPayloadForBothAccountTypes(t *testing.T) {
	for _, target := range []struct{ accountType, baseURL, host string }{
		{AccountTypeAPIKey, "", "api.openai.com"},
		{AccountTypeAPIKey, "https://gov.api.openai.com", "gov.api.openai.com"},
		{AccountTypeOAuth, "", "chatgpt.com"},
		{AccountTypeSetupToken, "", "chatgpt.com"},
	} {
		for _, passthrough := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s/%s/passthrough=%t", target.accountType, target.host, passthrough), func(t *testing.T) {
				upstream := &httpUpstreamRecorder{resp: codexLogicalIdentityAuditResponse()}
				svc := newOpenAIRejectedFieldTestService(upstream)
				account := newOpenAIRejectedFieldTestAccount()
				if target.accountType != AccountTypeAPIKey {
					account = newOpenAIOAuthNamespaceTestAccount()
					account.Type = target.accountType
					account.Extra = make(map[string]any)
				} else {
					account.Credentials["base_url"] = target.baseURL
				}
				account.Extra["openai_passthrough"] = passthrough
				body := []byte(`{"model":"gpt-6.1-sol","stream":true,"store":false,"tool_choice":"auto","input":[` + codexNamedContextFixture + `,{"type":"message","role":"user","id":"msg_input_8c8317ec-e000-4eef-8a92-72c18e1cdbae","content":[{"type":"input_text","text":"review this"}]}]}`)
				c := newOpenAIRejectedFieldTestContext(body)
				c.Request.Header.Set("User-Agent", "codex_cli_rs/0.164.0 (Ubuntu 24.04; x86_64) xterm-256color")
				_, err := svc.Forward(context.Background(), c, account, body)
				require.NoError(t, err)
				require.NotNil(t, upstream.lastReq)
				require.Equal(t, target.host, upstream.lastReq.URL.Hostname())
				require.Equal(t, "function_call_output", gjson.GetBytes(upstream.lastBody, "input.0.type").String())
				require.Equal(t, "agent", gjson.GetBytes(upstream.lastBody, "input.0.namespace").String())
				require.Equal(t, "notifications", gjson.GetBytes(upstream.lastBody, "input.0.name").String())
				require.Equal(t, "Alice mentioned you.", gjson.GetBytes(upstream.lastBody, "input.0.output").String())
				require.False(t, gjson.GetBytes(upstream.lastBody, "input.0.call_id").Exists(), "do not invent a tool invocation for context")
				require.Equal(t, "msg_input_8c8317ec-e000-4eef-8a92-72c18e1cdbae", gjson.GetBytes(upstream.lastBody, "input.1.id").String())
			})
		}
	}
}

func TestCodexNamedToolOutputCompatibleHTTPForward(t *testing.T) {
	for _, passthrough := range []bool{false, true} {
		for _, tc := range []struct {
			name, item, want string
		}{
			{"string", codexNamedContextFixture, "<external_notifications>Alice mentioned you.</external_notifications>"},
			{"text-array", `{"type":"function_call_output","call_id":null,"namespace":"agent","name":"slack_digest","output":[{"type":"input_text","text":"first "},{"type":"input_text","text":"second"}]}`, "<external_slack_digest>first second</external_slack_digest>"},
			{"encrypted-array", `{"type":"function_call_output","namespace":"agent","name":"notifications","output":[{"type":"input_text","text":"first"},{"type":"encrypted_content","encrypted_content":"fixture"}]}`, ""},
		} {
			t.Run(fmt.Sprintf("%s/passthrough=%t", tc.name, passthrough), func(t *testing.T) {
				upstream := &httpUpstreamRecorder{resp: codexLogicalIdentityAuditResponse()}
				svc := newOpenAIRejectedFieldTestService(upstream)
				account := newOpenAIRejectedFieldTestAccount()
				account.Extra["openai_passthrough"] = passthrough
				body := []byte(`{"model":"gpt-6.1-sol","stream":true,"store":false,"input":[` + tc.item +
					`,{"type":"function_call","call_id":"call_1","name":"find","arguments":"{}"},{"type":"function_call_output","call_id":"call_1","output":"paired"}]}`)
				c := newOpenAIRejectedFieldTestContext(body)

				result, err := svc.Forward(c.Request.Context(), c, account, body)

				if tc.want == "" {
					require.Error(t, err)
					require.True(t, isOpenAIRequestTerminalError(err))
					require.Equal(t, http.StatusBadRequest, c.Writer.Status())
					require.Empty(t, upstream.requests)
					require.Nil(t, result)
					return
				}
				require.NoError(t, err)
				require.Len(t, upstream.requests, 1)
				require.Equal(t, "compat.example", upstream.lastReq.URL.Hostname())
				item := gjson.GetBytes(upstream.lastBody, "input.0")
				require.Equal(t, "message", item.Get("type").String())
				require.Equal(t, "user", item.Get("role").String())
				require.Equal(t, tc.want, item.Get("content.0.text").String())
				require.Equal(t, "call_1", gjson.GetBytes(upstream.lastBody, "input.1.call_id").String())
				require.JSONEq(t, `{"type":"function_call_output","call_id":"call_1","output":"paired"}`, gjson.GetBytes(upstream.lastBody, "input.2").Raw)

				// A new credential owner starts from the same canonical request.
				upstream.resp = codexLogicalIdentityAuditResponse()
				oauth := newOpenAIOAuthNamespaceTestAccount()
				_, err = svc.Forward(c.Request.Context(), newOpenAIRejectedFieldTestContext(body), oauth, body)
				require.NoError(t, err)
				require.Len(t, upstream.requests, 2)
				require.JSONEq(t, tc.item, gjson.GetBytes(upstream.lastBody, "input.0").Raw)
			})
		}
	}
}

func TestCodexNamedToolOutputCompatibleWSHTTPBridge(t *testing.T) {
	for _, item := range []string{codexNamedContextFixture, `{"type":"function_call_output","namespace":"agent","name":"notifications","output":[{"type":"input_image","image_url":"https://example.test/image.png"}]}`} {
		nonText := gjson.Get(item, "output").IsArray()
		t.Run(fmt.Sprintf("non-text=%t", nonText), func(t *testing.T) {
			upstream := &httpUpstreamRecorder{resp: codexLogicalIdentityAuditResponse()}
			svc := newOpenAIRejectedFieldTestService(upstream)
			account := newOpenAIRejectedFieldTestAccount()
			payload := []byte(`{"type":"response.create","model":"gpt-6.1-sol","input":[` + item + `]}`)
			c := newOpenAIRejectedFieldTestContext(payload)
			var events [][]byte
			_, err := svc.proxyOpenAIWSHTTPBridgeTurn(c.Request.Context(), c, account, "sk-test", payload, len(payload), "gpt-6.1-sol", "", "", "", "", 1, nil, func(event []byte) error {
				events = append(events, event)
				return nil
			})
			if nonText {
				require.True(t, isOpenAIRequestTerminalError(err))
				require.Empty(t, upstream.requests)
				require.Len(t, events, 1)
				require.Equal(t, "error", gjson.GetBytes(events[0], "type").String())
				require.EqualValues(t, http.StatusBadRequest, gjson.GetBytes(events[0], "status").Int())
				return
			}
			require.NoError(t, err)
			require.Len(t, upstream.requests, 1)
			require.Equal(t, "<external_notifications>Alice mentioned you.</external_notifications>", gjson.GetBytes(upstream.lastBody, "input.0.content.0.text").String())
		})
	}
}
