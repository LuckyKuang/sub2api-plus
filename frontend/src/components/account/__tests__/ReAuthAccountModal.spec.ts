import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '@/types'
import ReAuthAccountModal from '../ReAuthAccountModal.vue'

const mocks = vi.hoisted(() => ({
  applyOAuthCredentials: vi.fn(), update: vi.fn(), clearError: vi.fn(), exchangeCode: vi.fn(),
  openaiGenerate: vi.fn(), openaiExchange: vi.fn(), openaiCredentials: vi.fn(), openaiExtra: vi.fn(),
  geminiGenerate: vi.fn(), geminiExchange: vi.fn(), geminiCredentials: vi.fn(),
  antigravityGenerate: vi.fn(), antigravityExchange: vi.fn(), antigravityCredentials: vi.fn(),
  claudeGenerate: vi.fn(), claudeExtra: vi.fn(), claudeReset: vi.fn(),
  openaiReset: vi.fn(), geminiReset: vi.fn(), antigravityReset: vi.fn(),
  success: vi.fn(), error: vi.fn()
}))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showSuccess: mocks.success, showError: mocks.error }) }))
vi.mock('@/api/admin', () => ({ adminAPI: { accounts: {
  applyOAuthCredentials: mocks.applyOAuthCredentials, update: mocks.update, clearError: mocks.clearError, exchangeCode: mocks.exchangeCode
} } }))
vi.mock('@/composables/useOpenAIOAuth', () => ({ useOpenAIOAuth: () => ({
  authUrl: { value: '' }, sessionId: { value: 'openai-session' }, oauthState: { value: '' }, loading: { value: false }, error: { value: '' },
  generateAuthUrl: mocks.openaiGenerate, exchangeAuthCode: mocks.openaiExchange, buildCredentials: mocks.openaiCredentials,
  buildExtraInfo: mocks.openaiExtra, resetState: mocks.openaiReset
}) }))
vi.mock('@/composables/useGeminiOAuth', () => ({ useGeminiOAuth: () => ({
  authUrl: { value: '' }, sessionId: { value: 'gemini-session' }, state: { value: '' }, loading: { value: false }, error: { value: '' },
  generateAuthUrl: mocks.geminiGenerate, exchangeAuthCode: mocks.geminiExchange, buildCredentials: mocks.geminiCredentials, resetState: mocks.geminiReset
}) }))
vi.mock('@/composables/useAntigravityOAuth', () => ({ useAntigravityOAuth: () => ({
  authUrl: { value: '' }, sessionId: { value: 'antigravity-session' }, state: { value: '' }, loading: { value: false }, error: { value: '' },
  generateAuthUrl: mocks.antigravityGenerate, exchangeAuthCode: mocks.antigravityExchange, buildCredentials: mocks.antigravityCredentials, resetState: mocks.antigravityReset
}) }))
vi.mock('@/composables/useAccountOAuth', () => ({ useAccountOAuth: () => ({
  authUrl: { value: '' }, sessionId: { value: 'claude-session' }, loading: { value: false }, error: { value: '' },
  generateAuthUrl: mocks.claudeGenerate, buildExtraInfo: mocks.claudeExtra, resetState: mocks.claudeReset
}) }))
vi.mock('vue-i18n', async original => ({ ...await original<typeof import('vue-i18n')>(), useI18n: () => ({ t: (key: string) => key }) }))
const owner = 'a'.repeat(64)
function account(platform: Account['platform'], overrides: Partial<Account> = {}): Account {
  return { id: 7, platform, type: 'oauth', name: 'Account', proxy_id: 3, oauth_credential_owner: owner, credentials: {}, ...overrides } as Account
}
const stubs = {
  BaseDialog: { props: ['show'], template: '<div v-if="show"><slot /><slot name="footer" /></div>' },
  Icon: true,
  OAuthAuthorizationFlow: {
    setup(_props: unknown, { expose }: { expose: (value: Record<string, unknown>) => void }) {
      const flow = { authCode: ' authorization-code ', oauthState: 'flow-state', sessionKey: 'session-key', inputMethod: 'manual', projectId: 'project', reset: () => undefined }
      expose(flow)
      return flow
    },
    template: '<div><button data-test="generate" @click="$emit(\'generate-url\')" /><button data-test="cookie" @click="$emit(\'cookie-auth\', sessionKey)" /></div>'
  }
}
async function modal(value: Account) {
  const wrapper = mount(ReAuthAccountModal, { props: { show: false, account: value }, global: { stubs } })
  await wrapper.setProps({ show: true })
  await flushPromises()
  return wrapper
}
const complete = (wrapper: ReturnType<typeof mount>) => wrapper.findAll('button').find(button => button.text() === 'admin.accounts.oauth.completeAuth')!
async function exchange(wrapper: ReturnType<typeof mount>) {
  const flow = { authCode: ' authorization-code ', oauthState: 'flow-state', sessionKey: 'session-key', inputMethod: 'manual', projectId: 'project' }
  const vm = wrapper.vm as any
  vm.oauthFlowRef = flow
  await nextTick()
  expect(complete(wrapper).attributes('disabled')).toBeUndefined()
  await complete(wrapper).trigger('click')
  await flushPromises()
}

