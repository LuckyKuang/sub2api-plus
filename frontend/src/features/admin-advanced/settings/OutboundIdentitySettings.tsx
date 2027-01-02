/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { hasIdentityTimezone, getOutboundIdentity, updateOutboundIdentity, identityNames, identityPresets, versionlessIdentityPresets, type IdentityDeclaration, type IdentityPreset, type IdentitySelection, type OutboundIdentityView } from '@/api/admin/outboundIdentity'
import IdentityRuntimeField from '@/components/account/IdentityRuntimeField'
import IdentityEnvironmentSummary from '@/components/account/IdentityEnvironmentSummary'
import { Select } from '@/components/common/Select'

export function identityPayload(
  saved: Record<string, any>,
  profiles: Record<string, IdentitySelection>,
  defaults: Record<string, IdentityPreset | ''>,
  runtime: Record<string, Record<string, string>>,
) {
  const savedProfiles = saved.profiles ?? {}
  const nextProfiles: Record<string, IdentitySelection> = { ...savedProfiles }
  for (const [preset, selection] of Object.entries(profiles)) {
    if (preset === 'codex') continue
    if (!selection.user_agent?.trim() && !selection.version?.trim() && !selection.timezone && !selection.language) continue
    nextProfiles[preset] = { ...savedProfiles[preset], ...selection }
  }

  const nextDefaults = { ...(saved.defaults ?? {}) }
  for (const [mapping, preset] of Object.entries(defaults)) {
    if (preset) nextDefaults[mapping] = preset
    else delete nextDefaults[mapping]
  }

  const savedRuntime = saved.runtime ?? {}
  const nextRuntime: Record<string, Record<string, string>> = { ...savedRuntime }
  for (const preset of identityPresets) {
    const values = runtime[preset]
    if (values && Object.keys(values).length) nextRuntime[preset] = { ...savedRuntime[preset], ...values }
    else delete nextRuntime[preset]
  }

  return { ...saved, profiles: nextProfiles, defaults: nextDefaults, runtime: nextRuntime }
}

