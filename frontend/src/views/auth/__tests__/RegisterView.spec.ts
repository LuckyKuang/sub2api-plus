import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import RegisterView from '@/views/auth/RegisterView.vue'

const {
  getPublicSettingsMock,
  registerMock,
  showErrorMock,
  showWarningMock,
  showSuccessMock,
  pushMock,
  verifyActionMock,
  resetCaptchaMock,
  validatePromoCodeMock,
  validateInvitationCodeMock,
  startOAuthLoginMock,
  buildOAuthLoginStartURLMock,
  routeQuery,
  appStoreMock
} = vi.hoisted(() => ({
  getPublicSettingsMock: vi.fn(),
  registerMock: vi.fn(),
  showErrorMock: vi.fn(),
  showWarningMock: vi.fn(),
  showSuccessMock: vi.fn(),
  pushMock: vi.fn(),
  verifyActionMock: vi.fn(),
  resetCaptchaMock: vi.fn(),
  validatePromoCodeMock: vi.fn(),
  validateInvitationCodeMock: vi.fn(),
  startOAuthLoginMock: vi.fn(),
  buildOAuthLoginStartURLMock: vi.fn(),
  routeQuery: {} as Record<string, string>,
  appStoreMock: {
    cachedPublicSettings: null as { promo_code_enabled?: boolean } | null,
    showError: (...args: unknown[]) => showErrorMock(...args),
    showSuccess: (...args: unknown[]) => showSuccessMock(...args),
    showWarning: (...args: unknown[]) => showWarningMock(...args)
  }
}))

const publicSettings = {
  registration_enabled: true,
  email_verify_enabled: false,
  promo_code_enabled: false,
  invitation_code_enabled: false,
  affiliate_enabled: true,
  turnstile_enabled: true,
  turnstile_site_key: 'site-key',
  site_name: 'Sub2API',
  registration_email_suffix_whitelist: [],
  linuxdo_oauth_enabled: false,
  wechat_oauth_enabled: false,
  oidc_oauth_enabled: false,
  github_oauth_enabled: false,
  google_oauth_enabled: false
}

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: pushMock }),
  useRoute: () => ({ query: routeQuery })
}))

vi.mock('vue-i18n', () => ({
  createI18n: () => ({
    global: {
      t: (key: string) => key
    }
  }),
  useI18n: () => ({
    t: (key: string) =>
      key === 'auth.emailDomainRegistrationLimit'
        ? '该邮箱域名无法注册新账户。请使用主流邮箱注册；如需使用企业邮箱，请联系客服添加域名白名单。'
        : key,
    locale: { value: 'en' }
  })
}))

vi.mock('@/stores', () => ({
  useAuthStore: () => ({ register: (...args: unknown[]) => registerMock(...args) }),
  useAppStore: () => appStoreMock
}))

vi.mock('@/api/auth', async () => {
  const actual = await vi.importActual<typeof import('@/api/auth')>('@/api/auth')
  return {
    ...actual,
    getPublicSettings: (...args: unknown[]) => getPublicSettingsMock(...args),
    validatePromoCode: (...args: unknown[]) => validatePromoCodeMock(...args),
    validateInvitationCode: (...args: unknown[]) => validateInvitationCodeMock(...args),
    startOAuthLogin: (...args: unknown[]) => startOAuthLoginMock(...args),
    buildOAuthLoginStartURL: (...args: unknown[]) => buildOAuthLoginStartURLMock(...args)
  }
})

const TurnstileStub = defineComponent({
  name: 'TurnstileWidget',
  emits: ['verify', 'expire', 'error'],
  template: '<div data-testid="turnstile-widget" />',
  methods: { verifyAction: verifyActionMock, reset: resetCaptchaMock }
})

const AgreementPromptStub = defineComponent({
  name: 'LoginAgreementPrompt',
  props: ['accepted', 'documents', 'mode', 'updatedAt', 'visible'],
  emits: ['accept', 'reject', 'open'],
  template: '<div data-testid="agreement-prompt" :data-visible="String(visible)" :data-accepted="String(accepted)" :data-mode="mode" />'
})

const EmailOAuthButtonsStub = defineComponent({
  name: 'EmailOAuthButtons',
  emits: ['start'],
  template: '<div data-testid="email-oauth" />'
})

function mountRegister() {
  return mount(RegisterView, {
    global: {
      stubs: {
        AuthLayout: { template: '<div><slot /><slot name="footer" /></div>' },
        Icon: true,
        TurnstileWidget: TurnstileStub,
        LoginAgreementPrompt: AgreementPromptStub,
        EmailOAuthButtons: EmailOAuthButtonsStub,
        LinuxDoOAuthSection: true,
        WechatOAuthSection: true,
        OidcOAuthSection: true,
        RouterLink: true,
        transition: false
      }
    }
  })
}

