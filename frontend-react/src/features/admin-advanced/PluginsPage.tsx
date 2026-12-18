import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAppStore } from '@/stores/app'
import { CheckboxDropdown, Select } from '@/components/common/Select'
import { Icon } from '@/components/common/Icon'
import { Dialog } from '@/components/common/overlay'
import { groupsAPI, pluginsAPI, type JsonObject, type PluginInstallation } from './api'
import { createPluginBridge, RESPONSE_TYPES, type BridgeMessage } from './pluginBridge'
import { errorMessage, isStepUpBlocked, reportStepUpError, useStepUp } from './stepUp'
import { platformLabel } from '@/utils/platformColors'

interface AccountOverride { platform: string; account_type: string; text: string }
interface RequestConfig { name?: string; description?: string; prompt?: string; default_text?: string; group_ids?: number[]; platform_overrides?: Record<string, string>; account_overrides?: AccountOverride[] }

function stateClass(state: PluginInstallation['state']): string {
  if (state === 'enabled') return 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
  if (state === 'error' || state === 'incompatible') return 'bg-red-100/[0.15] text-red-700 dark:bg-red-900/30 dark:text-red-300'
  if (state === 'starting') return 'bg-amber-100/[0.15] text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
  return 'surface-inset surface-muted'
}
function compatibilityClass(status: PluginInstallation['compatibility']['status']): string {
  if (status === 'compatible') return 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
  if (status === 'untested') return 'bg-amber-100/[0.15] text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
  return 'bg-red-100/[0.15] text-red-700 dark:bg-red-900/30 dark:text-red-300'
}
function isRequestOnly(plugin: PluginInstallation | null): boolean {
  if (!plugin) return false
  const capabilities = plugin.manifest.capabilities ?? []
  return capabilities.some(item => item.id === 'request.instructions.prepend.v1') && !capabilities.some(item => item.id === 'openai.oauth.outbound_transport.v1' || item.id === 'outbound.transport.v1')
}
function hasEnabledBinding(plugin: PluginInstallation): boolean { return plugin.bindings.some(binding => binding.enabled) }
function currentRollout(plugin: PluginInstallation): number {
  const enabled = plugin.bindings.find(binding => binding.enabled); if (enabled) return enabled.rollout_percent
  for (const capability of ['openai.oauth.outbound_transport.v1', 'outbound.transport.v1', 'request.instructions.prepend.v1']) { const binding = plugin.bindings.find(item => item.capability === capability); if (binding) return binding.rollout_percent }
  return 100
}

