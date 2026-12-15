// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/payment/PaymentProviderDialog.vue
import { useSetup, ref, reactive, computed, useI18n, cls, sty, vFor } from '@/lib/vueCompat'
import { Fragment, useImperativeHandle } from 'react'
import type { SelectOption } from '@/components/common/Select'
import type { ProviderInstance } from '@/types/payment'
import type { EasyPayCustomMethod, TypeOption } from './providerConfig'
import {
  PROVIDER_CONFIG_FIELDS,
  PROVIDER_SUPPORTED_TYPES,
  PROVIDER_CALLBACK_PATHS,
  WEBHOOK_PATHS,
  PAYMENT_MODE_QRCODE,
  PAYMENT_MODE_POPUP,
  PAYMENT_MODE_REDIRECT,
  STRIPE_SDK_API_VERSION,
  getAvailableTypes,
  extractBaseUrl,
  parseEasyPayCustomMethods,
  serializeEasyPayCustomMethods,
} from './providerConfig'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Select } from '@/components/common/Select'
import ToggleSwitch from '@/components/payment/ToggleSwitch'
import { HelpTooltip } from '@/components/common/HelpTooltip'

interface PaymentGuideItem {
  title: string
  open: string
  call: string
  fallback: string
}

interface PaymentGuide {
  summary: string
  items: PaymentGuideItem[]
  note?: string
}

