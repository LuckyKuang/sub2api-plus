/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/views/admin/settings/OutboundIdentitySettings.vue
import { useSetup, ref, reactive, computed, onMounted, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment, useImperativeHandle } from 'react'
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
  const $s = useSetup(function useSetupState() {


    const { t } = useI18n()
    const identityGroups = identityPresets.filter(preset => preset !== 'minimax_apikey').map(preset => ({
      key: preset, label: preset === 'minimax' ? 'MiniMax Code' : identityNames[preset],
      presets: preset === 'minimax' ? ['minimax', 'minimax_apikey'] as IdentityPreset[] : [preset]
    }))
    const domesticPresets: IdentityPreset[] = ['deepseek', 'kimi', 'zcode', 'stepfun']
    const view = ref<OutboundIdentityView | undefined>(undefined)
    const error = ref('')
    const loading = ref(false)
    const profiles = reactive(Object.fromEntries(identityPresets.map(preset => [preset, { preset, user_agent: '', version: '' }])) as Record<IdentityPreset, IdentitySelection>)
    // Operator values for each preset's runtime declarations. An empty entry means
    // "use the built-in value the official client's own host resolution produces".
    const runtime = reactive(Object.fromEntries(identityPresets.map(preset => [preset, {}])) as Record<IdentityPreset, Record<string, string>>)
    const defaults = reactive<Record<string, IdentityPreset | ''>>({})
    const savedForm = ref('')
    const mappings = computed(() => view.value?.account_policies.filter(policy => policy.allow_default_mapping) ?? [])
    const platformNames: Record<string, string> = { openai: 'OpenAI-compatible', anthropic: 'Anthropic', gemini: 'Gemini', grok: 'Grok', antigravity: 'Antigravity', typesafe: 'TypeSafe / Jev', opencode_go: 'OpenCode Go', cline: 'Cline', command_code: 'Command Code' }
    function mappingLabel(key: string) {
      const [platform, type] = key.split(':')
      return `${platformNames[platform] || platform} · ${type === 'apikey' ? 'API Key' : 'Upstream'}`
    }
    const effective = (preset: IdentityPreset) => view.value?.effective.find(item => item.preset === preset)
    const wireProfiles = (preset: IdentityPreset) => view.value?.wire_profiles?.filter(item => item.preset === preset) ?? []
    const controlIdentity = (preset: IdentityPreset) => view.value?.control_plane?.find(item => item.preset === preset)
    const builtin = (preset: IdentityPreset) => view.value?.presets.find(item => item.preset === preset)
    const isVersionless = (preset: IdentityPreset) => versionlessIdentityPresets.includes(preset)
    const sourceLabel = (source?: string) => t(`admin.settings.outboundIdentity.sources.${source || 'compiled_default'}`)
    // The backend declares which headers a preset renders and which of them accept
    // a configured value, so this page never hard-codes a preset's header block.
    const presetDeclarations = (preset: IdentityPreset) => view.value?.declarations?.find(item => item.preset === preset)?.headers ?? []
    const runtimeHeaders = (preset: IdentityPreset): IdentityDeclaration[] =>
      presetDeclarations(preset).filter(header => header.editable)
    function setTimezone(preset: IdentityPreset, value: string) {
      if (value) profiles[preset].timezone = value
      else delete profiles[preset].timezone
    }

    function setLanguage(preset: IdentityPreset, value: string) {
      if (value) profiles[preset].language = value
      else delete profiles[preset].language
    }
    function setRuntime(preset: IdentityPreset, name: string, value: string) {
      const trimmed = value.trim()
      if (trimmed) runtime[preset][name] = trimmed
      else delete runtime[preset][name]
    }
    function formSettings() {
      return identityPayload(view.value?.settings ?? {}, profiles, defaults, runtime)
    }
    const isDirty = computed(() => !!view.value && JSON.stringify(formSettings()) !== savedForm.value)
    async function refresh() {
      loading.value = true
      error.value = ''
      try {
        const updated = await getOutboundIdentity()
        // A settings save also refreshes Codex's effective identity. Preserve any
        // edits made while that request was in flight.
        const dirty = isDirty.value
        if (!dirty) {
          for (const preset of identityPresets) {
            // API profiles may include runtime overrides. Present them in the same
            // editable fields and save one global runtime map, preserving their value.
            const { headers, ...profile } = updated.settings.profiles?.[preset] ?? {}
            profiles[preset] = { preset, user_agent: '', version: '', ...profile }
            for (const name of Object.keys(runtime[preset])) delete runtime[preset][name]
            Object.assign(runtime[preset], updated.settings.runtime?.[preset], headers)
          }
          for (const key of Object.keys(defaults)) delete defaults[key]
          Object.assign(defaults, updated.settings.defaults)
          for (const mapping of updated.account_policies.filter(policy => policy.allow_default_mapping)) defaults[mapping.key] ||= ''
        }
        view.value = updated
        // The saved baseline is computed against the freshly loaded view, because a
        // preserved versionless profile is derived from the server's saved settings.
        if (!dirty) savedForm.value = JSON.stringify(formSettings())
      } catch {
        error.value = t('admin.settings.outboundIdentity.loadFailed')
      } finally { loading.value = false }
    }
    async function save() {
      if (!view.value) throw new Error(t('admin.settings.outboundIdentity.loadFailed'))
      if (!isDirty.value) return
      const settings = formSettings()
      const submittedForm = JSON.stringify(settings)
      view.value = await updateOutboundIdentity(settings)
      savedForm.value = submittedForm
    }
    onMounted(refresh)


    const $expose = { save, refresh, get isDirty() { return isDirty.value } }
    return { t, identityGroups, domesticPresets, effective, sourceLabel, wireProfiles, controlIdentity, isVersionless, builtin, profiles, setLanguage, setTimezone, presetDeclarations, runtimeHeaders, runtime, setRuntime, mappingLabel, defaults, error, loading, mappings, view, $expose }
  }, props)
  const { t, identityGroups, domesticPresets, effective, sourceLabel, wireProfiles, controlIdentity, isVersionless, builtin, profiles, setLanguage, setTimezone, presetDeclarations, runtimeHeaders, runtime, setRuntime, mappingLabel, defaults, error, loading, mappings, view } = $s
  useImperativeHandle((props as any).ref, () => $s.$expose, [$s.$expose])
  return (
    <>
      <div className={cls("space-y-6", props.className)} data-testid="outbound-identity-settings">
              <div>
                <h2 className="text-lg font-semibold">{t('admin.settings.outboundIdentity.title')}</h2>
                <p className="mt-2 text-sm surface-muted">{t('admin.settings.outboundIdentity.description')}</p>
              </div>
              {error.value ? <p className="text-sm text-red-600" role="alert">{error.value}</p> : null}
              {loading.value ? <p className="text-sm surface-muted">{t('common.loading')}</p> : null}
              {view.value ? <Fragment>{vFor(identityGroups, (group) => (<section className="card workspace-shell space-y-4 p-4 sm:p-6" data-identity-group={group.key} key={group.key}>
                      <h3 className="font-semibold">{group.label}</h3>
                      {group.key === 'minimax' ? <p className="text-sm surface-muted">{t('admin.settings.outboundIdentity.minimaxModesHint')}</p> : null}
                      <div className={cls("grid gap-6", group.presets.length > 1 ? 'xl:grid-cols-2' : '')}>
                        {vFor(group.presets, (preset) => (<div className="space-y-4" data-identity-preset={preset} key={preset}>
                            {group.presets.length > 1 ? <h4 className="font-medium">{preset === 'minimax' ? 'OAuth' : 'API Key'}</h4> : null}
                            {domesticPresets.includes(preset) ? <p className="text-sm surface-muted" data-testid="outbound-identity-auth-scope">{t('admin.settings.outboundIdentity.oauthApiKeyScope')}</p> : null}
                            <div className="rounded-lg surface-inset p-4 text-sm">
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
                                  {vFor(effective(preset)?.headers, (value, name) => (<Fragment key={name}><dt className="font-mono text-xs text-gray-500">{name}</dt><dd className="break-all font-mono text-xs">{value === '' ? t('admin.settings.outboundIdentity.emptyOfficialValue') : value}</dd></Fragment>))}
                                </dl>
                              </div>
                            </div>
                            {vFor(wireProfiles(preset), (wire) => (<div className="rounded-lg surface-inset p-4 text-sm" key={wire.protocol}>
                                <p className="mb-2 surface-muted">
                                  {wire.protocol === 'grok_media' ? t('admin.settings.outboundIdentity.grokMedia') : wire.protocol}
                                  {" · "}
                                  {t('admin.settings.outboundIdentity.headers')}
                                </p>
                                <dl className="grid gap-1 sm:grid-cols-[auto_1fr]" data-testid="outbound-identity-wire-headers">
                                  {vFor(wire.headers, (value, name) => (<Fragment key={name}><dt className="font-mono text-xs text-gray-500">{name}</dt><dd className="break-all font-mono text-xs">{value === '' ? t('admin.settings.outboundIdentity.emptyOfficialValue') : value}</dd></Fragment>))}
                                </dl>
                              </div>))}
                            {controlIdentity(preset) ? <div className="rounded-lg surface-inset p-4 text-sm">
                                <p className="mb-2 surface-muted">{t('admin.settings.outboundIdentity.controlHeaders')}</p>
                                {preset === 'deepseek' ? <p className="mb-3 text-xs surface-muted" data-testid="deepseek-offset-hint">{t('admin.settings.outboundIdentity.deepseekOffsetHint')}</p> : null}
                                {preset === 'zcode' ? <p className="mb-3 text-xs surface-muted" data-testid="zcode-kernel-hint">{t('admin.settings.outboundIdentity.zcodeKernelHint')}</p> : null}
                                <dl className="grid gap-1 sm:grid-cols-[auto_1fr]" data-testid="outbound-identity-control-headers">
                                  {vFor(controlIdentity(preset)?.headers, (value, name) => (<Fragment key={name}><dt className="font-mono text-xs text-gray-500">{name}</dt><dd className="break-all font-mono text-xs">{value === '' ? t('admin.settings.outboundIdentity.emptyOfficialValue') : value}</dd></Fragment>))}
                                </dl>
                              </div> : null}
                            {preset === 'codex' ? ((props as any).codex ?? props.children) : isVersionless(preset) ? <p className="text-xs surface-muted">{t('admin.settings.outboundIdentity.versionlessHint')}</p> : preset === 'minimax_apikey' ? <p className="text-xs surface-muted">{t('admin.settings.outboundIdentity.pinnedSdkHint')}</p> : <Fragment><label className="block text-sm">
                                  {t('admin.settings.outboundIdentity.version')}
                                  {" "}
                                  <input className="input mt-2 max-w-xs font-mono"
                                    placeholder={builtin(preset)?.version}
                                    value={profiles[preset].version ?? ''}
                                    onChange={($event: any) => { profiles[preset].version = $event.target.value }} />
                                </label><details>
                                  <summary className="cursor-pointer text-sm">{t('admin.settings.outboundIdentity.advanced')}</summary>
                                  <label className="mt-3 block text-sm">
                                    {" User-Agent "}
                                    <input className="input mt-2 font-mono text-sm"
                                      placeholder={builtin(preset)?.user_agent}
                                      value={profiles[preset].user_agent ?? ''}
                                      onChange={($event: any) => { profiles[preset].user_agent = $event.target.value }} />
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
                                {vFor(runtimeHeaders(preset), (header) => (<label className="block text-sm" key={header.name}>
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
                    </section>))}<details className="card workspace-shell space-y-4 p-4 sm:p-6" data-testid="outbound-identity-defaults">
                    <summary className="cursor-pointer font-semibold">{t('admin.settings.outboundIdentity.defaults')}</summary>
                    <p className="text-sm surface-muted">{t('admin.settings.outboundIdentity.defaultsHint')}</p>
                    {vFor(mappings.value, (mapping) => (<label className="flex flex-wrap items-center justify-between gap-3 text-sm"
                        data-identity-mapping={mapping.key}
                        key={mapping.key}>
                        <span>{mappingLabel(mapping.key)}</span>
                        <Select className="w-full sm:w-64"
                          searchable={false}
                          aria-label={mappingLabel(mapping.key)}
                          options={[{ value: '', label: t('admin.settings.outboundIdentity.automatic', { client: identityNames[mapping.native_preset] }) }, ...mapping.allowed_presets.map(preset => ({ value: preset, label: identityNames[preset] }))]}
                          value={defaults[mapping.key]}
                          onChange={(v: any) => { defaults[mapping.key] = v }} />
                      </label>))}
                  </details></Fragment> : null}
            </div>
    </>
  )
}
