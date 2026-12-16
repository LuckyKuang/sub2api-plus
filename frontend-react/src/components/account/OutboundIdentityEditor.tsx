/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/account/OutboundIdentityEditor.vue
import { useSetup, ref, computed, watch, onBeforeUnmount, useI18n, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { hasIdentityTimezone, getOutboundIdentity, identityNames, versionlessIdentityPresets, previewOutboundIdentity, type IdentityAccountPolicy, type IdentityDeclaration, type IdentityPreset, type IdentitySelection, type PresetDeclarations, type ResolvedIdentity } from '@/api/admin/outboundIdentity'
import { Select } from '@/components/common/Select'
import IdentityRuntimeField from '@/components/account/IdentityRuntimeField'
import IdentityEnvironmentSummary from '@/components/account/IdentityEnvironmentSummary'

interface Props { platform: string; accountType: string; modelValue?: IdentitySelection | null; codexUserAgent?: string 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OutboundIdentityEditor(props: Props) {
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
    const { t } = useI18n()
    const preview = ref<ResolvedIdentity>()
    const error = ref('')
    const declarations = ref<PresetDeclarations[]>([])
    const policies = ref<IdentityAccountPolicy[]>([])
    const policyError = ref(false)
    const policy = computed(() => policies.value.find(item => item.key === `${props.platform}:${props.accountType}`))
    const effectivePreset = computed(() => props.modelValue?.preset || preview.value?.preset || policy.value?.native_preset || '')
    const isVersionlessSelection = computed(() => {
      const preset = effectivePreset.value
      return !!preset && versionlessIdentityPresets.includes(preset)
    })
    const visible = computed(() => props.platform && props.platform !== 'composite' && (props.platform !== 'openai' || ['apikey', 'upstream'].includes(props.accountType)))
    // The backend declares which headers each preset renders and which of them
    // accept an account value, so this editor never hard-codes a preset's block.
    const presetDeclarations = computed(() => declarations.value.find(item => item.preset === effectivePreset.value)?.headers ?? [])
    const runtimeHeaders = computed<IdentityDeclaration[]>(() => {
      if (!visible.value || (props.platform === 'openai' && effectivePreset.value === 'codex')) return []
      return presetDeclarations.value.filter(header => header.editable)
    })
    function setLanguage(value: string) {
      const current = { ...(props.modelValue ?? { preset: effectivePreset.value }) }
      if (value) current.language = value
      else delete current.language
      emit('update:modelValue', current)
    }
    function setTimezone(value: string) {
      const current = { ...(props.modelValue ?? { preset: effectivePreset.value }) }
      if (value) current.timezone = value
      else delete current.timezone
      emit('update:modelValue', current)
    }
    function selectPreset(preset: string) { emit('update:modelValue', preset ? { preset: preset as IdentityPreset } : null) }
    function update(field: 'user_agent' | 'version', value: string) { emit('update:modelValue', { ...(props.modelValue ?? { preset: effectivePreset.value }), [field]: value }) }
    // Setting a runtime declaration makes the preset explicit, because the value is
    // only meaningful for that preset's declaration block.
    function setHeader(name: string, value: string) {
      const current = props.modelValue ?? { preset: effectivePreset.value }
      const headers = { ...(current.headers ?? {}) }
      const trimmed = value.trim()
      if (trimmed) headers[name] = trimmed
      else delete headers[name]
      emit('update:modelValue', { ...current, preset: current.preset || effectivePreset.value, headers: Object.keys(headers).length ? headers : undefined })
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    let generation = 0
    // The declaration registry is a preset -> headers map owned by the backend, so
    // the editor loads it once per mount and reuses it for every platform change.
    let declarationsRequested = false
    watch(visible, async (isVisible) => {
      if (!isVisible || declarationsRequested) return
      declarationsRequested = true
      try {
        const view = await getOutboundIdentity()
        declarations.value = Array.isArray(view?.declarations) ? view.declarations : []
        policies.value = Array.isArray(view?.account_policies) ? view.account_policies : []
        policyError.value = false
      } catch { declarationsRequested = false; policyError.value = true }
    }, { immediate: true })
    watch(() => [props.platform, props.accountType, props.modelValue, props.codexUserAgent] as const, () => {
      const current = ++generation
      clearTimeout(timer)
      preview.value = undefined
      error.value = ''
      if (!visible.value) return
      timer = setTimeout(async () => {
        try {
          const result = props.platform === 'openai' && props.codexUserAgent
            ? await previewOutboundIdentity(props.platform, props.accountType, props.modelValue || undefined, props.codexUserAgent)
            : await previewOutboundIdentity(props.platform, props.accountType, props.modelValue || undefined)
          if (current === generation) { preview.value = { ...result, headers: result?.headers ?? {} }; error.value = '' }
        } catch { if (current === generation) error.value = t('admin.settings.outboundIdentity.previewFailed') }
      }, 250)
    }, { immediate: true, deep: true })
    onBeforeUnmount(() => { ++generation; clearTimeout(timer) })
    watch(() => [props.platform, props.accountType], () => { if (props.modelValue && policy.value && !policy.value.allowed_presets.includes(props.modelValue.preset as IdentityPreset)) selectPreset('') }, { flush: 'sync' })

    return { t, selectPreset, update, setLanguage, setTimezone, setHeader, policy, policyError, isVersionlessSelection, effectivePreset, preview, presetDeclarations, runtimeHeaders, error, visible }
  }, props)
  const { t, selectPreset, update, setLanguage, setTimezone, setHeader, policy, policyError, isVersionlessSelection, effectivePreset, preview, presetDeclarations, runtimeHeaders, error, visible } = $s
  return (
    <>
      {visible.value ? <section className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4">
                <h3 className="text-sm font-semibold">{t('admin.settings.outboundIdentity.title')}</h3>
                {!policy.value && !policyError.value ? <p className="text-xs surface-muted">{t('common.loading')}</p> : null}
                {policyError.value ? <p className="text-xs text-red-600" role="alert">{t('admin.settings.outboundIdentity.loadFailed')}</p> : null}
                {policy.value ? <Fragment>{policy.value.allow_default_mapping ? <Select modelValue={props.modelValue?.preset || ''}
                        searchable={false}
                        aria-label={t('admin.settings.outboundIdentity.title')}
                        options={[{ value: '', label: t('admin.settings.outboundIdentity.inherit') }, ...policy.value.allowed_presets.map(preset => ({ value: preset, label: identityNames[preset] }))]}
                        onUpdateModelValue={($event: any) => selectPreset(String($event || ''))} /> : <p className="text-sm" data-testid="fixed-identity-family">
                        {t('admin.settings.outboundIdentity.fixedClient', { client: identityNames[policy.value.native_preset] })}
                      </p>}{props.modelValue ? <button className="text-xs text-primary-600 surface-control" type="button" onClick={($event: any) => selectPreset('')}>{t('admin.settings.outboundIdentity.inherit')}</button> : null}{isVersionlessSelection.value ? <p className="text-xs surface-muted">{t('admin.settings.outboundIdentity.versionlessHint')}</p> : effectivePreset.value === 'minimax_apikey' ? <p className="text-xs surface-muted">{t('admin.settings.outboundIdentity.pinnedSdkHint')}</p> : !(props.platform === 'openai' && effectivePreset.value === 'codex') ? <Fragment><input className="input font-mono"
                          value={props.modelValue?.version}
                          aria-label={t('admin.settings.outboundIdentity.version')}
                          placeholder={t('admin.settings.outboundIdentity.version')}
                          onInput={($event: any) => update('version', ($event.target as HTMLInputElement).value)} /><details>
                          <summary className="cursor-pointer text-sm">{t('admin.settings.outboundIdentity.advanced')}</summary>
                          <input className="input mt-2 font-mono text-sm"
                            value={props.modelValue?.user_agent}
                            placeholder="User-Agent"
                            onInput={($event: any) => update('user_agent', ($event.target as HTMLInputElement).value)} />
                        </details></Fragment> : null}{effectivePreset.value === 'deepseek' ? <label className="block text-xs">
                        {t('admin.settings.outboundIdentity.language')}
                        {" "}
                        <IdentityRuntimeField name="language"
                          modelValue={props.modelValue?.language}
                          fallback={preview.value?.language || 'zh-CN'}
                          onUpdateModelValue={setLanguage} />
                      </label> : null}{hasIdentityTimezone(effectivePreset.value) ? <label className="block text-xs">
                        {t('admin.settings.outboundIdentity.timezone')}
                        {" "}
                        <IdentityRuntimeField name="timezone"
                          modelValue={props.modelValue?.timezone}
                          fallback={preview.value?.timezone || 'UTC'}
                          onUpdateModelValue={setTimezone} />
                      </label> : null}<IdentityEnvironmentSummary declarations={presetDeclarations.value} />{runtimeHeaders.value.length ? <div className="space-y-2" data-testid="outbound-identity-account-runtime-headers">
                        <div>
                          <p className="text-xs surface-muted">{t('admin.settings.outboundIdentity.runtimeHeaders')}</p>
                          <p className="text-xs surface-muted">{t('admin.settings.outboundIdentity.runtimeHeadersAccountHint')}</p>
                        </div>
                        {vFor(runtimeHeaders.value, (header) => (<label className="block text-xs" key={header.name}>
                            <span className="font-mono surface-muted">{header.name}</span>
                            <IdentityRuntimeField className="mt-1"
                              modelValue={props.modelValue?.headers?.[header.name]}
                              fallback={preview.value?.headers[header.name] || header.value || header.builtin}
                              name={header.name}
                              onUpdateModelValue={($event: any) => setHeader(header.name, $event)} />
                          </label>))}
                      </div> : null}</Fragment> : null}
                {error.value ? <p className="text-xs text-red-600" role="alert">{error.value}</p> : preview.value ? <div className="space-y-1 text-xs surface-muted">
                    <p>
                      {t('admin.settings.outboundIdentity.effectiveAccount')}
                      {" · "}
                      {identityNames[preview.value.preset]}
                      {" · "}
                      {t(`admin.settings.outboundIdentity.sources.${preview.value.source}`)}
                    </p>
                    <dl className="grid gap-1 sm:grid-cols-[auto_1fr]" data-testid="outbound-identity-account-headers">
                      {vFor(preview.value.headers, (value, name) => (<Fragment key={name}><dt className="font-mono text-gray-500">{name}</dt><dd className="break-all font-mono">{value}</dd></Fragment>))}
                    </dl>
                  </div> : null}
              </section> : null}
    </>
  )
}
