//go:build unit || !integration

package service

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/ctxkey"
	pluginv1 "github.com/LuckyKuang/sub2api-plus/pkg/pluginapi/v1"
	"github.com/stretchr/testify/require"
)

func testRequestInstructionRules(platform, accountType, text string) []pluginRequestRule {
	return []pluginRequestRule{{
		platform: platform, accountType: accountType, rollout: 100,
		config: pluginRequestInstructionConfig{PlatformOverrides: map[string]string{platform: text}},
	}}
}

func newTestRequestInstructionManager(platform, accountType, text string) *PluginManager {
	manager := &PluginManager{}
	manager.requestRules.Store(testRequestInstructionRules(platform, accountType, text))
	return manager
}

func validRequestManifest() PluginManifest {
	return PluginManifest{
		SchemaVersion: 2,
		ID:            "dev.example.prompt",
		Name:          "Static prompt",
		Version:       "1.0.0",
		Requires: PluginRequirements{
			Sub2API:        ">=0.2.0",
			PluginProtocol: pluginv1.ProtocolVersion,
			TransportAPI:   pluginv1.TransportAPIVersion,
			UIBridge:       pluginv1.UIBridgeVersion,
		},
		Capabilities: []PluginCapability{{
			ID:          PluginCapabilityRequestInstructions,
			Platform:    PlatformStepFun,
			AccountType: AccountTypeOAuth,
		}},
	}
}

func TestPluginManifestV2RequestOnly(t *testing.T) {
	manifest := validRequestManifest()
	require.NoError(t, manifest.Validate())
	require.True(t, manifest.IsRequestOnly())
	require.True(t, manifest.HasRequestInstructions())

	withFile := validRequestManifest()
	withFile.Files = map[string]string{"prompt.txt": "hash"}
	require.ErrorContains(t, withFile.Validate(), "纯请求处理插件")

	withRuntime := validRequestManifest()
	withRuntime.Runtimes = map[string]PluginRuntime{"darwin-arm64": {Path: "bin/plugin"}}
	require.ErrorContains(t, withRuntime.Validate(), "纯请求处理插件")

	schemaOne := validRequestManifest()
	schemaOne.SchemaVersion = 1
	require.ErrorContains(t, schemaOne.Validate(), "版本 2")

	unknownPlatform := validRequestManifest()
	unknownPlatform.Capabilities[0].Platform = "not-a-platform"
	require.ErrorContains(t, unknownPlatform.Validate(), "具体平台")

	transportOtherPlatform := validRequestManifest()
	transportOtherPlatform.Capabilities = []PluginCapability{{
		ID: PluginCapabilityOpenAIOAuthOutbound, Platform: PlatformAnthropic, AccountType: AccountTypeOAuth,
	}}
	transportOtherPlatform.Runtimes = map[string]PluginRuntime{"darwin-arm64": {Path: "bin/plugin"}}
	transportOtherPlatform.UI = &PluginUIManifest{Entrypoint: "ui/index.html"}
	transportOtherPlatform.Files = map[string]string{"bin/plugin": strings.Repeat("a", 64), "ui/index.html": strings.Repeat("b", 64)}
	require.ErrorContains(t, transportOtherPlatform.Validate(), "仅支持 OpenAI OAuth")
}

func TestPluginRequestInstructionConfigPrecedenceAndValidation(t *testing.T) {
	config, err := validatePluginRequestInstructionConfig([]byte(`{
		"default_text":"default",
		"platform_overrides":{"stepfun":"platform"},
		"account_overrides":[{"platform":"stepfun","account_type":"oauth","text":"exact"}]
	}`))
	require.NoError(t, err)
	require.Equal(t, "exact", config.resolve(PlatformStepFun, AccountTypeOAuth))
	require.Equal(t, "platform", config.resolve(PlatformStepFun, AccountTypeAPIKey))
	require.Equal(t, "default", config.resolve(PlatformOpenAI, AccountTypeOAuth))

	_, err = validatePluginRequestInstructionConfig([]byte(`{"platform_overrides":{"unknown":"x"}}`))
	require.Error(t, err)
	_, err = validatePluginRequestInstructionConfig([]byte(`{"account_overrides":[{"platform":"stepfun","account_type":"oauth","text":"a"},{"platform":"stepfun","account_type":"oauth","text":"b"}]}`))
	require.Error(t, err)
	_, err = validatePluginRequestInstructionConfig([]byte(`{"default_text":"prompt\u0000text"}`))
	require.ErrorContains(t, err, "NUL")
}

