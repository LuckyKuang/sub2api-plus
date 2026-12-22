import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import PaymentProviderDialog from '@/components/payment/PaymentProviderDialog.vue'
import { STRIPE_SDK_API_VERSION } from '@/components/payment/providerConfig'

const showError = vi.hoisted(() => vi.fn())
vi.mock('@/stores', () => ({ useAppStore: () => ({ showError }) }))
import type { ProviderInstance } from '@/types/payment'

const messages: Record<string, string> = {
  'admin.settings.payment.providerConfig': 'Credentials',
  'admin.settings.payment.easypayCustomMethods': 'Custom EasyPay methods',
  'admin.settings.payment.easypayCustomMethodsHint': 'Add provider-specific EasyPay type values.',
  'admin.settings.payment.addCustomMethod': 'Add method',
  'admin.settings.payment.customMethodType': 'Payment type',
  'admin.settings.payment.customMethodUpstreamType': 'Upstream type',
  'admin.settings.payment.customMethodDisplayName': 'Display name',
  'admin.settings.payment.customMethodDisplayNamePlaceholder': '信用卡',
  'admin.settings.payment.paymentGuideTrigger': 'View payment guide',
  'admin.settings.payment.alipayGuideSummary': 'Desktop prefers QR precreate and falls back to cashier; mobile prefers WAP checkout.',
  'admin.settings.payment.wxpayGuideSummary': 'Desktop prefers Native QR; mobile routes to JSAPI or H5 based on browser context.',
  'admin.settings.payment.airwallexGuideSummary': 'Use Payment Acceptance read/write only.',
  'admin.settings.payment.stripeWebhookHint': 'Configure Stripe webhook.',
  'admin.settings.payment.stripeWebhookApiVersionHint': 'Use Stripe API version {version}.',
  'admin.settings.payment.airwallexWebhookHint': 'Select payment_intent.succeeded and use the latest stable API version.',
}

vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, string>) => {
      const message = messages[key] ?? key
      if (!params) return message
      return Object.entries(params).reduce(
        (value, [name, replacement]) => value.replaceAll(`{${name}}`, replacement),
        message,
      )
    },
  }),
}))

function providerFactory(overrides: Partial<ProviderInstance> = {}): ProviderInstance {
  return {
    id: 1,
    provider_key: 'airwallex',
    name: 'Airwallex',
    config: {},
    supported_types: ['airwallex'],
    enabled: true,
    payment_mode: '',
    refund_enabled: false,
    allow_user_refund: false,
    limits: '',
    sort_order: 0,
    ...overrides,
  }
}

function mountDialog(options: { editing?: ProviderInstance | null } = {}) {
  return mount(PaymentProviderDialog, {
    props: {
      show: true,
      saving: false,
      editing: options.editing ?? null,
      allKeyOptions: [
        { value: 'easypay', label: 'EasyPay' },
        { value: 'alipay', label: 'Alipay' },
        { value: 'wxpay', label: 'WeChat Pay' },
        { value: 'stripe', label: 'Stripe' },
        { value: 'airwallex', label: 'Airwallex' },
      ],
      enabledKeyOptions: [
        { value: 'easypay', label: 'EasyPay' },
        { value: 'alipay', label: 'Alipay' },
        { value: 'wxpay', label: 'WeChat Pay' },
        { value: 'airwallex', label: 'Airwallex' },
      ],
      allPaymentTypes: [
        { value: 'alipay', label: 'Alipay' },
        { value: 'wxpay', label: 'WeChat Pay' },
      ],
      redirectLabel: 'Redirect',
    },
    global: {
      stubs: {
        BaseDialog: {
          template: '<div><slot /><slot name="footer" /></div>',
        },
        Select: {
          name: 'Select',
          props: ['modelValue', 'options', 'disabled'],
          template: '<div />',
        },
        ToggleSwitch: {
          name: 'ToggleSwitch',
          template: '<div />',
        },
      },
    },
  })
}

