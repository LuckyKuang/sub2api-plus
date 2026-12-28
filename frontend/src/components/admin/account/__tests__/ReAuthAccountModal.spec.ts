import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '@/types'
import ReAuthAccountModal from '../ReAuthAccountModal.vue'

const mocks = vi.hoisted(() => ({
  applyOAuthCredentials: vi.fn(), update: vi.fn(), clearError: vi.fn(), exchangeCode: vi.fn(), getById: vi.fn(),
  openaiGenerate: vi.fn(), openaiExchange: vi.fn(), openaiCredentials: vi.fn(), openaiExtra: vi.fn(),
  openaiStartDevice: vi.fn(), openaiPollDevice: vi.fn(), openaiValidateRefresh: vi.fn(), openaiReset: vi.fn(),
  geminiGenerate: vi.fn(), geminiExchange: vi.fn(), geminiCredentials: vi.fn(), geminiReset: vi.fn(),
  antigravityGenerate: vi.fn(), antigravityExchange: vi.fn(), antigravityCredentials: vi.fn(),
  antigravityValidateRefresh: vi.fn(), antigravityReset: vi.fn(),
  grokGenerate: vi.fn(), grokExchange: vi.fn(), grokCredentials: vi.fn(), grokExtra: vi.fn(),
  grokValidateSSO: vi.fn(), grokValidateRT: vi.fn(), grokReset: vi.fn(),
  claudeGenerate: vi.fn(), claudeExtra: vi.fn(), claudeReset: vi.fn(),
  success: vi.fn(), error: vi.fn()
}))
const flowState = vi.hoisted(() => ({ inputMethod: 'manual' }))

vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showSuccess: mocks.success, showError: mocks.error }) }))
vi.mock('@/api/admin', () => ({ adminAPI: { accounts: {
  applyOAuthCredentials: mocks.applyOAuthCredentials,
  update: mocks.update,
  clearError: mocks.clearError,
  exchangeCode: mocks.exchangeCode,
  getById: mocks.getById
} } }))

vi.mock('@/composables/useOpenAIOAuth', async () => {
  const { ref } = await import('vue')
  return { useOpenAIOAuth: () => ({
    authUrl: ref(''), sessionId: ref('openai-session'), oauthState: ref(''), loading: ref(false), error: ref(''),
    generateAuthUrl: mocks.openaiGenerate, exchangeAuthCode: mocks.openaiExchange,
    startDeviceCode: mocks.openaiStartDevice, pollDeviceCode: mocks.openaiPollDevice,
    validateRefreshToken: mocks.openaiValidateRefresh,
    buildCredentials: mocks.openaiCredentials, buildExtraInfo: mocks.openaiExtra, resetState: mocks.openaiReset
  }) }
})
vi.mock('@/composables/useGeminiOAuth', async () => {
  const { ref } = await import('vue')
  return { useGeminiOAuth: () => ({
    authUrl: ref(''), sessionId: ref('gemini-session'), state: ref(''), loading: ref(false), error: ref(''),
    generateAuthUrl: mocks.geminiGenerate, exchangeAuthCode: mocks.geminiExchange,
    buildCredentials: mocks.geminiCredentials, resetState: mocks.geminiReset
  }) }
})
vi.mock('@/composables/useAntigravityOAuth', async () => {
  const { ref } = await import('vue')
  return { useAntigravityOAuth: () => ({
    authUrl: ref(''), sessionId: ref('antigravity-session'), state: ref(''), loading: ref(false), error: ref(''),
    generateAuthUrl: mocks.antigravityGenerate, exchangeAuthCode: mocks.antigravityExchange,
    validateRefreshToken: mocks.antigravityValidateRefresh,
    buildCredentials: mocks.antigravityCredentials, resetState: mocks.antigravityReset
  }) }
})
vi.mock('@/composables/useGrokOAuth', async () => {
  const { ref } = await import('vue')
  return { useGrokOAuth: () => ({
    authUrl: ref(''), sessionId: ref('grok-session'), state: ref(''), loading: ref(false), error: ref(''),
    generateAuthUrl: mocks.grokGenerate, exchangeAuthCode: mocks.grokExchange,
    validateRefreshToken: mocks.grokValidateRT, validateSSOToken: mocks.grokValidateSSO,
    buildCredentials: mocks.grokCredentials, buildExtraInfo: mocks.grokExtra, resetState: mocks.grokReset
  }) }
})
vi.mock('@/composables/useAccountOAuth', async () => {
  const { ref } = await import('vue')
  return { useAccountOAuth: () => ({
    authUrl: ref(''), sessionId: ref('claude-session'), loading: ref(false), error: ref(''),
    generateAuthUrl: mocks.claudeGenerate, buildExtraInfo: mocks.claudeExtra, resetState: mocks.claudeReset
  }) }
})

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string, fallback?: unknown) => typeof fallback === 'string' ? fallback : key
    })
  }
})

