//go:build unit

package service

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/openai"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func TestOfficialAPIKeyProbesFinalWire(t *testing.T) {
	for _, tc := range []struct {
		name, platform, baseURL string
		kind                    string
		standard                bool
	}{
		{"anthropic official", PlatformAnthropic, "https://api.anthropic.com", AccountTypeAPIKey, true},
		{"anthropic relay", PlatformAnthropic, "https://relay.example/v1", AccountTypeAPIKey, false},
		{"anthropic lookalike", PlatformAnthropic, "https://api.anthropic.com.evil.example", AccountTypeAPIKey, false},
		{"openai official", PlatformOpenAI, "https://api.openai.com/v1", AccountTypeAPIKey, true},
		{"openai relay", PlatformOpenAI, "https://relay.example/v1", AccountTypeAPIKey, false},
		{"openai lookalike", PlatformOpenAI, "https://api.openai.com.evil.example/v1", AccountTypeAPIKey, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c, _ := newTestContext()
			upstream := &queuedHTTPUpstream{responses: []*http.Response{newJSONResponse(http.StatusOK, "data: {\"type\":\"response.completed\"}\n\n")}}
			svc := &AccountTestService{settingService: openAIProbeNativeSettings(), httpUpstream: upstream, cfg: codexTransportTestConfig()}
			account := &Account{ID: 301, Platform: tc.platform, Type: tc.kind, Concurrency: 1, Credentials: map[string]any{
				"api_key": "sk-probe", "access_token": "oauth-probe", "base_url": tc.baseURL,
			}}
			if tc.platform == PlatformOpenAI {
				account.Extra = map[string]any{"openai_responses_supported": true}
				require.NoError(t, svc.testOpenAIAccountConnection(c, account, "gpt-5.4", "", AccountTestModeDefault))
			} else {
				require.NoError(t, svc.testClaudeAccountConnection(c, account, "claude-sonnet-4-5", ""))
			}
			require.Len(t, upstream.requests, 1)
			req := upstream.requests[0]
			body, err := io.ReadAll(req.Body)
			require.NoError(t, err)
			if tc.platform == PlatformAnthropic {
				require.Equal(t, "2023-06-01", req.Header.Get("anthropic-version"))
				require.Equal(t, "sk-probe", req.Header.Get("x-api-key"))
			} else {
				require.NotEmpty(t, req.Header.Get("Authorization"), "authentication must survive probe simplification")
			}
			require.NotEmpty(t, req.Header.Get("User-Agent"))
			if !tc.standard {
				return
			}
			require.NotContains(t, string(body), "You are Claude Code")
			require.NotContains(t, string(body), openai.DefaultInstructions)
			if tc.platform == PlatformAnthropic {
				require.JSONEq(t, `{"model":"claude-sonnet-4-5","messages":[{"role":"user","content":"hi"}],"max_tokens":128,"stream":true}`, string(body))
				return
			}
			require.JSONEq(t, `{"model":"gpt-5.4","input":[{"role":"user","content":[{"type":"input_text","text":"hi"}]}],"stream":true}`, string(body))
			if tc.platform == PlatformOpenAI {
				require.Empty(t, req.Header.Get("Originator"))
				require.Empty(t, req.Header.Get("Version"))
				require.NotContains(t, req.Header.Get("User-Agent"), "codex_cli_rs")
				require.Equal(t, "OpenAI/JS 6.34.0", req.Header.Get("User-Agent"))
				require.Equal(t, "6.34.0", req.Header.Get("X-Stainless-Package-Version"))
			}
		})
	}
}

