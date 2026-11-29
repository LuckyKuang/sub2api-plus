//go:build unit || !integration

package service

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
	pluginv1 "github.com/LuckyKuang/sub2api-plus/pkg/pluginapi/v1"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
	"google.golang.org/grpc"
)

type pluginTokenRepository struct {
	PluginRepository
	installation *PluginInstallation
	listErr      error
}

func (r *pluginTokenRepository) List(context.Context) ([]*PluginInstallation, error) {
	if r.listErr != nil {
		return nil, r.listErr
	}
	if r.installation == nil {
		return nil, nil
	}
	copy := *r.installation
	return []*PluginInstallation{&copy}, nil
}

func (r *pluginTokenRepository) GetByID(context.Context, int64) (*PluginInstallation, error) {
	if r.installation == nil {
		return nil, errors.New("插件不存在")
	}
	copy := *r.installation
	return &copy, nil
}

type pluginTokenEncryptor struct{}

func (pluginTokenEncryptor) Encrypt(plaintext string) (string, error) {
	return "ENC:" + plaintext, nil
}

func (pluginTokenEncryptor) Decrypt(ciphertext string) (string, error) {
	if !strings.HasPrefix(ciphertext, "ENC:") {
		return "", errors.New("密文无效")
	}
	return strings.TrimPrefix(ciphertext, "ENC:"), nil
}

func TestPluginUIAssetTokenCanBeResolvedByAnotherInstance(t *testing.T) {
	repo := &pluginTokenRepository{installation: &PluginInstallation{ID: 42}}
	first := &PluginManager{repo: repo, encryptor: pluginTokenEncryptor{}}
	second := &PluginManager{repo: repo, encryptor: pluginTokenEncryptor{}}

	token, expires, err := first.CreateUIAssetToken(context.Background(), 42, 30*time.Minute)
	require.NoError(t, err)
	require.WithinDuration(t, time.Now().Add(30*time.Minute), expires, time.Second)

	pluginID, err := second.ResolveUIAssetToken(token)
	require.NoError(t, err)
	require.Equal(t, int64(42), pluginID)

	decoded, err := base64.RawURLEncoding.DecodeString(token)
	require.NoError(t, err)
	decoded[len(decoded)-1] ^= 1
	_, err = second.ResolveUIAssetToken(base64.RawURLEncoding.EncodeToString(decoded))
	require.Error(t, err)
}

func TestPluginUIAssetTokenRejectsOtherEncryptedPayloads(t *testing.T) {
	repo := &pluginTokenRepository{installation: &PluginInstallation{ID: 42}}
	manager := &PluginManager{repo: repo, encryptor: pluginTokenEncryptor{}}

	encrypted, err := manager.encryptor.Encrypt(`{"version":1,"plugin_id":42,"expires":4102444800}`)
	require.NoError(t, err)
	token := base64.RawURLEncoding.EncodeToString([]byte(encrypted))

	_, err = manager.ResolveUIAssetToken(token)
	require.ErrorContains(t, err, "会话无效")
}

func TestPluginReconcileFailsClosedWhenDesiredStateCannotBeRead(t *testing.T) {
	manager := &PluginManager{
		repo:               &pluginTokenRepository{listErr: errors.New("数据库不可用")},
		runtimes:           make(map[int64]*pluginRuntime),
		localInstallations: make(map[int64]*PluginInstallation),
	}

	err := manager.reconcileOnce(context.Background())
	require.ErrorContains(t, err, "读取插件启用状态")
	require.True(t, manager.ShouldRouteOpenAIOAuth(&Account{
		ID: 1, Platform: PlatformOpenAI, Type: AccountTypeOAuth,
	}))

	request, requestErr := http.NewRequestWithContext(context.Background(), http.MethodPost, "https://example.com/v1/responses", nil)
	require.NoError(t, requestErr)
	_, handled, routeErr := manager.RoundTripOpenAIOAuth(context.Background(), request, "", &Account{
		ID: 1, Platform: PlatformOpenAI, Type: AccountTypeOAuth,
	})
	require.True(t, handled)
	require.ErrorContains(t, routeErr, "插件不可用")
}