export default function OutboundIdentitySettings(props: any) {
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t

  const identityGroups = identityPresets.filter(preset => preset !== 'minimax_apikey').map(preset => ({
    key: preset, label: preset === 'minimax' ? 'MiniMax Code' : identityNames[preset],
    presets: preset === 'minimax' ? ['minimax', 'minimax_apikey'] as IdentityPreset[] : [preset]
  }))
  const domesticPresets: IdentityPreset[] = ['deepseek', 'kimi', 'zcode', 'stepfun']
  const [view, setView] = useState<OutboundIdentityView | undefined>(undefined)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [profiles, setProfiles] = useState<Record<IdentityPreset, IdentitySelection>>(
    () => Object.fromEntries(identityPresets.map(preset => [preset, { preset, user_agent: '', version: '' }])) as Record<IdentityPreset, IdentitySelection>
  )
  // Operator values for each preset's runtime declarations. An empty entry means
  // "use the built-in value the official client's own host resolution produces".
  const [runtime, setRuntimeState] = useState<Record<IdentityPreset, Record<string, string>>>(
    () => Object.fromEntries(identityPresets.map(preset => [preset, {}])) as Record<IdentityPreset, Record<string, string>>
  )
  const [defaults, setDefaults] = useState<Record<string, IdentityPreset | ''>>({})
  const [savedForm, setSavedForm] = useState('')

  const viewRef = useRef(view)
  viewRef.current = view
  const profilesRef = useRef(profiles)
  profilesRef.current = profiles
  const runtimeRef = useRef(runtime)
  runtimeRef.current = runtime
  const defaultsRef = useRef(defaults)
  defaultsRef.current = defaults
  const savedFormRef = useRef(savedForm)
  savedFormRef.current = savedForm

  const mappings = view?.account_policies.filter(policy => policy.allow_default_mapping) ?? []
  const platformNames: Record<string, string> = { openai: 'OpenAI-compatible', anthropic: 'Anthropic', gemini: 'Gemini', grok: 'Grok', antigravity: 'Antigravity', typesafe: 'TypeSafe / Jev', opencode_go: 'OpenCode Go', cline: 'Cline', command_code: 'Command Code' }
  function mappingLabel(key: string) {
    const [platform, type] = key.split(':')
    return `${platformNames[platform] || platform} · ${type === 'apikey' ? 'API Key' : 'Upstream'}`
  }
  const effective = (preset: IdentityPreset) => view?.effective.find(item => item.preset === preset)
  const wireProfiles = (preset: IdentityPreset) => view?.wire_profiles?.filter(item => item.preset === preset) ?? []
  const controlIdentity = (preset: IdentityPreset) => view?.control_plane?.find(item => item.preset === preset)
  const builtin = (preset: IdentityPreset) => view?.presets.find(item => item.preset === preset)
  const isVersionless = (preset: IdentityPreset) => versionlessIdentityPresets.includes(preset)
  const sourceLabel = (source?: string) => t(`admin.settings.outboundIdentity.sources.${source || 'compiled_default'}`)
  // The backend declares which headers a preset renders and which of them accept
  // a configured value, so this page never hard-codes a preset's header block.
  const presetDeclarations = (preset: IdentityPreset) => view?.declarations?.find(item => item.preset === preset)?.headers ?? []
  const runtimeHeaders = (preset: IdentityPreset): IdentityDeclaration[] =>
    presetDeclarations(preset).filter(header => header.editable)

  function updateProfile(preset: IdentityPreset, patch: Partial<IdentitySelection>) {
    setProfiles(prev => ({ ...prev, [preset]: { ...prev[preset], ...patch } }))
  }
  function setTimezone(preset: IdentityPreset, value: string) {
    setProfiles(prev => {
      const next = { ...prev[preset] }
      if (value) next.timezone = value
      else delete next.timezone
      return { ...prev, [preset]: next }
    })
  }

  function setLanguage(preset: IdentityPreset, value: string) {
    setProfiles(prev => {
      const next = { ...prev[preset] }
      if (value) next.language = value
      else delete next.language
      return { ...prev, [preset]: next }
    })
  }
  function setRuntime(preset: IdentityPreset, name: string, value: string) {
    setRuntimeState(prev => {
      const current = { ...(prev[preset] ?? {}) }
      const trimmed = value.trim()
      if (trimmed) current[name] = trimmed
      else delete current[name]
      return { ...prev, [preset]: current }
    })
  }
  const formSettings = () => identityPayload(viewRef.current?.settings ?? {}, profiles, defaults, runtime)
  const isDirty = !!view && JSON.stringify(formSettings()) !== savedForm
  const isDirtyRef = useRef(isDirty)
  isDirtyRef.current = isDirty

  const refresh = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const updated = await getOutboundIdentity()
      // A settings save also refreshes Codex's effective identity. Preserve any
      // edits made while that request was in flight.
      const dirty = isDirtyRef.current
      let nextProfiles = profilesRef.current
      let nextRuntime = runtimeRef.current
      let nextDefaults = defaultsRef.current
      if (!dirty) {
        nextProfiles = {} as Record<IdentityPreset, IdentitySelection>
        nextRuntime = {} as Record<IdentityPreset, Record<string, string>>
        for (const preset of identityPresets) {
          // API profiles may include runtime overrides. Present them in the same
          // editable fields and save one global runtime map, preserving their value.
          const { headers, ...profile } = updated.settings.profiles?.[preset] ?? {}
          nextProfiles[preset] = { preset, user_agent: '', version: '', ...profile }
          const values: Record<string, string> = {}
          Object.assign(values, updated.settings.runtime?.[preset], headers)
          nextRuntime[preset] = values
        }
        nextDefaults = {}
        Object.assign(nextDefaults, updated.settings.defaults)
        for (const mapping of updated.account_policies.filter(policy => policy.allow_default_mapping)) nextDefaults[mapping.key] ||= ''
        setProfiles(nextProfiles)
        setRuntimeState(nextRuntime)
        setDefaults(nextDefaults)
      }
      setView(updated)
      // The saved baseline is computed against the freshly loaded view, because a
      // preserved versionless profile is derived from the server's saved settings.
      if (!dirty) setSavedForm(JSON.stringify(identityPayload(updated.settings ?? {}, nextProfiles, nextDefaults, nextRuntime)))
    } catch {
      setError(tRef.current('admin.settings.outboundIdentity.loadFailed'))
    } finally { setLoading(false) }
  }, [])

  const save = useCallback(async () => {
    const currentView = viewRef.current
    if (!currentView) throw new Error(tRef.current('admin.settings.outboundIdentity.loadFailed'))
    const settings = identityPayload(currentView.settings ?? {}, profilesRef.current, defaultsRef.current, runtimeRef.current)
    const currentSaved = savedFormRef.current
    if (JSON.stringify(settings) === currentSaved) return
    const submittedForm = JSON.stringify(settings)
    const updated = await updateOutboundIdentity(settings)
    setView(updated)
    setSavedForm(submittedForm)
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useImperativeHandle((props as any).ref, () => ({
    save,
    refresh,
    get isDirty() { return isDirtyRef.current }
  }), [save, refresh])

  return (
    <>
      <div className={cls("space-y-6", props.className)} data-testid="outbound-identity-settings">
        <header className="card page-head-card">
          <div className="page-head-copy">
            <h2 className="page-head-title">{t('admin.settings.outboundIdentity.title')}</h2>
            <p className="page-head-desc">{t('admin.settings.outboundIdentity.description')}</p>
          </div>
        </header>
        {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
        {loading ? <p className="text-sm surface-muted">{t('common.loading')}</p> : null}
        {view ? <Fragment>{identityGroups.map((group) => (<section className="card workspace-shell" data-identity-group={group.key} key={group.key}>
          <div className="section-head"><div className="card-header-stack"><h3 className="text-base font-semibold">{group.label}</h3>
          {group.key === 'minimax' ? <p className="text-sm surface-muted">{t('admin.settings.outboundIdentity.minimaxModesHint')}</p> : null}</div></div>
          <div className="section-body space-y-4">
          <div className={cls("grid gap-6", group.presets.length > 1 ? 'xl:grid-cols-2' : '')}>
            {group.presets.map((preset) => (<div className="space-y-4" data-identity-preset={preset} key={preset}>
              {group.presets.length > 1 ? <h4 className="font-medium">{preset === 'minimax' ? 'OAuth' : 'API Key'}</h4> : null}
              {domesticPresets.includes(preset) ? <p className="text-sm surface-muted" data-testid="outbound-identity-auth-scope">{t('admin.settings.outboundIdentity.oauthApiKeyScope')}</p> : null}
              <div className="surface-subcard p-4 text-sm">
                <p className="mb-2 surface-muted">{t('admin.settings.outboundIdentity.effectiveGlobal')}</p>
                <dl className="grid gap-2 sm:grid-cols-[auto_1fr]">
                  <dt>User-Agent</dt>
                  <dd className="break-all font-mono">{effective(preset)?.user_agent}</dd>
                  <dt>{t('admin.settings.outboundIdentity.client')}</dt>
                  <dd className="font-mono">{effective(preset)?.originator}</dd>
                  <dt>{t('admin.settings.outboundIdentity.version')}</dt>
                  <dd className="font-mono">
                    {effective(preset)?.version ? <Fragment>{effective(preset)?.version}</Fragment> : <span className="surface-muted">{t('admin.settings.outboundIdentity.versionNotDeclared')}</span>}
                  </dd>
                  <dt>{t('admin.settings.outboundIdentity.source')}</dt>
                  <dd>{sourceLabel(effective(preset)?.source)}</dd>
                </dl>
                <div className="mt-3">
                  <p className="mb-1 surface-muted">{t('admin.settings.outboundIdentity.headers')}</p>
                  <dl className="grid gap-1 sm:grid-cols-[auto_1fr]" data-testid="outbound-identity-headers">
                    {Object.entries(effective(preset)?.headers ?? {}).map(([name, value]) => (<Fragment key={name}><dt className="font-mono text-xs surface-muted">{name}</dt><dd className="break-all font-mono text-xs">{value === '' ? t('admin.settings.outboundIdentity.emptyOfficialValue') : value}</dd></Fragment>))}
                  </dl>
                </div>
              </div>
              {wireProfiles(preset).map((wire) => (<div className="rounded-lg surface-inset p-4 text-sm" key={wire.protocol}>
                <p className="mb-2 surface-muted">
                  {wire.protocol === 'grok_media' ? t('admin.settings.outboundIdentity.grokMedia') : wire.protocol}
                  {" · "}
                  {t('admin.settings.outboundIdentity.headers')}
                </p>
                <dl className="grid gap-1 sm:grid-cols-[auto_1fr]" data-testid="outbound-identity-wire-headers">
                  {Object.entries(wire.headers ?? {}).map(([name, value]) => (<Fragment key={name}><dt className="font-mono text-xs surface-muted">{name}</dt><dd className="break-all font-mono text-xs">{value === '' ? t('admin.settings.outboundIdentity.emptyOfficialValue') : value}</dd></Fragment>))}
                </dl>
              </div>))}
              {controlIdentity(preset) ? <div className="surface-subcard p-4 text-sm">
                <p className="mb-2 surface-muted">{t('admin.settings.outboundIdentity.controlHeaders')}</p>
                {preset === 'deepseek' ? <p className="mb-3 text-xs surface-muted" data-testid="deepseek-offset-hint">{t('admin.settings.outboundIdentity.deepseekOffsetHint')}</p> : null}
                {preset === 'zcode' ? <p className="mb-3 text-xs surface-muted" data-testid="zcode-kernel-hint">{t('admin.settings.outboundIdentity.zcodeKernelHint')}</p> : null}
                <dl className="grid gap-1 sm:grid-cols-[auto_1fr]" data-testid="outbound-identity-control-headers">
                  {Object.entries(controlIdentity(preset)?.headers ?? {}).map(([name, value]) => (<Fragment key={name}><dt className="font-mono text-xs surface-muted">{name}</dt><dd className="break-all font-mono text-xs">{value === '' ? t('admin.settings.outboundIdentity.emptyOfficialValue') : value}</dd></Fragment>))}
                </dl>
              </div> : null}
              {preset === 'codex' ? ((props as any).codex ?? props.children) : isVersionless(preset) ? <p className="text-xs surface-muted">{t('admin.settings.outboundIdentity.versionlessHint')}</p> : preset === 'minimax_apikey' ? <p className="text-xs surface-muted">{t('admin.settings.outboundIdentity.pinnedSdkHint')}</p> : <Fragment><label className="block text-sm">
                {t('admin.settings.outboundIdentity.version')}
                {" "}
                <input className="input mt-2 max-w-xs font-mono"
                  placeholder={builtin(preset)?.version}
                  value={profiles[preset].version ?? ''}
                  onChange={($event: any) => updateProfile(preset, { version: $event.target.value })} />
              </label><details>
                <summary className="cursor-pointer text-sm">{t('admin.settings.outboundIdentity.advanced')}</summary>
                <label className="mt-3 block text-sm">
                  {" User-Agent "}
                  <input className="input mt-2 font-mono text-sm"
                    placeholder={builtin(preset)?.user_agent}
                    value={profiles[preset].user_agent ?? ''}
                    onChange={($event: any) => updateProfile(preset, { user_agent: $event.target.value })} />
                </label>
              </details><p className="text-xs surface-muted">{t('admin.settings.outboundIdentity.inheritHint')}</p></Fragment>}
              {preset === 'deepseek' ? <label className="block text-sm">
                {t('admin.settings.outboundIdentity.language')}
                {" "}
                <IdentityRuntimeField name="language"
                  modelValue={profiles[preset].language}
                  fallback="zh-CN"
                  onUpdateModelValue={($event: any) => setLanguage(preset, $event)} />
              </label> : null}
              {hasIdentityTimezone(preset) ? <label className="block text-sm">
                {t('admin.settings.outboundIdentity.timezone')}
                {" "}
                <IdentityRuntimeField name="timezone"
                  modelValue={profiles[preset].timezone}
                  fallback="UTC"
                  onUpdateModelValue={($event: any) => setTimezone(preset, $event)} />
                <span className="text-xs surface-muted">{t('admin.settings.outboundIdentity.timezoneHint')}</span>
              </label> : null}
              <IdentityEnvironmentSummary declarations={presetDeclarations(preset)} />
              {runtimeHeaders(preset).length ? <div className="space-y-3" data-testid="outbound-identity-runtime-headers">
                <div>
                  <p className="text-sm">{t('admin.settings.outboundIdentity.runtimeHeaders')}</p>
                  <p className="text-xs surface-muted">{t('admin.settings.outboundIdentity.runtimeHeadersHint')}</p>
                </div>
                {runtimeHeaders(preset).map((header) => (<label className="block text-sm" key={header.name}>
                  <span className="font-mono text-xs surface-muted">{header.name}</span>
                  <IdentityRuntimeField className="mt-1"
                    modelValue={runtime[preset][header.name]}
                    fallback={header.builtin}
                    name={header.name}
                    onUpdateModelValue={($event: any) => setRuntime(preset, header.name, $event)} />
                </label>))}
              </div> : null}
            </div>))}
          </div>
          </div>
        </section>))}<details className="card workspace-shell" data-testid="outbound-identity-defaults">
          <summary className="section-head cursor-pointer font-semibold">{t('admin.settings.outboundIdentity.defaults')}</summary>
          <div className="section-body space-y-4">
          <p className="text-sm surface-muted">{t('admin.settings.outboundIdentity.defaultsHint')}</p>
          {mappings.map((mapping) => (<label className="flex flex-wrap items-center justify-between gap-3 text-sm"
            data-identity-mapping={mapping.key}
            key={mapping.key}>
            <span>{mappingLabel(mapping.key)}</span>
            <Select className="w-full sm:w-64"
              searchable={false}
              aria-label={mappingLabel(mapping.key)}
              options={[{ value: '', label: t('admin.settings.outboundIdentity.automatic', { client: identityNames[mapping.native_preset] }) }, ...mapping.allowed_presets.map(preset => ({ value: preset, label: identityNames[preset] }))]}
              value={defaults[mapping.key]}
              onChange={(v: any) => setDefaults(prev => ({ ...prev, [mapping.key]: v }))} />
          </label>))}
          </div>
        </details></Fragment> : null}
      </div>
    </>
  )
}