func TestOfficialOpenAIProbeRejectsCodexIdentityCandidatesAtomically(t *testing.T) {
	c, _ := newTestContext()
	upstream := &queuedHTTPUpstream{responses: []*http.Response{newJSONResponse(http.StatusOK, "data: {\"type\":\"response.completed\"}\n\n")}}
	svc := &AccountTestService{settingService: openAIProbeNativeSettings(), httpUpstream: upstream, cfg: codexTransportTestConfig()}
	account := &Account{ID: 302, Platform: PlatformOpenAI, Type: AccountTypeAPIKey, Concurrency: 1,
		Credentials: map[string]any{"api_key": "sk-probe", "base_url": "https://api.openai.com/v1", "user_agent": "codex_cli_rs/0.177.4 (Ubuntu 24.04; x86_64) xterm-256color"},
		Extra:       map[string]any{"openai_responses_supported": true},
	}
	require.NoError(t, svc.testOpenAIAccountConnection(c, account, "gpt-5.4", "", ""))
	require.Equal(t, "OpenAI/JS 6.34.0", upstream.requests[0].Header.Get("User-Agent"))
	require.Empty(t, upstream.requests[0].Header.Get("Originator"))
}

func TestOfficialOpenAIChatProbeRejectsCodexIdentity(t *testing.T) {
	c, _ := newTestContext()
	upstream := &queuedHTTPUpstream{responses: []*http.Response{newJSONResponse(http.StatusOK, "data: {\"id\":\"chatcmpl_probe\",\"object\":\"chat.completion.chunk\",\"model\":\"gpt-5.4\",\"choices\":[{\"index\":0,\"delta\":{\"content\":\"ok\"},\"finish_reason\":null}]}\n\ndata: [DONE]\n\n")}}
	svc := &AccountTestService{settingService: openAIProbeNativeSettings(), httpUpstream: upstream, cfg: codexTransportTestConfig()}
	account := &Account{ID: 302, Platform: PlatformOpenAI, Type: AccountTypeAPIKey, Concurrency: 1,
		Credentials: map[string]any{"api_key": "sk-probe", "base_url": "https://api.openai.com/v1", "user_agent": "codex_cli_rs/0.177.4 (Ubuntu 24.04; x86_64) xterm-256color"},
		Extra:       map[string]any{"openai_responses_supported": false},
	}
	require.NoError(t, svc.testOpenAIAccountConnection(c, account, "gpt-5.4", "", ""))
	require.Len(t, upstream.requests, 1)
	req := upstream.requests[0]
	require.Equal(t, "/v1/chat/completions", req.URL.Path)
	require.Equal(t, "OpenAI/JS 6.34.0", req.Header.Get("User-Agent"))
	require.Empty(t, req.Header.Get("Originator"))
	require.Empty(t, req.Header.Get("Version"))
	require.NotContains(t, req.Header.Get("User-Agent"), "codex_cli_rs")
}

func TestOAuthProbeRetainsCodexPayloadAndIdentity(t *testing.T) {
	c, _ := newTestContext()
	upstream := &queuedHTTPUpstream{responses: []*http.Response{newJSONResponse(http.StatusOK, "data: {\"type\":\"response.completed\"}\n\n")}}
	svc := &AccountTestService{settingService: openAIProbeNativeSettings(), httpUpstream: upstream, cfg: codexTransportTestConfig()}
	account := &Account{ID: 303, Platform: PlatformOpenAI, Type: AccountTypeOAuth, Concurrency: 1, Credentials: map[string]any{"access_token": "oauth-probe"}}
	require.NoError(t, svc.testOpenAIAccountConnection(c, account, "gpt-5.4", "", ""))
	req := upstream.requests[0]
	body, err := io.ReadAll(req.Body)
	require.NoError(t, err)
	require.Equal(t, openai.DefaultInstructions, gjson.GetBytes(body, "instructions").String())
	require.Equal(t, "false", gjson.GetBytes(body, "store").String())
	require.NotEmpty(t, req.Header.Get("Originator"))
	require.NotEmpty(t, req.Header.Get("Version"))
	require.Contains(t, req.Header.Get("User-Agent"), "codex_cli_rs")
}