func TestPluginRequestInstructionGroupIDsMustBePositiveUniqueIntegers(t *testing.T) {
	for _, invalid := range []string{`[0]`, `[-1]`, `[8,8]`, `[null]`, `[1.5]`, `["8"]`, `{}`} {
		_, err := validatePluginRequestInstructionConfig([]byte(`{"group_ids":` + invalid + `}`))
		require.ErrorContains(t, err, "group_ids", invalid)
	}
}

func TestCodingAssistantSaveConfigEnablesAndClearsGroupWhitelist(t *testing.T) {
	ctx := context.Background()
	manifest := validRequestManifest()
	manifest.ID = codingAssistantPluginKey
	installation := &PluginInstallation{
		ID: 9, PluginKey: manifest.ID, Manifest: manifest,
		Bindings: []PluginBinding{{
			Capability: PluginCapabilityRequestInstructions, Platform: PlatformStepFun,
			AccountType: AccountTypeOAuth, Enabled: true, RolloutPercent: 100,
		}},
	}
	repo := &pluginConfigRepository{pluginTokenRepository: pluginTokenRepository{installation: installation}}
	manager := &PluginManager{repo: repo, encryptor: pluginTokenEncryptor{}}
	const groupID int64 = 9007199254740993
	allowed := context.WithValue(ctx, ctxkey.AuthenticatedGroupID, groupID)
	other := context.WithValue(ctx, ctxkey.AuthenticatedGroupID, groupID-1)
	account := &Account{ID: 42, Platform: PlatformStepFun, Type: AccountTypeOAuth}
	for _, tc := range []struct {
		name string
		raw  string
		want string
	}{
		{"legacy", `{"prompt":"common","platform_overrides":{"stepfun":"platform"}}`, ""},
		{"configured", `{"group_ids":[9007199254740993],"prompt":"common","platform_overrides":{"stepfun":"platform"}}`, "platform"},
		{"cleared", `{"group_ids":[],"prompt":"common","platform_overrides":{"stepfun":"platform"}}`, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, err := manager.SaveConfig(ctx, installation.ID, []byte(tc.raw))
			require.NoError(t, err)
			stored, err := manager.GetConfig(ctx, installation.ID)
			require.NoError(t, err)
			require.JSONEq(t, tc.raw, string(stored))
			require.Equal(t, tc.want, manager.RequestInstructionsForAccount(allowed, account))
			require.Empty(t, manager.RequestInstructionsForAccount(other, account))
		})
	}
}

func TestPluginRequestInstructionRoleConfig(t *testing.T) {
	config, err := validatePluginRequestInstructionConfig([]byte(`{
		"name":" 编码小助手 ",
		"description":"技术写作与故障排查",
		"prompt":"  用中文回答。\n先给结论。  ",
		"default_text":"旧默认提示词",
		"platform_overrides":{"openai":" 给出可执行步骤。 ","gemini":" "},
		"account_overrides":[
			{"platform":"openai","account_type":"oauth","text":" 优先给出示例。 "},
			{"platform":"anthropic","account_type":"bedrock","text":" "}
		]
	}`))
	require.NoError(t, err)
	require.Equal(t, "技术写作与故障排查", config.Description)
	require.Equal(t, "【编码小助手】\n优先给出示例。", config.resolve(PlatformOpenAI, AccountTypeOAuth))
	require.Equal(t, "【编码小助手】\n给出可执行步骤。", config.resolve(PlatformOpenAI, AccountTypeAPIKey))
	require.Equal(t, "【编码小助手】\n用中文回答。\n先给结论。", config.resolve(PlatformGemini, AccountTypeAPIKey))
	require.Empty(t, config.resolve(PlatformAnthropic, AccountTypeBedrock))

	config.Prompt = ""
	require.Equal(t, "【编码小助手】\n旧默认提示词", config.resolve(PlatformGemini, AccountTypeAPIKey))
	config.DefaultText = ""
	require.Empty(t, config.resolve(PlatformGemini, AccountTypeAPIKey))
	require.Equal(t, "【编码小助手】\n给出可执行步骤。", config.resolve(PlatformOpenAI, AccountTypeAPIKey))

	for _, raw := range []string{
		`{"name":"编码小助手\u0000"}`,
		`{"description":"专长\u0000"}`,
		`{"prompt":"提示词\u0000"}`,
	} {
		_, err := validatePluginRequestInstructionConfig([]byte(raw))
		require.ErrorContains(t, err, "NUL", raw)
	}
}