describe('RegisterView', () => {
  beforeEach(() => {
    getPublicSettingsMock.mockReset()
    registerMock.mockReset()
    showErrorMock.mockReset()
    showWarningMock.mockReset()
    showSuccessMock.mockReset()
    pushMock.mockReset()
    verifyActionMock.mockReset()
    resetCaptchaMock.mockReset()
    validatePromoCodeMock.mockReset()
    validateInvitationCodeMock.mockReset()
    startOAuthLoginMock.mockReset()
    buildOAuthLoginStartURLMock.mockReset()
    for (const key of Object.keys(routeQuery)) delete routeQuery[key]
    appStoreMock.cachedPublicSettings = null
    sessionStorage.removeItem('register_data')
    localStorage.removeItem('sub2api_login_agreement_consent')
    localStorage.removeItem('affiliate_referral_code')
    verifyActionMock.mockResolvedValue({ token: 'ticket', randstr: 'randstr' })
    validatePromoCodeMock.mockResolvedValue({ valid: true, bonus_amount: 5 })
    validateInvitationCodeMock.mockResolvedValue({ valid: true })
    startOAuthLoginMock.mockResolvedValue({ authorize_url: 'https://oauth.example/authorize' })
    buildOAuthLoginStartURLMock.mockReturnValue('https://oauth.example/start')
    getPublicSettingsMock.mockResolvedValue(publicSettings)
    registerMock.mockResolvedValue({})
  })

  it('does not flash the promo-code field before disabled settings finish loading', async () => {
    let resolveSettings!: (settings: typeof publicSettings) => void
    getPublicSettingsMock.mockReturnValueOnce(
      new Promise<typeof publicSettings>((resolve) => {
        resolveSettings = resolve
      })
    )

    const wrapper = mountRegister()

    expect(wrapper.find('#promo_code').exists()).toBe(false)

    resolveSettings(publicSettings)
    await flushPromises()

    expect(wrapper.find('#promo_code').exists()).toBe(false)
  })

  it('uses injected public settings to show an enabled promo-code field on first render', () => {
    appStoreMock.cachedPublicSettings = { promo_code_enabled: true }
    getPublicSettingsMock.mockReturnValueOnce(new Promise(() => {}))

    const wrapper = mountRegister()

    expect(wrapper.find('#promo_code').exists()).toBe(true)
  })

  it.each([
    ['', 'auth.confirmPasswordRequired'],
    ['different-password', 'auth.passwordsDoNotMatch']
  ])('blocks invalid confirmation %j before captcha and allows correction', async (confirmation, error) => {
    getPublicSettingsMock.mockResolvedValueOnce({
      ...publicSettings,
      turnstile_enabled: false,
      tencent_captcha_enabled: true,
      tencent_captcha_app_id: 'app-id'
    })
    const wrapper = mountRegister()
    await flushPromises()
    await wrapper.get('#email').setValue('user@example.com')
    await wrapper.get('#password').setValue('secret-123')
    await wrapper.get('#confirmPassword').setValue(confirmation)
    await wrapper.get('form').trigger('submit.prevent')
    await flushPromises()

    expect(showErrorMock).toHaveBeenCalledWith(error)
    expect(wrapper.get('#confirmPassword').classes()).toContain('input-error')
    expect(registerMock).not.toHaveBeenCalled()
    expect(verifyActionMock).not.toHaveBeenCalled()
    expect(pushMock).not.toHaveBeenCalled()
    expect(sessionStorage.getItem('register_data')).toBeNull()

    await wrapper.get('#confirmPassword').setValue('secret-123')
    verifyActionMock.mockResolvedValueOnce(null)
    await wrapper.get('form').trigger('submit.prevent')
    await flushPromises()
    expect(registerMock).not.toHaveBeenCalled()
    expect(pushMock).not.toHaveBeenCalled()
    expect(sessionStorage.getItem('register_data')).toBeNull()

    await wrapper.get('form').trigger('submit.prevent')
    await flushPromises()

    expect(wrapper.get('#confirmPassword').classes()).not.toContain('input-error')
    expect(verifyActionMock).toHaveBeenCalledTimes(2)
    expect(registerMock).toHaveBeenCalledWith({
      email: 'user@example.com',
      password: 'secret-123',
      turnstile_token: undefined,
      tencent_captcha_ticket: 'ticket',
      tencent_captcha_randstr: 'randstr',
      promo_code: undefined,
      invitation_code: undefined
    })
    expect(pushMock).toHaveBeenCalledWith('/dashboard')
  })

  it('requires matching confirmation before storing only the registration fields for email verification', async () => {
    getPublicSettingsMock.mockResolvedValueOnce({
      ...publicSettings,
      turnstile_enabled: false,
      email_verify_enabled: true
    })
    const wrapper = mountRegister()
    await flushPromises()
    await wrapper.get('#email').setValue('user@example.com')
    await wrapper.get('#password').setValue('secret-123')
    await wrapper.get('#confirmPassword').setValue('different-password')
    await wrapper.get('form').trigger('submit.prevent')
    await flushPromises()

    expect(sessionStorage.getItem('register_data')).toBeNull()
    expect(pushMock).not.toHaveBeenCalled()

    await wrapper.get('#confirmPassword').setValue('secret-123')
    await wrapper.get('form').trigger('submit.prevent')
    await flushPromises()

    expect(JSON.parse(sessionStorage.getItem('register_data')!)).toEqual({
      email: 'user@example.com',
      password: 'secret-123'
    })
    expect(pushMock).toHaveBeenCalledWith('/email-verify')
    expect(registerMock).not.toHaveBeenCalled()
  })

  it('keeps the optional affiliate invitation field before Turnstile', async () => {
    const wrapper = mountRegister()
    await flushPromises()

    const invitationField = wrapper.get('[data-testid="affiliate-invitation-field"]')
    const turnstile = wrapper.get('[data-testid="registration-turnstile"]')

    expect(invitationField.get('input').attributes('id')).toBe('affiliate_code')
    expect(invitationField.text()).toContain('common.optional')
    expect(
      invitationField.element.compareDocumentPosition(turnstile.element) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  it('uses the mandatory invitation field without duplicating the affiliate field', async () => {
    getPublicSettingsMock.mockResolvedValueOnce({
      ...publicSettings,
      invitation_code_enabled: true
    })

    const wrapper = mountRegister()
    await flushPromises()

    expect(wrapper.find('[data-testid="affiliate-invitation-field"]').exists()).toBe(false)
    expect(wrapper.get('#invitation_code').exists()).toBe(true)
  })

  it('submits a non-whitelist email domain so the backend can enforce its registration quota', async () => {
    getPublicSettingsMock.mockResolvedValueOnce({
      ...publicSettings,
      turnstile_enabled: false,
      registration_email_suffix_whitelist: ['allowed.com'],
      registration_email_domain_quota_enabled: true
    })

    const wrapper = mountRegister()
    await flushPromises()
    await wrapper.get('#email').setValue('first@custom.example')
    await wrapper.get('#password').setValue('secret-123')
    await wrapper.get('#confirmPassword').setValue('secret-123')
    await wrapper.get('form').trigger('submit.prevent')
    await flushPromises()

    expect(registerMock).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'first@custom.example' })
    )
    expect(showErrorMock).not.toHaveBeenCalled()
  })

  it('shows the localized registration domain quota message returned by the backend', async () => {
    getPublicSettingsMock.mockResolvedValueOnce({
      ...publicSettings,
      turnstile_enabled: false,
      registration_email_suffix_whitelist: ['allowed.com'],
      registration_email_domain_quota_enabled: true
    })
    registerMock.mockRejectedValueOnce({
      reason: 'EMAIL_DOMAIN_REGISTRATION_LIMIT',
      message: 'raw backend message'
    })

    const wrapper = mountRegister()
    await flushPromises()
    await wrapper.get('#email').setValue('second@custom.example')
    await wrapper.get('#password').setValue('secret-123')
    await wrapper.get('#confirmPassword').setValue('secret-123')
    await wrapper.get('form').trigger('submit.prevent')
    await flushPromises()

    expect(showErrorMock).toHaveBeenCalledWith(
      '该邮箱域名无法注册新账户。请使用主流邮箱注册；如需使用企业邮箱，请联系客服添加域名白名单。'
    )
  })

  // 域名限量注册开关默认关闭：恢复 PR5423 之前的客户端白名单预检，非白名单域名不发起注册请求。
  it('rejects a non-whitelist email domain locally when the domain quota switch is disabled', async () => {
    getPublicSettingsMock.mockResolvedValueOnce({
      ...publicSettings,
      turnstile_enabled: false,
      registration_email_suffix_whitelist: ['allowed.com']
    })

    const wrapper = mountRegister()
    await flushPromises()
    await wrapper.get('#email').setValue('first@custom.example')
    await wrapper.get('#password').setValue('secret-123')
    await wrapper.get('#confirmPassword').setValue('secret-123')
    await wrapper.get('form').trigger('submit.prevent')
    await flushPromises()

    expect(registerMock).not.toHaveBeenCalled()
    // 校验失败通过 validationToastMessage watcher 弹 toast
    expect(showErrorMock).toHaveBeenCalledWith('auth.emailSuffixNotAllowedWithAllowed')
    expect(wrapper.get('#email').classes()).toContain('input-error')
  })

  it('still submits whitelisted email domains when the domain quota switch is disabled', async () => {
    getPublicSettingsMock.mockResolvedValueOnce({
      ...publicSettings,
      turnstile_enabled: false,
      registration_email_suffix_whitelist: ['allowed.com']
    })

    const wrapper = mountRegister()
    await flushPromises()
    await wrapper.get('#email').setValue('user@allowed.com')
    await wrapper.get('#password').setValue('secret-123')
    await wrapper.get('#confirmPassword').setValue('secret-123')
    await wrapper.get('form').trigger('submit.prevent')
    await flushPromises()

    expect(registerMock).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'user@allowed.com' })
    )
    expect(showErrorMock).not.toHaveBeenCalled()
  })

  it('validates required fields, short passwords, and toggles password visibility', async () => {
    getPublicSettingsMock.mockResolvedValueOnce({
      ...publicSettings,
      turnstile_enabled: false
    })
    const wrapper = mountRegister()
    await flushPromises()

    await wrapper.get('form').trigger('submit.prevent')
    await flushPromises()
    expect(showErrorMock).toHaveBeenCalledWith('auth.emailRequired')
    expect(wrapper.get('#email').classes()).toContain('input-error')
    expect(wrapper.get('#password').classes()).toContain('input-error')
    expect(wrapper.get('#confirmPassword').classes()).toContain('input-error')
    expect(registerMock).not.toHaveBeenCalled()

    await wrapper.get('#email').setValue('not-an-email')
    await wrapper.get('#password').setValue('123')
    await wrapper.get('#confirmPassword').setValue('123')
    await wrapper.get('form').trigger('submit.prevent')
    await flushPromises()
    expect(showErrorMock).toHaveBeenCalledWith('auth.invalidEmail')

    await wrapper.get('#email').setValue('user@example.com')
    await wrapper.get('form').trigger('submit.prevent')
    await flushPromises()
    expect(showErrorMock).toHaveBeenCalledWith('auth.passwordMinLength')
    expect(registerMock).not.toHaveBeenCalled()

    const toggles = wrapper.findAll('button[type="button"]')
    expect(toggles).toHaveLength(2)
    expect(wrapper.get('#password').attributes('type')).toBe('password')
    expect(wrapper.get('#confirmPassword').attributes('type')).toBe('password')
    await toggles[0].trigger('click')
    await toggles[1].trigger('click')
    expect(wrapper.get('#password').attributes('type')).toBe('text')
    expect(wrapper.get('#confirmPassword').attributes('type')).toBe('text')
    wrapper.unmount()
  })

  it('keeps registration disabled when public settings disable registration or fail to load', async () => {
    getPublicSettingsMock.mockResolvedValueOnce({
      ...publicSettings,
      registration_enabled: false
    })
    const disabled = mountRegister()
    await flushPromises()
    expect(disabled.text()).toContain('auth.registrationDisabled')
    expect(disabled.find('form').exists()).toBe(false)
    disabled.unmount()

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    getPublicSettingsMock.mockRejectedValueOnce(new Error('settings down'))
    const failed = mountRegister()
    await flushPromises()
    expect(consoleError).toHaveBeenCalledWith('Failed to load public settings:', expect.any(Error))
    expect(failed.find('form').exists()).toBe(true)
    expect(failed.get('#email').attributes('disabled')).toBeUndefined()
    failed.unmount()
    consoleError.mockRestore()
  })

  it('applies affiliate referral codes from the URL and stored referral and clears the stored code after registration', async () => {
    routeQuery.aff = ' AFF-URL '
    getPublicSettingsMock.mockResolvedValueOnce({ ...publicSettings, turnstile_enabled: false })
    const fromUrl = mountRegister()
    await flushPromises()
    expect((fromUrl.get('#affiliate_code').element as HTMLInputElement).value).toBe('AFF-URL')
    await fromUrl.get('#email').setValue('user@example.com')
    await fromUrl.get('#password').setValue('secret-123')
    await fromUrl.get('#confirmPassword').setValue('secret-123')
    await fromUrl.get('form').trigger('submit.prevent')
    await flushPromises()
    expect(registerMock).toHaveBeenCalledWith(expect.objectContaining({
      aff_code: 'AFF-URL'
    }))
    expect(localStorage.getItem('affiliate_referral_code')).toBeNull()
    fromUrl.unmount()

    localStorage.setItem('affiliate_referral_code', JSON.stringify({
      code: 'STORED-AFF',
      expiresAt: Date.now() + 60_000
    }))
    delete routeQuery.aff
    getPublicSettingsMock.mockResolvedValueOnce({ ...publicSettings, turnstile_enabled: false })
    const fromStorage = mountRegister()
    await flushPromises()
    expect((fromStorage.get('#affiliate_code').element as HTMLInputElement).value).toBe('STORED-AFF')
    await fromStorage.get('#email').setValue('stored@example.com')
    await fromStorage.get('#password').setValue('secret-123')
    await fromStorage.get('#confirmPassword').setValue('secret-123')
    await fromStorage.get('form').trigger('submit.prevent')
    await flushPromises()
    expect(registerMock).toHaveBeenLastCalledWith(expect.objectContaining({
      aff_code: 'STORED-AFF'
    }))
    expect(localStorage.getItem('affiliate_referral_code')).toBeNull()
    fromStorage.unmount()
  })

  it('includes affiliate, promo, invitation, and action-captcha fields in pending email verification data', async () => {
    vi.useFakeTimers()
    try {
      routeQuery.aff = 'AFF-VERIFY'
      getPublicSettingsMock.mockResolvedValueOnce({
        ...publicSettings,
        turnstile_enabled: false,
        tencent_captcha_enabled: true,
        tencent_captcha_app_id: 'app-id',
        email_verify_enabled: true,
        promo_code_enabled: true,
        invitation_code_enabled: true
      })
      validatePromoCodeMock.mockResolvedValueOnce({ valid: true, bonus_amount: 2 })
      validateInvitationCodeMock.mockResolvedValueOnce({ valid: true })
      const wrapper = mountRegister()
      await flushPromises()

      await wrapper.get('#email').setValue('verify@example.com')
      await wrapper.get('#password').setValue('secret-123')
      await wrapper.get('#confirmPassword').setValue('secret-123')
      await wrapper.get('#invitation_code').setValue('INV-1')
      await wrapper.get('#promo_code').setValue('SAVE')
      await vi.advanceTimersByTimeAsync(500)
      await flushPromises()
      expect(validateInvitationCodeMock).toHaveBeenCalledWith('INV-1')
      expect(validatePromoCodeMock).toHaveBeenCalledWith('SAVE')
      await wrapper.get('form').trigger('submit.prevent')
      await flushPromises()

      expect(registerMock).not.toHaveBeenCalled()
      expect(pushMock).toHaveBeenCalledWith('/email-verify')
      expect(JSON.parse(sessionStorage.getItem('register_data')!)).toEqual({
        email: 'verify@example.com',
        password: 'secret-123',
        tencent_captcha_ticket: 'ticket',
        tencent_captcha_randstr: 'randstr',
        promo_code: 'SAVE',
        invitation_code: 'INV-1',
        aff_code: 'AFF-VERIFY'
      })
      wrapper.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    ['PROMO_CODE_NOT_FOUND', 'auth.promoCodeNotFound'],
    ['PROMO_CODE_EXPIRED', 'auth.promoCodeExpired'],
    ['PROMO_CODE_DISABLED', 'auth.promoCodeDisabled'],
    ['PROMO_CODE_MAX_USED', 'auth.promoCodeMaxUsed'],
    ['PROMO_CODE_ALREADY_USED', 'auth.promoCodeAlreadyUsed'],
    ['UNKNOWN_CODE', 'auth.promoCodeInvalid']
  ])('maps promo error %s to %s', async (errorCode, messageKey) => {
    vi.useFakeTimers()
    try {
      validatePromoCodeMock.mockResolvedValueOnce({ valid: false, error_code: errorCode })
      getPublicSettingsMock.mockResolvedValueOnce({
        ...publicSettings,
        turnstile_enabled: false,
        promo_code_enabled: true
      })
      const wrapper = mountRegister()
      await flushPromises()
      await wrapper.get('#promo_code').setValue('SAVE')
      await vi.advanceTimersByTimeAsync(500)
      await flushPromises()
      expect(validatePromoCodeMock).toHaveBeenCalledWith('SAVE')
      expect(showErrorMock).toHaveBeenCalledWith(messageKey)
      expect(wrapper.get('#promo_code').classes()).toContain('border-red-500')
      wrapper.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('validates promo codes with debouncing, clears them on input, and blocks registration while validating or invalid', async () => {
    vi.useFakeTimers()
    try {
      getPublicSettingsMock.mockResolvedValueOnce({
        ...publicSettings,
        turnstile_enabled: false,
        promo_code_enabled: true
      })
      const wrapper = mountRegister()
      await flushPromises()

      await wrapper.get('#promo_code').setValue('')
      expect(validatePromoCodeMock).not.toHaveBeenCalled()

      validatePromoCodeMock.mockResolvedValueOnce({ valid: true, bonus_amount: 5 })
      await wrapper.get('#promo_code').setValue('SAVE10')
      await wrapper.get('#promo_code').setValue('SAVE11')
      await vi.advanceTimersByTimeAsync(499)
      expect(validatePromoCodeMock).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      await flushPromises()
      expect(validatePromoCodeMock).toHaveBeenCalledOnce()
      expect(validatePromoCodeMock).toHaveBeenCalledWith('SAVE11')
      expect(wrapper.text()).toContain('auth.promoCodeValid')
      expect(wrapper.get('#promo_code').classes()).toContain('border-green-500')

      let resolveValidation!: (value: { valid: boolean }) => void
      validatePromoCodeMock.mockReturnValueOnce(new Promise(resolve => { resolveValidation = resolve }))
      await wrapper.get('#promo_code').setValue('PENDING')
      await vi.advanceTimersByTimeAsync(500)
      await wrapper.get('#email').setValue('user@example.com')
      await wrapper.get('#password').setValue('secret-123')
      await wrapper.get('#confirmPassword').setValue('secret-123')
      await wrapper.get('form').trigger('submit.prevent')
      await flushPromises()
      expect(registerMock).not.toHaveBeenCalled()
      expect((wrapper.vm as any).errorMessage).toBe('auth.promoCodeValidating')

      resolveValidation({ valid: false })
      await flushPromises()
      expect(showErrorMock).toHaveBeenCalledWith('auth.promoCodeInvalid')
      await wrapper.get('form').trigger('submit.prevent')
      await flushPromises()
      expect(registerMock).not.toHaveBeenCalled()
      expect((wrapper.vm as any).errorMessage).toBe('auth.promoCodeInvalidCannotRegister')

      validatePromoCodeMock.mockRejectedValueOnce(new Error('network'))
      await wrapper.get('#promo_code').setValue('')
      await wrapper.get('#promo_code').setValue('NETWORK')
      await vi.advanceTimersByTimeAsync(500)
      await flushPromises()
      expect(showErrorMock).toHaveBeenLastCalledWith('auth.promoCodeInvalid')
      wrapper.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('loads a promo code from the URL only when promo codes are enabled', async () => {
    routeQuery.promo = 'URLPROMO'
    getPublicSettingsMock.mockResolvedValueOnce({
      ...publicSettings,
      turnstile_enabled: false,
      promo_code_enabled: true
    })
    const wrapper = mountRegister()
    await flushPromises()
    expect(validatePromoCodeMock).toHaveBeenCalledWith('URLPROMO')
    expect((wrapper.get('#promo_code').element as HTMLInputElement).value).toBe('URLPROMO')
    wrapper.unmount()
  })

  it('validates invitation codes, blocks submission while validating or invalid, and accepts valid codes', async () => {
    vi.useFakeTimers()
    try {
      getPublicSettingsMock.mockResolvedValueOnce({
        ...publicSettings,
        turnstile_enabled: false,
        invitation_code_enabled: true
      })
      validateInvitationCodeMock.mockResolvedValueOnce({ valid: false, error_code: 'INVITATION_CODE_USED' })
      const invalid = mountRegister()
      await flushPromises()
      await invalid.get('#invitation_code').setValue('USED')
      await vi.advanceTimersByTimeAsync(500)
      await flushPromises()
      expect(validateInvitationCodeMock).toHaveBeenCalledWith('USED')
      expect(showErrorMock).toHaveBeenCalledWith('auth.invitationCodeInvalid')
      expect(invalid.get('#invitation_code').classes()).toContain('border-red-500')
      await invalid.get('#email').setValue('user@example.com')
      await invalid.get('#password').setValue('secret-123')
      await invalid.get('#confirmPassword').setValue('secret-123')
      await invalid.get('form').trigger('submit.prevent')
      await flushPromises()
      expect(registerMock).not.toHaveBeenCalled()
      expect((invalid.vm as any).errorMessage).toBe('auth.invitationCodeInvalidCannotRegister')
      invalid.unmount()

      getPublicSettingsMock.mockResolvedValueOnce({
        ...publicSettings,
        turnstile_enabled: false,
        invitation_code_enabled: true
      })
      validateInvitationCodeMock.mockReset()
      validateInvitationCodeMock.mockResolvedValueOnce({ valid: true })
      const valid = mountRegister()
      await flushPromises()
      await valid.get('#invitation_code').setValue('INV-OK')
      await valid.get('#email').setValue('invited@example.com')
      await valid.get('#password').setValue('secret-123')
      await valid.get('#confirmPassword').setValue('secret-123')
      await valid.get('form').trigger('submit.prevent')
      await flushPromises()
      expect(validateInvitationCodeMock).toHaveBeenCalledWith('INV-OK')
      expect(registerMock).toHaveBeenCalledWith(expect.objectContaining({
        invitation_code: 'INV-OK'
      }))
      valid.unmount()

      validateInvitationCodeMock.mockReset()
      getPublicSettingsMock.mockResolvedValueOnce({
        ...publicSettings,
        turnstile_enabled: false,
        invitation_code_enabled: true
      })
      const missing = mountRegister()
      await flushPromises()
      await missing.get('#email').setValue('missing@example.com')
      await missing.get('#password').setValue('secret-123')
      await missing.get('#confirmPassword').setValue('secret-123')
      await missing.get('form').trigger('submit.prevent')
      await flushPromises()
      expect(showErrorMock).toHaveBeenCalledWith('auth.invitationCodeRequired')
      expect(registerMock).toHaveBeenCalledTimes(1)
      await missing.get('#invitation_code').setValue('')
      expect((missing.get('#invitation_code').element as HTMLInputElement).value).toBe('')
      missing.unmount()

      validateInvitationCodeMock.mockReset()
      validateInvitationCodeMock.mockReturnValueOnce(new Promise(() => {}))
      getPublicSettingsMock.mockResolvedValueOnce({
        ...publicSettings,
        turnstile_enabled: false,
        invitation_code_enabled: true
      })
      const pending = mountRegister()
      await flushPromises()
      await pending.get('#invitation_code').setValue('PENDING')
      await vi.advanceTimersByTimeAsync(500)
      await pending.get('#email').setValue('pending@example.com')
      await pending.get('#password').setValue('secret-123')
      await pending.get('#confirmPassword').setValue('secret-123')
      await pending.get('form').trigger('submit.prevent')
      await flushPromises()
      expect((pending.vm as any).errorMessage).toBe('auth.invitationCodeValidating')
      pending.unmount()

      validateInvitationCodeMock.mockRejectedValueOnce(new Error('down'))
      getPublicSettingsMock.mockResolvedValueOnce({
        ...publicSettings,
        turnstile_enabled: false,
        invitation_code_enabled: true
      })
      const failed = mountRegister()
      await flushPromises()
      await failed.get('#invitation_code').setValue('ERR')
      await vi.advanceTimersByTimeAsync(500)
      await flushPromises()
      expect(showErrorMock).toHaveBeenLastCalledWith('auth.invitationCodeInvalid')
      failed.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('requires login agreement acceptance before submitting and persists acceptance', async () => {
    getPublicSettingsMock.mockResolvedValueOnce({
      ...publicSettings,
      turnstile_enabled: false,
      login_agreement_enabled: true,
      login_agreement_mode: 'modal',
      login_agreement_updated_at: '2026-01-01',
      login_agreement_documents: [
        { id: 1, title: 'Terms', content: 'terms' },
        { id: 2, title: '   ', content: 'empty' }
      ]
    })
    const wrapper = mountRegister()
    await flushPromises()
    const prompt = wrapper.findComponent(AgreementPromptStub)
    expect(prompt.attributes('data-visible')).toBe('true')
    expect(prompt.props('documents')).toEqual([{ id: 1, title: 'Terms', content: 'terms' }])

    await wrapper.get('form').trigger('submit.prevent')
    await flushPromises()
    expect(showWarningMock).toHaveBeenCalledWith('legal.loginAgreementPrompt.registerRequiredWarning')
    expect(registerMock).not.toHaveBeenCalled()

    prompt.vm.$emit('accept')
    await flushPromises()
    const stored = JSON.parse(localStorage.getItem('sub2api_login_agreement_consent')!)
    expect(stored.revision).toBe('2026-01-01:1:Terms')
    expect(prompt.attributes('data-accepted')).toBe('true')
    expect(prompt.attributes('data-visible')).toBe('false')

    await wrapper.get('#email').setValue('agreed@example.com')
    await wrapper.get('#password').setValue('secret-123')
    await wrapper.get('#confirmPassword').setValue('secret-123')
    await wrapper.get('form').trigger('submit.prevent')
    await flushPromises()
    expect(registerMock).toHaveBeenCalledWith(expect.objectContaining({
      email: 'agreed@example.com'
    }))
    wrapper.unmount()
  })

  it('handles login agreement rejection and checkbox mode without opening a modal', async () => {
    getPublicSettingsMock.mockResolvedValueOnce({
      ...publicSettings,
      turnstile_enabled: false,
      login_agreement_enabled: true,
      login_agreement_mode: 'checkbox',
      login_agreement_documents: [{ id: 3, title: 'Terms' }]
    })
    const checkbox = mountRegister()
    await flushPromises()
    const checkboxPrompt = checkbox.findComponent(AgreementPromptStub)
    expect(checkboxPrompt.attributes('data-mode')).toBe('checkbox')
    expect(checkboxPrompt.attributes('data-visible')).toBe('false')

    await checkbox.get('form').trigger('submit.prevent')
    await flushPromises()
    expect(showWarningMock).toHaveBeenCalledWith('legal.loginAgreementPrompt.registerRequiredWarning')
    expect((checkbox.vm as any).showAgreementModal).toBe(false)

    checkboxPrompt.vm.$emit('accept')
    await flushPromises()
    expect(checkboxPrompt.attributes('data-accepted')).toBe('true')
    checkbox.unmount()

    getPublicSettingsMock.mockResolvedValueOnce({
      ...publicSettings,
      turnstile_enabled: false,
      login_agreement_enabled: true,
      login_agreement_documents: [{ id: 3, title: 'Terms' }]
    })
    const rejected = mountRegister()
    await flushPromises()
    const rejectedPrompt = rejected.findComponent(AgreementPromptStub)
    rejectedPrompt.vm.$emit('open')
    await flushPromises()
    expect(rejectedPrompt.attributes('data-visible')).toBe('true')
    rejectedPrompt.vm.$emit('reject')
    await flushPromises()
    expect(showWarningMock).toHaveBeenLastCalledWith('legal.loginAgreementPrompt.registerRejectedWarning')
    expect(localStorage.getItem('sub2api_login_agreement_consent')).toBeNull()
    expect(rejectedPrompt.attributes('data-accepted')).toBe('false')
    expect(rejectedPrompt.attributes('data-visible')).toBe('false')
    rejected.unmount()
  })

  it('accepts matching stored consent, rejects malformed or stale consent, and disables the gate without documents', async () => {
    const revision = '2026-02-02:5:Terms'
    localStorage.setItem('sub2api_login_agreement_consent', JSON.stringify({ revision }))
    getPublicSettingsMock.mockResolvedValueOnce({
      ...publicSettings,
      turnstile_enabled: false,
      login_agreement_enabled: true,
      login_agreement_updated_at: '2026-02-02',
      login_agreement_documents: [{ id: 5, title: 'Terms' }]
    })
    const accepted = mountRegister()
    await flushPromises()
    expect(accepted.findComponent(AgreementPromptStub).attributes('data-accepted')).toBe('true')
    expect(accepted.findComponent(AgreementPromptStub).attributes('data-visible')).toBe('false')
    accepted.unmount()

    localStorage.setItem('sub2api_login_agreement_consent', '{bad json')
    getPublicSettingsMock.mockResolvedValueOnce({
      ...publicSettings,
      turnstile_enabled: false,
      login_agreement_enabled: true,
      login_agreement_documents: [{ id: 5, title: 'Terms' }]
    })
    const malformed = mountRegister()
    await flushPromises()
    expect(malformed.findComponent(AgreementPromptStub).attributes('data-accepted')).toBe('false')
    malformed.unmount()

    localStorage.removeItem('sub2api_login_agreement_consent')
    getPublicSettingsMock.mockResolvedValueOnce({
      ...publicSettings,
      turnstile_enabled: false,
      login_agreement_enabled: true,
      login_agreement_documents: [{ id: 6, title: '  ' }]
    })
    const noDocuments = mountRegister()
    await flushPromises()
    expect(noDocuments.find('form').exists()).toBe(true)
    expect(noDocuments.findComponent(AgreementPromptStub).exists()).toBe(false)
    noDocuments.unmount()
  })

  it('handles turnstile verify/expire/error events and submits only with a verified token', async () => {
    const wrapper = mountRegister()
    await flushPromises()
    const turnstile = wrapper.findComponent(TurnstileStub)
    expect(turnstile.exists()).toBe(true)

    turnstile.vm.$emit('expire')
    await flushPromises()
    expect(showErrorMock).toHaveBeenCalledWith('auth.turnstileExpired')
    turnstile.vm.$emit('error')
    await flushPromises()
    expect(showErrorMock).toHaveBeenCalledWith('auth.turnstileFailed')

    await wrapper.get('#email').setValue('turnstile@example.com')
    await wrapper.get('#password').setValue('secret-123')
    await wrapper.get('#confirmPassword').setValue('secret-123')
    await wrapper.get('form').trigger('submit.prevent')
    await flushPromises()
    expect(showErrorMock).toHaveBeenCalledWith('auth.completeVerification')
    expect(registerMock).not.toHaveBeenCalled()

    turnstile.vm.$emit('verify', 'verified-token', 'rand')
    await flushPromises()
    await wrapper.get('form').trigger('submit.prevent')
    await flushPromises()
    expect(registerMock).toHaveBeenCalledWith(expect.objectContaining({
      email: 'turnstile@example.com',
      turnstile_token: 'verified-token'
    }))
    expect(resetCaptchaMock).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('starts OAuth with action captcha proof and handles cancelled or failed proofs', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      getPublicSettingsMock.mockResolvedValueOnce({
        ...publicSettings,
        github_oauth_enabled: true,
        tencent_captcha_enabled: true,
        tencent_captcha_app_id: 'app-id'
      })
      const wrapper = mountRegister()
      await flushPromises()
      const oauth = wrapper.findComponent(EmailOAuthButtonsStub)
      expect(oauth.exists()).toBe(true)

      verifyActionMock.mockResolvedValueOnce(null)
      oauth.vm.$emit('start', { provider: 'github', params: {} })
      await flushPromises()
      expect(verifyActionMock).toHaveBeenCalled()
      expect(startOAuthLoginMock).not.toHaveBeenCalled()
      expect(resetCaptchaMock).toHaveBeenCalled()

      verifyActionMock.mockResolvedValueOnce({ token: 'ticket', randstr: 'randstr' })
      oauth.vm.$emit('start', { provider: 'github', params: { aff_code: 'AFF' } })
      await flushPromises()
      expect(startOAuthLoginMock).toHaveBeenCalledWith(
        { provider: 'github', params: { aff_code: 'AFF' } },
        { tencent_captcha_ticket: 'ticket', tencent_captcha_randstr: 'randstr' }
      )
      expect(resetCaptchaMock).toHaveBeenCalled()
      wrapper.unmount()

      getPublicSettingsMock.mockResolvedValueOnce({
        ...publicSettings,
        github_oauth_enabled: true,
        aliyun_captcha_enabled: true,
        aliyun_captcha_scene_id: 'scene',
        aliyun_captcha_prefix: 'prefix'
      })
      startOAuthLoginMock.mockRejectedValueOnce(new Error('oauth failed'))
      const failed = mountRegister()
      await flushPromises()
      const failedOAuth = failed.findComponent(EmailOAuthButtonsStub)
      verifyActionMock.mockResolvedValueOnce({ token: 'aliyun-ticket', randstr: '' })
      failedOAuth.vm.$emit('start', { provider: 'github', params: {} })
      await flushPromises()
      expect(startOAuthLoginMock).toHaveBeenLastCalledWith(
        { provider: 'github', params: {} },
        { turnstile_token: 'aliyun-ticket' }
      )
      expect(showErrorMock).toHaveBeenCalled()
      failed.unmount()
    } finally {
      consoleError.mockRestore()
    }
  })

  it('maps backend registration errors to localized messages and shows success details', async () => {
    getPublicSettingsMock.mockResolvedValueOnce({ ...publicSettings, turnstile_enabled: false })
    registerMock.mockRejectedValueOnce({ reason: 'EMAIL_BLOCKED' })
    const blocked = mountRegister()
    await flushPromises()
    await blocked.get('#email').setValue('blocked@example.com')
    await blocked.get('#password').setValue('secret-123')
    await blocked.get('#confirmPassword').setValue('secret-123')
    await blocked.get('form').trigger('submit.prevent')
    await flushPromises()
    expect(showErrorMock).toHaveBeenLastCalledWith('auth.errors.EMAIL_BLOCKED')
    blocked.unmount()

    getPublicSettingsMock.mockResolvedValueOnce({ ...publicSettings, turnstile_enabled: false })
    registerMock.mockRejectedValueOnce(new Error('backend exploded'))
    const generic = mountRegister()
    await flushPromises()
    await generic.get('#email').setValue('generic@example.com')
    await generic.get('#password').setValue('secret-123')
    await generic.get('#confirmPassword').setValue('secret-123')
    await generic.get('form').trigger('submit.prevent')
    await flushPromises()
    expect(showErrorMock).toHaveBeenLastCalledWith('backend exploded')
    generic.unmount()

    getPublicSettingsMock.mockResolvedValueOnce({ ...publicSettings, turnstile_enabled: false })
    const success = mountRegister()
    await flushPromises()
    await success.get('#email').setValue('success@example.com')
    await success.get('#password').setValue('secret-123')
    await success.get('#confirmPassword').setValue('secret-123')
    await success.get('form').trigger('submit.prevent')
    await flushPromises()
    expect(showSuccessMock).toHaveBeenCalledWith('auth.accountCreatedSuccess')
    success.unmount()
  })
})