export default function PluginsPage() {
  const { t } = useTranslation()
  const showToast = useAppStore(state => state.showToast)
  const client = useQueryClient()
  const stepUp = useStepUp()
  const fileRef = useRef<HTMLInputElement>(null)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const loadedRef = useRef(false)
  const [busyID, setBusyID] = useState<number | null>(null)
  const [rollouts, setRollouts] = useState<Record<number, number>>({})
  const [configPlugin, setConfigPlugin] = useState<PluginInstallation | null>(null)
  const [session, setSession] = useState<Awaited<ReturnType<typeof pluginsAPI.createUISession>> | null>(null)
  const [uiLoading, setUiLoading] = useState(false)
  const [uiError, setUiError] = useState('')
  const [height, setHeight] = useState(640)
  const [requestConfig, setRequestConfig] = useState<RequestConfig>({})
  const [requestLoading, setRequestLoading] = useState(false)
  const [requestLoaded, setRequestLoaded] = useState(false)
  const [requestSaving, setRequestSaving] = useState(false)
  const [groupsFailed, setGroupsFailed] = useState(false)
  const [requestPlatform, setRequestPlatform] = useState<string | null>(null)
  const [requestAccountType, setRequestAccountType] = useState<string | null>(null)
  const requestScopedPromptInput = useRef<HTMLTextAreaElement>(null)
  const versionRef = useRef(0)
  const configPluginRef = useRef<PluginInstallation | null>(null)
  const sessionRef = useRef<typeof session>(null)
  configPluginRef.current = configPlugin; sessionRef.current = session
  const bridgeRef = useRef(createPluginBridge(message => { frameRef.current?.contentWindow?.postMessage(message, '*') }))
  const bridge = bridgeRef.current
  const query = useQuery({ queryKey: ['admin-plugins'], queryFn: pluginsAPI.list })
  const groupsQuery = useQuery({ queryKey: ['admin-plugin-groups'], queryFn: groupsAPI.all, enabled: configPlugin?.plugin_key === 'local.coding-assistant' })
  const plugins = query.data ?? []
  useEffect(() => {
    setRollouts(Object.fromEntries((query.data ?? []).map(plugin => [plugin.id, currentRollout(plugin)])))
  }, [query.data])

  const report = useCallback((error: unknown) => {
    if (!reportStepUpError(error, t, showToast)) showToast('error', errorMessage(error, t('common.unknownError')))
  }, [showToast, t])
  const loadPlugins = async () => { await client.invalidateQueries({ queryKey: ['admin-plugins'] }) }

  const closeConfiguration = useCallback(() => {
    versionRef.current += 1; bridge.invalidate(); loadedRef.current = false
    setConfigPlugin(null); setSession(null); setRequestConfig({}); setRequestLoaded(false); setRequestLoading(false); setRequestSaving(false); setUiLoading(false); setUiError(''); setRequestPlatform(null); setRequestAccountType(null)
  }, [bridge])
  useEffect(() => () => { versionRef.current += 1; bridge.invalidate() }, [bridge])

  const openConfiguration = async (plugin: PluginInstallation) => {
    const version = ++versionRef.current
    bridge.invalidate(); loadedRef.current = false
    setConfigPlugin(plugin); setSession(null); setUiError(''); setHeight(640); setRequestConfig({}); setRequestLoaded(false); setRequestPlatform(null); setRequestAccountType(null)
    if (isRequestOnly(plugin)) {
      setRequestLoading(true)
      try {
        const [config, groups] = await Promise.all([pluginsAPI.getConfig(plugin.id), plugin.plugin_key === 'local.coding-assistant' ? groupsAPI.all().catch(() => null) : Promise.resolve([])])
        if (version !== versionRef.current || configPluginRef.current?.id !== plugin.id) return
        setRequestConfig((config ?? {}) as RequestConfig)
        setGroupsFailed(groups === null)
        const overrides = (config as RequestConfig | null)?.platform_overrides ?? {}
        setRequestPlatform(Object.entries(overrides).find(([, text]) => text?.trim())?.[0] ?? (config as RequestConfig | null)?.account_overrides?.[0]?.platform ?? null)
        setRequestLoaded(true)
      } catch (error) { if (version === versionRef.current) setUiError(errorMessage(error, t('common.unknownError'))) }
      finally { if (version === versionRef.current) setRequestLoading(false) }
      return
    }
    setUiLoading(true)
    try {
      const next = await pluginsAPI.createUISession(plugin.id)
      if (version !== versionRef.current || configPluginRef.current?.id !== plugin.id) return
      setSession(next)
    } catch (error) { if (version === versionRef.current) { setUiLoading(false); setUiError(errorMessage(error, t('common.unknownError'))) } }
  }

  useEffect(() => {
    const onMessage = async (event: MessageEvent) => {
      const currentSession = sessionRef.current
      const plugin = configPluginRef.current
      if (!currentSession || !plugin || event.source !== frameRef.current?.contentWindow || event.origin !== 'null') return
      const message = event.data as BridgeMessage | null
      if (!message || message.source !== 'sub2api-plugin-ui' || message.bridge_token !== currentSession.bridge_token) return
      const requestID = typeof message.request_id === 'string' ? message.request_id.trim() : ''
      if (RESPONSE_TYPES.has(String(message.type))) { if (!requestID || bridge.pending.has(requestID)) return; bridge.register(requestID) }
      const respond = (payload: Record<string, unknown>) => bridge.respond(message, payload, currentSession.bridge_token)
      try {
        switch (message.type) {
          case 'sub2api.plugin.ready': setUiLoading(false); break
          case 'config.load': respond({ ok: true, config: await pluginsAPI.getConfig(plugin.id) }); break
          case 'config.save': {
            if (!message.config || typeof message.config !== 'object' || Array.isArray(message.config)) throw new Error(t('admin.plugins.bridgeRejected'))
            const config = await stepUp.run(() => pluginsAPI.saveConfig(plugin.id, message.config as JsonObject))
            respond({ ok: true, config }); showToast('success', t('common.saved')); break
          }
          case 'config.test': {
            const result = await stepUp.run(() => pluginsAPI.test(plugin.id))
            respond({ ok: result.success, result }); if (!result.success) showToast('error', result.message || t('common.error')); break
          }
          case 'plugin.status': respond({ ok: true, result: await pluginsAPI.status(plugin.id) }); break
          case 'ui.resize': { const next = Number(message.height); if (Number.isFinite(next)) setHeight(Math.min(960, Math.max(520, Math.round(next)))); break }
          case 'ui.notify': {
            const text = typeof message.message === 'string' ? message.message.slice(0, 500) : ''
            if (text) showToast(message.level === 'error' ? 'error' : message.level === 'success' ? 'success' : 'info', text)
            break
          }
        }
      } catch (error) {
        if (isStepUpBlocked(error)) report(error)
        respond({ ok: false, error: errorMessage(error, t('common.unknownError')) })
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [bridge, report, showToast, stepUp, t])

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = ''
    if (!file) return
    if (!file.name.toLowerCase().endsWith('.s2plugin')) { showToast('error', t('admin.plugins.fileRequired')); return }
    try { await stepUp.run(() => pluginsAPI.upload(file)); showToast('success', t('admin.plugins.uploadSuccess')); await loadPlugins() } catch (error) { report(error) }
  }
  const sensitive = async (plugin: PluginInstallation, action: () => Promise<unknown>, success: string) => {
    setBusyID(plugin.id)
    try { await stepUp.run(action); showToast('success', success); await loadPlugins() } catch (error) { report(error) } finally { setBusyID(null) }
  }
  const testPlugin = async (plugin: PluginInstallation) => {
    setBusyID(plugin.id)
    try { const result = await stepUp.run(() => pluginsAPI.test(plugin.id)); showToast(result.success ? 'success' : 'error', result.message || t(result.success ? 'admin.plugins.testSuccess' : 'common.error')) }
    catch (error) { report(error) } finally { setBusyID(null) }
  }
  const enablePlugin = async (plugin: PluginInstallation) => {
    let acceptUntested = false
    if (!plugin.compatibility.tested) { acceptUntested = window.confirm(t('admin.plugins.confirmUntested')); if (!acceptUntested) return }
    await sensitive(plugin, () => pluginsAPI.enable(plugin.id, rollouts[plugin.id] || 100, acceptUntested), t('admin.plugins.enableSuccess'))
  }
  const disablePlugin = async (plugin: PluginInstallation) => {
    if (!window.confirm(t('admin.plugins.confirmDisable'))) return
    await sensitive(plugin, () => pluginsAPI.disable(plugin.id), t('admin.plugins.disableSuccess'))
  }
  const uninstallPlugin = async (plugin: PluginInstallation) => {
    if (!window.confirm(t('admin.plugins.confirmUninstall'))) return
    await sensitive(plugin, () => pluginsAPI.remove(plugin.id), t('admin.plugins.uninstallSuccess'))
  }
  const saveRequestConfig = async () => {
    if (!configPlugin || !requestLoaded || requestSaving) return
    const id = configPlugin.id; const version = versionRef.current
    setRequestSaving(true)
    try {
      await stepUp.run(async () => { if (version !== versionRef.current || configPluginRef.current?.id !== id) throw new Error(t('admin.plugins.configSessionChanged')); await pluginsAPI.saveConfig(id, requestConfig as JsonObject) })
      if (version !== versionRef.current) return
      showToast('success', t('admin.plugins.requestConfigSaved')); closeConfiguration(); await loadPlugins()
    } catch (error) { report(error) } finally { if (version === versionRef.current) setRequestSaving(false) }
  }
  const selectRequestPlatform = (value: string | null) => { setRequestPlatform(value); setRequestAccountType(null) }
  const editRequestPlatformPrompt = (platform: string) => {
    selectRequestPlatform(platform)
    window.setTimeout(() => requestScopedPromptInput.current?.focus(), 0)
  }

  const requestOnly = isRequestOnly(configPlugin)
  const capabilities = (configPlugin?.manifest.capabilities ?? []).filter(item => item.id === 'request.instructions.prepend.v1')
  const platforms = Array.from(new Set([...capabilities.map(item => item.platform), ...Object.keys(requestConfig.platform_overrides ?? {}), ...(requestConfig.account_overrides ?? []).map(item => item.platform)]))
  const scopes = Array.from(new Set([...capabilities.filter(item => item.platform === requestPlatform).map(item => item.account_type), ...(requestConfig.account_overrides ?? []).filter(item => item.platform === requestPlatform).map(item => item.account_type)]))
  const selectedOverride = requestConfig.account_overrides?.find(item => item.platform === requestPlatform && item.account_type === requestAccountType)
  const requestDefaultPrompt = requestConfig.prompt?.trim() ? requestConfig.prompt : (requestConfig.default_text ?? requestConfig.prompt ?? '')
  const setRequestDefaultPrompt = (prompt: string) => setRequestConfig(previous => { const next = { ...previous, prompt }; delete next.default_text; return next })
  const scopedPrompt = requestAccountType ? selectedOverride?.text ?? '' : requestConfig.platform_overrides?.[requestPlatform ?? ''] ?? ''
  const setScopedPrompt = (text: string) => {
    if (!requestPlatform) return
    setRequestConfig(previous => requestAccountType
      ? { ...previous, account_overrides: previous.account_overrides?.map(item => item === selectedOverride ? { ...item, text } : item) }
      : { ...previous, platform_overrides: { ...previous.platform_overrides, [requestPlatform]: text } })
  }
  const groupOptions = [...(groupsQuery.data ?? []).map(group => ({ value: group.id, label: group.name })), ...((requestConfig.group_ids ?? []).filter(id => !(groupsQuery.data ?? []).some(group => group.id === id)).map(id => ({ value: id, label: t('admin.plugins.roleGroupUnavailable', { id }) })))]
  const configuredRequestPlatforms = platforms.filter(platform => requestConfig.platform_overrides?.[platform]?.trim())

  return <div className="workspace-page" data-testid="plugins-page">
    <section className="card workspace-fixed flex flex-col gap-3 px-4 py-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-gray-900 dark:text-white">{t('admin.plugins.title')}</h2>
          <p className="mt-0.5 max-w-3xl text-[13px] surface-muted">{t('admin.plugins.description')}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs surface-muted">
            <span className="rounded-md surface-inset px-2 py-0.5">{t('admin.plugins.onlyOpenAI')}</span>
            <span className="rounded-md surface-inset px-2 py-0.5">{t('admin.plugins.noAccountCoupling')}</span>
            <span className="text-xs surface-muted">{t('admin.plugins.uploadHint')}</span>
          </div>
        </div>
        <div className="flex flex-shrink-0 items-center gap-2">
          <input ref={fileRef} className="hidden" type="file" accept=".s2plugin,application/zip" onChange={event => void upload(event)} />
          <button type="button" className="btn btn-primary" disabled={query.isFetching} onClick={() => fileRef.current?.click()}>
            <Icon name="upload" size="sm" />
            {query.isFetching ? t('common.processing') : t('admin.plugins.upload')}
          </button>
          <button type="button" className="btn btn-secondary" disabled={query.isFetching} title={t('common.refresh')} onClick={() => void loadPlugins()}>
            <Icon name="refresh" size="sm" />
            <span className="sr-only">{t('common.refresh')}</span>
          </button>
        </div>
      </div>
      <div className="rounded-lg border border-blue-200/80 bg-blue-50/[0.15] px-3 py-2 text-xs leading-relaxed text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200">
        <p>{t('admin.plugins.runtimeNotice')}</p>
        <p className="mt-0.5">{t('admin.plugins.menuNotice')}</p>
      </div>
    </section>

    <div className="workspace-shell workspace-scroll" data-test="plugin-list-scroll">
      {query.isLoading ? <div className="flex min-h-40 items-center justify-center text-[13px] surface-muted">{t('common.loading')}</div>
        : plugins.length === 0 ? <div className="flex min-h-48 flex-col items-center justify-center rounded-lg border border-dashed border-[var(--surface-edge)] surface-inset px-4 text-center">
          <Icon name="cube" size="lg" className="text-gray-400" />
          <p className="mt-2.5 font-medium text-gray-800 dark:text-gray-200">{t('admin.plugins.empty')}</p>
          <p className="mt-1 max-w-lg text-[13px] surface-muted">{t('admin.plugins.emptyHint')}</p>
        </div>
        : <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {plugins.map(plugin => {
            const enabled = hasEnabledBinding(plugin)
            const rollout = rollouts[plugin.id] ?? currentRollout(plugin)
            return <article key={plugin.id} className="surface-subcard overflow-hidden">
              <div className="flex flex-wrap items-start justify-between gap-2.5 border-b border-[var(--surface-edge)] p-3.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="truncate text-[15px] font-semibold text-gray-900 dark:text-white">{plugin.name}</h3>
                    <span className="font-mono text-xs surface-muted">v{plugin.version}</span>
                    <span className={'whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium ' + stateClass(plugin.state)}>{t(`admin.plugins.${plugin.state}`)}</span>
                  </div>
                  <p className="mt-0.5 text-xs surface-muted">{plugin.plugin_key}{plugin.author ? <span> · {plugin.author}</span> : null}</p>
                  {plugin.description ? <p className="mt-1.5 text-[13px] surface-muted">{plugin.description}</p> : null}
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void openConfiguration(plugin)}>
                  <Icon name="cog" size="sm" />
                  {t('admin.plugins.configure')}
                </button>
              </div>
              <div className="grid grid-cols-1 gap-x-4 gap-y-3 p-3.5 md:grid-cols-2">
                <div>
                  <p className="text-[11px] font-medium uppercase surface-muted">{t('admin.plugins.compatibility')}</p>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <span className={'whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium ' + compatibilityClass(plugin.compatibility.status)}>{t(`admin.plugins.${plugin.compatibility.status}`)}</span>
                    <span className="text-xs surface-muted">{plugin.compatibility.message}</span>
                  </div>
                  <dl className="mt-2 grid grid-cols-[auto,1fr] gap-x-2.5 gap-y-0.5 text-xs">
                    <dt className="text-gray-500">{t('admin.plugins.currentVersion')}</dt><dd className="font-mono text-gray-800 dark:text-gray-200">{plugin.compatibility.current_sub2api_version}</dd>
                    <dt className="text-gray-500">{t('admin.plugins.requiredVersion')}</dt><dd className="font-mono text-gray-800 dark:text-gray-200">{plugin.compatibility.required_sub2api_version}</dd>
                    <dt className="text-gray-500">{t('admin.plugins.recommendedVersion')}</dt><dd className="font-mono text-gray-800 dark:text-gray-200">{plugin.compatibility.recommended_sub2api_version || '-'}</dd>
                  </dl>
                </div>
                <div>
                  <p className="text-[11px] font-medium uppercase surface-muted">{t('admin.plugins.runtime')}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
                    <span className={'whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] ' + (plugin.runtime_healthy ? 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300' : 'surface-inset text-gray-600 dark:text-gray-300')}>{plugin.runtime_healthy ? t('admin.plugins.healthy') : t('admin.plugins.unhealthy')}</span>
                    <span className="rounded surface-inset px-1.5 py-0.5 text-[11px] surface-muted">{t('admin.plugins.signature')}: {t(`admin.plugins.${plugin.signature_status}`)}</span>
                  </div>
                  {plugin.last_error ? <p className="mt-2 break-words text-xs text-red-600 dark:text-red-400">{plugin.last_error}</p>
                    : plugin.runtime_message ? <p className="mt-2 break-words text-xs surface-muted">{plugin.runtime_message}</p> : null}
                </div>
                <div className="md:col-span-2">
                  <label className="flex items-center justify-between gap-3 text-xs font-medium surface-muted">
                    <span>{t('admin.plugins.rollout')}</span>
                    <span className="w-11 text-right font-mono">{rollout}%</span>
                  </label>
                  <input value={rollout} type="range" min="1" max="100" step="1" className="mt-1.5 w-full accent-primary-600" disabled={enabled}
                    onChange={event => setRollouts(previous => ({ ...previous, [plugin.id]: Math.min(100, Math.max(1, Number(event.target.value))) }))} />
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-1.5 border-t border-[var(--surface-edge)] px-3.5 py-2.5">
                <button type="button" className="btn btn-secondary btn-sm" disabled={busyID === plugin.id} onClick={() => void testPlugin(plugin)}>
                  <Icon name="beaker" size="sm" />{t('admin.plugins.test')}
                </button>
                {enabled
                  ? <button type="button" className="btn btn-secondary btn-sm" disabled={busyID === plugin.id} onClick={() => void disablePlugin(plugin)}>
                    <Icon name="ban" size="sm" />{t('admin.plugins.disable')}
                  </button>
                  : <button type="button" className="btn btn-primary btn-sm" disabled={busyID === plugin.id || plugin.state === 'starting' || !plugin.compatibility.compatible} onClick={() => void enablePlugin(plugin)}>
                    <Icon name="play" size="sm" />{t('admin.plugins.enable')}
                  </button>}
                <button type="button" className="btn btn-danger btn-sm" disabled={busyID === plugin.id || enabled} onClick={() => void uninstallPlugin(plugin)}>
                  <Icon name="trash" size="sm" />{t('admin.plugins.uninstall')}
                </button>
              </div>
            </article>
          })}
        </div>}
    </div>

    <Dialog open={configPlugin !== null} onClose={closeConfiguration} title={t('admin.plugins.configTitle', { name: configPlugin?.name || '' })} width={requestOnly ? 'wide' : 'full'}>
      {requestOnly ? <div className="space-y-3">
        {requestLoading ? <p className="text-xs surface-muted" data-testid="plugin-request-config-loading">{t('admin.plugins.requestConfigLoading')}</p>
          : uiError ? <p className="flex flex-wrap items-center gap-2 text-xs text-rose-500" data-testid="plugin-request-config-error">
            <span>{uiError}</span>
            <button type="button" className="table-action" onClick={() => configPlugin && void openConfiguration(configPlugin)}>{t('common.retry')}</button>
          </p>
            : requestLoaded ? <form className="space-y-4" onSubmit={event => { event.preventDefault(); void saveRequestConfig() }}>
              <fieldset className="space-y-3" disabled={requestSaving}>
                {platforms.length > 0 ? <div role="group" aria-labelledby="plugin-role-configured-platforms" className="border-b border-[var(--surface-edge)] pb-3" data-testid="plugin-role-configured-platforms">
                  <p id="plugin-role-configured-platforms" className="input-label">{t('admin.plugins.roleConfiguredPlatforms')}</p>
                  {configuredRequestPlatforms.length > 0 ? <div className="flex flex-wrap gap-2">
                    {configuredRequestPlatforms.map(platform => <button key={platform} type="button" className={'btn btn-sm ' + (requestPlatform === platform && !requestAccountType ? 'btn-primary' : 'btn-secondary')} aria-pressed={requestPlatform === platform && !requestAccountType} onClick={() => editRequestPlatformPrompt(platform)}>{platformLabel(platform)}</button>)}
                  </div> : <p className="text-xs surface-muted">{t('admin.plugins.roleNoConfiguredPlatforms')}</p>}
                </div> : null}
                <label className="block">
                  <span className="input-label">{t('admin.plugins.roleName')}</span>
                  <input value={requestConfig.name ?? ''} type="text" className="input w-full" data-testid="plugin-role-name" onChange={event => setRequestConfig(previous => ({ ...previous, name: event.target.value }))} />
                </label>
                <label className="block">
                  <span className="input-label">{t('admin.plugins.roleExpertise')}</span>
                  <input value={requestConfig.description ?? ''} type="text" className="input w-full" data-testid="plugin-role-expertise" onChange={event => setRequestConfig(previous => ({ ...previous, description: event.target.value }))} />
                </label>
                {configPlugin?.plugin_key === 'local.coding-assistant' ? <div data-testid="plugin-role-group-whitelist">
                  <p className="input-label">{t('admin.plugins.roleGroupWhitelist')}</p>
                  <CheckboxDropdown value={requestConfig.group_ids ?? []} options={groupOptions} label={t('admin.plugins.roleSelectGroups')} disabled={requestSaving} searchable
                    onChange={group_ids => setRequestConfig(previous => ({ ...previous, group_ids }))} />
                  <p className="mt-1 text-xs surface-muted" aria-live="polite">{t(requestConfig.group_ids?.length ? 'admin.plugins.roleGroupWhitelistHint' : 'admin.plugins.roleGroupWhitelistEmpty')}</p>
                  {groupsFailed ? <p className="mt-1 text-xs text-rose-500">{t('admin.plugins.roleGroupCatalogError')}</p> : null}
                </div> : null}
                <label className="block">
                  <span className="input-label">{t('admin.plugins.rolePrompt')}</span>
                  <textarea value={requestDefaultPrompt} className="input min-h-40 w-full resize-y" rows={7} aria-describedby="plugin-role-prompt-hint" data-testid="plugin-role-prompt" onChange={event => setRequestDefaultPrompt(event.target.value)} />
                  <span id="plugin-role-prompt-hint" className="mt-1 block text-xs surface-muted">{t('admin.plugins.rolePromptHint')}</span>
                </label>
                {platforms.length > 0 ? <div className="space-y-3 border-t border-[var(--surface-edge)] pt-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="plugin-role-platform" className="input-label">{t('admin.plugins.rolePlatform')}</label>
                      <Select id="plugin-role-platform" value={requestPlatform} options={platforms.map(value => ({ value, label: platformLabel(value) }))} placeholder={t('admin.plugins.roleSelectPlatform')} disabled={requestSaving}
                        onChange={value => selectRequestPlatform(typeof value === 'string' ? value : null)} />
                    </div>
                    {requestPlatform && scopes.length > 1 ? <div>
                      <label htmlFor="plugin-role-scope" className="input-label">{t('admin.plugins.roleScope')}</label>
                      <Select id="plugin-role-scope" value={requestAccountType ?? 'platform'} options={[{ value: 'platform', label: t('admin.plugins.rolePlatformAccounts') }, ...scopes.map(value => ({ value, label: t(`admin.plugins.roleAccountTypes.${value}`, value) }))]} searchable={false} disabled={requestSaving}
                        onChange={value => setRequestAccountType(typeof value === 'string' && value !== 'platform' ? value : null)} />
                    </div> : null}
                  </div>
                  {requestPlatform ? <>
                    {requestAccountType ? <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" className="checkbox" checked={selectedOverride !== undefined}
                        onChange={event => { const current = requestConfig.account_overrides ?? []; setRequestConfig(previous => ({ ...previous, account_overrides: event.target.checked ? [...current, { platform: requestPlatform, account_type: requestAccountType, text: '' }] : current.filter(item => item !== selectedOverride) })) }} />
                      {t('admin.plugins.roleAccountOverride')}
                    </label> : null}
                    {!requestAccountType || selectedOverride !== undefined ? <label className="block">
                      <span className="input-label">{t(requestAccountType ? 'admin.plugins.roleAccountPrompt' : 'admin.plugins.rolePlatformPrompt')}</span>
                      <textarea ref={requestScopedPromptInput} value={scopedPrompt} className="input min-h-32 w-full resize-y" rows={5} aria-describedby="plugin-role-scope-hint" data-testid="plugin-role-scoped-prompt" onChange={event => setScopedPrompt(event.target.value)} />
                      <span id="plugin-role-scope-hint" className="mt-1 block text-xs surface-muted">{t(requestAccountType ? 'admin.plugins.roleAccountPromptHint' : 'admin.plugins.rolePlatformPromptHint')}</span>
                    </label> : null}
                  </> : null}
                </div> : null}
              </fieldset>
              <div className="flex justify-end gap-2">
                <button type="button" className="btn btn-secondary" onClick={closeConfiguration}>{t('common.cancel')}</button>
                <button type="submit" className="btn btn-primary" disabled={requestSaving} data-testid="plugin-request-config-save">{requestSaving ? t('common.saving') : t('common.save')}</button>
              </div>
            </form> : null}
      </div>
        : <div className="relative min-h-[520px] overflow-hidden surface-inset" style={{ height: `${height}px` }}>
          {uiLoading ? <div className="absolute inset-0 z-10 flex items-center justify-center text-sm surface-muted">{t('admin.plugins.loadingUI')}</div> : null}
          {uiError ? <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-8 text-center">
            <Icon name="exclamationTriangle" size="xl" className="text-amber-500" />
            <p className="mt-3 font-medium text-gray-800 dark:text-gray-200">{t('admin.plugins.uiUnavailable')}</p>
            <p className="mt-1 max-w-xl text-sm surface-muted">{uiError}</p>
          </div> : null}
          {session ? <iframe ref={frameRef} src={session.url} sandbox="allow-scripts" referrerPolicy="no-referrer" className="h-full w-full border-0 bg-white dark:bg-dark-900"
            title={t('admin.plugins.configTitle', { name: configPlugin?.name || '' })}
            onLoad={() => { if (loadedRef.current) bridge.invalidate(); loadedRef.current = true; setUiLoading(false) }} /> : null}
        </div>}
    </Dialog>
    {stepUp.dialog}
  </div>
}