func TestCodex62SystemAndDefaultPrefixFinalWire(t *testing.T) {
	for _, model := range []string{"gpt-6.2-sol", "gpt-6.3-astra"} {
		for _, tc := range []struct {
			name, input, wantInput string
			previous               bool
			compact                bool
		}{
			{"initial user", `[{"role":"user","content":"hi"}]`, "", false, false},
			{"leading controls", `[{"type":"additional_tools","id":"at_1"},{"type":"configuration_update","reasoning":{"effort":"high"}},{"role":"user","content":"hi"}]`, "", false, false},
			{"system in place", `[{"role":"system","content":[{"type":"input_text","text":"explicit"},{"type":"input_image","image_url":"https://example.test/a.png"}]},{"role":"user","content":"hi"}]`, "", false, false},
			{"existing developer", `[{"role":"developer","content":"custom"},{"role":"user","content":"hi"}]`, "", false, false},
			{"continuation", `[{"role":"user","content":"again"}]`, "", true, false},
			{"tool only", `[{"type":"function_call","name":"lookup","call_id":"call_1","arguments":"{}"}]`, "", false, false},
			{"compact", `[{"role":"user","content":"compact"},{"type":"compaction_trigger"}]`, "", false, true},
		} {
			t.Run(model+"/"+tc.name, func(t *testing.T) {
				body := map[string]any{"model": model, "input": json.RawMessage(tc.input), "stream": true}
				if tc.previous {
					body["previous_response_id"] = "resp_previous"
				}
				raw, err := json.Marshal(body)
				require.NoError(t, err)
				decoded := decodeOpenAIJSONTestMap(t, raw)
				result := applyCodexOAuthTransformWithOptions(decoded, codexOAuthTransformOptions{IsCompact: tc.compact})
				require.NoError(t, result.Error)
				got, err := json.Marshal(decoded)
				require.NoError(t, err)
				if !tc.compact {
					require.Empty(t, gjson.GetBytes(got, "instructions").String())
				}
				items := gjson.GetBytes(got, "input").Array()
				for _, item := range items {
					require.NotEqual(t, "system", item.Get("role").String())
				}
				if tc.previous || tc.compact || tc.name == "tool only" || tc.name == "existing developer" {
					for _, item := range items {
						content := item.Get("content")
						if content.IsArray() {
							content = content.Get("0.text")
						}
						require.NotEqual(t, openai.CodexBaseInstructionsForModel(model), content.String())
					}
				}
				if tc.name == "initial user" {
					require.Len(t, items, 2)
					require.Equal(t, "developer", items[0].Get("role").String())
					require.Equal(t, strings.TrimSpace(openai.CodexBaseInstructionsForModel(model)), items[0].Get("content.0.text").String())
					require.Equal(t, "user", items[1].Get("role").String())
				}
				if tc.name == "system in place" {
					require.Equal(t, "developer", items[0].Get("role").String())
					require.Equal(t, "explicit", items[0].Get("content.0.text").String())
					require.Equal(t, "input_image", items[0].Get("content.1.type").String())
					require.Len(t, items, 2)
				}
				if tc.name == "leading controls" {
					require.Len(t, items, 4)
					require.Equal(t, "additional_tools", items[0].Get("type").String())
					require.Equal(t, "configuration_update", items[1].Get("type").String())
					require.Equal(t, "developer", items[2].Get("role").String())
					require.Equal(t, strings.TrimSpace(openai.CodexBaseInstructionsForModel(model)), items[2].Get("content.0.text").String())
					require.Equal(t, "user", items[3].Get("role").String())
					result = applyCodexOAuthTransformWithOptions(decoded, codexOAuthTransformOptions{IsCompact: tc.compact})
					require.NoError(t, result.Error)
					again, err := json.Marshal(decoded)
					require.NoError(t, err)
					require.Len(t, gjson.GetBytes(again, "input").Array(), 4, "reapplying the transform must not duplicate the prefix")
				}
			})
		}
	}
}

func decodeOpenAIJSONTestMap(t *testing.T, body []byte) map[string]any {
	t.Helper()
	var decoded map[string]any
	require.NoError(t, json.Unmarshal(body, &decoded))
	return decoded
}