describe('PaymentProviderDialog callback URLs', () => {
  it.each([
    ['https://notify.example.com/', 'https://return.example.com///', 'https://notify.example.com', 'https://return.example.com'],
    [' https://notify.example.com/sub/ ', ' https://return.example.com/site/ ', 'https://notify.example.com/sub', 'https://return.example.com/site'],
    ['https://notify.example.com', 'https://return.example.com', 'https://notify.example.com', 'https://return.example.com'],
    ['', '', window.location.origin, window.location.origin],
  ])('joins callback paths to %s and %s', async (notify, returnUrl, expectedNotify, expectedReturn) => {
    const provider = providerFactory({
      provider_key: 'easypay', name: 'EasyPay',
      config: { pid: 'pid-1', apiBase: 'https://pay.example.com' },
      supported_types: ['alipay'], payment_mode: 'qrcode',
    })
    const wrapper = mountDialog({ editing: provider })
    ;(wrapper.vm as unknown as { loadProvider: (provider: ProviderInstance) => void }).loadProvider(provider)
    await nextTick()
    const bases = wrapper.findAll('input').filter(input => input.classes().includes('!rounded-r-none'))
    await bases[0].setValue(notify)
    await bases[1].setValue(returnUrl)
    await wrapper.find('form').trigger('submit')
    const payload = wrapper.emitted('save')?.[0]?.[0] as { config: Record<string, string> }
    expect(payload.config.notifyUrl).toBe(expectedNotify + '/api/v1/payment/webhook/easypay')
    expect(payload.config.returnUrl).toBe(expectedReturn + '/payment/result')
    wrapper.unmount()
  })
})

describe('PaymentProviderDialog EasyPay refund protocol', () => {
  it.each([undefined, '1', '0'])('loads and saves the refund success code %s', async (storedCode) => {
    const provider = providerFactory({
      provider_key: 'easypay', name: 'EasyPay', supported_types: ['alipay'],
      config: {
        pid: 'pid-1', apiBase: 'https://pay.example.com',
        ...(storedCode === undefined ? {} : { refundSuccessCode: storedCode }),
      },
    })
    const wrapper = mountDialog({ editing: provider })
    ;(wrapper.vm as unknown as { loadProvider: (provider: ProviderInstance) => void }).loadProvider(provider)
    await nextTick()

    const selector = wrapper.findAllComponents({ name: 'Select' }).find(select =>
      select.props('options').some((option: { value: string }) => option.value === '0'),
    )
    expect(selector, 'refund success code selector').toBeDefined()
    expect(selector!.props('modelValue')).toBe(storedCode ?? '1')
    const selectedCode = storedCode === '0' ? '1' : '0'
    selector!.vm.$emit('update:modelValue', selectedCode)
    await wrapper.find('form').trigger('submit')

    const payload = wrapper.emitted('save')?.[0]?.[0] as { config: Record<string, string> }
    expect(payload.config.refundSuccessCode).toBe(selectedCode)
    wrapper.unmount()
  })
})