// Reauthorization must bind the initiating owner, clear errors only after a
// successful credential write, and never report completion for a failed write.
describe('ReAuthAccountModal provider exchanges', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.openaiExchange.mockResolvedValue({ access_token: 'openai-token' })
    mocks.openaiCredentials.mockReturnValue({ access_token: 'openai-token' })
    mocks.openaiExtra.mockReturnValue({ source: 'openai' })
    mocks.geminiExchange.mockResolvedValue({ access_token: 'gemini-token' })
    mocks.geminiCredentials.mockReturnValue({ access_token: 'gemini-token' })
    mocks.antigravityExchange.mockResolvedValue({ refresh_token: 'antigravity-token' })
    mocks.antigravityCredentials.mockReturnValue({ refresh_token: 'antigravity-token' })
    mocks.exchangeCode.mockResolvedValue({ session_key: 'claude-token' })
    mocks.claudeExtra.mockReturnValue({ source: 'claude' })
    mocks.applyOAuthCredentials.mockResolvedValue({})
    mocks.update.mockResolvedValue({})
    mocks.clearError.mockResolvedValue({})
  })

  it('exchanges each provider with its saved route and emits completion only after persistence', async () => {
    const openai = await modal(account('openai'))
    expect((openai.vm as any).isOpenAI).toBe(true)
    await exchange(openai)
    expect(mocks.openaiExchange).toHaveBeenCalledWith('authorization-code', 'openai-session', 'flow-state', 3)
    expect(mocks.applyOAuthCredentials).toHaveBeenCalledWith(7, {
      expected_owner: owner, type: 'oauth', credentials: { access_token: 'openai-token' }, extra: { source: 'openai' }
    })
    expect(mocks.clearError).toHaveBeenCalledWith(7)
    expect(openai.emitted('reauthorized')).toHaveLength(1)
    expect(openai.emitted('close')).toHaveLength(1)
    openai.unmount()

    const gemini = await modal(account('gemini', { credentials: { oauth_type: 'code_assist', tier_id: 'gcp_standard' } }))
    await exchange(gemini)
    expect(mocks.geminiExchange).toHaveBeenCalledWith({ code: 'authorization-code', sessionId: 'gemini-session', state: 'flow-state', proxyId: 3, oauthType: 'code_assist', tierId: 'gcp_standard' })
    expect(mocks.update).toHaveBeenCalledWith(7, { type: 'oauth', credentials: { access_token: 'gemini-token' } })
    expect(gemini.emitted('reauthorized')).toHaveLength(1)
    gemini.unmount()

    const antigravity = await modal(account('antigravity'))
    await exchange(antigravity)
    expect(mocks.antigravityExchange).toHaveBeenCalledWith({ code: 'authorization-code', sessionId: 'antigravity-session', state: 'flow-state', proxyId: 3 })
    expect(mocks.update).toHaveBeenCalledWith(7, { type: 'oauth', credentials: { refresh_token: 'antigravity-token' } })
    expect(antigravity.emitted('reauthorized')).toHaveLength(1)
    antigravity.unmount()

    const claude = await modal(account('anthropic', { type: 'setup-token' }))
    await exchange(claude)
    expect(mocks.exchangeCode).toHaveBeenCalledWith('/admin/accounts/exchange-setup-token-code', { session_id: 'claude-session', code: 'authorization-code', proxy_id: 3 })
    expect(mocks.update).toHaveBeenCalledWith(7, { type: 'setup-token', credentials: { session_key: 'claude-token' }, extra: { source: 'claude' } })
    expect(claude.emitted('reauthorized')).toHaveLength(1)
    claude.unmount()
    expect(mocks.clearError).toHaveBeenCalledTimes(4)
    expect(mocks.success).toHaveBeenCalledTimes(4)
    expect(mocks.error).not.toHaveBeenCalled()
  })

  it('keeps failed or cancelled exchanges open without clearing errors or emitting completion', async () => {
    const openai = await modal(account('openai'))
    mocks.applyOAuthCredentials.mockRejectedValueOnce({ response: { data: { detail: 'owner replaced' } } })
    await exchange(openai)
    expect(mocks.clearError).not.toHaveBeenCalled()
    expect(mocks.error).toHaveBeenCalledWith('owner replaced')
    expect(openai.emitted('reauthorized')).toBeUndefined()
    expect(openai.emitted('close')).toBeUndefined()
    expect(complete(openai).attributes('disabled')).toBeUndefined()
    openai.unmount()

    const claude = await modal(account('anthropic'))
    mocks.update.mockRejectedValueOnce({ response: { data: { detail: 'Claude write refused' } } })
    await exchange(claude)
    expect(mocks.clearError).not.toHaveBeenCalled()
    expect(claude.emitted('reauthorized')).toBeUndefined()
    expect(claude.emitted('close')).toBeUndefined()
    mocks.update.mockResolvedValueOnce({})
    await claude.get('[data-test="cookie"]').trigger('click')
    await flushPromises()
    expect(mocks.exchangeCode).toHaveBeenCalledWith('/admin/accounts/cookie-auth', { session_id: '', code: 'session-key', proxy_id: 3 })
    expect(claude.emitted('reauthorized')).toHaveLength(1)
    claude.unmount()

    const gemini = await modal(account('gemini'))
    mocks.geminiExchange.mockResolvedValueOnce(null)
    await exchange(gemini)
    expect(mocks.update).toHaveBeenCalledTimes(2)
    expect(mocks.clearError).toHaveBeenCalledTimes(1)
    expect(gemini.emitted('reauthorized')).toBeUndefined()
    expect(gemini.emitted('close')).toBeUndefined()
    gemini.findAll('button').find(button => button.text() === 'common.cancel')!.trigger('click')
    expect(gemini.emitted('close')).toHaveLength(1)
    expect(gemini.emitted('reauthorized')).toBeUndefined()
    gemini.unmount()
  })

  it('generates provider URLs with saved proxy, project, tier, and method and resets on hide', async () => {
    const openai = await modal(account('openai'))
    await openai.get('[data-test="generate"]').trigger('click')
    expect(mocks.openaiGenerate).toHaveBeenCalledWith(3, undefined, 7)
    openai.unmount()

    const gemini = await modal(account('gemini', { credentials: { oauth_type: 'code_assist', tier_id: 'gcp_standard' } }))
    await gemini.get('[data-test="generate"]').trigger('click')
    expect(mocks.geminiGenerate).toHaveBeenCalledWith(3, 'project', 'code_assist', 'gcp_standard')
    await gemini.setProps({ show: false })
    expect(mocks.geminiReset).toHaveBeenCalled()
    expect((gemini.vm as any).geminiOAuthType).toBe('code_assist')
    gemini.unmount()

    const googleOne = await modal(account('gemini', { credentials: { oauth_type: 'google_one' } }))
    expect((googleOne.vm as any).geminiOAuthType).toBe('google_one')
    await googleOne.get('[data-test="generate"]').trigger('click')
    expect(mocks.geminiGenerate).toHaveBeenLastCalledWith(3, undefined, 'google_one', undefined)
    googleOne.unmount()

    const antigravity = await modal(account('antigravity'))
    await antigravity.get('[data-test="generate"]').trigger('click')
    expect(mocks.antigravityGenerate).toHaveBeenCalledWith(3)
    antigravity.unmount()

    const claude = await modal(account('anthropic'))
    const setupTokenRadio = claude.findAll('input[type="radio"]')[1]!
    await setupTokenRadio.setValue()
    await claude.get('[data-test="generate"]').trigger('click')
    expect(mocks.claudeGenerate).toHaveBeenCalledWith('setup-token', 3)
    await claude.setProps({ show: false })
    expect((claude.vm as any).addMethod).toBe('oauth')
    expect(mocks.claudeReset).toHaveBeenCalled()
    expect(mocks.openaiReset).toHaveBeenCalled()
    expect(mocks.antigravityReset).toHaveBeenCalled()
    claude.unmount()
  })

  it('guards incomplete exchange state and reports Gemini, Antigravity, and cookie failures', async () => {
    const openai = await modal(account('openai'))
    ;(openai.vm as any).oauthFlowRef = { authCode: 'code', oauthState: '', sessionKey: '', inputMethod: 'manual', projectId: '' }
    await nextTick()
    await openai.get('[data-test="generate"]').trigger('click')
    const openaiComplete = openai.findAll('button').find(button => button.text() === 'admin.accounts.oauth.completeAuth')!
    await openaiComplete.trigger('click')
    await flushPromises()
    expect(mocks.openaiExchange).not.toHaveBeenCalled()
    expect(mocks.error).toHaveBeenCalledWith('admin.accounts.oauth.authFailed')
    openai.unmount()

    const gemini = await modal(account('gemini'))
    ;(gemini.vm as any).oauthFlowRef = { authCode: 'code', oauthState: '', sessionKey: '', inputMethod: 'manual', projectId: '' }
    await nextTick()
    await gemini.findAll('button').find(button => button.text() === 'admin.accounts.oauth.completeAuth')!.trigger('click')
    await flushPromises()
    expect(mocks.geminiExchange).not.toHaveBeenCalled()
    gemini.unmount()

    const geminiFail = await modal(account('gemini'))
    ;(geminiFail.vm as any).oauthFlowRef = { authCode: 'code', oauthState: 'state', sessionKey: '', inputMethod: 'manual', projectId: '' }
    await nextTick()
    mocks.update.mockRejectedValueOnce({ response: { data: { detail: 'gemini write refused' } } })
    await geminiFail.findAll('button').find(button => button.text() === 'admin.accounts.oauth.completeAuth')!.trigger('click')
    await flushPromises()
    expect(mocks.error).toHaveBeenCalledWith('gemini write refused')
    expect(geminiFail.emitted('reauthorized')).toBeUndefined()
    mocks.update.mockRejectedValueOnce({})
    await geminiFail.findAll('button').find(button => button.text() === 'admin.accounts.oauth.completeAuth')!.trigger('click')
    await flushPromises()
    expect(mocks.error).toHaveBeenLastCalledWith('admin.accounts.oauth.authFailed')
    geminiFail.unmount()

    const antigravity = await modal(account('antigravity'))
    ;(antigravity.vm as any).oauthFlowRef = { authCode: 'code', oauthState: 'state', sessionKey: '', inputMethod: 'manual', projectId: '' }
    await nextTick()
    const updatesBeforeAntigravity = mocks.update.mock.calls.length
    mocks.antigravityExchange.mockResolvedValueOnce(null)
    await antigravity.findAll('button').find(button => button.text() === 'admin.accounts.oauth.completeAuth')!.trigger('click')
    await flushPromises()
    expect(mocks.update).toHaveBeenCalledTimes(updatesBeforeAntigravity)
    mocks.antigravityExchange.mockResolvedValueOnce({ refresh_token: 'antigravity-token' })
    mocks.update.mockRejectedValueOnce({ response: { data: { detail: 'antigravity write refused' } } })
    await antigravity.findAll('button').find(button => button.text() === 'admin.accounts.oauth.completeAuth')!.trigger('click')
    await flushPromises()
    expect(mocks.error).toHaveBeenCalledWith('antigravity write refused')
    antigravity.unmount()

    const openaiCookie = await modal(account('openai'))
    const exchangeCalls = mocks.exchangeCode.mock.calls.length
    await openaiCookie.get('[data-test="cookie"]').trigger('click')
    await flushPromises()
    expect(mocks.exchangeCode).toHaveBeenCalledTimes(exchangeCalls)
    openaiCookie.unmount()

    const cookieFail = await modal(account('anthropic'))
    mocks.update.mockRejectedValueOnce({ response: { data: { detail: 'cookie write refused' } } })
    await cookieFail.get('[data-test="cookie"]').trigger('click')
    await flushPromises()
    expect((cookieFail.vm as any).claudeOAuth.error.value).toBe('cookie write refused')
    expect(cookieFail.emitted('reauthorized')).toBeUndefined()
    expect(mocks.error).not.toHaveBeenCalledWith('cookie write refused')
    cookieFail.unmount()
  })
})
