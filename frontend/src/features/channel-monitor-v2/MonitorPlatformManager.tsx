/* eslint-disable @typescript-eslint/no-explicit-any */
import './MonitorPlatformManager.css'
import type { MouseEvent } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { getModelCatalog, type MonitorModelCatalogItem, type MonitorPlatformConfig } from '@/api/channelMonitorV2'
import { CONCRETE_PLATFORM_OPTIONS } from '@/constants/platforms'
import { platformLabel as getPlatformLabel } from '@/utils/platformColors'
import { extractApiErrorMessage } from '@/utils/apiError'
import { getModelsByPlatform } from '@/hooks/useModelWhitelist'
import MonitorModelPicker from './MonitorModelPicker'
import { applyModelAction, displayMode, modelCategories, normalizeModelIds, normalizePlatform, type ModelAction, type ModelCategory } from './monitorModelSettings'
import { Icon } from '@/components/common/Icon'
import { Select } from '@/components/common/Select'
import { Toggle } from '@/components/common/Toggle'

interface Props { modelValue: MonitorPlatformConfig[]; groupIds: number[]; disabled?: boolean
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MonitorPlatformManager(props: Props) {
  const { t } = useTranslation()
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const [activeId, setActiveId] = useState(props.modelValue[0]?.platform ?? '')
  const active = props.modelValue.find(item => item.platform === activeId)
  const platformLabel = getPlatformLabel
  const [platformQuery, setPlatformQuery] = useState('')
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<ModelCategory>('named')
  const categories: ModelCategory[] = ['named', 'other', 'excluded']
  const [selection, setSelection] = useState<string[]>([])
  const [addingPlatform, setAddingPlatform] = useState(false)
  const [newPlatform, setNewPlatform] = useState('')
  const [catalog, setCatalog] = useState<MonitorModelCatalogItem[]>([])
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [catalogError, setCatalogError] = useState('')
  const [undoSnapshot, setUndoSnapshot] = useState<MonitorPlatformConfig[] | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerExclude, setPickerExclude] = useState(false)
  const [pickerAnchor, setPickerAnchor] = useState<HTMLElement | null>(null)
  const catalogRevision = useRef(0)
  const controller = useRef<AbortController | undefined>(undefined)
  const availablePlatforms = CONCRETE_PLATFORM_OPTIONS.filter(option => !props.modelValue.some(item => item.platform === option.value))
  const filteredPlatforms = props.modelValue.filter(item => `${platformLabel(item.platform)} ${item.platform}`.toLowerCase().includes(platformQuery.trim().toLowerCase()))
  const excludedCount = props.modelValue.reduce((sum, platform) => sum + (platform.excluded_models?.length ?? 0), 0)
  const lists = active ? modelCategories(active, catalog) : { named: [], other: [], excluded: [] }
  const visibleModels = lists[tab].filter(model => model.toLowerCase().includes(query.trim().toLowerCase()))
  const allVisibleSelected = visibleModels.length > 0 && visibleModels.every(model => selection.includes(model))
  // Only platforms with an explicit existing preset are eligible; the generic helper falls back to Claude for unknown IDs.
  const presetPlatforms = new Set(['openai', 'anthropic', 'claude', 'gemini', 'antigravity', 'zhipu', 'qwen', 'deepseek', 'mistral', 'meta', 'xai', 'grok', 'cohere', 'yi', 'moonshot', 'kimi', 'opencode_go', 'typesafe', 'doubao', 'stepfun', 'minimax', 'baidu', 'spark', 'hunyuan', 'perplexity'])
  const candidates = (() => {
    const platform = active
    if (!platform) return []
    const entries = catalog.filter(item => item.platform === platform.platform)
    const observed = entries.filter(item => item.sources.includes('success') || item.sources.includes('error')).map(item => item.model)
    const known = entries.map(item => item.model)
    const defaults = presetPlatforms.has(platform.platform) ? getModelsByPlatform(platform.platform) : []
    return normalizeModelIds([...known, ...defaults, ...platform.models, ...(platform.excluded_models ?? [])]).map(model => ({
      model,
      source: observed.includes(model) ? 'observed' as const : platform.excluded_models?.includes(model) ? 'excluded' as const : platform.models.includes(model) || known.includes(model) ? 'configured' as const : 'preset' as const,
    }))
  })()
  const pickerUnavailable = !active ? [] : pickerExclude ? active.excluded_models ?? [] : active.models
  function categoryLabel(category: ModelCategory) {
    return t(category === 'named' ? displayMode(active!) === 'all' ? 'channelMonitorV2.settings.knownModels' : 'channelMonitorV2.settings.individualModels' : category === 'other' ? 'channelMonitorV2.otherModels' : 'channelMonitorV2.settings.excludedModels')
  }
  function clonePlatforms(value: MonitorPlatformConfig[]) { return value.map(platform => ({ ...platform, models: [...platform.models], excluded_models: [...(platform.excluded_models ?? [])] })) }
  function commit(value: MonitorPlatformConfig[]) {
    if (props.disabled) return
    setUndoSnapshot(clonePlatforms(props.modelValue))
    emit('update:modelValue', value)
    setSelection([])
  }
  function updateActive(value: MonitorPlatformConfig) { commit(props.modelValue.map(platform => platform.platform === value.platform ? value : platform)) }
  function setMode(mode: 'all' | 'selected') { if (active && displayMode(active) !== mode) updateActive({ ...active, model_display_mode: mode }) }
  function addPlatform() {
    if (!availablePlatforms.some(option => option.value === newPlatform)) return
    const id = newPlatform
    commit([...props.modelValue, normalizePlatform({ platform: id, enabled: true, models: [], model_display_mode: 'all' })])
    setActiveId(id); setNewPlatform(''); setAddingPlatform(false); setPlatformQuery('')
  }
  function removePlatform() { if (active) commit(props.modelValue.filter(item => item.platform !== activeId)) }
  function act(action: ModelAction, models: string[]) { if (active) updateActive(applyModelAction(active, action, models)) }
  function undo() { if (undoSnapshot && !props.disabled) { emit('update:modelValue', clonePlatforms(undoSnapshot)); setUndoSnapshot(null); setSelection([]) } }
  function toggleModel(model: string) { setSelection(current => current.includes(model) ? current.filter(value => value !== model) : [...current, model]) }
  function selectVisible(checked: boolean) { setSelection(current => checked ? normalizeModelIds([...current, ...visibleModels]) : current.filter(model => !visibleModels.includes(model))) }
  function openPicker(event: MouseEvent<HTMLButtonElement>) { setPickerAnchor(event.currentTarget); setPickerExclude(tab === 'excluded'); setPickerOpen(true) }
  function applyPicker(models: string[]) { act(pickerExclude ? 'exclude' : 'name', models); setTab(pickerExclude ? 'excluded' : 'named') }
  async function loadCatalog() {
    const revision = ++catalogRevision.current
    controller.current?.abort()
    setSelection([])
    setPickerOpen(false)
    setCatalog([]); setCatalogError('')
    if (!activeId) { setCatalogLoading(false); return }
    const activeController = new AbortController()
    controller.current = activeController
    setCatalogLoading(true)
    try {
      const response = await getModelCatalog(activeId, [...props.groupIds], activeController.signal)
      if (revision === catalogRevision.current) setCatalog(response.items)
    } catch (error) {
      if (revision === catalogRevision.current) setCatalogError(extractApiErrorMessage(error, t('channelMonitorV2.settings.catalogUnavailable')))
    } finally {
      if (revision === catalogRevision.current) setCatalogLoading(false)
    }
  }