func TestPluginRequestInstructionAdditionalCredentialScopes(t *testing.T) {
	for _, tc := range []struct {
		platform, accountType string
		valid                 bool
	}{
		{PlatformAntigravity, AccountTypeUpstream, true},
		{PlatformAnthropic, AccountTypeBedrock, true},
		{PlatformAnthropic, AccountTypeServiceAccount, true},
		{PlatformGemini, AccountTypeServiceAccount, true},
		{PlatformOpenAI, AccountTypeUpstream, false},
		{PlatformGemini, AccountTypeBedrock, false},
		{PlatformAntigravity, AccountTypeServiceAccount, false},
	} {
		t.Run(tc.platform+"/"+tc.accountType, func(t *testing.T) {
			manifest := validRequestManifest()
			manifest.Capabilities[0].Platform = tc.platform
			manifest.Capabilities[0].AccountType = tc.accountType
			raw, err := json.Marshal(pluginRequestInstructionConfig{
				AccountOverrides: []pluginRequestAccountOverride{{Platform: tc.platform, AccountType: tc.accountType, Text: "role"}},
			})
			require.NoError(t, err)
			config, configErr := validatePluginRequestInstructionConfig(raw)
			if tc.valid {
				require.NoError(t, manifest.Validate())
				require.NoError(t, configErr)
				require.Equal(t, "role", config.resolve(tc.platform, tc.accountType))
			} else {
				require.Error(t, manifest.Validate())
				require.Error(t, configErr)
			}
			manifest.Capabilities[0].ID = PluginCapabilityOutboundTransport
			require.ErrorContains(t, manifest.Validate(), "出站传输能力仅支持")
		})
	}
}

func TestPluginRequestInstructionsLeaveInputTokenCountsUnchanged(t *testing.T) {
	manager := newTestRequestInstructionManager(PlatformOpenAI, AccountTypeAPIKey, "developer role")
	const body = `{"input":"hi","instructions":"client instruction"}`
	request := httptest.NewRequest(http.MethodPost, "/v1/responses/input_tokens", strings.NewReader(body))
	request, err := applyPluginRequestInstructionsWithManager(manager, request, &Account{Platform: PlatformOpenAI, Type: AccountTypeAPIKey})
	require.NoError(t, err)
	t.Cleanup(func() { require.NoError(t, request.Body.Close()) })
	got, err := io.ReadAll(request.Body)
	require.NoError(t, err)
	require.Equal(t, body, string(got))
}

func TestPluginRequestInstructionsApplyOnceForAccountProbe(t *testing.T) {
	manager := newTestRequestInstructionManager(PlatformOpenAI, AccountTypeAPIKey, "Coding assistant role")
	manager.publishMultiTransportRoutes(nil)
	upstream := &httpUpstreamRecorder{
		resp: &http.Response{StatusCode: http.StatusOK, Body: http.NoBody},
	}
	svc := &AccountTestService{pluginManager: manager, httpUpstream: upstream}
	request := httptest.NewRequest(http.MethodPost, "https://api.openai.com/v1/responses", strings.NewReader(`{"input":"hi","instructions":"client instruction"}`))
	account := &Account{ID: 61, Platform: PlatformOpenAI, Type: AccountTypeAPIKey}
	response, err := svc.doOpenAIAccountTestUpstream(request, "", account, false)
	require.NoError(t, err)
	t.Cleanup(func() { _ = response.Body.Close() })
	require.JSONEq(t, `{"input":"hi","instructions":"Coding assistant role\n\nclient instruction"}`, string(upstream.lastBody))
}

