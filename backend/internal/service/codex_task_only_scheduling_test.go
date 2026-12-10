//go:build unit

package service

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
)

// taskOnlySchedulableAccount is an account that passes every scheduling gate
// except the task-only reservation under test.
func taskOnlySchedulableAccount(id int64) *Account {
	account := codexCLIAccountFixture(id)
	account.Status = StatusActive
	account.Schedulable = true
	account.Credentials["plan_type"] = "plus"
	return account
}

// The shared eligibility gate is what the candidate pool, the sticky owner
// refresh and the fresh recheck all consult, so one veto here covers every
// ordinary Responses/WebSocket path.
func TestTaskOnlyAccountIsIneligibleForOrdinaryRequests(t *testing.T) {
	account := taskOnlySchedulableAccount(401)
	account.Extra = map[string]any{"codex_cli_task_only": true}

	ordinary := openAICompatibleAccountEligibilityFailureReasonBeforeProfit(
		context.Background(), account, PlatformOpenAI, "", false, "")
	require.Equal(t, "task_only_account", ordinary)

	// The same account must stay eligible for the endpoint it is reserved for.
	task := openAICompatibleAccountEligibilityFailureReasonBeforeProfit(
		WithCodexCLITask(context.Background()), account, PlatformOpenAI, "", false, "")
	require.Empty(t, task)
}

func TestAccountWithoutTaskOnlyReservationKeepsNormalEligibility(t *testing.T) {
	account := taskOnlySchedulableAccount(402)
	require.Empty(t, openAICompatibleAccountEligibilityFailureReasonBeforeProfit(
		context.Background(), account, PlatformOpenAI, "", false, ""))

	// A non-bool value must not silently reserve the account.
	account.Extra = map[string]any{"codex_cli_task_only": "true"}
	require.Empty(t, openAICompatibleAccountEligibilityFailureReasonBeforeProfit(
		context.Background(), account, PlatformOpenAI, "", false, ""))
}

// The advanced scheduler keeps its own initial filter so the TopK pool is not
// filled with accounts that can never serve the request.
func TestAdvancedSchedulerInitialFilterRejectsTaskOnlyAccount(t *testing.T) {
	scheduler := &defaultOpenAIAccountScheduler{}
	account := taskOnlySchedulableAccount(403)
	account.Extra = map[string]any{"codex_cli_task_only": true}

	compatible, reason, err := scheduler.isAccountRequestCompatibleReason(
		context.Background(), account, OpenAIAccountScheduleRequest{Platform: PlatformOpenAI})
	require.NoError(t, err)
	require.False(t, compatible)
	require.Equal(t, "task_only_account", reason)

	taskCompatible, taskReason, err := scheduler.isAccountRequestCompatibleReason(
		WithCodexCLITask(context.Background()), account, OpenAIAccountScheduleRequest{Platform: PlatformOpenAI})
	require.NoError(t, err)
	require.True(t, taskCompatible, "task endpoint context must keep the account selectable: %s", taskReason)
}
