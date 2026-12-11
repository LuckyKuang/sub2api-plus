//go:build unit

package service

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
)

// codexCLITaskOnlyAccount returns a task-only reservation on an account whose
// own Codex CLI configuration state is under test.
func codexCLITaskOnlyAccount(id int64, bridgeEnabled bool) *Account {
	account := codexCLIAccountFixture(id)
	account.Extra = map[string]any{"codex_cli_task_only": true}
	if bridgeEnabled {
		account.Credentials[CodexCLIConfigCredentialKey] = map[string]any{
			"enabled":     true,
			"config_toml": DefaultCodexCLIConfigTOML,
		}
	}
	return account
}

// A task-only account is excluded from ordinary scheduling and from the CLI
// bridge, so the task endpoint is its only remaining path. Saving it while its
// own configuration is off produces an account that can never serve anything.
func TestTaskOnlyAccountRequiresItsOwnCodexCLIConfiguration(t *testing.T) {
	t.Run("reject when the account bridge is off", func(t *testing.T) {
		err := ValidateCodexCLITaskOnlyCombination(codexCLITaskOnlyAccount(501, false))
		require.Error(t, err)
		require.Contains(t, err.Error(), "TASK_ONLY_REQUIRES_BRIDGE")
	})

	t.Run("accept when the account bridge is on", func(t *testing.T) {
		require.NoError(t, ValidateCodexCLITaskOnlyCombination(codexCLITaskOnlyAccount(502, true)))
	})

	t.Run("non-task-only account is unaffected", func(t *testing.T) {
		require.NoError(t, ValidateCodexCLITaskOnlyCombination(codexCLIAccountFixture(503)))
	})

	t.Run("reservation must be a real boolean", func(t *testing.T) {
		account := codexCLIAccountFixture(504)
		account.Extra = map[string]any{"codex_cli_task_only": "true"}
		require.NoError(t, ValidateCodexCLITaskOnlyCombination(account),
			"a string value does not reserve the account, so it needs no bridge")
	})

	t.Run("nil account is accepted", func(t *testing.T) {
		require.NoError(t, ValidateCodexCLITaskOnlyCombination(nil))
	})
}

// The rejected combination is exactly the one that serves neither path: ordinary
// scheduling vetoes it, and the task endpoint refuses it because its own Codex
// CLI configuration is off. The accepted combination still reaches the task path.
func TestTaskOnlyWithoutBridgeServesNoPath(t *testing.T) {
	dead := codexCLITaskOnlyAccount(505, false)
	require.True(t, dead.IsCodexCLITaskOnly())
	require.False(t, CodexCLITaskAccountEnabled(dead), "the task endpoint must refuse it")
	require.Equal(t, "task_only_account", openAICompatibleAccountEligibilityFailureReasonBeforeProfit(
		context.Background(), dead, PlatformOpenAI, "", false, ""))
	require.Empty(t, openAICompatibleAccountEligibilityFailureReasonBeforeProfit(
		WithCodexCLITask(context.Background()), dead, PlatformOpenAI, "", false, ""),
		"the task path passes eligibility, which is why the refusal to save matters")

	usable := codexCLITaskOnlyAccount(506, true)
	require.True(t, usable.IsCodexCLITaskOnly())
	require.True(t, CodexCLITaskAccountEnabled(usable), "the task endpoint must accept it")
	require.Equal(t, "task_only_account", openAICompatibleAccountEligibilityFailureReasonBeforeProfit(
		context.Background(), usable, PlatformOpenAI, "", false, ""))
	require.Empty(t, openAICompatibleAccountEligibilityFailureReasonBeforeProfit(
		WithCodexCLITask(context.Background()), usable, PlatformOpenAI, "", false, ""))
}