func TestPluginRequestInstructionsKeepOriginalBodyForCredentialRetry(t *testing.T) {
	manager := &PluginManager{}
	manager.requestRules.Store(append(
		testRequestInstructionRules(PlatformKimi, AccountTypeOAuth, "Kimi role"),
		testRequestInstructionRules(PlatformMiniMax, AccountTypeOAuth, "MiniMax role")...,
	))
	const originalBody = `{"system":"client instruction","messages":[{"role":"user","content":"hi"}]}`
	request, err := http.NewRequest(http.MethodPost, "https://example.invalid/v1/messages", strings.NewReader(originalBody))
	require.NoError(t, err)
	for _, tc := range []struct {
		platform, role string
	}{
		{PlatformKimi, "Kimi role"},
		{PlatformKimi, "Kimi role"},
		{PlatformMiniMax, "MiniMax role"},
	} {
		attempt := request.Clone(request.Context())
		attempt.Body, err = request.GetBody()
		require.NoError(t, err)
		// Credential refresh takes the next GetBody from the request passed to
		// the final preparation hook, just as provider-native retries do.
		request = attempt
		outbound, err := applyPluginRequestInstructionsWithManager(manager, request, &Account{Platform: tc.platform, Type: AccountTypeOAuth})
		require.NoError(t, err)
		actual, err := io.ReadAll(outbound.Body)
		require.NoError(t, err)
		require.NoError(t, outbound.Body.Close())
		want := `{"system":"` + tc.role + `\n\nclient instruction","messages":[{"role":"user","content":"hi"}]}`
		require.JSONEq(t, want, string(actual))
	}
}

func TestPluginResponsesWSInstructionUsesCredentialOwner(t *testing.T) {
	manager := newTestRequestInstructionManager(PlatformOpenAI, AccountTypeOAuth, "OAuth role")
	service := &OpenAIGatewayService{pluginManager: manager}
	owner := &Account{ID: 37, Platform: PlatformOpenAI, Type: AccountTypeOAuth}
	selected := &Account{ID: 36, Platform: PlatformOpenAI, Type: AccountTypeAPIKey, ParentAccountID: &owner.ID}
	ctx := context.WithValue(context.Background(), requestCredentialOwnerContextKey{}, requestCredentialOwnerEvidence{
		selected: outboundIdentityOwnerKey(selected), owner: owner,
	})
	create := []byte(`{"type":"response.create","instructions":"client","input":"hi"}`)
	require.JSONEq(t, `{"type":"response.create","instructions":"OAuth role\n\nclient","input":"hi"}`, string(service.applyPluginResponsesWSInstructions(ctx, selected, create)))
	control := []byte(`{"type":"response.cancel"}`)
	require.Equal(t, control, service.applyPluginResponsesWSInstructions(ctx, selected, control))
}