const owner = 'a'.repeat(64)
function account(platform: Account['platform'], overrides: Partial<Account> = {}): Account {
  return { id: 7, platform, type: 'oauth', name: 'Account', proxy_id: 3, oauth_credential_owner: owner, credentials: {}, ...overrides } as Account
}
const defaultFlow = {
  authCode: ' authorization-code ',
  oauthState: 'flow-state',
  sessionKey: 'sso-cookie',
  inputMethod: 'manual',
  projectId: 'project'
}
const stubs = {
  BaseDialog: { props: ['show'], template: '<div v-if="show"><slot /><slot name="footer" /></div>' },
  Icon: true,
  CNOAuthPanel: {
    props: ['platform', 'accountId'],
    emits: ['completed'],
    template: '<button data-test="cn-complete" @click="$emit(\'completed\', 7)">complete</button>'
  },
  OAuthAuthorizationFlow: {
    props: ['inputMethod', 'initialInputMethod', 'showSsoOption', 'showRefreshTokenOption'],
    emits: ['generate-url', 'cookie-auth', 'validate-refresh-token', 'import-sso', 'start-device-code'],
    setup(_props: unknown, { expose }: { expose: (value: Record<string, unknown>) => void }) {
      const flow = { ...defaultFlow, inputMethod: flowState.inputMethod, reset: () => undefined }
      expose(flow)
      return flow
    },
    template: `<div>
      <button data-test="generate" @click="$emit('generate-url')">generate</button>
      <button data-test="cookie" @click="$emit('cookie-auth', 'sso-cookie')">cookie</button>
      <button data-test="validate-rt" @click="$emit('validate-refresh-token', 'rt-token')">rt</button>
      <button data-test="import-sso" @click="$emit('import-sso', 'sso-token')">sso</button>
      <button data-test="start-device" @click="$emit('start-device-code')">device</button>
    </div>`
  }
}
async function modal(value: Account) {
  const wrapper = mount(ReAuthAccountModal, { props: { show: false, account: value }, global: { stubs } })
  await wrapper.setProps({ show: true })
  await flushPromises()
  return wrapper
}
async function setFlow(wrapper: ReturnType<typeof mount>, overrides: Partial<typeof defaultFlow> = {}) {
  const vm = wrapper.vm as any
  vm.oauthFlowRef = { ...defaultFlow, inputMethod: flowState.inputMethod, reset: () => undefined, ...overrides }
  await nextTick()
}
const completeButton = (wrapper: ReturnType<typeof mount>) => wrapper.findAll('button')
  .find(button => button.text() === 'admin.accounts.oauth.completeAuth')!

