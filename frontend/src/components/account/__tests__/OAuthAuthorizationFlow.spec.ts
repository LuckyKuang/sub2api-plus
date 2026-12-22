import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key,
  }),
}))
enableAutoUnmount(afterEach)

const clipboard = vi.hoisted(() => ({ copy: vi.fn(), copied: null as any }))
vi.mock('@/composables/useClipboard', async () => {
  const { ref } = await import('vue')
  const copied = ref(false)
  clipboard.copied = copied
  return {
    useClipboard: () => ({
      copied,
      copyToClipboard: (text: string, message?: string) => {
        clipboard.copy(text, message)
        copied.value = true
        return Promise.resolve(true)
      },
    }),
  }
})

import OAuthAuthorizationFlow from '../OAuthAuthorizationFlow.vue'
const { getCapabilities } = vi.hoisted(() => ({ getCapabilities: vi.fn() }))
vi.mock('@/api/admin', () => ({ adminAPI: { grok: { getCapabilities } } }))

function mountFlow(props: Record<string, unknown> = {}) {
  return mount(OAuthAuthorizationFlow, {
    props: { addMethod: 'oauth', ...props },
    global: {
      stubs: { Icon: true },
      mocks: { $t: (key: string) => key },
    },
  })
}

type View = Record<string, any>

async function setMethod(wrapper: ReturnType<typeof mountFlow>, method: string) {
  const radio = wrapper.findAll('input[type="radio"]').find((input) => input.attributes('value') === method)
  expect(radio, `radio ${method}`).toBeTruthy()
  await radio!.setValue()
  await nextTick()
}

const button = (wrapper: ReturnType<typeof mountFlow>, text: string) =>
  wrapper.findAll('button').find((item) => item.text() === text)