describe('PaymentProviderDialog payment guide', () => {
  it('shows no payment guide for providers without a flow guide', () => {
    const wrapper = mountDialog()

    expect(wrapper.text()).not.toContain(messages['admin.settings.payment.alipayGuideSummary'])
    expect(wrapper.text()).not.toContain(messages['admin.settings.payment.wxpayGuideSummary'])
    expect(wrapper.find('button[aria-label="View payment guide"]').exists()).toBe(false)
  })

  it.each([
    ['alipay', 'admin.settings.payment.alipayGuideSummary'],
    ['wxpay', 'admin.settings.payment.wxpayGuideSummary'],
    ['airwallex', 'admin.settings.payment.airwallexGuideSummary'],
  ])('shows the payment guide summary for %s', async (providerKey, summaryKey) => {
    const wrapper = mountDialog()

    ;(wrapper.vm as unknown as { reset: (key: string) => void }).reset(providerKey)
    await nextTick()

    expect(wrapper.text()).toContain(messages[summaryKey])
    expect(wrapper.find('button[aria-label="View payment guide"]').exists()).toBe(true)
    expect(wrapper.get('button[aria-label="View payment guide"]').attributes('title')).toBeUndefined()
  })

  it('shows Airwallex webhook event and API version guidance with the webhook URL', async () => {
    const wrapper = mountDialog()

    ;(wrapper.vm as unknown as { reset: (key: string) => void }).reset('airwallex')
    await nextTick()

    expect(wrapper.text()).toContain(messages['admin.settings.payment.airwallexWebhookHint'])
    expect(wrapper.text()).toContain('/api/v1/payment/webhook/airwallex')
  })

  it('shows Stripe webhook API version guidance with the integrated SDK version', async () => {
    const wrapper = mountDialog()

    ;(wrapper.vm as unknown as { reset: (key: string) => void }).reset('stripe')
    await nextTick()

    expect(wrapper.text()).toContain(messages['admin.settings.payment.stripeWebhookHint'])
    expect(wrapper.text()).toContain(`Use Stripe API version ${STRIPE_SDK_API_VERSION}.`)
    expect(wrapper.text()).toContain('/api/v1/payment/webhook/stripe')
  })

  it('emits an empty Airwallex accountId when the admin clears it', async () => {
    const provider = providerFactory({
      config: {
        clientId: 'cid_123',
        apiBase: 'https://api.airwallex.com/api/v1',
        countryCode: 'CN',
        currency: 'CNY',
        accountId: 'acct_123',
      },
    })
    const wrapper = mountDialog({ editing: provider })

    ;(wrapper.vm as unknown as { loadProvider: (provider: ProviderInstance) => void }).loadProvider(provider)
    await nextTick()

    const accountIdInput = wrapper
      .findAll('input[type="text"]')
      .find(input => (input.element as HTMLInputElement).value === 'acct_123')
    if (!accountIdInput) throw new Error('accountId input not found')

    await accountIdInput.setValue('')
    await wrapper.find('form').trigger('submit.prevent')

    const payload = wrapper.emitted('save')?.[0]?.[0] as { config: Record<string, string> }
    expect(payload.config.accountId).toBe('')
  })

  it.each(['epay', 'usdt.trc20'])('serializes EasyPay upstream type %s and adds the local type to supported_types', async (upstreamType) => {
    const provider = providerFactory({
      provider_key: 'easypay',
      name: 'EasyPay',
      config: {
        pid: 'pid-1',
        apiBase: 'https://pay.example.com',
        notifyUrl: 'https://example.com/api/v1/payment/webhook/easypay',
        returnUrl: 'https://example.com/payment/result',
      },
      supported_types: ['alipay', 'wxpay'],
      payment_mode: 'qrcode',
    })
    const wrapper = mountDialog({ editing: provider })

    ;(wrapper.vm as unknown as { loadProvider: (provider: ProviderInstance) => void }).loadProvider(provider)
    await nextTick()

    await wrapper.find('button.btn-sm').trigger('click')
    await nextTick()

    const inputs = wrapper.findAll('input[type="text"]')
    const customTypeInputs = inputs.filter(input => (input.element as HTMLInputElement).placeholder === 'credit_card')
    const ldcTypeInput = customTypeInputs[0]
    const upstreamTypeInput = customTypeInputs[1]
    const displayNameInput = inputs.find(input => (input.element as HTMLInputElement).placeholder === '信用卡')
    if (!ldcTypeInput || !upstreamTypeInput || !displayNameInput) {
      throw new Error('custom method inputs not found')
    }

    await ldcTypeInput.setValue('ldc')
    await upstreamTypeInput.setValue(upstreamType)
    await displayNameInput.setValue('LDC')
    await wrapper.find('form').trigger('submit.prevent')

    const payload = wrapper.emitted('save')?.[0]?.[0] as {
      config: Record<string, string>
      supported_types: string[]
    }
    expect(JSON.parse(payload.config.customMethods)).toEqual([{ type: 'ldc', upstreamType, displayName: 'LDC' }])
    expect(payload.supported_types).toEqual(['alipay', 'wxpay', 'ldc'])
  })

  it.each([
    ['alipay_hk', 'hkpay'],
    ['usdt.trc20', 'usdt.trc20'],
    ['usdt_trc20', 'usdt/trc20'],
  ])('rejects invalid EasyPay mapping %s to %s', async (type, upstreamType) => {
    const provider = providerFactory({
      provider_key: 'easypay',
      name: 'EasyPay',
      config: {
        pid: 'pid-1',
        apiBase: 'https://pay.example.com',
        notifyUrl: 'https://example.com/api/v1/payment/webhook/easypay',
        returnUrl: 'https://example.com/payment/result',
      },
      supported_types: ['alipay', 'wxpay'],
      payment_mode: 'qrcode',
    })
    const wrapper = mountDialog({ editing: provider })

    ;(wrapper.vm as unknown as { loadProvider: (provider: ProviderInstance) => void }).loadProvider(provider)
    await nextTick()

    await wrapper.find('button.btn-sm').trigger('click')
    await nextTick()

    const inputs = wrapper.findAll('input[type="text"]')
    const customTypeInputs = inputs.filter(input => (input.element as HTMLInputElement).placeholder === 'credit_card')
    const typeInput = customTypeInputs[0]
    const upstreamTypeInput = customTypeInputs[1]
    const displayNameInput = inputs.find(input => (input.element as HTMLInputElement).placeholder === '信用卡')
    if (!typeInput || !upstreamTypeInput || !displayNameInput) {
      throw new Error('custom method inputs not found')
    }

    await typeInput.setValue(type)
    await upstreamTypeInput.setValue(upstreamType)
    await displayNameInput.setValue('Custom payment')
    await wrapper.find('form').trigger('submit.prevent')

    expect(wrapper.emitted('save')).toBeUndefined()
  })
})

