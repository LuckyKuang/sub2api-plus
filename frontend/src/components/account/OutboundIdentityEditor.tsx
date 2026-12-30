/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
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
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const [preview, setPreview] = useState<ResolvedIdentity | undefined>(undefined)
  const [error, setError] = useState('')
  const [declarations, setDeclarations] = useState<PresetDeclarations[]>([])
  const [policies, setPolicies] = useState<IdentityAccountPolicy[]>([])
  const [policyError, setPolicyError] = useState(false)
  const declarationsRequested = useRef(false)
  const generation = useRef(0)

  const policy = policies.find(item => item.key === `${props.platform}:${props.accountType}`)
  const effectivePreset = props.modelValue?.preset || preview?.preset || policy?.native_preset || ''
  const isVersionlessSelection = !!effectivePreset && versionlessIdentityPresets.includes(effectivePreset)
  const visible = !!props.platform && props.platform !== 'composite' && (props.platform !== 'openai' || ['apikey', 'upstream'].includes(props.accountType))
  // The backend declares which headers each preset renders and which of them
  // accept an account value, so this editor never hard-codes a preset's block.
  const presetDeclarations = declarations.find(item => item.preset === effectivePreset)?.headers ?? []
  const runtimeHeaders: IdentityDeclaration[] = (!visible || (props.platform === 'openai' && effectivePreset === 'codex'))
    ? []
    : presetDeclarations.filter(header => header.editable)

  function setLanguage(value: string) {
    const current = { ...(props.modelValue ?? { preset: effectivePreset }) }
    if (value) current.language = value
    else delete current.language
    emit('update:modelValue', current)
  }
  function setTimezone(value: string) {
    const current = { ...(props.modelValue ?? { preset: effectivePreset }) }
    if (value) current.timezone = value
    else delete current.timezone
    emit('update:modelValue', current)
  }
  function selectPreset(preset: string) { emit('update:modelValue', preset ? { preset: preset as IdentityPreset } : null) }
  function update(field: 'user_agent' | 'version', value: string) { emit('update:modelValue', { ...(props.modelValue ?? { preset: effectivePreset }), [field]: value }) }
  // Setting a runtime declaration makes the preset explicit, because the value is
  // only meaningful for that preset's declaration block.
  function setHeader(name: string, value: string) {
    const current = props.modelValue ?? { preset: effectivePreset }
    const headers = { ...(current.headers ?? {}) }
    const trimmed = value.trim()
    if (trimmed) headers[name] = trimmed
    else delete headers[name]
    emit('update:modelValue', { ...current, preset: current.preset || effectivePreset, headers: Object.keys(headers).length ? headers : undefined })
  }

  // The declaration registry is a preset -> headers map owned by the backend, so
  // the editor loads it once per mount and reuses it for every platform change.
  useEffect(() => {
    if (!visible || declarationsRequested.current) return
    declarationsRequested.current = true
    void (async () => {
      try {
        const view = await getOutboundIdentity()
        setDeclarations(Array.isArray(view?.declarations) ? view.declarations : [])
        setPolicies(Array.isArray(view?.account_policies) ? view.account_policies : [])
        setPolicyError(false)
      } catch {
        declarationsRequested.current = false
        setPolicyError(true)
      }
    })()
  }, [visible])

  useEffect(() => {
    const current = ++generation.current
    setPreview(undefined)
    setError('')
    if (!visible) return
    const { platform, accountType, modelValue, codexUserAgent } = props
    const timer = setTimeout(async () => {
      try {
        const result = platform === 'openai' && codexUserAgent
          ? await previewOutboundIdentity(platform, accountType, modelValue || undefined, codexUserAgent)
          : await previewOutboundIdentity(platform, accountType, modelValue || undefined)
        if (current === generation.current) { setPreview({ ...result, headers: result?.headers ?? {} }); setError('') }
      } catch { if (current === generation.current) setError(tRef.current('admin.settings.outboundIdentity.previewFailed')) }
    }, 250)
    return () => {
      generation.current += 1
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.platform, props.accountType, props.modelValue, props.codexUserAgent, visible])

  const policyStateRef = useRef({ modelValue: props.modelValue, policy })
  policyStateRef.current = { modelValue: props.modelValue, policy }
  const skipPolicyReset = useRef(true)
  useEffect(() => {
    if (skipPolicyReset.current) { skipPolicyReset.current = false; return }
    const { modelValue, policy: currentPolicy } = policyStateRef.current
    if (modelValue && currentPolicy && !currentPolicy.allowed_presets.includes(modelValue.preset as IdentityPreset)) emit('update:modelValue', null)
  }, [props.platform, props.accountType, emit])

  return (
    <>
      {visible ? <section className="space-y-3 rounded-lg border border-[var(--surface-edge)] p-4">
        <h3 className="text-sm font-semibold">{t('admin.settings.outboundIdentity.title')}</h3>
        {!policy && !policyError ? <p className="text-xs surface-muted">{t('common.loading')}</p> : null}
        {policyError ? <p className="text-xs text-red-600" role="alert">{t('admin.settings.outboundIdentity.loadFailed')}</p> : null}
        {policy ? <Fragment>{policy.allow_default_mapping ? <Select value={props.modelValue?.preset || ''}
          searchable={false}
          ariaLabel={t('admin.settings.outboundIdentity.title')}
          options={[{ value: '', label: t('admin.settings.outboundIdentity.inherit') }, ...policy.allowed_presets.map(preset => ({ value: preset, label: identityNames[preset] }))]}
          onChange={v => selectPreset(String(v || ''))} /> : <p className="text-sm" data-testid="fixed-identity-family">
          {t('admin.settings.outboundIdentity.fixedClient', { client: identityNames[policy.native_preset] })}
        </p>}{props.modelValue ? <button className="text-xs text-primary-600 surface-control" type="button" onClick={() => selectPreset('')}>{t('admin.settings.outboundIdentity.inherit')}</button> : null}{isVersionlessSelection ? <p className="text-xs surface-muted">{t('admin.settings.outboundIdentity.versionlessHint')}</p> : effectivePreset === 'minimax_apikey' ? <p className="text-xs surface-muted">{t('admin.settings.outboundIdentity.pinnedSdkHint')}</p> : !(props.platform === 'openai' && effectivePreset === 'codex') ? <Fragment><input className="input font-mono"
          value={props.modelValue?.version ?? ''}
          aria-label={t('admin.settings.outboundIdentity.version')}
          placeholder={t('admin.settings.outboundIdentity.version')}
          onInput={($event: any) => update('version', ($event.target as HTMLInputElement).value)} /><details>
          <summary className="cursor-pointer text-sm">{t('admin.settings.outboundIdentity.advanced')}</summary>
          <input className="input mt-2 font-mono text-sm"
            value={props.modelValue?.user_agent ?? ''}
            placeholder="User-Agent"
            onInput={($event: any) => update('user_agent', ($event.target as HTMLInputElement).value)} />
        </details></Fragment> : null}{effectivePreset === 'deepseek' ? <label className="block text-xs">
          {t('admin.settings.outboundIdentity.language')}
          {" "}
          <IdentityRuntimeField name="language"
            modelValue={props.modelValue?.language}
            fallback={preview?.language || 'zh-CN'}
            onUpdateModelValue={setLanguage} />
        </label> : null}{hasIdentityTimezone(effectivePreset) ? <label className="block text-xs">
          {t('admin.settings.outboundIdentity.timezone')}
          {" "}
          <IdentityRuntimeField name="timezone"
            modelValue={props.modelValue?.timezone}
            fallback={preview?.timezone || 'UTC'}
            onUpdateModelValue={setTimezone} />
        </label> : null}<IdentityEnvironmentSummary declarations={presetDeclarations} />{runtimeHeaders.length ? <div className="space-y-2" data-testid="outbound-identity-account-runtime-headers">
          <div>
            <p className="text-xs surface-muted">{t('admin.settings.outboundIdentity.runtimeHeaders')}</p>
            <p className="text-xs surface-muted">{t('admin.settings.outboundIdentity.runtimeHeadersAccountHint')}</p>
          </div>
          {runtimeHeaders.map((header) => (<label className="block text-xs" key={header.name}>
            <span className="font-mono surface-muted">{header.name}</span>
            <IdentityRuntimeField className="mt-1"
              modelValue={props.modelValue?.headers?.[header.name]}
              fallback={preview?.headers[header.name] || header.value || header.builtin}
              name={header.name}
              onUpdateModelValue={($event: any) => setHeader(header.name, $event)} />
          </label>))}
        </div> : null}</Fragment> : null}
        {error ? <p className="text-xs text-red-600" role="alert">{error}</p> : preview ? <div className="space-y-1 text-xs surface-muted">
          <p>
            {t('admin.settings.outboundIdentity.effectiveAccount')}
            {" · "}
            {identityNames[preview.preset]}
            {" · "}
            {t(`admin.settings.outboundIdentity.sources.${preview.source}`)}
          </p>
          <dl className="grid gap-1 sm:grid-cols-[auto_1fr]" data-testid="outbound-identity-account-headers">
            {Object.entries(preview.headers).map(([name, value]) => (<Fragment key={name}><dt className="font-mono text-gray-500">{name}</dt><dd className="break-all font-mono">{value}</dd></Fragment>))}
          </dl>
        </div> : null}
      </section> : null}
    </>
  )
}