describe('OAuthAuthorizationFlow platform flows', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    getCapabilities.mockResolvedValue({ password_auth_enabled: true })
    clipboard.copied.value = false
    clipboard.copy.mockReset()
  })

  it('renders platform-specific manual copy, extracts callback codes and emits generation and copy events', async () => {
    const wrapper = mountFlow({ platform: 'openai', showCookieOption: false })
    expect(wrapper.text()).toContain('admin.accounts.oauth.openai.title')
    expect(wrapper.text()).toContain('admin.accounts.oauth.openai.importantNotice')
    expect(wrapper.find('input[type="radio"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('admin.accounts.oauth.openai.followSteps')

    const generate = button(wrapper, 'admin.accounts.oauth.openai.generateAuthUrl')!
    expect(generate).toBeTruthy()
    await generate.trigger('click')
    expect(wrapper.emitted('generate-url')).toHaveLength(1)

    const vm = wrapper.vm as View
    const textarea = wrapper.get('textarea')
    await textarea.setValue('https://localhost:8085/callback?code=abc123&state=state-1')
    await flushPromises()
    expect(vm.authCode).toBe('abc123')
    expect(vm.oauthState).toBe('state-1')

    await textarea.setValue('code=def456&state=state-2')
    await flushPromises()
    expect(vm.authCode).toBe('def456')
    expect(vm.oauthState).toBe('state-2')

    await textarea.setValue('not-a-url?code=ghi789&state=state-3')
    await flushPromises()
    expect(vm.authCode).toBe('ghi789')
    expect(vm.oauthState).toBe('state-3')

    await textarea.setValue('plain-code')
    await flushPromises()
    expect(vm.authCode).toBe('plain-code')

    await wrapper.setProps({ loading: true })
    expect(button(wrapper, 'admin.accounts.oauth.generating')).toBeTruthy()
    await wrapper.setProps({ authUrl: 'https://auth.example/url', loading: false })
    const titleCopy = wrapper.get('button[title="Copy URL"]')
    await titleCopy.trigger('click')
    expect(clipboard.copy).toHaveBeenCalledWith('https://auth.example/url', 'URL copied to clipboard')
    expect(clipboard.copied.value).toBe(true)
    const regenerate = button(wrapper, 'admin.accounts.oauth.regenerate')!
    await regenerate.trigger('click')
    expect(vm.authCode).toBe('')
    expect(wrapper.emitted('generate-url')).toHaveLength(2)

    await wrapper.setProps({ authUrl: '' })
    expect(button(wrapper, 'admin.accounts.oauth.openai.generateAuthUrl')).toBeTruthy()
  })

  it.each([
    ['gemini', 'admin.accounts.oauth.gemini.title', 'proxyWarning'],
    ['antigravity', 'admin.accounts.oauth.antigravity.title', 'proxyWarning'],
    ['grok', 'admin.accounts.oauth.grok.title', 'grok.importantNotice'],
    ['anthropic', 'admin.accounts.oauth.title', 'proxyWarning'],
  ] as const)('renders %s platform title and notices', async (platform, titleKey, noticeKey) => {
    const wrapper = mountFlow({ platform, showCookieOption: false })
    expect(wrapper.text()).toContain(titleKey)
    expect(wrapper.text()).toContain(`admin.accounts.oauth.${noticeKey}`)
    const vm = wrapper.vm as View
    if (platform === 'gemini') {
      expect(wrapper.find('input[placeholder="admin.accounts.oauth.gemini.projectIdPlaceholder"]').exists()).toBe(true)
      await wrapper.get('input[placeholder="admin.accounts.oauth.gemini.projectIdPlaceholder"]').setValue('project-7')
      expect(vm.projectId).toBe('project-7')
    }
    expect(vm.oauthImportantNotice).toBe(
      platform === 'openai' ? 'admin.accounts.oauth.openai.importantNotice'
        : platform === 'antigravity' ? 'admin.accounts.oauth.antigravity.importantNotice'
          : platform === 'grok' ? 'admin.accounts.oauth.grok.importantNotice' : '',
    )
  })

  it('hides project id and proxy warning when disabled and falls back to platform title keys', async () => {
    const gemini = mountFlow({ platform: 'gemini', showCookieOption: false, showProjectId: false })
    expect(gemini.find('input[placeholder="admin.accounts.oauth.gemini.projectIdPlaceholder"]').exists()).toBe(false)
    expect(gemini.text()).toContain('admin.accounts.oauth.gemini.stateWarningTitle')
    expect(gemini.text()).toContain('admin.accounts.oauth.gemini.stateWarningDesc')

    const anthropic = mountFlow({ platform: 'anthropic', showCookieOption: false, showProxyWarning: false })
    expect(anthropic.text()).not.toContain('admin.accounts.oauth.proxyWarning')

    const unknown = mountFlow({ platform: 'custom' as never, showCookieOption: false })
    expect(unknown.text()).toContain('admin.accounts.oauth.title')
    expect(unknown.text()).toContain('admin.accounts.oauth.followSteps')
  })
})