func TestCodingAssistantGroupWhitelistOnHTTPAndResponsesWebSocket(t *testing.T) {
	const allowedID, otherID int64 = 27, 28
	config := pluginRequestInstructionConfig{
		Prompt:            "common",
		PlatformOverrides: map[string]string{PlatformOpenAI: "platform"},
		AccountOverrides:  []pluginRequestAccountOverride{{Platform: PlatformOpenAI, AccountType: AccountTypeOAuth, Text: "OAuth"}},
	}
	allowedGroup := context.WithValue(context.Background(), ctxkey.AuthenticatedGroupID, allowedID)
	otherGroup := context.WithValue(context.Background(), ctxkey.AuthenticatedGroupID, otherID)
	// All requests can route to the same accounts. A routing fallback can also
	// replace Group without changing the authenticated request's scope.
	openAI := &Account{ID: 11, Platform: PlatformOpenAI, Type: AccountTypeAPIKey, GroupIDs: []int64{allowedID, otherID}}
	oauth := &Account{ID: 12, Platform: PlatformOpenAI, Type: AccountTypeOAuth, GroupIDs: openAI.GroupIDs}
	deepSeek := &Account{ID: 13, Platform: PlatformDeepseek, Type: AccountTypeAPIKey, GroupIDs: openAI.GroupIDs}
	const httpBody = `{"input":"hi","instructions":"client","extension":{"keep":true}}`
	const wsBody = `{"type":"response.create","input":"hi","instructions":"client","extension":{"keep":true}}`
	for _, tc := range []struct {
		name     string
		ctx      context.Context
		account  *Account
		groupIDs []int64
		want     string
	}{
		{"legacy", allowedGroup, openAI, nil, "client"},
		{"empty", allowedGroup, openAI, []int64{}, "client"},
		{"ungrouped", context.Background(), openAI, []int64{allowedID}, "client"},
		{"other ingress group, fallback to allowed group", context.WithValue(otherGroup, ctxkey.Group, &Group{ID: allowedID}), openAI, []int64{allowedID}, "client"},
		{"allowed ingress group, fallback to other group", context.WithValue(allowedGroup, ctxkey.Group, &Group{ID: otherID}), openAI, []int64{allowedID}, "platform\n\nclient"},
		{"platform", allowedGroup, openAI, []int64{3, allowedID}, "platform\n\nclient"},
		{"account override excluded", otherGroup, oauth, []int64{allowedID}, "client"},
		{"account override", allowedGroup, oauth, []int64{allowedID}, "OAuth\n\nclient"},
		{"common excluded", otherGroup, deepSeek, []int64{allowedID}, "client"},
		{"common", allowedGroup, deepSeek, []int64{allowedID}, "common\n\nclient"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			config := config
			config.GroupIDs = tc.groupIDs
			manager := &PluginManager{}
			manager.requestRules.Store([]pluginRequestRule{
				{pluginKey: codingAssistantPluginKey, platform: tc.account.Platform, accountType: tc.account.Type, rollout: 100, config: config},
			})
			gateway := &OpenAIGatewayService{pluginManager: manager}
			request := httptest.NewRequest(http.MethodPost, "/v1/responses", strings.NewReader(httpBody)).WithContext(tc.ctx)
			request.Header.Set("X-Composite-Group-ID", "27")
			outbound, err := gateway.applyPluginRequestInstructions(request, tc.account)
			require.NoError(t, err)
			actual, err := io.ReadAll(outbound.Body)
			require.NoError(t, err)
			require.NoError(t, outbound.Body.Close())
			want, err := json.Marshal(tc.want)
			require.NoError(t, err)
			require.JSONEq(t, `{"input":"hi","instructions":`+string(want)+`,"extension":{"keep":true}}`, string(actual))
			if tc.want == "client" {
				require.Same(t, request, outbound)
				require.Equal(t, httpBody, string(actual))
			}
			if tc.account.Platform == PlatformOpenAI {
				got := gateway.applyPluginResponsesWSInstructions(tc.ctx, tc.account, []byte(wsBody))
				require.JSONEq(t, `{"type":"response.create","input":"hi","instructions":`+string(want)+`,"extension":{"keep":true}}`, string(got))
				if tc.want == "client" {
					require.Equal(t, wsBody, string(got))
				}
			}
		})
	}
}

