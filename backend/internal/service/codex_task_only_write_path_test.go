//go:build unit

package service

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
)

// The validator only matters if the account write paths call it. This exercises
// UpdateAccount end to end so a future refactor cannot drop the call and leave
// the dead combination representable again.
func TestUpdateAccountRejectsTaskOnlyWithoutItsOwnBridge(t *testing.T) {
	newRepo := func(bridgeEnabled bool) *mockAccountRepoForGemini {
		credentials := map[string]any{
			"access_token":       "private-access",
			"refresh_token":      "private-refresh",
			"chatgpt_account_id": "workspace-one",
			"chatgpt_user_id":    "user-one",
		}
		if bridgeEnabled {
			credentials[CodexCLIConfigCredentialKey] = map[string]any{
				"enabled":     true,
				"config_toml": DefaultCodexCLIConfigTOML,
			}
		}
		return &mockAccountRepoForGemini{accountsByID: map[int64]*Account{
			601: {
				ID:          601,
				Name:        "openai-oauth",
				Platform:    PlatformOpenAI,
				Type:        AccountTypeOAuth,
				Status:      StatusActive,
				Credentials: credentials,
				Extra:       map[string]any{},
			},
		}}
	}

	// Turning on the reservation alone must be refused: with the account's own
	// bridge off nothing on the account can serve a request afterwards.
	_, err := (&adminServiceImpl{accountRepo: newRepo(false)}).UpdateAccount(
		context.Background(), 601, &UpdateAccountInput{Extra: map[string]any{"codex_cli_task_only": true}})
	require.Error(t, err)
	require.Contains(t, err.Error(), "TASK_ONLY_REQUIRES_BRIDGE")

	// Reserving an account whose bridge is already enabled is the usable shape.
	updated, err := (&adminServiceImpl{accountRepo: newRepo(true)}).UpdateAccount(
		context.Background(), 601, &UpdateAccountInput{Extra: map[string]any{"codex_cli_task_only": true}})
	require.NoError(t, err)
	require.True(t, updated.IsCodexCLITaskOnly())
	require.True(t, CodexCLITaskAccountEnabled(updated))

	// Ordinary edits that leave both switches alone stay permitted.
	_, err = (&adminServiceImpl{accountRepo: newRepo(true)}).UpdateAccount(
		context.Background(), 601, &UpdateAccountInput{Name: "renamed"})
	require.NoError(t, err)

	// An unrelated account edit on a bridged account must not require a re-enable
	// and must stay writable while it carries the reservation.
	_, err = (&adminServiceImpl{accountRepo: newRepo(true)}).UpdateAccount(
		context.Background(), 601, &UpdateAccountInput{
			Name:  "renamed-again",
			Extra: map[string]any{"codex_cli_task_only": true, "rpm_limit": 60},
		})
	require.NoError(t, err)
}
