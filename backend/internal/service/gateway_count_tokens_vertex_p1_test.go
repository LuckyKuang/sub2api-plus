//go:build unit

package service

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func runP1VertexCountTokens(t *testing.T, account *Account, body string) (*httptest.ResponseRecorder, error) {
	gin.SetMode(gin.TestMode)
	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/messages/count_tokens", nil)
	parsed, err := ParseGatewayRequest(NewRequestBodyRef([]byte(body)), PlatformAnthropic)
	require.NoError(t, err)
	err = (&GatewayService{}).ForwardCountTokens(context.Background(), c, account, parsed)
	return rec, err
}

func TestVertexAnthropicCountTokensNotFoundBeforeTokenAcquisition(t *testing.T) {
	account := &Account{ID: 71, Platform: PlatformAnthropic, Type: AccountTypeServiceAccount,
		Credentials: map[string]any{"project_id": "vertex-project", "location": "us-east5"}}
	rec, err := runP1VertexCountTokens(t, account, `{"model":"claude-sonnet-4-6","messages":[{"role":"user","content":"hello"}]}`)
	require.NoError(t, err)
	require.Equal(t, http.StatusNotFound, rec.Code)
	require.Equal(t, "not_found_error", gjson.GetBytes(rec.Body.Bytes(), "error.type").String())
	require.NotEqual(t, StatusError, account.Status)
	require.Empty(t, account.ErrorMessage)
}

func TestVertexAnthropicCountTokensPreservesClaude55Validation(t *testing.T) {
	account := &Account{ID: 72, Platform: PlatformAnthropic, Type: AccountTypeServiceAccount,
		Credentials: map[string]any{"project_id": "vertex-project", "location": "us-east5"}}
	rec, err := runP1VertexCountTokens(t, account, `{"model":"claude-sonnet-5-5","messages":[{"role":"user","content":"hello"}],"temperature":0.7}`)
	require.Error(t, err)
	require.Equal(t, http.StatusBadRequest, rec.Code)
	require.Equal(t, "invalid_request_error", gjson.GetBytes(rec.Body.Bytes(), "error.type").String())
}

func TestVertexAnthropicCountTokensGuardKeepsGeminiPath(t *testing.T) {
	account := &Account{ID: 73, Platform: PlatformGemini, Type: AccountTypeServiceAccount,
		Credentials: map[string]any{"project_id": "vertex-project", "location": "us-central1"}}
	rec, err := runP1VertexCountTokens(t, account, `{"model":"gemini-2.5-flash","messages":[{"role":"user","content":"hello"}]}`)
	require.NoError(t, err)
	require.Equal(t, http.StatusNotFound, rec.Code)
	require.Equal(t, "not_found_error", gjson.GetBytes(rec.Body.Bytes(), "error.type").String())
}
