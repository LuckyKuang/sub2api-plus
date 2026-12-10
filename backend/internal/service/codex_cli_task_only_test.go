//go:build unit

package service

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestCodexCLIBridgeSkipsTaskOnlyAccountsBeforeReadingStorage(t *testing.T) {
	owner := enabledCodexCLIExecutionAccount(301, "token", "workspace")
	owner.Extra = map[string]any{"codex_cli_task_only": true}
	repo := &codexCLILiveAccountRepo{current: owner}
	svc := &OpenAIGatewayService{accountRepo: repo, settingService: enabledCodexCLIBridgeTestSettings()}
	ctx := WithOutboundIdentityScope(context.Background(), nil)
	recordRequestCredentialOwner(ctx, owner, "token")
	ctx = withRequestCredentialOwner(ctx, owner, "token")

	enabled, err := svc.codexCLIBridgeEnabled(ctx, owner)
	require.NoError(t, err)
	require.False(t, enabled)
	require.Empty(t, repo.ids, "task-only accounts must not reach the bridge permission read")
}

func TestCodexCLIBridgeLivePathHonorsTaskOnlyToggle(t *testing.T) {
	owner := enabledCodexCLIExecutionAccount(302, "token", "workspace")
	current := enabledCodexCLIExecutionAccount(302, "token", "workspace")
	current.Extra = map[string]any{"codex_cli_task_only": true}
	repo := &codexCLILiveAccountRepo{current: current}
	svc := &OpenAIGatewayService{accountRepo: repo, settingService: enabledCodexCLIBridgeTestSettings()}
	ctx := WithOutboundIdentityScope(context.Background(), nil)
	recordRequestCredentialOwner(ctx, owner, "token")
	ctx = withRequestCredentialOwner(ctx, owner, "token")

	enabled, err := svc.codexCLIBridgeEnabled(ctx, owner)
	require.NoError(t, err)
	require.False(t, enabled)
	require.Equal(t, []int64{302}, repo.ids, "the live path must re-read the acquired owner")
}

func TestCodexCLITaskOnlyAccountsKeepTaskAccess(t *testing.T) {
	owner := enabledCodexCLIExecutionAccount(303, "token", "workspace")
	owner.Extra = map[string]any{"codex_cli_task_only": true}

	require.True(t, owner.IsCodexCLITaskOnly())
	require.True(t, CodexCLITaskAccountEnabled(owner), "task-only accounts still serve the task endpoint")

	normal := enabledCodexCLIExecutionAccount(304, "token", "workspace")
	require.False(t, normal.IsCodexCLITaskOnly())
}
