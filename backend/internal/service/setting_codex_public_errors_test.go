//go:build unit

package service

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

func codexPublicErrorString(value string) *string { return &value }

func codexPublicErrorItemByKey(t *testing.T, snapshot *CodexPublicErrorSnapshot, key string) CodexPublicErrorItem {
	t.Helper()
	for _, item := range snapshot.Items {
		if item.Key == key {
			return item
		}
	}
	t.Fatalf("catalog item %s not found", key)
	return CodexPublicErrorItem{}
}

func TestCodexPublicErrorSettingsRevisionAndOverrides(t *testing.T) {
	svc, repo := safetyBufferingTestService(t)
	settings := svc.settingService
	ctx := t.Context()

	snapshot := settings.CodexPublicErrorSnapshot(ctx)
	require.Len(t, snapshot.Items, 76)
	require.False(t, snapshot.CustomEnabled)
	require.Equal(t, "当前请求受到频率限制，请稍后再试。", settings.CodexPublicErrorMessage(ctx, "rate_limit_exceeded"))

	enabled := true
	message := "  请求较多，请稍后重试。  "
	next, err := settings.SaveCodexPublicErrorSettings(ctx, snapshot.Revision, &enabled, map[string]*string{
		"rate_limit_exceeded": &message,
	}, nil)
	require.NoError(t, err)
	require.True(t, next.CustomEnabled)
	require.Equal(t, "请求较多，请稍后重试。", settings.CodexPublicErrorMessage(ctx, "rate_limit_exceeded"))

	// A stale draft keeps its local revision and cannot overwrite the new text.
	_, err = settings.SaveCodexPublicErrorSettings(ctx, snapshot.Revision, &enabled, nil, nil)
	require.ErrorIs(t, err, ErrCodexPublicErrorRevisionConflict)

	// Disabling custom text keeps the saved override for later re-enabling.
	disabled := false
	next, err = settings.SaveCodexPublicErrorSettings(ctx, next.Revision, &disabled, nil, nil)
	require.NoError(t, err)
	require.Equal(t, "当前请求受到频率限制，请稍后再试。", settings.CodexPublicErrorMessage(ctx, "rate_limit_exceeded"))
	require.Equal(t, "请求较多，请稍后重试。", *codexPublicErrorItemByKey(t, next, "rate_limit_exceeded").CustomMessage)

	// Restoring one entry deletes only that override.
	enabled = true
	next, err = settings.SaveCodexPublicErrorSettings(ctx, next.Revision, &enabled, map[string]*string{
		"rate_limit_exceeded": nil,
	}, nil)
	require.NoError(t, err)
	require.Equal(t, "当前请求受到频率限制，请稍后再试。", settings.CodexPublicErrorMessage(ctx, "rate_limit_exceeded"))
	require.Nil(t, codexPublicErrorItemByKey(t, next, "rate_limit_exceeded").CustomMessage)

	reloaded := NewSettingService(repo, nil)
	require.Equal(t, "当前请求受到频率限制，请稍后再试。", reloaded.CodexPublicErrorMessage(ctx, "rate_limit_exceeded"))
}

func TestCodexPublicErrorSettingsValidationAndHistory(t *testing.T) {
	svc, repo := safetyBufferingTestService(t)
	settings := svc.settingService
	ctx := t.Context()
	snapshot := settings.CodexPublicErrorSnapshot(ctx)

	_, err := settings.SaveCodexPublicErrorSettings(ctx, snapshot.Revision, nil, map[string]*string{
		"not_a_catalog_key": codexPublicErrorString("secret"),
	}, nil)
	require.ErrorIs(t, err, ErrCodexPublicErrorInvalid)

	_, err = settings.SaveCodexPublicErrorSettings(ctx, snapshot.Revision, nil, map[string]*string{
		"rate_limit_exceeded": codexPublicErrorString(strings.Repeat("x", 501)),
	}, nil)
	require.ErrorIs(t, err, ErrCodexPublicErrorInvalid)

	_, err = settings.SaveCodexPublicErrorSettings(ctx, snapshot.Revision, nil, map[string]*string{
		"rate_limit_exceeded": codexPublicErrorString("first line\nsecond line"),
	}, nil)
	require.ErrorIs(t, err, ErrCodexPublicErrorInvalid)

	// Historical unknown keys are ignored rather than rendered.
	repo.mu.Lock()
	repo.values[SettingKeyOpenAIErrorMessageOverrides] = `{"removed_key":"old text","rate_limit_exceeded":"saved text"}`
	repo.values[SettingKeyOpenAIErrorMessagesNormalized] = "true"
	repo.mu.Unlock()
	settings.refreshCodexSafetyBuffering(ctx)
	require.Equal(t, "saved text", settings.CodexPublicErrorMessage(ctx, "rate_limit_exceeded"))
	for _, item := range settings.CodexPublicErrorSnapshot(ctx).Items {
		require.NotEqual(t, "removed_key", item.Key)
	}
}