describe('PaymentProviderDialog controls and validation branches', () => {
  beforeEach(() => {
    showError.mockReset()
  })

  it('toggles switches, payment modes, supported types, custom methods, sensitive fields and limits', async () => {
    const provider = providerFactory({
      provider_key: 'easypay',
      name: 'EasyPay',
      config: {
        pid: 'pid-1',
        pkey: 'secret',
        apiBase: 'https://pay.example.com',
        notifyUrl: 'https://notify.example.com/api/v1/payment/webhook/easypay',
        returnUrl: 'https://return.example.com/payment/result',
        refundSuccessCode: '1',
      },
      supported_types: ['alipay', 'wxpay'],
      payment_mode: 'qrcode',
    })
    const wrapper = mountDialog({ editing: provider })
    const vm = wrapper.vm as any
    vm.loadProvider(provider)
    await nextTick()

    const toggles = wrapper.findAllComponents({ name: 'ToggleSwitch' })
    expect(toggles).toHaveLength(2)
    toggles[0].vm.$emit('toggle')
    toggles[1].vm.$emit('toggle')
    await nextTick()
    expect(vm.form.enabled).toBe(false)
    expect(vm.form.refund_enabled).toBe(true)
    const withAllow = wrapper.findAllComponents({ name: 'ToggleSwitch' })
    expect(withAllow).toHaveLength(3)
    withAllow[2].vm.$emit('toggle')
    await nextTick()
    expect(vm.form.allow_user_refund).toBe(true)
    withAllow[1].vm.$emit('toggle')
    await nextTick()
    expect(vm.form.refund_enabled).toBe(false)
    expect(vm.form.allow_user_refund).toBe(false)

    const popup = wrapper.findAll('button').find((button) => button.text() === 'admin.settings.payment.modePopup')!
    await popup.trigger('click')
    expect(vm.form.payment_mode).toBe('popup')
    const qrcode = wrapper.findAll('button').find((button) => button.text() === 'admin.settings.payment.modeQRCode')!
    await qrcode.trigger('click')
    expect(vm.form.payment_mode).toBe('qrcode')

    const alipayType = wrapper.findAll('button').find((button) => button.text() === 'Alipay')!
    await alipayType.trigger('click')
    expect(vm.form.supported_types).not.toContain('alipay')
    await alipayType.trigger('click')
    expect(vm.form.supported_types).toContain('alipay')

    await wrapper.findAll('button').find((button) => button.text() === 'Add method')!.trigger('click')
    await nextTick()
    expect(vm.easyPayCustomMethods).toHaveLength(1)
    const customInputs = wrapper.findAll('input[type="text"]').filter(
      (input) => (input.element as HTMLInputElement).placeholder === 'credit_card',
    )
    await customInputs[0].setValue('ldc')
    await customInputs[1].setValue('epay')
    await wrapper.findAll('input[type="text"]').find(
      (input) => (input.element as HTMLInputElement).placeholder === '信用卡',
    )!.setValue('LDC')
    await nextTick()
    const ldcButton = wrapper.findAll('button').find((button) => button.text() === 'LDC')!
    await ldcButton.trigger('click')
    expect(vm.form.supported_types).toContain('ldc')
    await wrapper.findAll('button').find((button) => button.text() === 'common.delete')!.trigger('click')
    expect(vm.easyPayCustomMethods).toHaveLength(0)

    const password = wrapper.find('input[type="password"]')
    expect(password.exists()).toBe(true)
    const toggleVisibility = password.element.parentElement!.querySelector('button')!
    toggleVisibility.click()
    await nextTick()
    expect(wrapper.find('input[type="text"].pr-10').attributes('type')).toBe('text')

    const limitsToggle = wrapper.findAll('button').find((button) => button.text().includes('admin.settings.payment.limitsTitle'))!
    expect(vm.limitsExpanded).toBe(false)
    await limitsToggle.trigger('click')
    expect(vm.limitsExpanded).toBe(true)
    await limitsToggle.trigger('click')
    expect(vm.limitsExpanded).toBe(false)
    await limitsToggle.trigger('click')
    expect(vm.limitsExpanded).toBe(true)
    const limitInputs = wrapper.findAll('input[type="number"]')
    expect(limitInputs.length).toBeGreaterThanOrEqual(3)
    const firstLimitType = vm.limitableTypes[0].value
    await limitInputs[0].setValue('10')
    expect(vm.limits[firstLimitType].singleMin).toBe(10)
    await limitInputs[1].setValue('20')
    expect(vm.limits[firstLimitType].singleMax).toBe(20)
    limitInputs[1].element.value = 'abc'
    await limitInputs[1].trigger('input')
    expect(vm.limits[firstLimitType].singleMax).toBeUndefined()
    await limitInputs[2].setValue('-5')
    expect(vm.limits[firstLimitType].dailyLimit).toBeUndefined()
    limitInputs[2].element.value = '0'
    await limitInputs[2].trigger('input')
    expect(vm.limits[firstLimitType].dailyLimit).toBeUndefined()
    await limitInputs[2].setValue('5')
    expect(vm.limits[firstLimitType].dailyLimit).toBe(5)

    await wrapper.find('form').trigger('submit')
    const payload = wrapper.emitted('save')?.[0]?.[0] as { limits: string }
    expect(JSON.parse(payload.limits)).toEqual({ [firstLimitType]: { singleMin: 10, dailyLimit: 5 } })

    vm.form.provider_key = 'stripe'
    vm.onKeyChange()
    await nextTick()
    expect(vm.form.supported_types).toEqual(['card', 'alipay', 'wxpay', 'link'])
    expect(vm.form.payment_mode).toBe('')
    expect(vm.config.currency).toBe('CNY')
    expect(vm.limits).toEqual({})
    expect(vm.easyPayCustomMethods).toHaveLength(0)
  })

  it('renders alipay redirect mode, stripe limits and fallback type labels', async () => {
    const wrapper = mountDialog()
    const vm = wrapper.vm as any
    vm.reset('alipay')
    await nextTick()
    expect(wrapper.findAll('button').some((button) => button.text() === 'admin.settings.payment.modeRedirect')).toBe(true)
    await wrapper.findAll('button').find((button) => button.text() === 'admin.settings.payment.modeRedirect')!.trigger('click')
    expect(vm.form.payment_mode).toBe('redirect')

    vm.reset('stripe')
    await nextTick()
    expect(vm.limitableTypes).toEqual([{ value: 'stripe', label: 'Stripe' }])
    vm.reset('unknown-provider')
    await nextTick()
    expect(vm.form.supported_types).toEqual([])
    expect(vm.resolvedFields).toEqual([])
    expect(vm.limitableTypes).toEqual([])
  })

  it('validates required fields, preserves edit-mode secrets and reports custom method errors', async () => {
    const wrapper = mountDialog()
    const vm = wrapper.vm as any
    vm.reset('stripe')
    await nextTick()
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('admin.settings.payment.validationNameRequired')
    expect(wrapper.emitted('save')).toBeUndefined()

    vm.form.name = 'Stripe provider'
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(showError.mock.calls.length).toBeGreaterThan(1)
    expect(wrapper.emitted('save')).toBeUndefined()

    const stripeEdit = mountDialog({
      editing: providerFactory({ provider_key: 'stripe', name: 'Stripe', config: { publishableKey: 'pk_test' }, supported_types: ['card'] }),
    })
    const stripeVm = stripeEdit.vm as any
    stripeVm.loadProvider(providerFactory({ provider_key: 'stripe', name: 'Stripe', config: { publishableKey: 'pk_test' }, supported_types: ['card'] }))
    await nextTick()
    await stripeEdit.find('form').trigger('submit')
    const stripePayload = stripeEdit.emitted('save')?.[0]?.[0] as { config: Record<string, string> }
    expect(stripePayload.config).toEqual({ publishableKey: 'pk_test', currency: 'CNY' })
    expect(stripePayload.config.secretKey).toBeUndefined()
    stripeEdit.unmount()

    vm.reset('easypay')
    vm.form.name = 'EasyPay'
    vm.config.pid = 'pid'
    vm.config.apiBase = 'https://pay.example.com'
    vm.easyPayCustomMethods.splice(0, vm.easyPayCustomMethods.length)
    vm.easyPayCustomMethods.push({ type: 'only-name', upstreamType: '', displayName: 'X' })
    expect(vm.validateEasyPayCustomMethods()).toBe('admin.settings.payment.validationEasyPayCustomMethodRequired')
    vm.easyPayCustomMethods.splice(0, vm.easyPayCustomMethods.length, { type: 'BAD TYPE', upstreamType: 'epay', displayName: '' })
    expect(vm.validateEasyPayCustomMethods()).toBe('admin.settings.payment.validationEasyPayCustomMethodTypeInvalid')
    vm.easyPayCustomMethods.splice(0, vm.easyPayCustomMethods.length, { type: 'ldc', upstreamType: 'BAD TYPE', displayName: '' })
    expect(vm.validateEasyPayCustomMethods()).toBe('admin.settings.payment.validationEasyPayCustomMethodUpstreamTypeInvalid')
    vm.easyPayCustomMethods.splice(0, vm.easyPayCustomMethods.length, { type: 'alipay', upstreamType: 'epay', displayName: '' })
    expect(vm.validateEasyPayCustomMethods()).toBe('admin.settings.payment.validationEasyPayCustomMethodReserved')
    vm.easyPayCustomMethods.splice(0, vm.easyPayCustomMethods.length, { type: 'wxpay_custom', upstreamType: 'epay', displayName: '' })
    expect(vm.validateEasyPayCustomMethods()).toBe('admin.settings.payment.validationEasyPayCustomMethodPrefixReserved')
    vm.easyPayCustomMethods.splice(0, vm.easyPayCustomMethods.length,
      { type: 'ldc', upstreamType: 'epay', displayName: '' },
      { type: 'ldc', upstreamType: 'epay2', displayName: '' },
    )
    expect(vm.validateEasyPayCustomMethods()).toBe('admin.settings.payment.validationEasyPayCustomMethodDuplicate')
    vm.easyPayCustomMethods.splice(0, vm.easyPayCustomMethods.length)
  })

  it('loads provider variants, callback bases, limits and invalid persisted values', async () => {
    const wrapper = mountDialog()
    const vm = wrapper.vm as any
    const easyPay = providerFactory({
      provider_key: 'easypay',
      name: 'EasyPay',
      payment_mode: 'popup',
      supported_types: ['alipay'],
      config: {
        pid: 'pid',
        apiBase: 'https://pay.example.com',
        notifyUrl: 'https://notify.example.com/api/v1/payment/webhook/easypay',
        returnUrl: 'https://return.example.com/payment/result',
        customMethods: JSON.stringify([{ type: 'ldc', upstreamType: 'epay', displayName: 'LDC' }]),
      },
      limits: JSON.stringify({ alipay: { singleMin: 10 } }),
    })
    vm.loadProvider(easyPay)
    await nextTick()
    expect(vm.form.payment_mode).toBe('popup')
    expect(vm.notifyBaseUrl).toBe('https://notify.example.com')
    expect(vm.returnBaseUrl).toBe('https://return.example.com')
    expect(vm.easyPayCustomMethods).toEqual([{ type: 'ldc', upstreamType: 'epay', displayName: 'LDC' }])
    expect(vm.limitsExpanded).toBe(true)

    vm.loadProvider(providerFactory({
      provider_key: 'easypay',
      payment_mode: 'bogus',
      supported_types: undefined as never,
      config: { customMethods: '{bad json', pid: 'pid' },
      limits: '{bad json',
    }))
    await nextTick()
    expect(vm.form.payment_mode).toBe('qrcode')
    expect(vm.form.supported_types).toEqual([])
    expect(vm.easyPayCustomMethods).toEqual([])
    expect(vm.limitsExpanded).toBe(false)

    vm.loadProvider(providerFactory({ provider_key: 'alipay', payment_mode: 'redirect', config: {} }))
    await nextTick()
    expect(vm.form.payment_mode).toBe('redirect')
    vm.loadProvider(providerFactory({ provider_key: 'alipay', payment_mode: 'popup', config: {} }))
    await nextTick()
    expect(vm.form.payment_mode).toBe('')
    vm.loadProvider(providerFactory({ provider_key: 'airwallex', payment_mode: 'invalid', config: {} }))
    await nextTick()
    expect(vm.form.payment_mode).toBe('')
    expect(vm.resolvedFields.map((field: { key: string }) => field.key)).toContain('currency')
  })
})
