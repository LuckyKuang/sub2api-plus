import { useApiReadFixtures } from '@/__tests__/apiReadFixtures'
import type { CodexCLIAccountView } from '@/api/admin/codexCli'

// Switching from a Grok account to an OAuth account mounts the real editor.
export function useCodexCliReadFixture(accountID: number) {
  useApiReadFixtures({
    [`/admin/accounts/${accountID}/codex-cli`]: {
      enabled: false,
      config_toml: '',
      auth: { auth_mode: 'chatgpt', tokens: {} },
      auth_status: { has_access_token: false, has_refresh_token: false, has_id_token: false },
      expected_owner: 'c'.repeat(64),
      oauth_credential_owner: 'c'.repeat(64),
      availability: { available: true, code: 'http_bridge_only', reason: '' }
    } satisfies CodexCLIAccountView,
    '/admin/settings/codex-cli': { bridge_enabled: false, execution_available: false }
  })
}