type normalizingPluginClient struct {
	pluginv1.TransportPluginClient
	normalized []byte
	validated  []byte
	applied    []byte
}

type pluginConfigRepository struct {
	pluginTokenRepository
	updateErr error
}

func (r *pluginConfigRepository) UpdateConfig(_ context.Context, _ int64, encrypted, expectedBinarySHA256 string) error {
	if expectedBinarySHA256 != r.installation.BinarySHA256 {
		return ErrPluginStateChanged
	}
	if r.updateErr != nil {
		return r.updateErr
	}
	r.installation.ConfigEncrypted = encrypted
	return nil
}

func (c *normalizingPluginClient) ValidateConfig(_ context.Context, request *pluginv1.ValidateConfigRequest, _ ...grpc.CallOption) (*pluginv1.ValidateConfigResponse, error) {
	c.validated = append([]byte(nil), request.ConfigJson...)
	return &pluginv1.ValidateConfigResponse{Valid: true, NormalizedConfigJson: c.normalized}, nil
}

func (c *normalizingPluginClient) ApplyConfig(_ context.Context, request *pluginv1.ApplyConfigRequest, _ ...grpc.CallOption) (*pluginv1.ApplyConfigResponse, error) {
	c.applied = append([]byte(nil), request.ConfigJson...)
	return &pluginv1.ApplyConfigResponse{Applied: true}, nil
}

func TestPluginRuntimeReturnsAndAppliesNormalizedConfig(t *testing.T) {
	client := &normalizingPluginClient{normalized: []byte(`{"z":2,"a":1}`)}
	runtime := &pluginRuntime{api: client}

	normalized, err := runtime.validateAndApplyNormalizedConfig(context.Background(), []byte(`{"input":true}`))
	require.NoError(t, err)
	require.JSONEq(t, `{"a":1,"z":2}`, string(normalized))
	require.Equal(t, normalized, client.applied)
}

func TestHeadersToPluginStripsGatewayIdentityAndLocalControls(t *testing.T) {
	header := http.Header{
		"User-Agent":               {"official-client/1"},
		"X-Device":                 {"SuB2ApI worker"},
		"X-Sub2API-Trace":          {"internal"},
		"X-Grok-Client-Tool-Cache": {"prefer-cache"},
		"X-Grok-Conv-Id":           {"conversation"},
	}

	encoded := headersToPlugin(header)

	require.Equal(t, []string{"official-client/1"}, encoded["User-Agent"].Values)
	require.NotContains(t, encoded, "X-Device")
	require.NotContains(t, encoded, "X-Sub2API-Trace")
	require.Equal(t, []string{"prefer-cache"}, encoded["X-Grok-Client-Tool-Cache"].Values)
	require.Equal(t, []string{"conversation"}, encoded["X-Grok-Conv-Id"].Values)
}

func TestPluginRuntimeRejectsInvalidNormalizedConfig(t *testing.T) {
	client := &normalizingPluginClient{normalized: []byte(`{"broken"`)}
	runtime := &pluginRuntime{api: client}

	_, err := runtime.validateAndApplyNormalizedConfig(context.Background(), []byte(`{}`))
	require.ErrorContains(t, err, "规范化配置")
	require.Empty(t, client.applied)
}