func TestCodexAutoSwitchSettings(t *testing.T) {
	svc, repo := safetyBufferingTestService(t)
	settings := svc.settingService
	ctx := t.Context()
	initial := settings.CodexPublicErrorSnapshot(ctx)
	item := codexPublicErrorItemByKey(t, initial, "model_overloaded")
	require.True(t, item.AutoSwitchAllowed)
	require.False(t, item.AutoSwitch)
	require.False(t, codexPublicErrorItemByKey(t, initial, "content_policy_violation").AutoSwitchAllowed)
	on, off := true, false
	for _, key := range []string{"unknown", "content_policy_violation", "context_length_exceeded", "policy_capacity_unavailable", "request_outcome_unknown"} {
		_, err := settings.SaveCodexPublicErrorSettings(ctx, initial.Revision, &on, nil, map[string]*bool{key: &on})
		require.ErrorIs(t, err, ErrCodexPublicErrorInvalid)
		require.Equal(t, initial.Revision, settings.CodexPublicErrorSnapshot(ctx).Revision)
	}
	next, err := settings.SaveCodexPublicErrorSettings(ctx, initial.Revision, nil, nil, map[string]*bool{"model_overloaded": &on})
	require.NoError(t, err)
	require.NotEqual(t, initial.Revision, next.Revision)
	require.False(t, next.CustomEnabled)
	require.True(t, codexPublicErrorItemByKey(t, next, "model_overloaded").AutoSwitch)
	require.False(t, codexPublicErrorItemByKey(t, next, "server_error").AutoSwitch)
	_, err = settings.SaveCodexPublicErrorSettings(ctx, initial.Revision, &on, nil, nil)
	require.ErrorIs(t, err, ErrCodexPublicErrorRevisionConflict)
	reloaded := NewSettingService(repo, nil)
	require.True(t, codexPublicErrorItemByKey(t, reloaded.CodexPublicErrorSnapshot(ctx), "model_overloaded").AutoSwitch)
	next, err = settings.SaveCodexPublicErrorSettings(ctx, next.Revision, &on, map[string]*string{"model_overloaded": codexPublicErrorString("busy")}, nil)
	require.NoError(t, err)
	require.True(t, codexPublicErrorItemByKey(t, next, "model_overloaded").AutoSwitch)
	next, err = settings.SaveCodexPublicErrorSettings(ctx, next.Revision, nil, nil, map[string]*bool{"model_overloaded": &off})
	require.NoError(t, err)
	require.False(t, codexPublicErrorItemByKey(t, next, "model_overloaded").AutoSwitch)
	require.Equal(t, "busy", settings.CodexPublicErrorMessage(ctx, "model_overloaded"))
}

func TestCodexAutoSwitchExactCodesAndHealth(t *testing.T) {
	svc, _ := safetyBufferingTestService(t)
	settings := svc.settingService
	on := true
	_, err := settings.SaveCodexPublicErrorSettings(t.Context(), settings.CodexPublicErrorSnapshot(t.Context()).Revision, nil, nil,
		map[string]*bool{"model_overloaded": &on, "rate_limit_exceeded": &on, "feature_unavailable": &on, "credential_unavailable": &on, "account_access_unavailable": &on})
	require.NoError(t, err)
	account := &Account{Platform: PlatformOpenAI, Type: AccountTypeOAuth}
	for _, body := range []string{
		`{"error":{"code":"unknown","message":"Selected model is at capacity"}}`,
		`{"error":{"code":"server_error"}}`,
		`{"error":{"code":"policy_capacity_unavailable"}}`,
		`{"error":{"code":"content_policy_violation"}}`,
		`{"error":{"code":"SERVER_IS_OVERLOADED"}}`,
		`{"error":{"code":"context_length_exceeded"}}`,
		`{"metadata":{"code":"slow_down"}}`,
	} {
		require.False(t, svc.codexAutoSwitch(account, 503, []byte(body)), body)
	}
	payload := []byte(`{"error":{"code":"slow_down","message":"busy"}}`)
	require.True(t, svc.codexAutoSwitch(account, 401, []byte(`{"error":{"code":"invalid_api_key"}}`)))
	require.True(t, svc.codexAutoSwitch(account, 403, []byte(`{"error":{"code":"deactivated_workspace"}}`)))
	require.False(t, svc.codexAutoSwitch(account, 401, payload))
	excluded := &Account{Platform: PlatformOpenAI, Type: AccountTypeAPIKey, Credentials: map[string]any{
		"custom_error_codes_enabled": true, "custom_error_codes": []any{float64(429)},
	}}
	require.False(t, svc.codexAutoSwitch(excluded, 401, []byte(`{"error":{"code":"invalid_api_key"}}`)))
	require.False(t, svc.codexAutoSwitch(account, 0, []byte(`{"type":"response.failed","response":{"output":[{"type":"function_call"}],"error":{"code":"slow_down"}}}`)))
	require.False(t, svc.codexAutoSwitch(&Account{Platform: PlatformGrok}, 503, payload))
	retry := svc.newOpenAIAccountFailoverError(account, 503, nil, payload, "busy", false, true)
	require.True(t, retry.AllowsOpenAIAccountSwitch())
	require.False(t, retry.ShouldReportAccountScheduleFailure())
	require.False(t, retry.RetryableOnSameAccount)
	require.True(t, svc.shouldFailoverOpenAIUpstreamResponse(account, 400, "", []byte(`{"error":{"code":"usage_not_included"}}`)))
	retry = svc.newOpenAIAccountFailoverError(account, 429, nil, []byte(`{"error":{"code":"rate_limit_exceeded"}}`), "", false, true)
	require.True(t, retry.AllowsOpenAIAccountSwitch())
	require.False(t, retry.RetryableOnSameAccount)
	require.True(t, retry.SameAccountRetryDeadline.IsZero())
}