func TestOAuthImageSupplementMappingAndDedupe(t *testing.T) {
	account := &Account{Platform: PlatformOpenAI, Type: AccountTypeOAuth, Credentials: map[string]any{
		"model_mapping": map[string]any{
			"custom-img": "gpt-image-2", "gpt-image-fake": "gpt-5.4", "gpt-image-*": "gpt-image-2",
		},
	}}
	seen := map[string]struct{}{"gpt-5.4": {}}
	models := openAIOAuthSupplementImageModels(account, seen)
	ids := make([]string, 0, len(models))
	for _, model := range models {
		ids = append(ids, model.ID)
	}
	require.Contains(t, ids, "custom-img")
	require.NotContains(t, ids, "gpt-image-fake")
	require.NotContains(t, ids, "gpt-image-*")
	require.Contains(t, ids, "gpt-image-2", "the wildcard explicitly supports native image IDs")
	require.NotContains(t, ids, "gpt-image-*", "wildcard aliases themselves are never synthesized")
	require.Empty(t, openAIOAuthSupplementImageModels(account, seen), "seen entries are deduplicated")
	require.Empty(t, openAIOAuthSupplementImageModels(&Account{Platform: PlatformOpenAI, Type: AccountTypeAPIKey}, nil), "API-key discovery remains authoritative")
}

func TestWSAdditionalToolsIDsStayStableAcrossPrewarmAndReconnect(t *testing.T) {
	const id = "at_01a27eae-8199-71c3-b9ca-174bb9204d26"
	body := []byte(`{"type":"response.create","model":"gpt-6.3-astra","previous_response_id":"resp_prewarm","input":[{"type":"additional_tools","id":"` + id + `"},{"type":"item_reference","id":"` + id + `"},{"role":"user","content":"hi"}]}`)
	account := &Account{Platform: PlatformOpenAI, Type: AccountTypeOAuth}
	for round := 0; round < 3; round++ {
		out, _, err := normalizeOpenAIResponsesWebSocketCompatibilityBody(body, account, true)
		require.NoError(t, err)
		require.Equal(t, id, gjson.GetBytes(out, "input.0.id").String())
		require.Equal(t, id, gjson.GetBytes(out, "input.1.id").String())
		require.Contains(t, string(out), id, "native WebSocket transport keeps the declaration and reference")
	}
	httpBody, _, err := normalizeOpenAIResponsesCompatibilityBodyWithOptions(body, account, openAIResponsesCompatibilityOptions{})
	require.NoError(t, err)
	require.NotContains(t, string(httpBody), id)
	again, _, err := normalizeOpenAIResponsesWebSocketCompatibilityBody(body, account, true)
	require.NoError(t, err)
	require.True(t, strings.Contains(string(again), id), "a bridged HTTP attempt cannot mutate the source frame")
}

// docs/protocols/OPENAI_RESPONSES.md permits a synthesized prefix only without
// guidance. A later developer or system message must survive the rewrite once,
// in place, without a new prefix or a copy in instructions.
func TestCodexUserFirstHistoryWithGuidance(t *testing.T) {
	for _, role := range []string{"developer", "system"} {
		t.Run(role, func(t *testing.T) {
			body := decodeOpenAIJSONTestMap(t, []byte(`{"model":"gpt-6.3-astra","input":[{"role":"user","content":"earlier"},{"role":"`+role+`","content":"explicit"},{"role":"user","content":"now"}]}`))
			result := applyCodexOAuthTransformWithOptions(body, codexOAuthTransformOptions{})
			require.NoError(t, result.Error)
			require.Empty(t, body["instructions"])
			raw, err := json.Marshal(body["input"])
			require.NoError(t, err)
			require.JSONEq(t, `[{"role":"user","content":"earlier"},{"role":"developer","content":"explicit"},{"role":"user","content":"now"}]`, string(raw))
		})
	}
}