func TestPluginRequestInstructionsMatchOwnerAndRollout(t *testing.T) {
	manager := &PluginManager{}
	manager.requestRules.Store([]pluginRequestRule{
		{pluginID: 1, platform: PlatformStepFun, accountType: AccountTypeOAuth, rollout: 100, config: pluginRequestInstructionConfig{DefaultText: "first"}},
		{pluginID: 2, platform: PlatformStepFun, accountType: AccountTypeOAuth, rollout: 100, config: pluginRequestInstructionConfig{DefaultText: "second"}},
		{pluginID: 3, platform: PlatformStepFun, accountType: AccountTypeAPIKey, rollout: 100, config: pluginRequestInstructionConfig{DefaultText: "api key"}},
	})
	account := &Account{ID: 42, Platform: PlatformStepFun, Type: AccountTypeOAuth}
	require.Equal(t, "first\n\nsecond", manager.RequestInstructionsForAccount(context.Background(), account))
	require.Empty(t, manager.RequestInstructionsForAccount(context.Background(), &Account{ID: 42, Platform: PlatformOpenAI, Type: AccountTypeOAuth}))

	manager.requestRules.Store([]pluginRequestRule{{
		pluginID: 1, platform: PlatformStepFun, accountType: AccountTypeOAuth, rollout: 1,
		config: pluginRequestInstructionConfig{DefaultText: "rare"},
	}})
	account.ID = 1
	require.Equal(t, "", manager.RequestInstructionsForAccount(context.Background(), account))
}

func TestApplyPluginRequestInstructions(t *testing.T) {
	chat := []byte(`{"messages":[{"role":"system","content":"existing"},{"role":"user","content":"hi"}],"tools":[{"type":"function"}]}`)
	got, changed := ApplyPluginRequestInstructions(chat, APIProtocolChatCompletions, "Prepend")
	require.True(t, changed)
	require.JSONEq(t, `{"messages":[{"role":"system","content":"Prepend\n\nexisting"},{"role":"user","content":"hi"}],"tools":[{"type":"function"}]}`, string(got))

	chatNoSystem := []byte(`{"messages":[{"role":"user","content":"hi"}]}`)
	got, changed = ApplyPluginRequestInstructions(chatNoSystem, APIProtocolChatCompletions, "Prepend")
	require.True(t, changed)
	require.JSONEq(t, `{"messages":[{"role":"system","content":"Prepend"},{"role":"user","content":"hi"}]}`, string(got))

	responses := []byte(`{"input":"hi","instructions":"existing"}`)
	got, changed = ApplyPluginRequestInstructions(responses, APIProtocolResponses, "Prepend")
	require.True(t, changed)
	require.JSONEq(t, `{"input":"hi","instructions":"Prepend\n\nexisting"}`, string(got))

	anthropic := []byte(`{"system":[{"type":"text","text":"existing"}],"messages":[]}`)
	got, changed = ApplyPluginRequestInstructions(anthropic, APIProtocolAnthropic, "Prepend")
	require.True(t, changed)
	var root map[string]any
	require.NoError(t, json.Unmarshal(got, &root))
	system, ok := root["system"].([]any)
	require.True(t, ok)
	require.Len(t, system, 2)
	firstPart, ok := system[0].(map[string]any)
	require.True(t, ok)
	require.Equal(t, "Prepend", firstPart["text"])
	secondPart, ok := system[1].(map[string]any)
	require.True(t, ok)
	require.Equal(t, "existing", secondPart["text"])

	gemini := []byte(`{"contents":[],"systemInstruction":{"parts":[{"text":"existing"}]}}`)
	got, changed = ApplyPluginRequestInstructions(gemini, "gemini", "Prepend")
	require.True(t, changed)
	require.Contains(t, string(got), `"systemInstruction":{"parts":[{"text":"Prepend"},{"text":"existing"}]}`)
	geminiSnake := []byte(`{"contents":[],"system_instruction":{"parts":[{"text":"existing"}]}}`)
	got, changed = ApplyPluginRequestInstructions(geminiSnake, "gemini", "Prepend")
	require.True(t, changed)
	require.JSONEq(t, `{"contents":[],"system_instruction":{"parts":[{"text":"Prepend"},{"text":"existing"}]}}`, string(got))
	geminiCached := []byte(`{"contents":[],"cachedContent":"cachedContents/abcdef"}`)
	got, changed = ApplyPluginRequestInstructions(geminiCached, "gemini", "Prepend")
	require.False(t, changed)
	require.Equal(t, geminiCached, got)

	_, changed = ApplyPluginRequestInstructions([]byte(`not json`), APIProtocolChatCompletions, "Prepend")
	require.False(t, changed)
	_, changed = ApplyPluginRequestInstructions(chat, APIProtocolChatCompletions, "")
	require.False(t, changed)
}
