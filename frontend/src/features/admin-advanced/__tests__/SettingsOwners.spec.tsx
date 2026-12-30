import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CodexCLIRuntimeSettings from '../settings/CodexCLIRuntimeSettings'
import EmailTemplateEditor from '../settings/EmailTemplateEditor'
import AdminAccessKeysSettings from '@/components/admin/settings/AdminAccessKeysSettings'
import { renderWithQuery } from '../testUtils'

const api = vi.hoisted(() => ({
  runtime: vi.fn(), install: vi.fn(), bridge: vi.fn(), templates: vi.fn(), template: vi.fn(), preview: vi.fn(), updateTemplate: vi.fn(), restore: vi.fn(),
  keys: vi.fn(), createKey: vi.fn(), updateKey: vi.fn(), rotateKey: vi.fn(), revokeKey: vi.fn(), deleteKey: vi.fn(), success: vi.fn(), error: vi.fn(),
}))
vi.mock('@/api/admin/codexCliRuntime', () => ({ getCodexCLIRuntime: api.runtime, installCodexCLI: api.install, updateCodexCLIBridge: api.bridge }))
vi.mock('@/api/admin/adminAccessKeys', () => ({ list: api.keys, create: api.createKey, update: api.updateKey, rotate: api.rotateKey, revoke: api.revokeKey, deleteRecord: api.deleteKey }))
vi.mock('@/api/admin/groups', async importOriginal => ({ ...(await importOriginal<typeof import('@/api/admin/groups')>()), getAllIncludingInactive: vi.fn().mockResolvedValue([]) }))
vi.mock('@/api', async importOriginal => {
  const actual = await importOriginal<typeof import('@/api')>()
  return { ...actual, adminAPI: { ...actual.adminAPI, settings: { ...actual.adminAPI.settings,
    getEmailTemplates: api.templates, getEmailTemplate: api.template, previewEmailTemplate: api.preview,
    updateEmailTemplate: api.updateTemplate, restoreOfficialEmailTemplate: api.restore,
  } } }
})
vi.mock('@/stores/app', () => {
  const state = { showSuccess: api.success, showError: api.error }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('@/lib/stepUp', () => ({ useStepUp: () => ({ run: (fn: () => unknown) => fn(), dialog: null }), isStepUpBlocked: () => false, isStepUpCancelled: () => false, stepUpBlockReason: () => '' }))
vi.mock('@/components/auth/TotpStepUpDialog', () => ({ default: () => null }))
vi.mock('@/lib/compatRuntime', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/compatRuntime')>()), useI18n: () => ({ t: (key: string, params?: { version?: string }) => params?.version ? `${key} ${params.version}` : key, locale: { value: 'en' }, te: () => false }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, params?: { version?: string }) => params?.version ? `${key} ${params.version}` : key, i18n: { language: 'en', resolvedLanguage: 'en' }, locale: { value: 'en' }, te: () => false }) }))

const runtimeStatus = (overrides = {}) => ({ target_version: '0.180.0', installed_version: '', path: '', source: '', source_verified: false, platform: 'linux-arm64', installed: false, version_match: false, can_install: true, execution_available: false, bridge_enabled: false, unavailable_code: 'not_installed', message: '', mode: 'exec_task', transparent_proxy_available: false, ...overrides })
const ready = () => runtimeStatus({ installed: true, installed_version: '0.180.0', path: '/app/codex', source: 'managed', source_verified: true, version_match: true, execution_available: true, unavailable_code: '' })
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
      expect(await screen.findByTestId('codex-cli-target-version')).toHaveTextContent('0.180.0')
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
      api.runtime.mockResolvedValue(runtimeStatus({ installed: true, installed_version: '0.180.0', source: 'system', version_match: true, unavailable_code: 'source_unverified' }))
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

    it.each([
      ['not_installed', 'codexCliRuntime.notInstalledHint'],
      ['version_mismatch', 'codexCliRuntime.versionMismatch'],
      ['unsupported_platform', 'codexCliRuntime.unsupportedPlatform'],
      ['source_unverified', 'codexCliRuntime.sourceUnverified'],
      ['integrity_check_failed', 'codexCliRuntime.integrityFailed'],
      ['host_configuration_conflict', 'codexCliRuntime.hostConfigurationConflict'],
      ['host_configuration_check_failed', 'codexCliRuntime.hostConfigurationCheckFailed'],
      ['unknown_code', 'codexCliRuntime.detectionFailed'],
    ])('renders the runtime reason for %s without exposing the server message', async (code, label) => {
      api.runtime.mockResolvedValue(runtimeStatus({ unavailable_code: code, message: 'private-server-detail' }))
      renderWithQuery(<CodexCLIRuntimeSettings />)
      expect(await screen.findByTestId('codex-cli-runtime-reason')).toHaveTextContent(label)
      expect(screen.queryByText(/private-server-detail/)).not.toBeInTheDocument()
    })

    it.each(['0.170.0', '0.171.0', '0.179.0', '0.179.0-alpha.1', '0.180.0-alpha.1'])('requires replacing non-target version %s', async version => {
      api.runtime.mockResolvedValue(runtimeStatus({ installed: true, installed_version: version, source: 'system', unavailable_code: 'version_mismatch' }))
      renderWithQuery(<CodexCLIRuntimeSettings />)
      expect(await screen.findByTestId('codex-cli-installed-version')).toHaveTextContent(version)
      expect(screen.getByTestId('codex-cli-runtime-install')).toBeEnabled()
      expect(api.install).not.toHaveBeenCalled()
    })

    it.each(['source_verified', 'version_match', 'installed'] as const)('does not infer readiness when %s is false', async field => {
      api.runtime.mockResolvedValue(runtimeStatus({ ...ready(), [field]: false }))
      renderWithQuery(<CodexCLIRuntimeSettings />)
      expect(await screen.findByTestId('codex-cli-runtime-readiness')).toHaveTextContent('codexCliRuntime.notReady')
      expect(screen.getByTestId('codex-cli-bridge-toggle')).toBeDisabled()
    })

    it.each(['source_verified', 'version_match', 'installed', 'execution_available'] as const)('prevents bridge opt-in when %s is false', async field => {
      api.runtime.mockResolvedValue(runtimeStatus({ ...ready(), [field]: false }))
      renderWithQuery(<CodexCLIRuntimeSettings />)
      const toggle = await screen.findByTestId('codex-cli-bridge-toggle')
      expect(toggle).toBeDisabled()
      fireEvent.click(toggle)
      fireEvent.click(screen.getByTestId('codex-cli-bridge-save'))
      expect(api.bridge).not.toHaveBeenCalled()
    })

    it.each(['unsupported_platform', 'host_configuration_conflict', 'host_configuration_check_failed'])('blocks installation when %s prevents isolated execution', async code => {
      api.runtime.mockResolvedValue(runtimeStatus({ ...ready(), execution_available: false, can_install: false, unavailable_code: code }))
      renderWithQuery(<CodexCLIRuntimeSettings />)
      expect(await screen.findByTestId('codex-cli-runtime-readiness')).toHaveTextContent('codexCliRuntime.notReady')
      expect(screen.getByTestId('codex-cli-runtime-install')).toBeDisabled()
      fireEvent.click(screen.getByTestId('codex-cli-runtime-install'))
      expect(api.install).not.toHaveBeenCalled()
    })

    it('updates an installed runtime without changing its bridge choice', async () => {
      api.runtime.mockResolvedValue(runtimeStatus({ installed: true, installed_version: '0.165.0', source: 'managed', bridge_enabled: true, unavailable_code: 'version_mismatch' }))
      api.install.mockResolvedValue(runtimeStatus({ ...ready(), bridge_enabled: true }))
      renderWithQuery(<CodexCLIRuntimeSettings />)
      const install = await screen.findByTestId('codex-cli-runtime-install')
      expect(install).toHaveTextContent('codexCliRuntime.updateTarget 0.180.0')
      fireEvent.click(install)
      expect(await screen.findByTestId('codex-cli-runtime-readiness')).toHaveTextContent('codexCliRuntime.ready')
      expect(screen.getByTestId('codex-cli-bridge-toggle')).toHaveAttribute('aria-checked', 'true')
      expect(api.bridge).not.toHaveBeenCalled()
    })

    it('shows an unverified detected version without executing or claiming it is missing', async () => {
      api.runtime.mockResolvedValue(runtimeStatus({ installed: true, source: 'system', path: '/usr/local/bin/codex', unavailable_code: 'source_unverified' }))
      renderWithQuery(<CodexCLIRuntimeSettings />)
      expect(await screen.findByTestId('codex-cli-installed-version')).toHaveTextContent('codexCliRuntime.versionUnavailable')
      expect(screen.getByTestId('codex-cli-runtime-source')).toHaveTextContent('codexCliRuntime.system')
      expect(api.install).not.toHaveBeenCalled()
    })

    it('accepts a verified exact-version system CLI as ready', async () => {
      api.runtime.mockResolvedValue(runtimeStatus({ ...ready(), source: 'system', path: '/usr/local/bin/codex' }))
      renderWithQuery(<CodexCLIRuntimeSettings />)
      expect(await screen.findByTestId('codex-cli-runtime-readiness')).toHaveTextContent('codexCliRuntime.ready')
      expect(screen.getByTestId('codex-cli-runtime-install')).toBeDisabled()
    })

    it('retries a failed detection without installing or exposing private errors', async () => {
      api.runtime.mockRejectedValueOnce(new Error('private-detection-detail'))
      renderWithQuery(<CodexCLIRuntimeSettings />)
      expect(await screen.findByRole('alert')).toHaveTextContent('codexCliRuntime.checkFailed')
      expect(screen.queryByText(/private-detection-detail/)).not.toBeInTheDocument()
      expect(screen.getByTestId('codex-cli-runtime-install')).toBeDisabled()
      fireEvent.click(screen.getByTestId('codex-cli-runtime-check'))
      expect(await screen.findByTestId('codex-cli-target-version')).toBeVisible()
      expect(api.runtime).toHaveBeenCalledTimes(2)
      expect(api.install).not.toHaveBeenCalled()
    })

    it('does not report install success for an unverified response', async () => {
      api.install.mockResolvedValue(runtimeStatus({ installed: true, installed_version: '0.180.0', version_match: true, unavailable_code: 'source_unverified' }))
      renderWithQuery(<CodexCLIRuntimeSettings />)
      fireEvent.click(await screen.findByTestId('codex-cli-runtime-install'))
      expect(await screen.findByRole('alert')).toHaveTextContent('codexCliRuntime.installFailed')
      expect(screen.queryByText('codexCliRuntime.installedSuccessfully')).not.toBeInTheDocument()
    })

    it.each(['check', 'install'] as const)('serializes a pending %s and permits explicit retry', async operation => {
      let resolve!: (value: unknown) => void
      const pending = new Promise(done => { resolve = done })
      if (operation === 'check') api.runtime.mockReturnValueOnce(pending)
      else api.install.mockReturnValueOnce(pending)
      renderWithQuery(<CodexCLIRuntimeSettings />)
      if (operation === 'check') expect(await screen.findByText('codexCliRuntime.checking')).toBeVisible()
      else await screen.findByTestId('codex-cli-target-version')
      if (operation === 'install') fireEvent.click(screen.getByTestId('codex-cli-runtime-install'))
      expect(screen.getByTestId('codex-cli-runtime-check')).toBeDisabled()
      fireEvent.click(screen.getByTestId('codex-cli-runtime-check'))
      fireEvent.click(screen.getByTestId('codex-cli-runtime-install'))
      expect(api.runtime).toHaveBeenCalledOnce()
      expect(api.install).toHaveBeenCalledTimes(operation === 'install' ? 1 : 0)
      await act(async () => resolve(operation === 'check' ? runtimeStatus() : ready()))
      expect(await screen.findByTestId('codex-cli-runtime-check')).toBeEnabled()
    })

    it('serializes bridge persistence with checks and ignores a late response after unmount', async () => {
      api.runtime.mockResolvedValue(ready())
      let resolve!: (value: unknown) => void
      api.bridge.mockReturnValueOnce(new Promise(done => { resolve = done }))
      const { unmount } = renderWithQuery(<CodexCLIRuntimeSettings />)
      await screen.findByTestId('codex-cli-bridge-toggle')
      fireEvent.click(screen.getByTestId('codex-cli-bridge-toggle'))
      fireEvent.click(screen.getByTestId('codex-cli-bridge-save'))
      expect(screen.getByTestId('codex-cli-runtime-check')).toBeDisabled()
      fireEvent.click(screen.getByTestId('codex-cli-runtime-check'))
      fireEvent.click(screen.getByTestId('codex-cli-bridge-save'))
      expect(api.bridge).toHaveBeenCalledOnce()
      expect(api.runtime).toHaveBeenCalledOnce()
      unmount()
      await act(async () => resolve(runtimeStatus({ ...ready(), bridge_enabled: true })))
      expect(api.bridge).toHaveBeenCalledOnce()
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

    // Preview/success boundary: previews use the unsaved draft, stay sandboxed, and never save.
    it('previews the unsaved draft without saving or allowing script execution', async () => {
      const { container } = renderWithQuery(<EmailTemplateEditor />)
      const subject = await screen.findByLabelText('admin.settings.emailTemplates.subject')
      await waitFor(() => expect(api.preview).toHaveBeenCalled())
      fireEvent.change(subject, { target: { value: 'Draft subject' } })
      fireEvent.change(screen.getByLabelText('admin.settings.emailTemplates.html'), { target: { value: '<script>alert(1)</script>' } })
      api.preview.mockResolvedValueOnce(template('Rendered draft'))
      fireEvent.click(screen.getByText('admin.settings.emailTemplates.preview'))
      await waitFor(() => expect(api.preview).toHaveBeenLastCalledWith({ event: 'auth.verify_code', locale: 'en', subject: 'Draft subject', html: '<script>alert(1)</script>' }))
      expect(screen.getByText('Rendered draft')).toBeVisible()
      expect(container.querySelector('iframe')).toHaveAttribute('sandbox', '')
      expect(container.querySelector('iframe')).toHaveAttribute('srcdoc', '<p>Hello</p>')
      expect(api.updateTemplate).not.toHaveBeenCalled()
    })

    // Failure/boundary: failed preview leaves the last rendered preview and draft intact.
    it('retains the draft and previous preview after a preview failure', async () => {
      renderWithQuery(<EmailTemplateEditor />)
      const subject = await screen.findByLabelText('admin.settings.emailTemplates.subject')
      await screen.findByText('Verify')
      fireEvent.change(subject, { target: { value: 'Unsent draft' } })
      api.preview.mockRejectedValueOnce(new Error('preview failed'))
      fireEvent.click(screen.getByText('admin.settings.emailTemplates.preview'))
      await waitFor(() => expect(api.error).toHaveBeenCalledWith('preview failed'))
      expect(subject).toHaveValue('Unsent draft')
      expect(screen.getByText('Verify')).toBeVisible()
      expect(api.updateTemplate).not.toHaveBeenCalled()
    })

    // Boundary: whitespace-only HTML cannot preview or save; subject-only validity is insufficient.
    it('blocks preview and save for empty HTML or empty subject', async () => {
      renderWithQuery(<EmailTemplateEditor />)
      const subject = await screen.findByLabelText('admin.settings.emailTemplates.subject')
      const html = screen.getByLabelText('admin.settings.emailTemplates.html')
      const preview = screen.getByText('admin.settings.emailTemplates.preview')
      const save = screen.getByText('admin.settings.emailTemplates.save')
      fireEvent.change(html, { target: { value: '   ' } })
      expect(preview).toBeDisabled()
      expect(save).toBeDisabled()
      fireEvent.change(html, { target: { value: '<p>Body</p>' } })
      fireEvent.change(subject, { target: { value: ' ' } })
      expect(preview).toBeEnabled()
      expect(save).toBeDisabled()
      expect(api.updateTemplate).not.toHaveBeenCalled()
    })

    // Success/forbidden side effect: save applies the server template and refreshes only its preview.
    it('refreshes the preview from the saved server template', async () => {
      api.updateTemplate.mockResolvedValueOnce({ ...template('Server subject'), html: '<p>Server body</p>', is_custom: false })
      renderWithQuery(<EmailTemplateEditor />)
      const subject = await screen.findByLabelText('admin.settings.emailTemplates.subject')
      fireEvent.change(subject, { target: { value: 'Submitted' } })
      fireEvent.click(screen.getByText('admin.settings.emailTemplates.save'))
      expect(await screen.findByDisplayValue('Server subject')).toBeVisible()
      expect(screen.getByLabelText('admin.settings.emailTemplates.html')).toHaveValue('<p>Server body</p>')
      expect(api.preview).toHaveBeenLastCalledWith({ event: 'auth.verify_code', locale: 'en', subject: 'Server subject', html: '<p>Server body</p>' })
      expect(api.restore).not.toHaveBeenCalled()
    })

    // Boundary/failure: cancelled restore is read-only; failed restore keeps the custom draft and retries.
    it('requires restore confirmation and retains a rejected custom draft for retry', async () => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
      try {
        renderWithQuery(<EmailTemplateEditor />)
        const subject = await screen.findByLabelText('admin.settings.emailTemplates.subject')
        fireEvent.change(subject, { target: { value: 'Custom draft' } })
        fireEvent.click(screen.getByText('admin.settings.emailTemplates.restoreOfficial'))
        expect(confirm).toHaveBeenCalledWith('admin.settings.emailTemplates.restoreConfirm')
        expect(api.restore).not.toHaveBeenCalled()
        expect(subject).toHaveValue('Custom draft')
        confirm.mockReturnValue(true)
        api.restore.mockRejectedValueOnce(new Error('restore failed'))
        fireEvent.click(screen.getByText('admin.settings.emailTemplates.restoreOfficial'))
        await waitFor(() => expect(api.error).toHaveBeenCalledWith('restore failed'))
        expect(subject).toHaveValue('Custom draft')
        expect(api.success).not.toHaveBeenCalled()
        fireEvent.click(screen.getByText('admin.settings.emailTemplates.restoreOfficial'))
        expect(await screen.findByDisplayValue('Verify')).toBeVisible()
        expect(api.restore).toHaveBeenCalledTimes(2)
        expect(api.restore).toHaveBeenLastCalledWith('auth.verify_code', 'en')
        expect(api.success).toHaveBeenCalledWith('admin.settings.emailTemplates.restoreSuccess')
        expect(api.updateTemplate).not.toHaveBeenCalled()
      } finally { confirm.mockRestore() }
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
    it.each(['2025-01-02T03:04:56.123456Z', '2099-01-02T03:04:56.123456Z'])('preserves exact expiry %s on a name-only edit', async expires_at => {
      const item = { id: 'expiry-key', name: 'Original', description: '', enabled: true, key_prefix: 'prefix', expires_at, allowed_ips: [], policy: { rules: [], global_permissions: [] }, revoked_at: null }
      api.keys.mockResolvedValue({ items: [item], permissions: [] })
      api.updateKey.mockResolvedValue(item)
      const { container } = renderWithQuery(<AdminAccessKeysSettings />)
      fireEvent.click(await screen.findByRole('button', { name: 'adminAccessKeys.editPermissions' }))
      fireEvent.change(container.querySelector('[data-test="name"]')!, { target: { value: 'Renamed' } })
      fireEvent.click(container.querySelector('[data-test="save"]')!)
      await waitFor(() => expect(api.updateKey).toHaveBeenCalledWith('expiry-key', expect.objectContaining({ name: 'Renamed', expires_at })))
      expect(api.updateKey.mock.calls[0][1].policy).toEqual({ rules: [], global_permissions: [], full_access: false })
    })

    // Failure/success/boundary: changed expiry survives retry, can be cleared, and is not inherited by creation.
    it('saves changed or cleared expiry and keeps it through a rejected retry', async () => {
      const item = { id: 'expiry-key', name: 'Original', description: '', enabled: true, key_prefix: 'prefix', expires_at: '2025-01-02T03:04:56.123456Z', allowed_ips: [], policy: { rules: [], global_permissions: [] }, revoked_at: null }
      api.keys.mockResolvedValue({ items: [item], permissions: [] })
      api.updateKey.mockRejectedValueOnce(new Error('retry expiry')).mockResolvedValueOnce({ ...item, expires_at: null })
      const { container } = renderWithQuery(<AdminAccessKeysSettings />)
      fireEvent.click(await screen.findByRole('button', { name: 'adminAccessKeys.editPermissions' }))
      const expiry = container.querySelector('input[type="datetime-local"]')!
      fireEvent.change(expiry, { target: { value: '2099-02-03T04:05' } })
      fireEvent.click(container.querySelector('[data-test="save"]')!)
      expect(await screen.findByRole('alert')).toHaveTextContent('retry expiry')
      expect(expiry).toHaveValue('2099-02-03T04:05')
      expect(api.updateKey).toHaveBeenLastCalledWith(item.id, expect.objectContaining({ expires_at: new Date('2099-02-03T04:05').toISOString() }))
      fireEvent.change(expiry, { target: { value: '' } })
      fireEvent.click(container.querySelector('[data-test="save"]')!)
      await waitFor(() => expect(api.updateKey).toHaveBeenLastCalledWith(item.id, expect.objectContaining({ expires_at: null })))
      fireEvent.click(screen.getByRole('button', { name: 'adminAccessKeys.create' }))
      expect(container.querySelector('input[type="datetime-local"]')).toHaveValue('')
      expect(api.createKey).not.toHaveBeenCalled()
    })

    // Success/forbidden side effect: full access requires current-language phrase confirmation and suspends rules.
    it('cancels full access without saving and saves only after exact phrase confirmation', async () => {
      api.createKey.mockResolvedValue({ key: 'once', item: { id: '1' } })
      const { container } = renderWithQuery(<AdminAccessKeysSettings />)
      await waitFor(() => expect(screen.getByRole('button', { name: 'adminAccessKeys.create' })).toBeEnabled())
      fireEvent.click(screen.getByRole('button', { name: 'adminAccessKeys.create' }))
      fireEvent.change(container.querySelector('[data-test="name"]')!, { target: { value: 'Compatibility key' } })
      const fullAccess = container.querySelector('[data-test="full-access"]')!
      expect(fullAccess).not.toBeChecked()
      fireEvent.click(fullAccess)
      expect(container.querySelector('[data-test="save"]')).toBeDisabled()
      expect(document.querySelector('[data-test="full-access-confirm"]')).toBeDisabled()
      fireEvent.click(container.querySelector('[data-test="save"]')!)
      expect(api.createKey).not.toHaveBeenCalled()
      fireEvent.click(document.querySelector('[data-test="full-access-cancel"]')!)
      expect(fullAccess).not.toBeChecked()
      fireEvent.click(fullAccess)
      fireEvent.change(document.querySelector('[data-test="full-access-phrase"]'), { target: { value: 'wrong phrase' } })
      expect(document.querySelector('[data-test="full-access-confirm"]')).toBeDisabled()
      fireEvent.change(document.querySelector('[data-test="full-access-phrase"]'), { target: { value: 'adminAccessKeys.fullAccessPhrase' } })
      fireEvent.click(document.querySelector('[data-test="full-access-confirm"]'))
      expect(screen.getByText('adminAccessKeys.rulesSuspended')).toBeVisible()
      expect(container.querySelector('fieldset[disabled]')).not.toBeNull()
      fireEvent.click(container.querySelector('[data-test="save"]')!)
      await waitFor(() => expect(api.createKey).toHaveBeenCalledWith(expect.objectContaining({ policy: expect.objectContaining({ full_access: true }), confirm_full_access: true })))
    })

    // Boundary/success: disabling existing full access preserves scoped rules and drops only confirmation.
    it('disables existing full access while preserving its rules and clearing confirmation', async () => {
      const rules = [{ permissions: ['accounts.read'], group_ids: [7], account_types: ['oauth'], platforms: ['openai'], all_groups: false, include_ungrouped: false }]
      const item = { id: 'full-key', name: 'Compatibility', enabled: true, allowed_ips: [], policy: { full_access: true, rules, global_permissions: [] } }
      api.keys.mockResolvedValue({ items: [item], permissions: [] })
      api.updateKey.mockResolvedValue({ ...item, policy: { ...item.policy, full_access: false } })
      const { container } = renderWithQuery(<AdminAccessKeysSettings />)
      fireEvent.click(await screen.findByRole('button', { name: 'adminAccessKeys.editPermissions' }))
      fireEvent.click(container.querySelector('[data-test="full-access"]')!)
      expect(screen.queryByText('adminAccessKeys.rulesSuspended')).not.toBeInTheDocument()
      fireEvent.click(container.querySelector('[data-test="save"]')!)
      await waitFor(() => expect(api.updateKey).toHaveBeenCalledWith('full-key', expect.objectContaining({ policy: { full_access: false, rules, global_permissions: [] }, confirm_full_access: false })))
    })

    // Boundary: turning full access off and on invalidates the earlier confirmation.
    it('requires a fresh phrase after full access is switched off and on', async () => {
      const { container } = renderWithQuery(<AdminAccessKeysSettings />)
      await waitFor(() => expect(screen.getByRole('button', { name: 'adminAccessKeys.create' })).toBeEnabled())
      fireEvent.click(screen.getByRole('button', { name: 'adminAccessKeys.create' }))
      const fullAccess = container.querySelector('[data-test="full-access"]')!
      fireEvent.click(fullAccess)
      fireEvent.change(document.querySelector('[data-test="full-access-phrase"]'), { target: { value: 'adminAccessKeys.fullAccessPhrase' } })
      fireEvent.click(document.querySelector('[data-test="full-access-confirm"]'))
      fireEvent.click(fullAccess)
      fireEvent.click(fullAccess)
      expect(document.querySelector('[data-test="full-access-phrase"]')).toHaveValue('')
      expect(document.querySelector('[data-test="full-access-confirm"]')).toBeDisabled()
    })

    // Failure/success/side effects: status changes await server confirmation; revoke/delete require confirmation.
    it('retains status on failure and waits for confirmation before rotation, revocation, and deletion', async () => {
      const item = { id: 'key-1', name: 'Automation', description: '', enabled: true, key_prefix: 'adm_sc_1', expires_at: null, allowed_ips: [], policy: { rules: [], global_permissions: [] }, revoked_at: null }
      api.keys.mockResolvedValue({ items: [item], permissions: [] })
      api.updateKey.mockRejectedValueOnce(new Error('update failed')).mockResolvedValueOnce({ ...item, enabled: false })
      api.rotateKey.mockResolvedValue({ item: { ...item, enabled: false }, key: 'rotated-once' })
      api.revokeKey.mockRejectedValueOnce(new Error('revoke failed')).mockResolvedValueOnce({})
      api.deleteKey.mockRejectedValueOnce(new Error('delete failed')).mockResolvedValueOnce({})
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
      try {
        renderWithQuery(<AdminAccessKeysSettings />)
        const disable = await screen.findByRole('button', { name: 'adminAccessKeys.disable' })
        fireEvent.click(disable)
        expect(await screen.findByRole('alert')).toHaveTextContent('update failed')
        expect(screen.getByText(/adminAccessKeys.statusEnabled/)).toBeVisible()
        fireEvent.click(disable)
        expect(await screen.findByRole('button', { name: 'adminAccessKeys.enable' })).toBeVisible()
        fireEvent.click(screen.getByRole('button', { name: 'adminAccessKeys.rotate' }))
        expect(await screen.findByText('rotated-once')).toBeVisible()
        expect(api.rotateKey).toHaveBeenCalledWith('key-1')
        fireEvent.click(screen.getByRole('button', { name: 'adminAccessKeys.revoke' }))
        expect(await screen.findByRole('alert')).toHaveTextContent('revoke failed')
        expect(screen.queryByRole('button', { name: 'adminAccessKeys.deleteRecord' })).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'adminAccessKeys.revoke' }))
        fireEvent.click(await screen.findByRole('button', { name: 'adminAccessKeys.deleteRecord' }))
        expect(await screen.findByRole('alert')).toHaveTextContent('delete failed')
        expect(screen.getByText('adm_sc_1…')).toBeVisible()
        fireEvent.click(screen.getByRole('button', { name: 'adminAccessKeys.deleteRecord' }))
        await waitFor(() => expect(screen.queryByText('adm_sc_1…')).not.toBeInTheDocument())
        expect(api.deleteKey).toHaveBeenCalledTimes(2)
      } finally { confirm.mockRestore() }
    })

    // Boundary: null Go slices normalize to empty authorization without creating implicit permissions.
    it('creates a default key when list slices are null', async () => {
      api.keys.mockResolvedValue({ items: null, permissions: null })
      api.createKey.mockResolvedValue({ key: 'new-secret', item: { id: 'key-3', policy: { rules: null, global_permissions: null } } })
      const { container } = renderWithQuery(<AdminAccessKeysSettings />)
      await waitFor(() => expect(screen.getByRole('button', { name: 'adminAccessKeys.create' })).toBeEnabled())
      fireEvent.click(screen.getByRole('button', { name: 'adminAccessKeys.create' }))
      fireEvent.change(container.querySelector('[data-test="name"]')!, { target: { value: 'No permissions' } })
      fireEvent.click(container.querySelector('[data-test="save"]')!)
      expect(await screen.findByText('new-secret')).toBeVisible()
      expect(api.createKey.mock.calls[0][0].policy).toEqual({ rules: [expect.objectContaining({ permissions: [], group_ids: [], account_types: [], platforms: [] })], global_permissions: [] })
    })
  })
})