  const platformIdsKey = props.modelValue.map(item => item.platform).join(',')
  const previousPlatformIdsKey = useRef(platformIdsKey)
  useEffect(() => {
    if (platformIdsKey === previousPlatformIdsKey.current) return
    previousPlatformIdsKey.current = platformIdsKey
    const ids = platformIdsKey ? platformIdsKey.split(',') : []
    if (!ids.includes(activeId)) setActiveId(ids[0] ?? '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platformIdsKey])

  const groupIdsKey = props.groupIds.join(',')
  useEffect(() => {
    void loadCatalog()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, groupIdsKey])

  const previousActiveId = useRef(activeId)
  useEffect(() => {
    if (activeId === previousActiveId.current) return
    previousActiveId.current = activeId
    setTab('named'); setQuery(''); setSelection([]); setPickerOpen(false)
  }, [activeId])

  const previousTab = useRef(tab)
  useEffect(() => {
    if (tab === previousTab.current) return
    previousTab.current = tab
    setQuery(''); setSelection([])
  }, [tab])

  useEffect(() => {
    if (props.disabled) setPickerOpen(false)
  }, [props.disabled])

  useEffect(() => () => {
    ++catalogRevision.current
    controller.current?.abort()
  }, [])

  return (
    <>
      <section className={cls("card workspace-shell monitor-platform-manager", props.className)}
        aria-label={t('channelMonitorV2.settings.platformsTitle')}>
        <header className="manager-heading">
          <div>
            <h3 className="text-sm font-semibold">{t('channelMonitorV2.settings.platformsTitle')}</h3>
            <p className="mt-1 text-xs surface-muted">{t('channelMonitorV2.settings.platformsHint')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="badge badge-primary">
              {t('channelMonitorV2.settings.platformsEnabled', { enabled: props.modelValue.filter(item => item.enabled).length, total: props.modelValue.length })}
            </span>
            <span className="badge badge-gray">{t('channelMonitorV2.settings.excludedCount', { count: excludedCount })}</span>
          </div>
        </header>
        <div className="manager-workspace">
          <aside className="manager-rail">
            <div className="mb-3 flex items-center justify-between gap-2">
              <strong className="text-xs">{t('channelMonitorV2.settings.platformList')}</strong>
              {availablePlatforms.length ? <button className="btn btn-ghost btn-sm"
                type="button"
                disabled={props.disabled}
                aria-expanded={addingPlatform}
                aria-label={t('channelMonitorV2.settings.addPlatform')}
                data-testid="open-add-platform"
                onClick={() => setAddingPlatform(v => !v)}><Icon name="plus" size="sm" /></button> : null}
            </div>
            {addingPlatform && availablePlatforms.length ? <div className="surface-subcard mb-3 space-y-2 p-2">
              <Select searchable={true}
                options={availablePlatforms}
                disabled={props.disabled}
                aria-label={t('channelMonitorV2.settings.selectPlatform')}
                placeholder={t('channelMonitorV2.settings.selectPlatform')}
                value={newPlatform}
                onChange={v => { if (typeof v === 'string') setNewPlatform(v) }} />
              <button className="btn btn-secondary btn-sm w-full"
                type="button"
                disabled={props.disabled || !newPlatform}
                data-testid="add-platform"
                onClick={addPlatform}>{t('channelMonitorV2.settings.addPlatform')}</button>
            </div> : null}
            <input className="input"
              type="search"
              placeholder={t('channelMonitorV2.settings.searchPlatforms')}
              aria-label={t('channelMonitorV2.settings.searchPlatforms')}
              value={platformQuery ?? ''}
              onChange={($event: any) => setPlatformQuery($event.target.value)} />
            <div className="manager-platform-list mt-3" role="group" aria-label={t('channelMonitorV2.settings.platformList')}>
              {filteredPlatforms.map((platform) => (<button className={cls("manager-platform", { active: activeId === platform.platform })}
                type="button"
                aria-pressed={activeId === platform.platform}
                data-platform={platform.platform}
                onClick={() => setActiveId(platform.platform)}
                key={platform.platform}>
                <span className="manager-avatar">{platformLabel(platform.platform).slice(0, 2).toUpperCase()}</span>
                <span className="min-w-0 flex-1 text-left">
                  <strong className="block truncate text-sm">{platformLabel(platform.platform)}</strong>
                  <small className="mt-1 flex items-center gap-1.5 surface-muted">
                    <span className={cls("manager-dot console-data-mark", platform.enabled ? 'bg-emerald-500' : 'bg-gray-400')}></span>
                    {t(platform.enabled ? 'channelMonitorV2.settings.platformEnabled' : 'channelMonitorV2.settings.platformPaused')}
                  </small>
                </span>
                <span className="text-xs surface-muted">
                  {displayMode(platform) === 'all' ? t('channelMonitorV2.settings.allShort') : platform.models.length}
                </span>
              </button>))}
              {!filteredPlatforms.length ? <p className="p-3 text-xs surface-muted">{t('channelMonitorV2.settings.noPlatforms')}</p> : null}
            </div>
          </aside>
          {active ? <section className="manager-main" aria-label={platformLabel(active.platform)}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h4 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
                  {platformLabel(active.platform)}
                  {" "}
                  <span className="badge badge-gray text-xs font-normal">{active.platform}</span>
                </h4>
                <p className="mt-1 text-xs surface-muted">
                  {t(displayMode(active) === 'all' ? 'channelMonitorV2.settings.allModelsSummary' : 'channelMonitorV2.settings.selectedModelsSummary', { count: active.models.length })}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <Toggle modelValue={active.enabled}
                  disabled={props.disabled}
                  aria-label={t('channelMonitorV2.settings.enablePlatform', { platform: platformLabel(active.platform) })}
                  onChange={enabled => updateActive({ ...active, enabled })} />
                <button className="btn btn-ghost btn-sm text-red-600 dark:text-red-400"
                  type="button"
                  disabled={props.disabled}
                  data-testid="remove-platform"
                  onClick={removePlatform}>{t('channelMonitorV2.settings.removePlatform')}</button>
              </div>
            </div>
            <div className="tabs mt-5 w-fit max-w-full" role="group" aria-label={t('channelMonitorV2.settings.displayMode')}>
              {(['all', 'selected'] as const).slice().map((mode) => (<button className={cls("tab", displayMode(active) === mode && 'tab-active')}
                type="button"
                aria-pressed={displayMode(active) === mode}
                disabled={props.disabled}
                data-mode={mode}
                onClick={() => setMode(mode)}
                key={mode}>
                {t(mode === 'all' ? 'channelMonitorV2.settings.badgeAllModels' : 'channelMonitorV2.settings.selectedAndOther')}
              </button>))}
            </div>
            <p className="mt-3 text-xs leading-relaxed surface-muted">
              {t(displayMode(active) === 'all' ? 'channelMonitorV2.settings.allRule' : 'channelMonitorV2.settings.selectedRule')}
            </p>
            <div className="manager-category-tabs mt-5" role="group" aria-label={t('channelMonitorV2.settings.modelCategories')}>
              {categories.map((category) => (<button type="button"
                aria-pressed={tab === category}
                data-category={category}
                onClick={() => setTab(category)}
                key={category}>
                {categoryLabel(category)}
                {" "}
                <span className="badge badge-gray">{lists[category].length}</span>
              </button>))}
            </div>
            {tab !== 'named' ? <p className={cls("manager-note", { excluded: tab === 'excluded' })}>
              {t(tab === 'excluded' ? 'channelMonitorV2.settings.excludedHint' : 'channelMonitorV2.settings.otherHint')}
            </p> : null}
            {catalogError ? <div className="manager-note excluded flex flex-wrap items-center justify-between gap-2" role="alert">
              <span>{t('channelMonitorV2.settings.catalogFailed')}{" "}{catalogError}</span>
              <button className="btn btn-ghost btn-sm" type="button" onClick={loadCatalog}>{t('channelMonitorV2.settings.retry')}</button>
            </div> : null}
            <div className="mt-4 flex items-center gap-2">
              <input className="input min-w-0 flex-1"
                type="search"
                placeholder={t('channelMonitorV2.settings.searchModels')}
                aria-label={t('channelMonitorV2.settings.searchModels')}
                value={query ?? ''}
                onChange={($event: any) => setQuery($event.target.value)} />
              <button className="btn btn-primary shrink-0"
                type="button"
                disabled={props.disabled || (displayMode(active) === 'all' && tab !== 'excluded')}
                data-testid="open-model-picker"
                onClick={openPicker}>
                <Icon name="plus" size="sm" />
                {t(tab === 'excluded' ? 'channelMonitorV2.settings.addExclusion' : 'channelMonitorV2.settings.addModels')}
              </button>
            </div>
            {selection.length ? <div className="manager-batch mt-3" role="group" aria-label={t('channelMonitorV2.settings.batchActions')}>
              <span className="text-xs">{t('channelMonitorV2.settings.selectedCount', { count: selection.length })}</span>
              {tab === 'named' && displayMode(active) === 'selected' ? <button className="btn btn-secondary btn-sm"
                type="button"
                disabled={props.disabled}
                data-batch="other"
                onClick={() => act('other', selection)}>{t('channelMonitorV2.settings.moveToOther')}</button> : null}
              {tab === 'other' ? <button className="btn btn-secondary btn-sm"
                type="button"
                disabled={props.disabled}
                data-batch="name"
                onClick={() => act('name', selection)}>{t('channelMonitorV2.settings.showIndividually')}</button> : null}
              {tab !== 'excluded' ? <button className="btn btn-secondary btn-sm text-red-600"
                type="button"
                disabled={props.disabled}
                data-batch="exclude"
                onClick={() => act('exclude', selection)}>{t('channelMonitorV2.settings.excludeModels')}</button> : <button className="btn btn-secondary btn-sm"
                type="button"
                disabled={props.disabled}
                data-batch="restore"
                onClick={() => act('restore', selection)}>{t('channelMonitorV2.settings.restoreModels')}</button>}
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => setSelection([])}>{t('channelMonitorV2.settings.clearSelection')}</button>
            </div> : null}
            <div className="my-3 flex flex-wrap items-center justify-between gap-2 text-xs surface-muted">
              <label className="flex cursor-pointer items-center gap-2">
                <input className="rounded"
                  type="checkbox"
                  checked={allVisibleSelected}
                  disabled={props.disabled || !visibleModels.length}
                  data-testid="select-visible-models"
                  onChange={($event: any) => selectVisible(($event.target as HTMLInputElement).checked)} />
                {t('channelMonitorV2.settings.selectResults')}
              </label>
              <span>
                {catalogLoading ? t('channelMonitorV2.settings.loading') : t('channelMonitorV2.settings.resultCount', { count: visibleModels.length })}
              </span>
            </div>
            <div className="manager-model-container">
              <div className="manager-models" role="group" aria-label={categoryLabel(tab)} aria-busy={catalogLoading}>
                {visibleModels.map((model) => (<div className={cls("manager-model", { selected: selection.includes(model) })} data-model={model} key={model}>
                  <input className="rounded"
                    type="checkbox"
                    checked={selection.includes(model)}
                    disabled={props.disabled}
                    aria-label={t('channelMonitorV2.settings.selectModel', { model })}
                    onChange={() => toggleModel(model)} />
                  <span className="min-w-0 flex-1 break-all text-sm font-medium">{model}</span>
                  <div className="flex shrink-0 gap-1">
                    {tab === 'other' ? <button className="manager-icon"
                      type="button"
                      disabled={props.disabled}
                      aria-label={t('channelMonitorV2.settings.showModel', { model })}
                      title={t('channelMonitorV2.settings.modelActionTooltips.name')}
                      data-action="name"
                      onClick={() => act('name', [model])}><Icon name="plus" size="sm" /></button> : null}
                    {tab === 'named' && displayMode(active) === 'selected' ? <button className="manager-icon"
                      type="button"
                      disabled={props.disabled}
                      aria-label={t('channelMonitorV2.settings.moveModel', { model })}
                      title={t('channelMonitorV2.settings.modelActionTooltips.other')}
                      data-action="other"
                      onClick={() => act('other', [model])}><Icon name="arrowRight" size="sm" /></button> : null}
                    {tab !== 'excluded' ? <button className="manager-icon text-red-600 dark:text-red-400"
                      type="button"
                      disabled={props.disabled}
                      aria-label={t('channelMonitorV2.settings.excludeModel', { model })}
                      title={t('channelMonitorV2.settings.modelActionTooltips.exclude')}
                      data-action="exclude"
                      onClick={() => act('exclude', [model])}><Icon name="eyeOff" size="sm" /></button> : <button className="btn btn-ghost btn-sm"
                      type="button"
                      disabled={props.disabled}
                      title={t('channelMonitorV2.settings.modelActionTooltips.restore')}
                      data-action="restore"
                      onClick={() => act('restore', [model])}>{t('channelMonitorV2.settings.restoreModels')}</button>}
                  </div>
                </div>))}
                {!visibleModels.length ? <p className="manager-empty text-sm surface-muted">
                  {t(catalogLoading ? 'channelMonitorV2.settings.loading' : catalogError && tab !== 'excluded' ? 'channelMonitorV2.settings.catalogUnavailable' : query ? 'channelMonitorV2.settings.noModelResults' : tab === 'other' ? 'channelMonitorV2.settings.noOtherModels' : tab === 'excluded' ? 'channelMonitorV2.settings.noExcludedModels' : 'channelMonitorV2.settings.noNamedModels')}
                </p> : null}
              </div>
            </div>
            <p className="mt-3 text-xs surface-muted">{t('channelMonitorV2.settings.modelActionHint')}</p>
          </section> : <div className="manager-empty text-sm surface-muted">{t('channelMonitorV2.settings.noPlatforms')}</div>}
        </div>
        {undoSnapshot ? <div className="manager-undo" role="status">
          <span>{t('channelMonitorV2.settings.platformChangesPending')}</span>
          <button className="btn btn-ghost btn-sm" type="button" disabled={props.disabled} data-testid="undo-model-change" onClick={undo}>{t('channelMonitorV2.settings.undo')}</button>
        </div> : null}
        <MonitorModelPicker open={pickerOpen}
          anchor={pickerAnchor}
          title={t(pickerExclude ? 'channelMonitorV2.settings.addExclusion' : 'channelMonitorV2.settings.addModels')}
          candidates={candidates}
          unavailable={pickerUnavailable}
          onClose={() => setPickerOpen(false)}
          onApply={applyPicker} />
      </section>
    </>
  )
}