describe('ReAuthAccountModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    flowState.inputMethod = 'manual'
    const updated = account('openai')
    mocks.applyOAuthCredentials.mockResolvedValue(updated)
    mocks.update.mockResolvedValue({})
    mocks.clearError.mockResolvedValue(updated)
    mocks.exchangeCode.mockResolvedValue({ session_key: 'claude-token' })
    mocks.getById.mockResolvedValue({ ...updated, id: 7 })
    mocks.openaiExchange.mockResolvedValue({ access_token: 'openai-token' })
    mocks.openaiCredentials.mockImplementation((info: { access_token?: string }) => ({ access_token: info.access_token }))
    mocks.openaiExtra.mockReturnValue({ source: 'openai' })
    mocks.openaiStartDevice.mockResolvedValue({ session_id: 'device-session', user_code: 'ABCD', verification_url: 'https://verify', interval_seconds: 1 })
    mocks.openaiPollDevice.mockResolvedValue({ access_token: 'device-token' })
    mocks.openaiValidateRefresh.mockResolvedValue({ access_token: 'refresh-token-result' })
    mocks.geminiExchange.mockResolvedValue({ access_token: 'gemini-token' })
    mocks.geminiCredentials.mockReturnValue({ access_token: 'gemini-token' })
    mocks.antigravityExchange.mockResolvedValue({ refresh_token: 'antigravity-token' })
    mocks.antigravityCredentials.mockReturnValue({ refresh_token: 'antigravity-token' })
    mocks.antigravityValidateRefresh.mockResolvedValue({ refresh_token: 'refreshed-token' })
    mocks.grokExchange.mockResolvedValue({ access_token: 'grok-token' })
    mocks.grokValidateSSO.mockResolvedValue({ access_token: 'grok-sso-token' })
    mocks.grokValidateRT.mockResolvedValue({ access_token: 'grok-rt-token' })
    mocks.grokCredentials.mockReturnValue({ access_token: 'grok-token' })
    mocks.grokExtra.mockReturnValue({ source: 'grok' })
    mocks.claudeExtra.mockReturnValue({ source: 'claude' })
  })

  it('renders the domestic OAuth panel and reloads the updated account after completion', async () => {
    const wrapper = await modal(account('kimi'))
    await wrapper.get('[data-test="cn-complete"]').trigger('click')
    await flushPromises()
    expect(mocks.getById).toHaveBeenCalledWith(7)
    expect(mocks.success).toHaveBeenCalledWith('admin.accounts.reAuthorizedSuccess')
    expect(wrapper.emitted('reauthorized')?.[0]?.[0]).toMatchObject({ id: 7 })
    expect(wrapper.emitted('close')).toHaveLength(1)
    wrapper.unmount()

    mocks.getById.mockRejectedValueOnce(new Error('reload failed'))
    const failed = await modal(account('deepseek'))
    await failed.get('[data-test="cn-complete"]').trigger('click')
    await flushPromises()
    expect(mocks.error).toHaveBeenCalledWith('admin.accounts.oauth.domestic.reload')
    expect(failed.emitted('reauthorized')).toBeUndefined()
    failed.unmount()

    let resolveReload!: (value: Account) => void
    mocks.getById.mockReturnValueOnce(new Promise(resolve => { resolveReload = resolve }))
    const stale = await modal(account('kimi'))
    await stale.get('[data-test="cn-complete"]').trigger('click')
    await stale.setProps({ show: false })
    resolveReload(account('kimi', { id: 7 }))
    await flushPromises()
    expect(stale.emitted('reauthorized')).toBeUndefined()
    stale.unmount()
  })

  it('generates URLs for each provider and exchanges codes with owner-bound credentials', async () => {
    const openai = await modal(account('openai'))
    await openai.get('[data-test="generate"]').trigger('click')
    expect(mocks.openaiGenerate).toHaveBeenCalledWith(3, undefined, 7)
    await completeButton(openai).trigger('click')
    await flushPromises()
    expect(mocks.openaiExchange).toHaveBeenCalledWith('authorization-code', 'openai-session', 'flow-state', 3)
    expect(mocks.applyOAuthCredentials).toHaveBeenCalledWith(7, {
      expected_owner: owner, type: 'oauth', credentials: { access_token: 'openai-token' }, extra: { source: 'openai' }
    })
    expect(openai.emitted('reauthorized')).toHaveLength(1)
    openai.unmount()

    const gemini = await modal(account('gemini', { credentials: { oauth_type: 'code_assist', tier_id: 'gcp_standard' } }))
    await gemini.get('[data-test="generate"]').trigger('click')
    expect(mocks.geminiGenerate).toHaveBeenCalledWith(3, 'project', 'code_assist', 'gcp_standard')
    await completeButton(gemini).trigger('click')
    await flushPromises()
    expect(mocks.geminiExchange).toHaveBeenCalledWith({
      code: 'authorization-code', sessionId: 'gemini-session', state: 'flow-state',
      proxyId: 3, oauthType: 'code_assist', tierId: 'gcp_standard'
    })
    expect(mocks.applyOAuthCredentials).toHaveBeenCalledWith(7, {
      expected_owner: owner,
      type: 'oauth',
      credentials: { access_token: 'gemini-token' }
    })
    expect(mocks.clearError).not.toHaveBeenCalled()
    expect(gemini.emitted('reauthorized')).toHaveLength(1)
    gemini.unmount()

    const antigravity = await modal(account('antigravity'))
    await antigravity.get('[data-test="generate"]').trigger('click')
    expect(mocks.antigravityGenerate).toHaveBeenCalledWith(3)
    await completeButton(antigravity).trigger('click')
    await flushPromises()
    expect(mocks.antigravityExchange).toHaveBeenCalledWith({
      code: 'authorization-code', sessionId: 'antigravity-session', state: 'flow-state', proxyId: 3
    })
    expect(mocks.applyOAuthCredentials).toHaveBeenCalledWith(7, {
      expected_owner: owner,
      type: 'oauth',
      credentials: { refresh_token: 'antigravity-token', project_id: '', email: '', plan_type: '' }
    })
    expect(antigravity.emitted('reauthorized')).toHaveLength(1)
    antigravity.unmount()

    const grok = await modal(account('grok', { credentials: { refresh_token: 'refresh' } }))
    await grok.get('[data-test="generate"]').trigger('click')
    expect(mocks.grokGenerate).toHaveBeenCalledWith(3)
    await completeButton(grok).trigger('click')
    await flushPromises()
    expect(mocks.grokExchange).toHaveBeenCalledWith({
      code: 'authorization-code', sessionId: 'grok-session', state: 'flow-state', proxyId: 3
    })
    expect(mocks.applyOAuthCredentials).toHaveBeenLastCalledWith(7, expect.objectContaining({
      expected_owner: owner, type: 'oauth', credentials: { access_token: 'grok-token' }, extra: { source: 'grok' }
    }))
    expect(grok.emitted('reauthorized')).toHaveLength(1)
    grok.unmount()

    const claude = await modal(account('anthropic', { type: 'setup-token' }))
    await setFlow(claude)
    expect(completeButton(claude).attributes('disabled')).toBeUndefined()
    await completeButton(claude).trigger('click')
    await flushPromises()
    expect(mocks.exchangeCode).toHaveBeenCalledWith('/admin/accounts/exchange-setup-token-code', {
      session_id: 'claude-session', code: 'authorization-code', proxy_id: 3
    })
    expect(mocks.applyOAuthCredentials).toHaveBeenLastCalledWith(7, {
      expected_owner: owner, type: 'setup-token', credentials: { session_key: 'claude-token' }, extra: { source: 'claude' }
    })
    expect(claude.emitted('reauthorized')).toHaveLength(1)
    claude.unmount()
  })

  it('reports provider exchange failures and honors stale-owner cancellation', async () => {
    const openai = await modal(account('openai'))
    mocks.applyOAuthCredentials.mockRejectedValueOnce({ response: { data: { detail: 'openai refused' } } })
    await completeButton(openai).trigger('click')
    await flushPromises()
    expect(mocks.error).toHaveBeenCalledWith('openai refused')
    expect(openai.emitted('reauthorized')).toBeUndefined()
    openai.unmount()

    const gemini = await modal(account('gemini'))
    mocks.applyOAuthCredentials.mockRejectedValueOnce({})
    await completeButton(gemini).trigger('click')
    await flushPromises()
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.oauth.authFailed')
    gemini.unmount()

    const antigravity = await modal(account('antigravity'))
    mocks.antigravityExchange.mockResolvedValueOnce(null)
    const applyCalls = mocks.applyOAuthCredentials.mock.calls.length
    await completeButton(antigravity).trigger('click')
    await flushPromises()
    expect(mocks.applyOAuthCredentials).toHaveBeenCalledTimes(applyCalls)
    mocks.antigravityExchange.mockResolvedValueOnce({ refresh_token: 'antigravity-token' })
    mocks.applyOAuthCredentials.mockRejectedValueOnce({ response: { data: { detail: 'antigravity refused' } } })
    await completeButton(antigravity).trigger('click')
    await flushPromises()
    expect(mocks.error).toHaveBeenCalledWith('antigravity refused')
    antigravity.unmount()

    const grok = await modal(account('grok'))
    mocks.grokExchange.mockResolvedValueOnce(null)
    const grokApplyCalls = mocks.applyOAuthCredentials.mock.calls.length
    await completeButton(grok).trigger('click')
    await flushPromises()
    expect(mocks.applyOAuthCredentials).toHaveBeenCalledTimes(grokApplyCalls)
    grok.unmount()

    const claude = await modal(account('anthropic'))
    await setFlow(claude)
    mocks.exchangeCode.mockRejectedValueOnce({ response: { data: { detail: 'claude refused' } } })
    await completeButton(claude).trigger('click')
    await flushPromises()
    expect(mocks.error).toHaveBeenCalledWith('claude refused')
    claude.unmount()

    let resolveExchange!: (value: unknown) => void
    mocks.openaiExchange.mockReturnValueOnce(new Promise(resolve => { resolveExchange = resolve }))
    const stale = await modal(account('openai'))
    await completeButton(stale).trigger('click')
    await stale.setProps({ show: false })
    resolveExchange({ access_token: 'late' })
    await flushPromises()
    expect(stale.emitted('reauthorized')).toBeUndefined()
    stale.unmount()
  })

  it('completes OpenAI device-code and refresh-token flows and validates Grok SSO/refresh tokens', async () => {
    vi.useFakeTimers()
    try {
      const openai = await modal(account('openai'))
      let polls = 0
      mocks.openaiPollDevice.mockImplementation(async () => {
        polls += 1
        return polls === 1 ? { pending: true } : { access_token: 'device-token' }
      })
      await openai.get('[data-test="start-device"]').trigger('click')
      await flushPromises()
      expect(mocks.openaiStartDevice).toHaveBeenCalledWith(3)
      expect((openai.vm as any).openaiDeviceCode.user_code).toBe('ABCD')
      await vi.advanceTimersByTimeAsync(1000)
      await flushPromises()
      await flushPromises()
      expect(mocks.openaiPollDevice).toHaveBeenCalledTimes(2)
      expect(mocks.applyOAuthCredentials).toHaveBeenCalledWith(7, expect.objectContaining({
        type: 'oauth', credentials: { access_token: 'device-token' }
      }))
      expect(openai.emitted('reauthorized')).toHaveLength(1)
      openai.unmount()

      mocks.applyOAuthCredentials.mockRejectedValueOnce({ response: { data: { detail: 'device refused' } } })
      const deviceFail = await modal(account('openai'))
      mocks.openaiPollDevice.mockResolvedValueOnce({ access_token: 'device-token' })
      await deviceFail.get('[data-test="start-device"]').trigger('click')
      await flushPromises()
      await flushPromises()
      expect(mocks.error).toHaveBeenCalledWith('device refused')
      deviceFail.unmount()

      const refresh = await modal(account('openai'))
      mocks.openaiValidateRefresh.mockResolvedValueOnce({ access_token: 'refresh-token-result' })
      await refresh.get('[data-test="validate-rt"]').trigger('click')
      await flushPromises()
      expect(mocks.openaiValidateRefresh).toHaveBeenCalledWith('rt-token', 3)
      expect(refresh.emitted('reauthorized')).toHaveLength(1)
      refresh.unmount()

      const antigravity = await modal(account('antigravity'))
      await antigravity.get('[data-test="validate-rt"]').trigger('click')
      await flushPromises()
      expect(mocks.antigravityValidateRefresh).toHaveBeenCalledWith('rt-token', 3)
      expect(antigravity.emitted('reauthorized')).toHaveLength(1)
      antigravity.unmount()

      flowState.inputMethod = 'refresh_token'
      const grok = await modal(account('grok', { credentials: { refresh_token: 'stored-rt' } }))
      await setFlow(grok)
      expect(grok.findAll('button').some(button => button.text() === 'admin.accounts.oauth.completeAuth')).toBe(false)
      await grok.get('[data-test="validate-rt"]').trigger('click')
      await flushPromises()
      expect(mocks.grokValidateRT).toHaveBeenCalledWith('rt-token', 3)
      expect(grok.emitted('reauthorized')).toHaveLength(1)
      grok.unmount()

      flowState.inputMethod = 'sso_cookie'
      const grokSso = await modal(account('grok'))
      await setFlow(grokSso)
      flowState.inputMethod = 'manual'
      expect(grokSso.find('[data-test="generate"]').exists()).toBe(true)
      await grokSso.get('[data-test="import-sso"]').trigger('click')
      await flushPromises()
      expect(mocks.grokValidateSSO).toHaveBeenCalledWith('sso-token', 3)
      expect(grokSso.emitted('reauthorized')).toHaveLength(1)
      grokSso.unmount()

      const grokGuards = await modal(account('grok'))
      await (grokGuards.vm as any).handleValidateRefreshToken('  \n ')
      expect((grokGuards.vm as any).grokOAuth.error.value).toBe('admin.accounts.oauth.grok.pleaseEnterRefreshToken')
      await (grokGuards.vm as any).handleGrokImportSSO('\n')
      mocks.grokValidateSSO.mockRejectedValueOnce({ message: 'sso failed' })
      await grokGuards.get('[data-test="import-sso"]').trigger('click')
      await flushPromises()
      expect(mocks.error).toHaveBeenCalledWith('sso failed')
      mocks.grokValidateRT.mockRejectedValueOnce({})
      await grokGuards.get('[data-test="validate-rt"]').trigger('click')
      await flushPromises()
      expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.oauth.grok.failedToValidateRT')
      grokGuards.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('handles cookie auth success and failure and closes through the footer', async () => {
    const anthropic = await modal(account('anthropic'))
    await setFlow(anthropic)
    await anthropic.get('[data-test="cookie"]').trigger('click')
    await flushPromises()
    expect(mocks.exchangeCode).toHaveBeenCalledWith('/admin/accounts/cookie-auth', {
      session_id: '', code: 'sso-cookie', proxy_id: 3
    })
    expect(anthropic.emitted('reauthorized')).toHaveLength(1)
    anthropic.unmount()

    const failed = await modal(account('anthropic'))
    await setFlow(failed)
    mocks.applyOAuthCredentials.mockRejectedValueOnce({ response: { data: { detail: 'cookie refused' } } })
    await failed.get('[data-test="cookie"]').trigger('click')
    await flushPromises()
    expect((failed.vm as any).claudeOAuth.error.value).toBe('cookie refused')
    expect(failed.emitted('reauthorized')).toBeUndefined()
    failed.unmount()

    const openai = await modal(account('openai'))
    const exchangeCalls = mocks.exchangeCode.mock.calls.length
    await openai.get('[data-test="cookie"]').trigger('click')
    await flushPromises()
    expect(mocks.exchangeCode).toHaveBeenCalledTimes(exchangeCalls)
    await openai.findAll('button').find(button => button.text() === 'common.cancel')!.trigger('click')
    expect(openai.emitted('close')).toHaveLength(1)
    openai.unmount()
  })
})