describe('OAuthAuthorizationFlow input methods', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    getCapabilities.mockResolvedValue({ password_auth_enabled: true })
    clipboard.copied.value = false
    clipboard.copy.mockReset()
  })

  const allOptions = {
    platform: 'grok',
    showCookieOption: true,
    showRefreshTokenOption: true,
    showMobileRefreshTokenOption: true,
    showSessionTokenOption: true,
    showAccessTokenOption: true,
    showCodexSessionImportOption: true,
    showAgentIdentityOption: true,
    showCodexPatOption: true,
    showSsoOption: true,
    showEmailPasswordOption: true,
    showManualOption: true,
    showDeviceCodeOption: true,
    allowMultiple: true,
  }

  it('renders every auth method option and gates email-password on the Grok capability', async () => {
    const wrapper = mountFlow(allOptions)
    await flushPromises()
    expect(getCapabilities).toHaveBeenCalledTimes(1)
    const radios = wrapper.findAll('input[type="radio"]')
    expect(radios.map((radio) => radio.attributes('value'))).toEqual([
      'manual', 'device_code', 'cookie', 'refresh_token', 'sso_cookie',
      'email_password', 'mobile_refresh_token', 'session_token', 'access_token',
      'codex_session', 'agent_identity', 'codex_pat',
    ])
    expect(wrapper.text()).toContain('admin.accounts.oauth.manualAuth')
    expect(wrapper.text()).toContain('admin.accounts.oauth.grok.ssoCookieAuth')
    expect(wrapper.text()).toContain('admin.accounts.oauth.grok.emailPasswordAuth')
    expect(wrapper.text()).toContain('admin.accounts.oauth.openai.mobileRefreshTokenAuth')
    expect(wrapper.text()).toContain('admin.accounts.oauth.openai.agentIdentityAuth')
    expect(wrapper.text()).toContain('admin.accounts.oauth.openai.codexPatAuth')
    expect(wrapper.text()).toContain('Authorization Method')

    getCapabilities.mockRejectedValueOnce(new Error('offline'))
    const failed = mountFlow({ ...allOptions, methodLabel: 'Method' })
    await flushPromises()
    expect(failed.findAll('input[type="radio"]').map((radio) => radio.attributes('value'))).not.toContain('email_password')

    getCapabilities.mockResolvedValueOnce({ password_auth_enabled: true })
    const reset = mountFlow({ ...allOptions, initialInputMethod: 'email_password' })
    await flushPromises()
    expect((reset.vm as View).inputMethod).toBe('email_password')
    await reset.setProps({ showEmailPasswordOption: false })
    await nextTick()
    expect((reset.vm as View).inputMethod).toBe('manual')
    expect(reset.emitted('update:inputMethod')?.at(-1)).toEqual(['manual'])
  })

  it('handles refresh token validation for both standard and mobile flows and shows loading labels', async () => {
    const wrapper = mountFlow(allOptions)
    await flushPromises()
    await setMethod(wrapper, 'refresh_token')
    const textarea = wrapper.get('textarea')
    await textarea.setValue(' rt-1 \n\n rt-2 ')
    expect(wrapper.text()).toContain('admin.accounts.oauth.keysCount:{"count":2}')
    expect(wrapper.text()).toContain('admin.accounts.oauth.batchCreateAccounts:{"count":2}')
    await button(wrapper, 'admin.accounts.oauth.grok.validateAndCreate')!.trigger('click')
    expect(wrapper.emitted('validate-refresh-token')).toEqual([['rt-1 \n\n rt-2']])

    await textarea.setValue('   ')
    await button(wrapper, 'admin.accounts.oauth.grok.validateAndCreate')!.trigger('click')
    expect(wrapper.emitted('validate-refresh-token')).toHaveLength(1)

    await setMethod(wrapper, 'mobile_refresh_token')
    await wrapper.get('textarea').setValue(' mobile-rt ')
    await button(wrapper, 'admin.accounts.oauth.grok.validateAndCreate')!.trigger('click')
    expect(wrapper.emitted('validate-mobile-refresh-token')).toEqual([['mobile-rt']])

    await wrapper.setProps({ loading: true, error: 'refresh failed' })
    expect(wrapper.text()).toContain('admin.accounts.oauth.grok.validating')
    expect(wrapper.text()).toContain('refresh failed')
  })

  it('handles SSO cookie import, email-password batching and prefill, and codex session and PAT imports', async () => {
    const wrapper = mountFlow(allOptions)
    await flushPromises()

    await setMethod(wrapper, 'sso_cookie')
    const sso = wrapper.get('textarea')
    await sso.setValue(' cookie-1 \n cookie-2 ')
    expect(wrapper.text()).toContain('admin.accounts.oauth.keysCount:{"count":2}')
    await button(wrapper, 'admin.accounts.oauth.grok.convertSSOAndCreate')!.trigger('click')
    expect(wrapper.emitted('import-sso')).toEqual([['cookie-1 \n cookie-2']])
    await sso.setValue('  ')
    await button(wrapper, 'admin.accounts.oauth.grok.convertSSOAndCreate')!.trigger('click')
    expect(wrapper.emitted('import-sso')).toHaveLength(1)
    await wrapper.setProps({ loading: true, error: 'sso failed' })
    expect(wrapper.text()).toContain('admin.accounts.oauth.grok.convertingSSO')
    expect(wrapper.text()).toContain('sso failed')
    await wrapper.setProps({ loading: false, error: '' })

    await setMethod(wrapper, 'email_password')
    await wrapper.get('textarea').setValue('a@b.com----pw\nc@d.com----pw2\ninvalid')
    expect(wrapper.text()).toContain('admin.accounts.oauth.keysCount:{"count":2}')
    await button(wrapper, 'admin.accounts.oauth.grok.validateAndCreate')!.trigger('click')
    expect(wrapper.emitted('authorize-password')).toEqual([['a@b.com----pw\nc@d.com----pw2\ninvalid']])
    await wrapper.get('textarea').setValue('   ')
    await button(wrapper, 'admin.accounts.oauth.grok.validateAndCreate')!.trigger('click')
    expect(wrapper.emitted('authorize-password')).toHaveLength(1)

    const prefill = mountFlow({ ...allOptions, initialEmailPassword: 'pre@example.com----' })
    await flushPromises()
    await setMethod(prefill, 'email_password')
    expect((prefill.vm as View).emailPassword).toBe('pre@example.com----')
    await prefill.setProps({ initialEmailPassword: 'other@example.com----' })
    expect((prefill.vm as View).emailPassword).toBe('pre@example.com----')
    const emptyPrefill = mountFlow({ ...allOptions })
    await flushPromises()
    await emptyPrefill.setProps({ initialEmailPassword: 'added@example.com----' })
    expect((emptyPrefill.vm as View).emailPassword).toBe('added@example.com----')

    await setMethod(wrapper, 'codex_session')
    const codex = wrapper.get('textarea')
    await codex.setValue('session-a\nsession-b')
    expect(wrapper.text()).toContain('admin.accounts.oauth.keysCount:{"count":2}')
    await button(wrapper, 'admin.accounts.oauth.openai.codexSessionImportAndCreate')!.trigger('click')
    expect(wrapper.emitted('import-codex-session')).toEqual([['session-a\nsession-b']])
    await codex.setValue('{"token":"json"}')
    expect(wrapper.text()).not.toContain('admin.accounts.oauth.keysCount:{"count":2}')
    await codex.setValue('   ')
    await button(wrapper, 'admin.accounts.oauth.openai.codexSessionImportAndCreate')!.trigger('click')
    expect(wrapper.emitted('import-codex-session')).toHaveLength(1)

    await setMethod(wrapper, 'agent_identity')
    expect(wrapper.text()).toContain('admin.accounts.oauth.openai.agentIdentityDesc')
    expect(wrapper.text()).toContain('admin.accounts.oauth.openai.agentIdentityInputLabel')
    expect(wrapper.get('textarea').attributes('placeholder')).toBe('admin.accounts.oauth.openai.agentIdentityPlaceholder')
    expect(wrapper.text()).toContain('admin.accounts.oauth.openai.agentIdentityHint')

    await setMethod(wrapper, 'codex_pat')
    await wrapper.get('textarea').setValue(' pat-token ')
    await button(wrapper, 'admin.accounts.oauth.openai.codexPatImportAndCreate')!.trigger('click')
    expect(wrapper.emitted('import-codex-pat')).toEqual([['pat-token']])
    await wrapper.get('textarea').setValue('   ')
    await button(wrapper, 'admin.accounts.oauth.openai.codexPatImportAndCreate')!.trigger('click')
    expect(wrapper.emitted('import-codex-pat')).toHaveLength(1)
    await wrapper.setProps({ loading: true, error: 'pat failed' })
    expect(wrapper.text()).toContain('admin.accounts.oauth.openai.validating')
    expect(wrapper.text()).toContain('pat failed')
  })

  it('handles cookie auth with help dialog, batching and single-key placeholders', async () => {
    const wrapper = mountFlow(allOptions)
    await flushPromises()
    await setMethod(wrapper, 'cookie')
    expect(wrapper.text()).toContain('admin.accounts.oauth.cookieAutoAuthDesc')
    const textarea = wrapper.get('textarea')
    expect(textarea.attributes('placeholder')).toBe('admin.accounts.oauth.sessionKeyPlaceholder')
    await textarea.setValue('key-a\nkey-b')
    expect(wrapper.text()).toContain('admin.accounts.oauth.keysCount:{"count":2}')
    expect(wrapper.text()).toContain('admin.accounts.oauth.batchCreateAccounts:{"count":2}')
    expect(wrapper.text()).not.toContain('admin.accounts.oauth.howToGetSessionKey')
    const helpButton = wrapper.get('label button')
    await helpButton.trigger('click')
    expect(wrapper.text()).toContain('admin.accounts.oauth.howToGetSessionKey')
    expect(wrapper.text()).toContain('admin.accounts.oauth.step6')
    expect(wrapper.text()).toContain('admin.accounts.oauth.sessionKeyFormat')
    await helpButton.trigger('click')
    expect(wrapper.text()).not.toContain('admin.accounts.oauth.howToGetSessionKey')
    await button(wrapper, 'admin.accounts.oauth.startAutoAuth')!.trigger('click')
    expect(wrapper.emitted('cookie-auth')).toEqual([['key-a\nkey-b']])
    await textarea.setValue('  ')
    await button(wrapper, 'admin.accounts.oauth.startAutoAuth')!.trigger('click')
    expect(wrapper.emitted('cookie-auth')).toHaveLength(1)
    await wrapper.setProps({ loading: true, error: 'cookie failed' })
    expect(wrapper.text()).toContain('admin.accounts.oauth.authorizing')
    expect(wrapper.text()).toContain('cookie failed')

    const single = mountFlow({ ...allOptions, allowMultiple: false, showHelp: false })
    await flushPromises()
    await setMethod(single, 'cookie')
    expect(single.get('textarea').attributes('placeholder')).toBe('admin.accounts.oauth.sessionKeyPlaceholderSingle')
    expect(single.find('label button').exists()).toBe(false)
  })

  it('handles device code start, copy, polling, restart and empty loading button states', async () => {
    const wrapper = mountFlow(allOptions)
    await flushPromises()
    await setMethod(wrapper, 'device_code')
    expect(wrapper.text()).toContain('admin.accounts.oauth.openai.deviceCodeHint')
    await button(wrapper, 'admin.accounts.oauth.openai.startDeviceCode')!.trigger('click')
    expect(wrapper.emitted('start-device-code')).toHaveLength(1)

    await wrapper.setProps({
      deviceUserCode: 'USER-CODE',
      deviceVerificationUrl: 'https://verify.example/device',
      deviceCodePolling: true,
      loading: true,
    })
    expect(wrapper.text()).toContain('admin.accounts.oauth.openai.deviceCodePolling')
    expect(wrapper.get('a').attributes('href')).toBe('https://verify.example/device')
    const copyButton = wrapper.findAll('button').find((item) => item.classes().includes('btn-secondary'))!
    await copyButton.trigger('click')
    expect(clipboard.copy).toHaveBeenCalledWith('USER-CODE', 'admin.accounts.oauth.openai.deviceCodeUserCode')
    const restart = button(wrapper, 'admin.accounts.oauth.openai.deviceCodeRestart')!
    await restart.trigger('click')
    expect(wrapper.emitted('start-device-code')).toHaveLength(2)

    const generating = mountFlow({ ...allOptions, initialInputMethod: 'device_code', loading: true })
    await flushPromises()
    expect(generating.text()).toContain('admin.accounts.oauth.generating')
    await generating.setProps({ loading: false })
    expect(generating.text()).toContain('admin.accounts.oauth.openai.startDeviceCode')
  })

  it('resets exposed state and input method to the initial value', async () => {
    const wrapper = mountFlow({ ...allOptions, initialInputMethod: 'manual' })
    await flushPromises()
    await setMethod(wrapper, 'cookie')
    const vm = wrapper.vm as View
    await vm.$nextTick()
    vm.authCode = 'code'
    vm.oauthState = 'state'
    vm.projectId = 'project'
    vm.sessionKey = 'session'
    vm.refreshToken = 'refresh'
    vm.sessionToken = 'session-token'
    vm.codexSession = 'codex'
    vm.codexPAT = 'pat'
    vm.ssoCookie = 'sso'
    vm.emailPassword = 'email----password'
    vm.inputMethod = 'cookie'
    vm.reset()
    expect(vm.authCode).toBe('')
    expect(vm.oauthState).toBe('')
    expect(vm.projectId).toBe('')
    expect(vm.sessionKey).toBe('')
    expect(vm.refreshToken).toBe('')
    expect(vm.sessionToken).toBe('')
    expect(vm.codexSession).toBe('')
    expect(vm.codexPAT).toBe('')
    expect(vm.ssoCookie).toBe('')
    expect(vm.emailPassword).toBe('')
    expect(vm.inputMethod).toBe('manual')
  })
})