func TestCodexAutoSwitchWSBridge(t *testing.T) {
	const failure = `{"type":"response.failed","response":{"status":"failed","error":{"code":"server_is_overloaded","message":"busy"}}}`
	const delta = `{"type":"response.output_text.delta","delta":"partial"}`
	for _, tc := range []struct {
		name, body string
		status     int
		wantSwitch bool
	}{
		{"HTTP rejection", `{"error":{"code":"server_is_overloaded","message":"busy"}}`, 400, true},
		{"SSE before output", "data: " + failure + "\n\n", 200, true},
		{"SSE after output", "data: " + delta + "\n\ndata: " + failure + "\n\n", 200, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			svc, repo := safetyBufferingTestService(t)
			repo.values[SettingKeyOpenAIErrorAutoSwitch] = `{"model_overloaded":true}`
			svc.settingService.refreshCodexSafetyBuffering(t.Context())
			svc.httpUpstream = &httpUpstreamRecorder{resp: &http.Response{
				StatusCode: tc.status, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(tc.body)),
			}}
			c, _ := gin.CreateTestContext(httptest.NewRecorder())
			c.Request = httptest.NewRequest(http.MethodGet, "/v1/responses", nil)
			account := &Account{ID: 13, Platform: PlatformOpenAI, Type: AccountTypeOAuth, Concurrency: 1}
			payload := []byte(`{"type":"response.create","model":"gpt-5","input":"hi"}`)
			var writes []string
			_, err := svc.proxyOpenAIWSHTTPBridgeTurn(t.Context(), c, account, "fixture", payload, len(payload),
				"gpt-5", "", "", "", "", 1, nil, func(message []byte) error {
					writes = append(writes, string(message))
					return nil
				})
			if tc.wantSwitch {
				var retry *UpstreamFailoverError
				require.ErrorAs(t, err, &retry)
				require.True(t, retry.AllowsOpenAIAccountSwitch())
				require.Empty(t, writes)
			} else {
				require.NoError(t, err)
				require.Contains(t, strings.Join(writes, ""), "partial")
			}
		})
	}
}

func TestCodexAutoSwitchNativeWebSocket(t *testing.T) {
	for _, mode := range []string{OpenAIWSIngressModeCtxPool, OpenAIWSIngressModePassthrough} {
		t.Run(mode, func(t *testing.T) {
			upstream := newStagedPassthroughConn()
			cfg := passthroughLifecycleConfig()
			svc := newPassthroughLifecycleService(cfg, upstream)
			svc.settingService = &SettingService{settingRepo: &openAIIdentitySettingRepoStub{
				values: map[string]string{SettingKeyOpenAIErrorAutoSwitch: `{"model_overloaded":true}`},
			}}
			svc.openaiWSPool = newOpenAIWSConnPool(cfg)
			svc.openaiWSPool.setClientDialerForTest(&stagedPassthroughDialer{conn: upstream})
			defer svc.CloseOpenAIWSPool()
			account := passthroughLifecycleAccount()
			account.Extra["openai_apikey_responses_websockets_v2_mode"] = mode
			server, serverErr := startPassthroughLifecycleServer(t, t.Context(), svc, account)
			defer server.Close()
			conn := dialPassthroughLifecycleClient(t, server)
			defer conn.CloseNow()
			requirePassthroughUpstreamWrite(t, upstream, time.Second)
			upstream.Send(`{"type":"error","error":{"code":"server_is_overloaded","message":"busy"}}`)
			select {
			case err := <-serverErr:
				var retry *UpstreamFailoverError
				require.ErrorAs(t, err, &retry)
				require.True(t, retry.AllowsOpenAIAccountSwitch())
				require.False(t, retry.ShouldReportAccountScheduleFailure())
			case <-time.After(3 * time.Second):
				t.Fatal("configured rejection did not return control to the scheduler")
			}
		})
	}
}