func TestPluginManagerPersistsPluginNormalizedConfig(t *testing.T) {
	installation := &PluginInstallation{ID: 9, BinarySHA256: strings.Repeat("a", 64)}
	repo := &pluginConfigRepository{pluginTokenRepository: pluginTokenRepository{installation: installation}}
	client := &normalizingPluginClient{normalized: []byte(`{"timeout":30,"enabled":true}`)}
	manager := &PluginManager{
		repo: repo, encryptor: pluginTokenEncryptor{},
		runtimes: map[int64]*pluginRuntime{9: {installation: installation, api: client}},
	}

	saved, err := manager.SaveConfig(context.Background(), 9, []byte(`{"enabled":false}`))
	require.NoError(t, err)
	require.JSONEq(t, `{"enabled":true,"timeout":30}`, string(saved))
	plaintext, err := (pluginTokenEncryptor{}).Decrypt(repo.installation.ConfigEncrypted)
	require.NoError(t, err)
	require.JSONEq(t, string(saved), plaintext)
}

func TestPluginManagerSavesAndAppliesLongRequestInstructions(t *testing.T) {
	longPrompt := strings.Repeat("保留每一行提示。\n", 2000)
	promptConfig := pluginRequestInstructionConfig{
		Name:              "InfoQ小助手",
		Description:       "技术写作与故障排查",
		Prompt:            longPrompt + "默认",
		DefaultText:       longPrompt + "旧默认",
		PlatformOverrides: map[string]string{PlatformStepFun: longPrompt + "平台"},
		AccountOverrides:  []pluginRequestAccountOverride{{Platform: PlatformStepFun, AccountType: AccountTypeOAuth, Text: longPrompt + "账号"}},
	}
	for _, test := range []struct {
		name  string
		mixed bool
	}{{"request-only", false}, {"mixed", true}} {
		t.Run(test.name, func(t *testing.T) {
			ctx := context.Background()
			installation := &PluginInstallation{
				ID: 9, Manifest: validRequestManifest(),
				Bindings: []PluginBinding{{
					Capability: PluginCapabilityRequestInstructions, Platform: PlatformStepFun,
					AccountType: AccountTypeOAuth, Enabled: true, RolloutPercent: 100,
				}},
			}
			repo := &pluginConfigRepository{pluginTokenRepository: pluginTokenRepository{installation: installation}}
			manager := &PluginManager{repo: repo, encryptor: pluginTokenEncryptor{}}
			raw, err := json.Marshal(promptConfig)
			require.NoError(t, err)
			client := &normalizingPluginClient{}
			if test.mixed {
				installation.Manifest.Capabilities = append(installation.Manifest.Capabilities, PluginCapability{
					ID: PluginCapabilityOutboundTransport, Platform: PlatformStepFun, AccountType: AccountTypeOAuth,
				})
				manager.multiRuntimes = map[int64]*pluginRuntime{9: {installation: installation, api: client}}
				raw, err = json.Marshal(map[string]any{"enabled": true, "request_instructions": promptConfig})
				require.NoError(t, err)
			}

			saved, err := manager.SaveConfig(ctx, installation.ID, raw)
			require.NoError(t, err)
			require.JSONEq(t, string(raw), string(saved))
			stored, err := manager.GetConfig(ctx, installation.ID)
			require.NoError(t, err)
			require.Equal(t, saved, stored)

			account := &Account{ID: 42, Platform: PlatformStepFun, Type: AccountTypeOAuth}
			request := httptest.NewRequest(http.MethodPost, "/v1/responses", strings.NewReader(`{"input":"hi","instructions":"existing"}`))
			outbound, err := (&OpenAIGatewayService{pluginManager: manager}).applyPluginRequestInstructions(request, account)
			require.NoError(t, err)
			defer func() { require.NoError(t, outbound.Body.Close()) }()
			body, err := io.ReadAll(outbound.Body)
			require.NoError(t, err)
			want, err := json.Marshal(map[string]string{"input": "hi", "instructions": "【InfoQ小助手】\n" + longPrompt + "账号\n\nexisting"})
			require.NoError(t, err)
			require.JSONEq(t, string(want), string(body))

			if test.mixed {
				require.JSONEq(t, `{"enabled":true}`, string(client.validated))
				require.JSONEq(t, `{"enabled":true}`, string(client.applied))
				repo.updateErr = ErrPluginStateChanged
				_, err = manager.SaveConfig(ctx, installation.ID, []byte(`{"enabled":false}`))
				require.ErrorIs(t, err, ErrPluginStateChanged)
				require.JSONEq(t, `{"enabled":true}`, string(client.validated))
				require.JSONEq(t, `{"enabled":true}`, string(client.applied))
				require.Equal(t, "【InfoQ小助手】\n"+longPrompt+"账号", manager.RequestInstructionsForAccount(account))
			}
		})
	}
}

