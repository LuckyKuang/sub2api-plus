import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CodexCLIRuntimeSettings from '../settings/CodexCLIRuntimeSettings'
import EmailTemplateEditor from '../settings/EmailTemplateEditor'
import AdminAccessKeysSettings from '@/components/admin/settings/AdminAccessKeysSettings'
import { renderWithQuery } from '../testUtils'

const api = vi.hoisted(() => ({
  runtime: vi.fn(), install: vi.fn(), bridge: vi.fn(), templates: vi.fn(), template: vi.fn(), preview: vi.fn(), updateTemplate: vi.fn(), restore: vi.fn(),
  keys: vi.fn(), createKey: vi.fn(), updateKey: vi.fn(), success: vi.fn(), error: vi.fn(),
}))
vi.mock('@/api/admin/codexCliRuntime', () => ({ getCodexCLIRuntime: api.runtime, installCodexCLI: api.install, updateCodexCLIBridge: api.bridge }))
vi.mock('@/api/admin/adminAccessKeys', () => ({ list: api.keys, create: api.createKey, update: api.updateKey, rotate: vi.fn(), revoke: vi.fn(), deleteRecord: vi.fn() }))
vi.mock('@/api/admin/groups', async importOriginal => ({ ...(await importOriginal<typeof import('@/api/admin/groups')>()), getAllIncludingInactive: vi.fn().mockResolvedValue([]) }))
vi.mock('@/api', async importOriginal => {
  const actual = await importOriginal<typeof import('@/api')>()
  return { ...actual, adminAPI: { ...actual.adminAPI, settings: { ...actual.adminAPI.settings,
    getEmailTemplates: api.templates, getEmailTemplate: api.template, previewEmailTemplate: api.preview,
    updateEmailTemplate: api.updateTemplate, restoreOfficialEmailTemplate: api.restore,
  } } }
})
vi.mock('@/lib/vueCompatServices', () => ({ useAppStore: () => ({ showSuccess: api.success, showError: api.error }) }))
vi.mock('@/lib/vueStepUp', () => ({ useStepUp: () => ({ run: (fn: () => unknown) => fn(), dialog: null }), isStepUpBlocked: () => false, isStepUpCancelled: () => false, stepUpBlockReason: () => '' }))
vi.mock('@/components/auth/TotpStepUpDialog', () => ({ default: () => null }))
vi.mock('@/lib/vueCompat', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/vueCompat')>()), useI18n: () => ({ t: (key: string) => key, locale: { value: 'en' }, te: () => false }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, locale: { value: 'en' }, te: () => false }) }))

const runtimeStatus = (overrides = {}) => ({ target_version: '0.177.3', installed_version: '', path: '', source: '', source_verified: false, platform: 'linux-arm64', installed: false, version_match: false, can_install: true, execution_available: false, bridge_enabled: false, unavailable_code: 'not_installed', message: '', mode: 'exec_task', transparent_proxy_available: false, ...overrides })
const ready = () => runtimeStatus({ installed: true, installed_version: '0.177.3', path: '/app/codex', source: 'managed', source_verified: true, version_match: true, execution_available: true, unavailable_code: '' })
const template = (subject = 'Verify') => ({ subject, html: '<p>Hello</p>', is_custom: true, placeholders: ['site_name'] })

describe('settings section owners', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.runtime.mockResolvedValue(runtimeStatus())
    api.install.mockResolvedValue(ready())
    api.bridge.mockImplementation(async enabled => ({ ...ready(), bridge_enabled: enabled }))
    api.keys.mockResolvedValue({ items: [], permissions: [] })
    api.templates.mockResolvedValue({ events: [{ value: 'auth.verify_code' }, { value: 'auth.password_reset' }, { value: 'subscription.purchase_success' }], locales: ['en', 'zh'], placeholders: ['site_name'] })
    api.template.mockResolvedValue(template())
    api.preview.mockResolvedValue(template())
    api.updateTemplate.mockImplementation(async (_event, _locale, value) => template(value.subject))
    api.restore.mockResolvedValue(template())
  })

  describe('Codex CLI runtime owner', () => {
    // Success/forbidden side effect: detection never installs or opts into bridging.
    it('checks readiness and installs only on explicit request', async () => {
      renderWithQuery(<CodexCLIRuntimeSettings />)
      expect(await screen.findByTestId('codex-cli-target-version')).toHaveTextContent('0.177.3')
      expect(api.runtime).toHaveBeenCalledOnce()
      expect(api.install).not.toHaveBeenCalled()
      expect(screen.getByTestId('codex-cli-bridge-toggle')).toBeDisabled()
      fireEvent.click(screen.getByTestId('codex-cli-runtime-install'))
      await screen.findByText('codexCliRuntime.installedSuccessfully')
      expect(api.install).toHaveBeenCalledExactlyOnceWith()
      expect(screen.getByTestId('codex-cli-runtime-readiness')).toHaveTextContent('codexCliRuntime.ready')
      expect(api.bridge).not.toHaveBeenCalled()
    })

    // Boundary: matching version alone is insufficient without provenance.
    it('requires source verification even for an exact-version system CLI', async () => {
      api.runtime.mockResolvedValue(runtimeStatus({ installed: true, installed_version: '0.177.3', source: 'system', version_match: true, unavailable_code: 'source_unverified' }))
      renderWithQuery(<CodexCLIRuntimeSettings />)
      expect(await screen.findByTestId('codex-cli-runtime-reason')).toHaveTextContent('codexCliRuntime.sourceUnverified')
      expect(screen.getByTestId('codex-cli-runtime-readiness')).toHaveTextContent('codexCliRuntime.notReady')
      expect(screen.getByTestId('codex-cli-bridge-toggle')).toBeDisabled()
      expect(api.install).not.toHaveBeenCalled()
    })

    // Failure: preserve the old runtime and do not expose private errors.
    it('keeps old installation information after a failed update', async () => {
      api.runtime.mockResolvedValue(runtimeStatus({ installed: true, installed_version: '0.164.0', path: '/old/codex', source: 'managed', unavailable_code: 'version_mismatch' }))
      api.install.mockRejectedValueOnce(new Error('private-token'))
      renderWithQuery(<CodexCLIRuntimeSettings />)
      await screen.findByTestId('codex-cli-installed-version')
      fireEvent.click(screen.getByTestId('codex-cli-runtime-install'))
      expect(await screen.findByRole('alert')).toHaveTextContent('codexCliRuntime.installFailed')
      expect(screen.getByTestId('codex-cli-installed-version')).toHaveTextContent('0.164.0')
      expect(screen.getByTestId('codex-cli-runtime-path')).toHaveTextContent('/old/codex')
      expect(screen.queryByText(/private-token/)).not.toBeInTheDocument()
    })

    // Success/forbidden side effect: installation does not grant bridge access; save is explicit and retryable.
    it('saves bridge opt-in separately and retains a rejected draft', async () => {
      api.runtime.mockResolvedValue(ready())
      api.bridge.mockRejectedValueOnce(new Error('private-token'))
      renderWithQuery(<CodexCLIRuntimeSettings />)
      await screen.findByTestId('codex-cli-bridge-toggle')
      fireEvent.click(screen.getByTestId('codex-cli-bridge-toggle'))
      expect(api.bridge).not.toHaveBeenCalled()
      fireEvent.click(screen.getByTestId('codex-cli-bridge-save'))
      expect(await screen.findByRole('alert')).toHaveTextContent('codexCliRuntime.bridgeSaveFailed')
      expect(screen.getByTestId('codex-cli-bridge-toggle')).toHaveAttribute('aria-checked', 'true')
      expect(screen.queryByText(/private-token/)).not.toBeInTheDocument()
      fireEvent.click(screen.getByTestId('codex-cli-bridge-save'))
      await screen.findByText('codexCliRuntime.bridgeSaved')
      expect(api.bridge).toHaveBeenNthCalledWith(1, true)
      expect(api.bridge).toHaveBeenNthCalledWith(2, true)
    })

    // Boundary: disable is allowed even when the runtime is unavailable.
    it('allows disabling an enabled bridge when the runtime is unavailable', async () => {
      api.runtime.mockResolvedValue(runtimeStatus({ bridge_enabled: true }))
      renderWithQuery(<CodexCLIRuntimeSettings />)
      const toggle = await screen.findByTestId('codex-cli-bridge-toggle')
      expect(toggle).toBeEnabled()
      fireEvent.click(toggle)
      fireEvent.click(screen.getByTestId('codex-cli-bridge-save'))
      await screen.findByText('codexCliRuntime.bridgeSaved')
      expect(api.bridge).toHaveBeenCalledExactlyOnceWith(false)
      expect(api.install).not.toHaveBeenCalled()
    })
  })

  describe('email template owner', () => {
    // Success/forbidden side effect: saving a template never calls global settings.
    it('saves the selected event and locale through its own API', async () => {
      renderWithQuery(<EmailTemplateEditor />)
      const subject = await screen.findByLabelText('admin.settings.emailTemplates.subject')
      expect(subject).toHaveValue('Verify')
      fireEvent.change(subject, { target: { value: 'Updated' } })
      fireEvent.click(screen.getByText('admin.settings.emailTemplates.save'))
      await waitFor(() => expect(api.updateTemplate).toHaveBeenCalledExactlyOnceWith('auth.verify_code', 'en', { subject: 'Updated', html: '<p>Hello</p>' }))
      expect(api.success).toHaveBeenCalledWith('admin.settings.emailTemplates.saveSuccess')
    })

    // Failure: preserve the edited draft for retry.
    it('retains a rejected template draft without reporting success', async () => {
      api.updateTemplate.mockRejectedValueOnce(new Error('save rejected'))
      renderWithQuery(<EmailTemplateEditor />)
      const subject = await screen.findByLabelText('admin.settings.emailTemplates.subject')
      fireEvent.change(subject, { target: { value: 'Retry me' } })
      fireEvent.click(screen.getByText('admin.settings.emailTemplates.save'))
      await waitFor(() => expect(api.error).toHaveBeenCalledWith('save rejected'))
      expect(subject).toHaveValue('Retry me')
      expect(api.success).not.toHaveBeenCalled()
    })

    // Success: changing the selection loads that owner's template and never writes global settings.
    it('loads the selected event template after changing the selection', async () => {
      api.template.mockResolvedValueOnce(template('Verify')).mockResolvedValueOnce(template('Reset template'))
      renderWithQuery(<EmailTemplateEditor />)
      fireEvent.click((await screen.findAllByRole('combobox'))[0]!)
      fireEvent.click(await screen.findByRole('option', { name: 'Password Reset' }))
      await screen.findByDisplayValue('Reset template')
      expect(api.template).toHaveBeenLastCalledWith('auth.password_reset', 'en')
      expect(api.updateTemplate).not.toHaveBeenCalled()
    })
  })

  describe('admin access key owner', () => {
    // Failure/boundary: a failed list disables creation; no global settings call.
    it('blocks creation after a failed list and shows the error', async () => {
      api.keys.mockRejectedValueOnce(new Error('list failed'))
      renderWithQuery(<AdminAccessKeysSettings />)
      expect(await screen.findByRole('alert')).toHaveTextContent('list failed')
      expect(screen.getByText('adminAccessKeys.create')).toBeDisabled()
    })

    // Success/forbidden side effect: group selection grants no implicit account/global permissions.
    it('creates a scoped key without implicit permissions', async () => {
      api.keys.mockResolvedValue({ items: [], permissions: [] })
      api.createKey.mockResolvedValue({ key: 'once-secret', item: { id: 'new' } })
      const { container } = renderWithQuery(<AdminAccessKeysSettings />)
      await waitFor(() => expect(screen.getByRole('button', { name: 'adminAccessKeys.create' })).toBeEnabled())
      fireEvent.click(screen.getByRole('button', { name: 'adminAccessKeys.create' }))
      fireEvent.change(container.querySelector('[data-test="name"]')!, { target: { value: 'Automation' } })
      fireEvent.click(container.querySelector('[data-test="add-rule"]')!)
      fireEvent.click(container.querySelector('[data-test="save"]')!)
      await screen.findByText('once-secret')
      expect(api.createKey).toHaveBeenCalledWith(expect.objectContaining({ name: 'Automation', policy: expect.objectContaining({ global_permissions: [], rules: [expect.objectContaining({ permissions: [], account_types: [], group_ids: [] }), expect.objectContaining({ permissions: [], account_types: [], group_ids: [] })] }) }))
      fireEvent.click(container.querySelector('[data-test="dismiss-secret"]')!)
      expect(screen.queryByText('once-secret')).not.toBeInTheDocument()
    })

    // Failure: preserve the form and never show a one-time secret.
    it('retains the key form after a rejected save', async () => {
      api.createKey.mockRejectedValueOnce(new Error('key save failed'))
      const { container } = renderWithQuery(<AdminAccessKeysSettings />)
      await waitFor(() => expect(screen.getByRole('button', { name: 'adminAccessKeys.create' })).toBeEnabled())
      fireEvent.click(screen.getByRole('button', { name: 'adminAccessKeys.create' }))
      fireEvent.change(container.querySelector('[data-test="name"]')!, { target: { value: 'Draft key' } })
      fireEvent.click(container.querySelector('[data-test="save"]')!)
      expect(await screen.findByRole('alert')).toHaveTextContent('key save failed')
      expect(container.querySelector('[data-test="name"]')).toHaveValue('Draft key')
      expect(screen.queryByText('adminAccessKeys.secretWarning')).not.toBeInTheDocument()
    })
  })
})