interface Props {
  show: boolean
  saving: boolean
  editing: ProviderInstance | null
  allKeyOptions: TypeOption[]
  enabledKeyOptions: TypeOption[]
  allPaymentTypes: TypeOption[]
  redirectLabel: string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function PaymentProviderDialog(props: Props) {
  const $s = useSetup((props: Props) => {


    /** Default payment_mode per provider key — "" means "no preference, use
     * provider's built-in default behavior". */
    function defaultPaymentMode(providerKey: string): string {
      if (providerKey === 'easypay') return PAYMENT_MODE_QRCODE
      return ''
    }

    /** Provider keys whose admin UI exposes a payment_mode selector.
     * Other providers always send payment_mode = ''. */
    function providerSupportsPaymentMode(providerKey: string): boolean {
      return providerKey === 'easypay' || providerKey === 'alipay'
    }

    /** Allowed payment_mode values per provider. Used to coerce DB values
     * from a different provider (or stale data) back to the default. */
    function isValidPaymentMode(providerKey: string, mode: string): boolean {
      if (providerKey === 'easypay') {
        return mode === PAYMENT_MODE_QRCODE || mode === PAYMENT_MODE_POPUP
      }
      if (providerKey === 'alipay') {
        return mode === '' || mode === PAYMENT_MODE_REDIRECT
      }
      return mode === ''
    }

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()

    // --- Form state ---
    const form = reactive({
      name: '',
      provider_key: 'easypay',
      supported_types: [] as string[],
      enabled: true,
      payment_mode: PAYMENT_MODE_QRCODE,
      refund_enabled: false,
      allow_user_refund: false,
    })
    const config = reactive<Record<string, string>>({})
    const limits = reactive<Record<string, Record<string, number>>>({})
    const notifyBaseUrl = ref('')
    const returnBaseUrl = ref('')
    const limitsExpanded = ref(false)
    const visibleFields = reactive<Record<string, boolean>>({})
    const easyPayCustomMethods = reactive<EasyPayCustomMethod[]>([])

    // --- Computed ---
    const defaultBaseUrl = typeof window !== 'undefined' ? window.location.origin : ''

    const providerWebhookHintMap: Record<string, string> = {
      stripe: 'admin.settings.payment.stripeWebhookHint',
      airwallex: 'admin.settings.payment.airwallexWebhookHint',
    }

    const providerWebhookUrl = computed(() => {
      const path = WEBHOOK_PATHS[form.provider_key]
      return providerWebhookHintMap[form.provider_key] && path ? defaultBaseUrl + path : ''
    })

    const providerWebhookHint = computed(() =>
      providerWebhookHintMap[form.provider_key] || 'admin.settings.payment.stripeWebhookHint',
    )

    const callbackPaths = computed(() => PROVIDER_CALLBACK_PATHS[form.provider_key] || null)

    const supportsPaymentMode = computed(() => providerSupportsPaymentMode(form.provider_key))

    const paymentModeOptions = computed(() => {
      if (form.provider_key === 'alipay') {
        // For Alipay official: "" = default (precreate → page.pay fallback);
        // "redirect" = always open the Alipay checkout page in a new tab.
        return [
          { value: '', label: t('admin.settings.payment.modeQRCode') },
          { value: PAYMENT_MODE_REDIRECT, label: t('admin.settings.payment.modeRedirect') },
        ]
      }
      return [
        { value: PAYMENT_MODE_QRCODE, label: t('admin.settings.payment.modeQRCode') },
        { value: PAYMENT_MODE_POPUP, label: t('admin.settings.payment.modePopup') },
      ]
    })

    const availableTypes = computed(() => {
      const base = getAvailableTypes(form.provider_key, props.allPaymentTypes, props.redirectLabel)
      if (form.provider_key === 'easypay') {
        for (const method of normalizedEasyPayCustomMethods()) {
          if (!base.some(opt => opt.value === method.type)) {
            base.push({
              value: method.type,
              label: method.displayName || method.type,
            })
          }
        }
      }
      // Resolve i18n labels for types not in allPaymentTypes (e.g. card, link inside stripe)
      return base.map(opt =>
        opt.label === opt.value
          ? { ...opt, label: t(`payment.methods.${opt.value}`, opt.value) }
          : opt,
      )
    })

    const resolvedFields = computed(() => {
      const fields = PROVIDER_CONFIG_FIELDS[form.provider_key] || []
      return fields.map(f => ({
        ...f,
        label: f.label || t(`admin.settings.payment.field_${f.key}`),
      }))
    })

    const paymentGuide = computed<PaymentGuide | null>(() => {
      if (form.provider_key === 'alipay') {
        return {
          summary: t('admin.settings.payment.alipayGuideSummary'),
          items: [
            {
              title: t('admin.settings.payment.alipayGuideFaceToFaceTitle'),
              open: t('admin.settings.payment.alipayGuideFaceToFaceOpen'),
              call: t('admin.settings.payment.alipayGuideFaceToFaceCall'),
              fallback: t('admin.settings.payment.alipayGuideFaceToFaceFallback'),
            },
            {
              title: t('admin.settings.payment.alipayGuidePagePayTitle'),
              open: t('admin.settings.payment.alipayGuidePagePayOpen'),
              call: t('admin.settings.payment.alipayGuidePagePayCall'),
              fallback: t('admin.settings.payment.alipayGuidePagePayFallback'),
            },
            {
              title: t('admin.settings.payment.alipayGuideWapTitle'),
              open: t('admin.settings.payment.alipayGuideWapOpen'),
              call: t('admin.settings.payment.alipayGuideWapCall'),
              fallback: t('admin.settings.payment.alipayGuideWapFallback'),
            },
          ],
        }
      }

      if (form.provider_key === 'wxpay') {
        return {
          summary: t('admin.settings.payment.wxpayGuideSummary'),
          note: t('admin.settings.payment.wxpayGuideNote'),
          items: [
            {
              title: t('admin.settings.payment.wxpayGuideNativeTitle'),
              open: t('admin.settings.payment.wxpayGuideNativeOpen'),
              call: t('admin.settings.payment.wxpayGuideNativeCall'),
              fallback: t('admin.settings.payment.wxpayGuideNativeFallback'),
            },
            {
              title: t('admin.settings.payment.wxpayGuideJsapiTitle'),
              open: t('admin.settings.payment.wxpayGuideJsapiOpen'),
              call: t('admin.settings.payment.wxpayGuideJsapiCall'),
              fallback: t('admin.settings.payment.wxpayGuideJsapiFallback'),
            },
            {
              title: t('admin.settings.payment.wxpayGuideH5Title'),
              open: t('admin.settings.payment.wxpayGuideH5Open'),
              call: t('admin.settings.payment.wxpayGuideH5Call'),
              fallback: t('admin.settings.payment.wxpayGuideH5Fallback'),
            },
          ],
        }
      }

      if (form.provider_key === 'airwallex') {
        return {
          summary: t('admin.settings.payment.airwallexGuideSummary'),
          note: t('admin.settings.payment.airwallexGuideNote'),
          items: [],
        }
      }

      return null
    })

    const limitableTypes = computed(() => {
      // Stripe: single "stripe" entry (one set of shared limits)
      if (form.provider_key === 'stripe') {
        return [{ value: 'stripe', label: 'Stripe' }]
      }
      const selected = form.supported_types.filter(t => t !== 'easypay')
      return selected.map(v => {
        const found = props.allPaymentTypes.find(pt => pt.value === v)
        return found || { value: v, label: v }
      })
    })

    // --- Methods ---
    function isTypeSelected(type: string): boolean {
      return form.supported_types.includes(type)
    }

    function toggleType(type: string) {
      if (form.supported_types.includes(type)) {
        form.supported_types = form.supported_types.filter(t => t !== type)
      } else {
        form.supported_types = [...form.supported_types, type]
      }
    }

    function normalizedEasyPayCustomMethods(): EasyPayCustomMethod[] {
      return easyPayCustomMethods
        .map(method => ({
          type: normalizeEasyPayCustomMethodCode(method.type),
          upstreamType: normalizeEasyPayCustomMethodCode(method.upstreamType),
          displayName: method.displayName.trim(),
        }))
        .filter(method => method.type || method.upstreamType || method.displayName)
    }

    function normalizeEasyPayCustomMethodCode(value: string): string {
      return value.trim().toLowerCase()
    }

    function addEasyPayCustomMethod() {
      easyPayCustomMethods.push({ type: '', upstreamType: '', displayName: '' })
    }

    function removeEasyPayCustomMethod(index: number) {
      easyPayCustomMethods.splice(index, 1)
    }

    function onKeyChange() {
      form.supported_types = [...(PROVIDER_SUPPORTED_TYPES[form.provider_key] || [])]
      form.payment_mode = defaultPaymentMode(form.provider_key)
      clearConfig()
      applyDefaults()
    }

    function clearConfig() {
      Object.keys(config).forEach(k => delete config[k])
      Object.keys(limits).forEach(k => delete limits[k])
      Object.keys(visibleFields).forEach(k => delete visibleFields[k])
      notifyBaseUrl.value = ''
      returnBaseUrl.value = ''
      limitsExpanded.value = false
      easyPayCustomMethods.splice(0, easyPayCustomMethods.length)
    }

    function applyDefaults() {
      for (const f of PROVIDER_CONFIG_FIELDS[form.provider_key] || []) {
        if (f.defaultValue && !config[f.key]) config[f.key] = f.defaultValue
      }
    }

    function getLimitVal(paymentType: string, field: string): string {
      const val = limits[paymentType]?.[field]
      return val && val > 0 ? String(val) : ''
    }

    /** Returns true if any limit field for this payment type has a value */
    function hasAnyLimit(paymentType: string): boolean {
      const l = limits[paymentType]
      if (!l) return false
      return (l.singleMin > 0) || (l.singleMax > 0) || (l.dailyLimit > 0)
    }

    /** Dynamic placeholder: "不限制" if sibling has value, "使用全局配置" if all empty */
    function limitPlaceholder(paymentType: string): string {
      return hasAnyLimit(paymentType)
        ? t('admin.settings.payment.limitsNoLimit')
        : t('admin.settings.payment.limitsUseGlobal')
    }

    function setLimitVal(paymentType: string, field: string, val: string) {
      if (!limits[paymentType]) limits[paymentType] = {}
      const num = Number(val)
      // Empty → clear the field (use global); reject ≤0
      if (val === '' || isNaN(num)) {
        delete limits[paymentType][field]
        return
      }
      if (num <= 0) return
      limits[paymentType][field] = num
    }

    function serializeLimits(): string {
      const result: Record<string, Record<string, number>> = {}
      for (const [pt, fields] of Object.entries(limits)) {
        const clean: Record<string, number> = {}
        for (const [k, v] of Object.entries(fields)) {
          if (v > 0) clean[k] = v
        }
        if (Object.keys(clean).length > 0) result[pt] = clean
      }
      return Object.keys(result).length > 0 ? JSON.stringify(result) : ''
    }

    function handleSave() {
      // Validate required fields
      if (!form.name.trim()) {
        emitValidationError(t('admin.settings.payment.validationNameRequired'))
        return
      }
      if (form.provider_key === 'easypay') {
        const validationError = validateEasyPayCustomMethods()
        if (validationError) {
          emitValidationError(validationError)
          return
        }
        syncEasyPayCustomMethods()
      }
      // Validate required config fields — all non-optional fields must be filled.
      // In edit mode, sensitive fields may be left blank to preserve the stored
      // value (backend merges blanks by preserving the existing secret).
      for (const f of PROVIDER_CONFIG_FIELDS[form.provider_key] || []) {
        if (f.optional) continue
        if (props.editing && f.sensitive) continue
        const val = (config[f.key] || '').trim()
        if (!val) {
          const label = f.label || t(`admin.settings.payment.field_${f.key}`)
          emitValidationError(t('admin.settings.payment.validationFieldRequired', { field: label }))
          return
        }
      }

      const clearableConfigKeys = new Set(
        (PROVIDER_CONFIG_FIELDS[form.provider_key] || [])
          .filter(field => field.clearable)
          .map(field => field.key),
      )
      const filteredConfig: Record<string, string> = {}
      for (const [k, v] of Object.entries(config)) {
        if (!v || !v.trim()) {
          if (clearableConfigKeys.has(k)) {
            filteredConfig[k] = ''
          }
          continue
        }
        filteredConfig[k] = v
      }
      if (form.provider_key === 'easypay') {
        filteredConfig.customMethods = serializeEasyPayCustomMethods(normalizedEasyPayCustomMethods())
      }

      // Inject computed callback URLs (each URL = independent base + fixed path)
      // If base URL is empty, auto-fill with current domain
      const paths = PROVIDER_CALLBACK_PATHS[form.provider_key]
      if (paths) {
        const notifyBase = (notifyBaseUrl.value.trim() || defaultBaseUrl).replace(/\/+$/, '')
        const returnBase = (returnBaseUrl.value.trim() || defaultBaseUrl).replace(/\/+$/, '')
        notifyBaseUrl.value = notifyBase
        returnBaseUrl.value = returnBase
        if (paths.notifyUrl) filteredConfig['notifyUrl'] = notifyBase + paths.notifyUrl
        if (paths.returnUrl) filteredConfig['returnUrl'] = returnBase + paths.returnUrl
      }

      emit('save', {
        provider_key: form.provider_key,
        name: form.name,
        supported_types: form.supported_types,
        enabled: form.enabled,
        payment_mode: supportsPaymentMode.value ? form.payment_mode : '',
        refund_enabled: form.refund_enabled,
        allow_user_refund: form.refund_enabled ? form.allow_user_refund : false,
        config: filteredConfig,
        limits: serializeLimits(),
      })
    }

    function syncEasyPayCustomMethods(): string[] {
      if (form.provider_key !== 'easypay') return []
      const baseTypes = new Set(PROVIDER_SUPPORTED_TYPES.easypay || [])
      const customTypes: string[] = []
      const seen = new Set<string>()
      for (const method of normalizedEasyPayCustomMethods()) {
        if (!method.type || !method.upstreamType) continue
        if (seen.has(method.type)) continue
        seen.add(method.type)
        customTypes.push(method.type)
      }
      form.supported_types = form.supported_types
        .map(type => normalizeEasyPayCustomMethodCode(type))
        .filter(type => baseTypes.has(type) || customTypes.includes(type))
      for (const customType of customTypes) {
        if (!form.supported_types.includes(customType)) {
          form.supported_types.push(customType)
        }
      }
      return customTypes
    }

    function validateEasyPayCustomMethods(): string | null {
      const seen = new Set<string>()
      for (const method of normalizedEasyPayCustomMethods()) {
        const hasAnyValue = Boolean(method.type || method.upstreamType || method.displayName)
        if (!hasAnyValue) continue
        if (!method.type || !method.upstreamType) {
          return t('admin.settings.payment.validationEasyPayCustomMethodRequired')
        }
        if (!/^[a-z0-9_-]+$/.test(method.type)) {
          return t('admin.settings.payment.validationEasyPayCustomMethodTypeInvalid')
        }
        if (!/^[a-z0-9_.-]+$/.test(method.upstreamType)) {
          return t('admin.settings.payment.validationEasyPayCustomMethodUpstreamTypeInvalid')
        }
        if ((PROVIDER_SUPPORTED_TYPES.easypay || []).includes(method.type)) {
          return t('admin.settings.payment.validationEasyPayCustomMethodReserved')
        }
        if (method.type.startsWith('alipay') || method.type.startsWith('wxpay')) {
          return t('admin.settings.payment.validationEasyPayCustomMethodPrefixReserved')
        }
        if (seen.has(method.type)) {
          return t('admin.settings.payment.validationEasyPayCustomMethodDuplicate')
        }
        seen.add(method.type)
      }
      return null
    }

    function emitValidationError(msg: string) {
      // Use a custom event or inject appStore — for now use window alert fallback
      // The parent handles this via the save event validation
      import('@/lib/vueCompatServices').then(m => m.useAppStore().showError(msg))
    }

    // --- Public API for parent to call ---
    function reset(defaultKey: string) {
      form.name = ''
      form.provider_key = defaultKey
      form.supported_types = [...(PROVIDER_SUPPORTED_TYPES[defaultKey] || [])]
      form.enabled = true
      form.payment_mode = defaultPaymentMode(defaultKey)
      form.refund_enabled = false
      form.allow_user_refund = false
      clearConfig()
      applyDefaults()
    }

    function loadProvider(provider: ProviderInstance) {
      form.name = provider.name
      form.provider_key = provider.provider_key
      form.supported_types = Array.isArray(provider.supported_types)
        ? [...provider.supported_types]
        : []
      form.enabled = provider.enabled
      // Coerce to a valid value for this provider. Guards against stale data
      // (e.g. "popup" written by an older client) showing up as an unselected
      // button in the dialog.
      form.payment_mode = isValidPaymentMode(provider.provider_key, provider.payment_mode || '')
        ? (provider.payment_mode || '')
        : defaultPaymentMode(provider.provider_key)
      form.refund_enabled = provider.refund_enabled
      form.allow_user_refund = provider.allow_user_refund
      clearConfig()
      // Pre-fill config from API response. Backend omits sensitive fields entirely,
      // so those inputs stay blank — submitting blank preserves the stored secret.
      if (provider.config) {
        for (const [k, v] of Object.entries(provider.config)) {
          // Skip notifyUrl/returnUrl — they are derived from callbackBaseUrl
          if (k === 'notifyUrl' || k === 'returnUrl') continue
          if (k === 'customMethods' && provider.provider_key === 'easypay') {
            easyPayCustomMethods.push(...parseEasyPayCustomMethods(v))
            continue
          }
          config[k] = v
        }
        // Extract base URLs from existing callback URLs
        const paths = PROVIDER_CALLBACK_PATHS[provider.provider_key]
        if (paths?.notifyUrl && provider.config['notifyUrl']) {
          notifyBaseUrl.value = extractBaseUrl(provider.config['notifyUrl'], paths.notifyUrl)
        }
        if (paths?.returnUrl && provider.config['returnUrl']) {
          returnBaseUrl.value = extractBaseUrl(provider.config['returnUrl'], paths.returnUrl)
        }
      }
      applyDefaults()
      // Parse existing limits
      if (provider.limits) {
        try {
          const parsed = JSON.parse(provider.limits)
          for (const [pt, fields] of Object.entries(parsed as Record<string, Record<string, number>>)) {
            limits[pt] = { ...fields }
          }
          limitsExpanded.value = Object.keys(limits).length > 0
        } catch { /* ignore */ }
      }
    }


    const $expose = { reset, loadProvider }
    return { t, emit, handleSave, form, onKeyChange, toggleType, isTypeSelected, addEasyPayCustomMethod, easyPayCustomMethods, removeEasyPayCustomMethod, config, visibleFields, defaultBaseUrl, getLimitVal, setLimitVal, limitPlaceholder, paymentModeOptions, supportsPaymentMode, availableTypes, paymentGuide, resolvedFields, notifyBaseUrl, callbackPaths, returnBaseUrl, providerWebhookHint, providerWebhookUrl, limitsExpanded, limitableTypes, $expose }
  }, props)
  const { t, emit, handleSave, form, onKeyChange, toggleType, isTypeSelected, addEasyPayCustomMethod, easyPayCustomMethods, removeEasyPayCustomMethod, config, visibleFields, defaultBaseUrl, getLimitVal, setLimitVal, limitPlaceholder, paymentModeOptions, supportsPaymentMode, availableTypes, paymentGuide, resolvedFields, notifyBaseUrl, callbackPaths, returnBaseUrl, providerWebhookHint, providerWebhookUrl, limitsExpanded, limitableTypes } = $s
  useImperativeHandle((props as any).ref, () => $s.$expose, [])
  return (
    <>
      <BaseDialog open={props.show}
              title={props.editing ? t('admin.settings.payment.editProvider') : t('admin.settings.payment.createProvider')}
              width="wide"
              onClose={($event: any) => emit('close')}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" type="button" onClick={($event: any) => emit('close')}>{t('common.cancel')}</button>
                  <button className="btn btn-primary" type="submit" form="provider-form" disabled={props.saving}>{props.saving ? t('common.saving') : t('common.save')}</button>
                </div></Fragment>}>
              <form className="space-y-4" id="provider-form" onSubmit={($event: any) => { $event.preventDefault(); handleSave($event) }}>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="input-label">{t('admin.settings.payment.providerName')}{" "}<span className="text-red-500">*</span></label>
                    <input className="input"
                      type="text"
                      required
                      value={form.name ?? ''}
                      onChange={($event: any) => { form.name = $event.target.value }} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.settings.payment.providerKey')}{" "}<span className="text-red-500">*</span></label>
                    <Select options={(!!props.editing ? props.allKeyOptions : props.enabledKeyOptions) as SelectOption[]}
                      disabled={!!props.editing}
                      onChange={onKeyChange}
                      value={form.provider_key}
                      onChange={(v: any) => { form.provider_key = v }} />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                  <ToggleSwitch label={t('common.enabled')} checked={form.enabled} onToggle={($event: any) => form.enabled = !form.enabled} />
                  <ToggleSwitch label={t('admin.settings.payment.refundEnabled')}
                    checked={form.refund_enabled}
                    onToggle={($event: any) => { form.refund_enabled = !form.refund_enabled; if (!form.refund_enabled) form.allow_user_refund = false }} />
                  {form.refund_enabled ? <ToggleSwitch label={t('admin.settings.payment.allowUserRefund')}
                      checked={form.allow_user_refund}
                      onToggle={($event: any) => form.allow_user_refund = !form.allow_user_refund} /> : null}
                  {supportsPaymentMode.value ? <div className="flex items-center gap-2">
                      <span className="text-xs font-medium surface-muted">{t('admin.settings.payment.paymentMode')}</span>
                      <div className="flex gap-1.5">
                        {vFor(paymentModeOptions.value, (mode) => (<button className={cls([
                      'rounded-lg border px-2.5 py-1 text-xs font-medium transition-all',
                      form.payment_mode === mode.value
                        ? 'border-primary-500 bg-primary-500 text-white shadow-sm'
                        : 'border-[var(--surface-edge)] surface-inset text-gray-600 hover:border-gray-400 hover:surface-hover dark:text-gray-300 dark:hover:border-dark-500',
                    ])}
                            type="button"
                            onClick={($event: any) => form.payment_mode = mode.value}
                            key={mode.value}>{mode.label}</button>))}
                      </div>
                    </div> : null}
                  {availableTypes.value.length > 1 ? <div className="flex items-center gap-2">
                      <span className="text-xs font-medium surface-muted">{t('admin.settings.payment.supportedTypes')}</span>
                      <div className="flex flex-wrap gap-1.5">
                        {vFor(availableTypes.value, (pt) => (<button className={cls([
                      'rounded-lg border px-2.5 py-1 text-xs font-medium transition-all',
                      isTypeSelected(pt.value)
                        ? 'border-primary-500 bg-primary-500 text-white shadow-sm'
                        : 'border-[var(--surface-edge)] surface-inset text-gray-600 hover:border-gray-400 hover:surface-hover dark:text-gray-300 dark:hover:border-dark-500',
                    ])}
                            type="button"
                            onClick={($event: any) => toggleType(pt.value)}
                            key={pt.value}>{pt.label}</button>))}
                      </div>
                    </div> : null}
                </div>
                {form.provider_key === 'easypay' ? <div className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <h5 className="text-sm font-medium text-gray-900 dark:text-white">{t('admin.settings.payment.easypayCustomMethods')}</h5>
                        <p className="mt-1 text-xs surface-muted">{t('admin.settings.payment.easypayCustomMethodsHint')}</p>
                      </div>
                      <button className="btn btn-secondary btn-sm" type="button" onClick={addEasyPayCustomMethod}>{t('admin.settings.payment.addCustomMethod')}</button>
                    </div>
                    {easyPayCustomMethods.length ? <div className="space-y-2">
                        {vFor(easyPayCustomMethods, (method, index) => (<div className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2" key={index}>
                            <div>
                              <label className="text-xs surface-muted">{t('admin.settings.payment.customMethodType')}</label>
                              <input className="input mt-0.5"
                                type="text"
                                placeholder="credit_card"
                                value={method.type ?? ''}
                                onChange={($event: any) => { method.type = $event.target.value }} />
                            </div>
                            <div>
                              <label className="text-xs surface-muted">{t('admin.settings.payment.customMethodUpstreamType')}</label>
                              <input className="input mt-0.5"
                                type="text"
                                placeholder="credit_card"
                                value={method.upstreamType ?? ''}
                                onChange={($event: any) => { method.upstreamType = $event.target.value }} />
                            </div>
                            <div>
                              <label className="text-xs surface-muted">{t('admin.settings.payment.customMethodDisplayName')}</label>
                              <input className="input mt-0.5"
                                type="text"
                                placeholder={t('admin.settings.payment.customMethodDisplayNamePlaceholder')}
                                value={method.displayName ?? ''}
                                onChange={($event: any) => { method.displayName = $event.target.value }} />
                            </div>
                            <button className="rounded-lg border border-red-200 px-2.5 py-2 text-xs font-medium text-red-600 transition-colors hover:bg-red-50/25 dark:border-red-800/60 dark:text-red-300 dark:hover:bg-red-900/20 surface-control"
                              type="button"
                              onClick={($event: any) => removeEasyPayCustomMethod(index)}>{t('common.delete')}</button>
                          </div>))}
                      </div> : null}
                  </div> : null}
                <div className="border-t border-[var(--surface-edge)] pt-4">
                  <div className="mb-3 flex items-center gap-2">
                    <h4 className="text-sm font-semibold text-gray-900 dark:text-white">{t('admin.settings.payment.providerConfig')}</h4>
                    {paymentGuide.value ? <HelpTooltip trigger="click"
                        widthClass="w-80"
                        trigger={<Fragment><button className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-[var(--surface-edge)] text-[11px] font-semibold transition-colors hover:border-primary-500 hover:text-primary-600 dark:hover:border-primary-400 dark:hover:text-primary-400 surface-control surface-muted"
                            type="button"
                            aria-label={t('admin.settings.payment.paymentGuideTrigger')}>{" ? "}</button></Fragment>}>
                        <div className="space-y-3">
                          <p className="font-medium text-white">{paymentGuide.value.summary}</p>
                          {vFor(paymentGuide.value.items, (item) => (<div className="space-y-1.5 border-t border-white/10 pt-2 first:border-t-0 first:pt-0" key={item.title}>
                              <p className="font-medium text-white">{item.title}</p>
                              <p>
                                <span className="text-gray-300">{t('admin.settings.payment.guideOpenLabel')}</span>
                                {item.open}
                              </p>
                              <p>
                                <span className="text-gray-300">{t('admin.settings.payment.guideCallLabel')}</span>
                                {item.call}
                              </p>
                              <p>
                                <span className="text-gray-300">{t('admin.settings.payment.guideFallbackLabel')}</span>
                                {item.fallback}
                              </p>
                            </div>))}
                          {paymentGuide.value.note ? <p className="border-t border-white/10 pt-2 text-[11px] text-gray-300">{paymentGuide.value.note}</p> : null}
                        </div>
                      </HelpTooltip> : null}
                  </div>
                  {paymentGuide.value ? <p className="mb-3 text-xs surface-muted">{paymentGuide.value.summary}</p> : null}
                  <div className="space-y-3">
                    {vFor(resolvedFields.value, (field) => (<div key={field.key}>
                        <label className="input-label">
                          {field.label}
                          {" "}
                          {field.optional ? <span className="text-xs surface-muted">({t('common.optional')})</span> : <span className="text-red-500">{" *"}</span>}
                        </label>
                        {field.sensitive && field.key.toLowerCase().includes('key') && field.key !== 'pkey' ? <textarea className="input font-mono text-xs"
                            rows="3"
                            autoComplete="new-password"
                            data-1p-ignore
                            data-lpignore="true"
                            data-bwignore="true"
                            spellCheck="false"
                            placeholder={props.editing ? t('admin.accounts.leaveEmptyToKeep') : ''}
                            value={config[field.key] ?? ''}
                            onChange={($event: any) => { config[field.key] = $event.target.value }}></textarea> : field.sensitive ? <div className="relative">
                            <input className="input pr-10"
                              type={visibleFields[field.key] ? 'text' : 'password'}
                              autoComplete="new-password"
                              data-1p-ignore
                              data-lpignore="true"
                              data-bwignore="true"
                              spellCheck="false"
                              placeholder={props.editing ? t('admin.accounts.leaveEmptyToKeep') : (field.defaultValue || '')}
                              value={config[field.key] ?? ''}
                              onChange={($event: any) => { config[field.key] = $event.target.value }} />
                            <button className="absolute inset-y-0 right-0 flex items-center pr-3 hover:text-gray-600 dark:hover:text-gray-300 surface-control surface-muted"
                              type="button"
                              onClick={($event: any) => visibleFields[field.key] = !visibleFields[field.key]}>
                              {visibleFields[field.key] ? <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth="2"
                                    d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.878 9.878L3 3m6.878 6.878L21 21"></path>
                                </svg> : <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"></path>
                                  <path strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth="2"
                                    d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"></path>
                                </svg>}
                            </button>
                          </div> : field.options?.length ? <Select options={field.options}
                            searchable={field.options.length > 5}
                            value={config[field.key]}
                            onChange={(v: any) => { config[field.key] = v }} /> : <input className="input"
                            type="text"
                            placeholder={field.defaultValue || ''}
                            value={config[field.key] ?? ''}
                            onChange={($event: any) => { config[field.key] = $event.target.value }} />}
                        {field.hintKey ? <p className="mt-1 text-xs leading-relaxed surface-muted">{t(field.hintKey)}</p> : null}
                      </div>))}
                  </div>
                  {callbackPaths.value ? <div className="mt-4 space-y-3">
                      {callbackPaths.value.notifyUrl ? <div>
                          <label className="input-label">{t('admin.settings.payment.field_notifyUrl')}{" "}<span className="text-red-500">*</span></label>
                          <div className="flex">
                            <input className="input min-w-0 flex-1 !rounded-r-none !border-r-0"
                              type="text"
                              placeholder={defaultBaseUrl}
                              value={notifyBaseUrl.value ?? ''}
                              onChange={($event: any) => { notifyBaseUrl.value = $event.target.value }} />
                            <span className="inline-flex items-center whitespace-nowrap rounded-r-lg border border-[var(--surface-edge)] surface-inset px-3 text-xs surface-muted">{callbackPaths.value.notifyUrl}</span>
                          </div>
                        </div> : null}
                      {callbackPaths.value.returnUrl ? <div>
                          <label className="input-label">{t('admin.settings.payment.field_returnUrl')}{" "}<span className="text-red-500">*</span></label>
                          <div className="flex">
                            <input className="input min-w-0 flex-1 !rounded-r-none !border-r-0"
                              type="text"
                              placeholder={defaultBaseUrl}
                              value={returnBaseUrl.value ?? ''}
                              onChange={($event: any) => { returnBaseUrl.value = $event.target.value }} />
                            <span className="inline-flex items-center whitespace-nowrap rounded-r-lg border border-[var(--surface-edge)] surface-inset px-3 text-xs surface-muted">{callbackPaths.value.returnUrl}</span>
                          </div>
                        </div> : null}
                    </div> : null}
                  {providerWebhookUrl.value ? <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50/[0.15] p-3 dark:border-blue-800/50 dark:bg-blue-900/20">
                      <p className="text-xs text-blue-700 dark:text-blue-300">{t(providerWebhookHint.value)}</p>
                      <code className="mt-1 block break-all rounded bg-blue-100/[0.15] px-2 py-1 text-xs text-blue-800 dark:bg-blue-900/40 dark:text-blue-200">{providerWebhookUrl.value}</code>
                      {form.provider_key === 'stripe' ? <p className="mt-2 text-xs leading-relaxed text-blue-700 dark:text-blue-300">
                          {t('admin.settings.payment.stripeWebhookApiVersionHint', { version: STRIPE_SDK_API_VERSION })}
                        </p> : null}
                    </div> : null}
                </div>
                {limitableTypes.value.length ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <button className="flex w-full items-center justify-between surface-control"
                      type="button"
                      onClick={($event: any) => limitsExpanded.value = !limitsExpanded.value}>
                      <h4 className="text-sm font-semibold text-gray-900 dark:text-white">{t('admin.settings.payment.limitsTitle')}</h4>
                      <svg className={cls(['h-4 w-4 text-gray-400 transition-transform', limitsExpanded.value && 'rotate-180'])}
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"></path>
                      </svg>
                    </button>
                    <div className="mt-3 space-y-3" style={sty({ display: (limitsExpanded.value) ? undefined : 'none' })}>
                      {vFor(limitableTypes.value, (lt) => (<div className="rounded-lg border border-[var(--surface-edge)] p-3" key={lt.value}>
                          <p className="mb-2 text-xs font-medium surface-muted">{lt.label}</p>
                          <div className="grid grid-cols-3 gap-3">
                            <div>
                              <label className="text-xs surface-muted">{t('admin.settings.payment.limitSingleMin')}</label>
                              <input className="input mt-0.5"
                                type="number"
                                value={getLimitVal(lt.value, 'singleMin')}
                                onInput={($event: any) => setLimitVal(lt.value, 'singleMin', ($event.target as HTMLInputElement).value)}
                                min="1"
                                step="0.01"
                                placeholder={limitPlaceholder(lt.value)} />
                            </div>
                            <div>
                              <label className="text-xs surface-muted">{t('admin.settings.payment.limitSingleMax')}</label>
                              <input className="input mt-0.5"
                                type="number"
                                value={getLimitVal(lt.value, 'singleMax')}
                                onInput={($event: any) => setLimitVal(lt.value, 'singleMax', ($event.target as HTMLInputElement).value)}
                                min="1"
                                step="0.01"
                                placeholder={limitPlaceholder(lt.value)} />
                            </div>
                            <div>
                              <label className="text-xs surface-muted">{t('admin.settings.payment.limitDaily')}</label>
                              <input className="input mt-0.5"
                                type="number"
                                value={getLimitVal(lt.value, 'dailyLimit')}
                                onInput={($event: any) => setLimitVal(lt.value, 'dailyLimit', ($event.target as HTMLInputElement).value)}
                                min="1"
                                step="0.01"
                                placeholder={limitPlaceholder(lt.value)} />
                            </div>
                          </div>
                        </div>))}
                      <p className="text-xs surface-muted">{t('admin.settings.payment.limitsHint')}</p>
                    </div>
                  </div> : null}
              </form>
            </BaseDialog>
    </>
  )
}