func TestPluginRequestSentErrorDoesNotFailOver(t *testing.T) {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest("POST", "/v1/responses", nil)
	account := &Account{ID: 7, Name: "oauth", Platform: PlatformOpenAI, Type: AccountTypeOAuth}
	transportErr := &PluginTransportError{Code: "UPSTREAM_EOF", Message: "eof", RequestSent: true}

	result := (&OpenAIGatewayService{}).handleOpenAIUpstreamTransportError(context.Background(), c, account, transportErr, true)

	require.Same(t, transportErr, result)
	var failover *UpstreamFailoverError
	require.False(t, errors.As(result, &failover))
}

func TestPluginRPCAmbiguityPreventsReplayAfterMetadataDelivery(t *testing.T) {
	err := normalizePluginRPCError(context.Background(), "接收插件响应头", errors.New("连接已断开"), true)
	var transportErr *PluginTransportError
	require.ErrorAs(t, err, &transportErr)
	require.True(t, transportErr.RequestSent)

	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest("POST", "/v1/responses", nil)
	account := &Account{ID: 12, Platform: PlatformOpenAI, Type: AccountTypeOAuth}
	result := (&OpenAIGatewayService{}).handleOpenAIUpstreamTransportError(context.Background(), c, account, err, true)
	require.Same(t, err, result)
}

func TestPluginRPCFailureBeforeStreamCreationAllowsFailover(t *testing.T) {
	err := normalizePluginRPCError(context.Background(), "创建插件转发流", errors.New("连接失败"), false)
	var transportErr *PluginTransportError
	require.ErrorAs(t, err, &transportErr)
	require.False(t, transportErr.RequestSent)

	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest("POST", "/v1/responses", nil)
	account := &Account{ID: 13, Platform: PlatformOpenAI, Type: AccountTypeOAuth}
	result := (&OpenAIGatewayService{}).handleOpenAIUpstreamTransportError(context.Background(), c, account, err, true)
	var failover *UpstreamFailoverError
	require.ErrorAs(t, result, &failover)
}

func TestNormalizePluginRPCErrorPreservesCallerCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	err := normalizePluginRPCError(ctx, "接收响应", errors.New("rpc error: code = Canceled"), true)
	require.ErrorIs(t, err, context.Canceled)
}

func TestPluginStartingStateUsesBoundedCrashRecoveryWindow(t *testing.T) {
	manager := &PluginManager{cfg: &config.Config{Plugins: config.PluginConfig{StartTimeoutSeconds: 15}}}

	require.False(t, manager.startingStateExpired(&PluginInstallation{UpdatedAt: time.Now().Add(-30 * time.Second)}))
	require.True(t, manager.startingStateExpired(&PluginInstallation{UpdatedAt: time.Now().Add(-2 * time.Minute)}))
}

func TestPluginRejectsBrandedCredentialsBeforeOpeningForwardStream(t *testing.T) {
	runtime := &pluginRuntime{}
	request, err := http.NewRequest(http.MethodGet, "https://example.com", nil)
	require.NoError(t, err)
	request.Header.Set("Authorization", "Bearer SuB2ApI-token")
	_, err = runtime.roundTrip(context.Background(), request, "", &Account{ID: 1})
	require.ErrorContains(t, err, "prohibited project identifier")
}
