/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks */ // @ts-nocheck
import './MonitorPlatformManager.css'// Ported 1:1 from frontend/src/features/channel-monitor-v2/MonitorPlatformManager.vue
import { useSetup, ref, computed, watch, onBeforeUnmount, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { getModelCatalog, type MonitorModelCatalogItem, type MonitorPlatformConfig } from '@/api/channelMonitorV2'
import { CONCRETE_PLATFORM_OPTIONS } from '@/constants/platforms'
import { platformLabel as getPlatformLabel } from '@/utils/platformColors'
import { extractApiErrorMessage } from '@/utils/apiError'
import { getModelsByPlatform } from '@/lib/vueCompatServices'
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
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
    const { t } = useI18n()
    const activeId = ref(props.modelValue[0]?.platform ?? '')
    const active = computed(() => props.modelValue.find(item => item.platform === activeId.value))
    const platformLabel = getPlatformLabel
    const platformQuery = ref('')
    const query = ref('')
    const tab = ref<ModelCategory>('named')
    const categories: ModelCategory[] = ['named', 'other', 'excluded']
    const selection = ref<string[]>([])
    const addingPlatform = ref(false)
    const newPlatform = ref('')
    const catalog = ref<MonitorModelCatalogItem[]>([])
    const catalogLoading = ref(false)
    const catalogError = ref('')
    const undoSnapshot = ref<MonitorPlatformConfig[] | null>(null)
    const pickerOpen = ref(false)
    const pickerExclude = ref(false)
    const pickerAnchor = ref<HTMLElement | null>(null)
    let catalogRevision = 0
    let controller: AbortController | undefined
    const availablePlatforms = computed(() => CONCRETE_PLATFORM_OPTIONS.filter(option => !props.modelValue.some(item => item.platform === option.value)))
    const filteredPlatforms = computed(() => props.modelValue.filter(item => `${platformLabel(item.platform)} ${item.platform}`.toLowerCase().includes(platformQuery.value.trim().toLowerCase())))
    const excludedCount = computed(() => props.modelValue.reduce((sum, platform) => sum + (platform.excluded_models?.length ?? 0), 0))
    const lists = computed(() => active.value ? modelCategories(active.value, catalog.value) : { named: [], other: [], excluded: [] })
    const visibleModels = computed(() => lists.value[tab.value].filter(model => model.toLowerCase().includes(query.value.trim().toLowerCase())))
    const allVisibleSelected = computed(() => visibleModels.value.length > 0 && visibleModels.value.every(model => selection.value.includes(model)))
    // Only platforms with an explicit existing preset are eligible; the generic helper falls back to Claude for unknown IDs.
    const presetPlatforms = new Set(['openai', 'anthropic', 'claude', 'gemini', 'antigravity', 'zhipu', 'qwen', 'deepseek', 'mistral', 'meta', 'xai', 'grok', 'cohere', 'yi', 'moonshot', 'kimi', 'opencode_go', 'typesafe', 'doubao', 'stepfun', 'minimax', 'baidu', 'spark', 'hunyuan', 'perplexity'])
    const candidates = computed(() => {
      const platform = active.value
      if (!platform) return []
      const entries = catalog.value.filter(item => item.platform === platform.platform)
      const observed = entries.filter(item => item.sources.includes('success') || item.sources.includes('error')).map(item => item.model)
      const known = entries.map(item => item.model)
      const defaults = presetPlatforms.has(platform.platform) ? getModelsByPlatform(platform.platform) : []
      return normalizeModelIds([...known, ...defaults, ...platform.models, ...(platform.excluded_models ?? [])]).map(model => ({
        model,
        source: observed.includes(model) ? 'observed' as const : platform.excluded_models?.includes(model) ? 'excluded' as const : platform.models.includes(model) || known.includes(model) ? 'configured' as const : 'preset' as const,
      }))
    })
    const pickerUnavailable = computed(() => !active.value ? [] : pickerExclude.value ? active.value.excluded_models ?? [] : active.value.models)
    function categoryLabel(category: ModelCategory) {
      return t(category === 'named' ? displayMode(active.value!) === 'all' ? 'channelMonitorV2.settings.knownModels' : 'channelMonitorV2.settings.individualModels' : category === 'other' ? 'channelMonitorV2.otherModels' : 'channelMonitorV2.settings.excludedModels')
    }
    function clonePlatforms(value: MonitorPlatformConfig[]) { return value.map(platform => ({ ...platform, models: [...platform.models], excluded_models: [...(platform.excluded_models ?? [])] })) }
    function commit(value: MonitorPlatformConfig[]) {
      if (props.disabled) return
      undoSnapshot.value = clonePlatforms(props.modelValue)
      emit('update:modelValue', value)
      selection.value = []
    }
    function updateActive(value: MonitorPlatformConfig) { commit(props.modelValue.map(platform => platform.platform === value.platform ? value : platform)) }
    function setMode(mode: 'all' | 'selected') { if (active.value && displayMode(active.value) !== mode) updateActive({ ...active.value, model_display_mode: mode }) }
    function addPlatform() {
      if (!availablePlatforms.value.some(option => option.value === newPlatform.value)) return
      const id = newPlatform.value
      commit([...props.modelValue, normalizePlatform({ platform: id, enabled: true, models: [], model_display_mode: 'all' })])
      activeId.value = id; newPlatform.value = ''; addingPlatform.value = false; platformQuery.value = ''
    }
    function removePlatform() { if (active.value) commit(props.modelValue.filter(item => item.platform !== activeId.value)) }
    function act(action: ModelAction, models: string[]) { if (active.value) updateActive(applyModelAction(active.value, action, models)) }
    function undo() { if (undoSnapshot.value && !props.disabled) { emit('update:modelValue', clonePlatforms(undoSnapshot.value)); undoSnapshot.value = null; selection.value = [] } }
    function toggleModel(model: string) { selection.value = selection.value.includes(model) ? selection.value.filter(value => value !== model) : [...selection.value, model] }
    function selectVisible(checked: boolean) { selection.value = checked ? normalizeModelIds([...selection.value, ...visibleModels.value]) : selection.value.filter(model => !visibleModels.value.includes(model)) }
    function openPicker(event: MouseEvent) { pickerAnchor.value = event.currentTarget as HTMLElement; pickerExclude.value = tab.value === 'excluded'; pickerOpen.value = true }
    function applyPicker(models: string[]) { act(pickerExclude.value ? 'exclude' : 'name', models); tab.value = pickerExclude.value ? 'excluded' : 'named' }
    async function loadCatalog() {
      const revision = ++catalogRevision
      controller?.abort()
      selection.value = []
      pickerOpen.value = false
      catalog.value = []; catalogError.value = ''
      if (!activeId.value) { catalogLoading.value = false; return }
      controller = new AbortController()
      catalogLoading.value = true
      try {
        const response = await getModelCatalog(activeId.value, [...props.groupIds], controller.signal)
        if (revision === catalogRevision) catalog.value = response.items
      } catch (error) {
        if (revision === catalogRevision) catalogError.value = extractApiErrorMessage(error, t('channelMonitorV2.settings.catalogUnavailable'))
      } finally {
        if (revision === catalogRevision) catalogLoading.value = false
      }
    }
    watch(() => props.modelValue.map(item => item.platform), ids => { if (!ids.includes(activeId.value)) activeId.value = ids[0] ?? '' })
    watch([activeId, () => props.groupIds.join(',')], loadCatalog, { immediate: true })
    watch(activeId, () => { tab.value = 'named'; query.value = ''; selection.value = []; pickerOpen.value = false })
    watch(tab, () => { query.value = ''; selection.value = [] })
    watch(() => props.disabled, disabled => { if (disabled) pickerOpen.value = false })
    onBeforeUnmount(() => { ++catalogRevision; controller?.abort() })

    return { t, addPlatform, platformLabel, updateActive, removePlatform, setMode, categories, categoryLabel, loadCatalog, openPicker, act, selectVisible, toggleModel, undo, applyPicker, excludedCount, addingPlatform, availablePlatforms, newPlatform, platformQuery, filteredPlatforms, activeId, active, tab, lists, catalogError, query, selection, allVisibleSelected, visibleModels, catalogLoading, undoSnapshot, pickerOpen, pickerAnchor, pickerExclude, candidates, pickerUnavailable }
  }, props)
  const { t, addPlatform, platformLabel, updateActive, removePlatform, setMode, categories, categoryLabel, loadCatalog, openPicker, act, selectVisible, toggleModel, undo, applyPicker, excludedCount, addingPlatform, availablePlatforms, newPlatform, platformQuery, filteredPlatforms, activeId, active, tab, lists, catalogError, query, selection, allVisibleSelected, visibleModels, catalogLoading, undoSnapshot, pickerOpen, pickerAnchor, pickerExclude, candidates, pickerUnavailable } = $s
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
                  <span className="badge badge-gray">{t('channelMonitorV2.settings.excludedCount', { count: excludedCount.value })}</span>
                </div>
              </header>
              <div className="manager-workspace">
                <aside className="manager-rail">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <strong className="text-xs">{t('channelMonitorV2.settings.platformList')}</strong>
                    {availablePlatforms.value.length ? <button className="btn btn-ghost btn-sm"
                        type="button"
                        disabled={props.disabled}
                        aria-expanded={addingPlatform.value}
                        aria-label={t('channelMonitorV2.settings.addPlatform')}
                        data-testid="open-add-platform"
                        onClick={($event: any) => addingPlatform.value = !addingPlatform.value}><Icon name="plus" size="sm" /></button> : null}
                  </div>
                  {addingPlatform.value && availablePlatforms.value.length ? <div className="surface-subcard mb-3 space-y-2 p-2">
                      <Select searchable={true}
                        options={availablePlatforms.value}
                        disabled={props.disabled}
                        aria-label={t('channelMonitorV2.settings.selectPlatform')}
                        placeholder={t('channelMonitorV2.settings.selectPlatform')}
                        value={newPlatform.value}
                        onChange={(v: any) => { newPlatform.value = v }} />
                      <button className="btn btn-secondary btn-sm w-full"
                        type="button"
                        disabled={props.disabled || !newPlatform.value}
                        data-testid="add-platform"
                        onClick={addPlatform}>{t('channelMonitorV2.settings.addPlatform')}</button>
                    </div> : null}
                  <input className="input"
                    type="search"
                    placeholder={t('channelMonitorV2.settings.searchPlatforms')}
                    aria-label={t('channelMonitorV2.settings.searchPlatforms')}
                    value={platformQuery.value ?? ''}
                    onChange={($event: any) => { platformQuery.value = $event.target.value }} />
                  <div className="manager-platform-list mt-3" role="group" aria-label={t('channelMonitorV2.settings.platformList')}>
                    {vFor(filteredPlatforms.value, (platform) => (<button className={cls("manager-platform", { active: activeId.value === platform.platform })}
                        type="button"
                        aria-pressed={activeId.value === platform.platform}
                        data-platform={platform.platform}
                        onClick={($event: any) => activeId.value = platform.platform}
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
                    {!filteredPlatforms.value.length ? <p className="p-3 text-xs surface-muted">{t('channelMonitorV2.settings.noPlatforms')}</p> : null}
                  </div>
                </aside>
                {active.value ? <section className="manager-main" aria-label={platformLabel(active.value.platform)}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h4 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
                          {platformLabel(active.value.platform)}
                          {" "}
                          <span className="badge badge-gray text-xs font-normal">{active.value.platform}</span>
                        </h4>
                        <p className="mt-1 text-xs surface-muted">
                          {t(displayMode(active.value) === 'all' ? 'channelMonitorV2.settings.allModelsSummary' : 'channelMonitorV2.settings.selectedModelsSummary', { count: active.value.models.length })}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <Toggle modelValue={active.value.enabled}
                          disabled={props.disabled}
                          aria-label={t('channelMonitorV2.settings.enablePlatform', { platform: platformLabel(active.value.platform) })}
                          onUpdateModelValue={($event: any) => updateActive({ ...active.value, enabled: $event })} />
                        <button className="btn btn-ghost btn-sm text-red-600 dark:text-red-400"
                          type="button"
                          disabled={props.disabled}
                          data-testid="remove-platform"
                          onClick={removePlatform}>{t('channelMonitorV2.settings.removePlatform')}</button>
                      </div>
                    </div>
                    <div className="tabs mt-5 w-fit max-w-full" role="group" aria-label={t('channelMonitorV2.settings.displayMode')}>
                      {vFor(['all', 'selected'] as const, (mode) => (<button className={cls("tab", displayMode(active.value) === mode && 'tab-active')}
                          type="button"
                          aria-pressed={displayMode(active.value) === mode}
                          disabled={props.disabled}
                          data-mode={mode}
                          onClick={($event: any) => setMode(mode)}
                          key={mode}>
                          {t(mode === 'all' ? 'channelMonitorV2.settings.badgeAllModels' : 'channelMonitorV2.settings.selectedAndOther')}
                        </button>))}
                    </div>
                    <p className="mt-3 text-xs leading-relaxed surface-muted">
                      {t(displayMode(active.value) === 'all' ? 'channelMonitorV2.settings.allRule' : 'channelMonitorV2.settings.selectedRule')}
                    </p>
                    <div className="manager-category-tabs mt-5" role="group" aria-label={t('channelMonitorV2.settings.modelCategories')}>
                      {vFor(categories, (category) => (<button type="button"
                          aria-pressed={tab.value === category}
                          data-category={category}
                          onClick={($event: any) => tab.value = category}
                          key={category}>
                          {categoryLabel(category)}
                          {" "}
                          <span className="badge badge-gray">{lists.value[category].length}</span>
                        </button>))}
                    </div>
                    {tab.value !== 'named' ? <p className={cls("manager-note", { excluded: tab.value === 'excluded' })}>
                        {t(tab.value === 'excluded' ? 'channelMonitorV2.settings.excludedHint' : 'channelMonitorV2.settings.otherHint')}
                      </p> : null}
                    {catalogError.value ? <div className="manager-note excluded flex flex-wrap items-center justify-between gap-2" role="alert">
                        <span>{t('channelMonitorV2.settings.catalogFailed')}{" "}{catalogError.value}</span>
                        <button className="btn btn-ghost btn-sm" type="button" onClick={loadCatalog}>{t('channelMonitorV2.settings.retry')}</button>
                      </div> : null}
                    <div className="mt-4 flex items-center gap-2">
                      <input className="input min-w-0 flex-1"
                        type="search"
                        placeholder={t('channelMonitorV2.settings.searchModels')}
                        aria-label={t('channelMonitorV2.settings.searchModels')}
                        value={query.value ?? ''}
                        onChange={($event: any) => { query.value = $event.target.value }} />
                      <button className="btn btn-primary shrink-0"
                        type="button"
                        disabled={props.disabled || (displayMode(active.value) === 'all' && tab.value !== 'excluded')}
                        data-testid="open-model-picker"
                        onClick={openPicker}>
                        <Icon name="plus" size="sm" />
                        {t(tab.value === 'excluded' ? 'channelMonitorV2.settings.addExclusion' : 'channelMonitorV2.settings.addModels')}
                      </button>
                    </div>
                    {selection.value.length ? <div className="manager-batch mt-3" role="group" aria-label={t('channelMonitorV2.settings.batchActions')}>
                        <span className="text-xs">{t('channelMonitorV2.settings.selectedCount', { count: selection.value.length })}</span>
                        {tab.value === 'named' && displayMode(active.value) === 'selected' ? <button className="btn btn-secondary btn-sm"
                            type="button"
                            disabled={props.disabled}
                            data-batch="other"
                            onClick={($event: any) => act('other', selection.value)}>{t('channelMonitorV2.settings.moveToOther')}</button> : null}
                        {tab.value === 'other' ? <button className="btn btn-secondary btn-sm"
                            type="button"
                            disabled={props.disabled}
                            data-batch="name"
                            onClick={($event: any) => act('name', selection.value)}>{t('channelMonitorV2.settings.showIndividually')}</button> : null}
                        {tab.value !== 'excluded' ? <button className="btn btn-secondary btn-sm text-red-600"
                            type="button"
                            disabled={props.disabled}
                            data-batch="exclude"
                            onClick={($event: any) => act('exclude', selection.value)}>{t('channelMonitorV2.settings.excludeModels')}</button> : <button className="btn btn-secondary btn-sm"
                            type="button"
                            disabled={props.disabled}
                            data-batch="restore"
                            onClick={($event: any) => act('restore', selection.value)}>{t('channelMonitorV2.settings.restoreModels')}</button>}
                        <button className="btn btn-ghost btn-sm" type="button" onClick={($event: any) => selection.value = []}>{t('channelMonitorV2.settings.clearSelection')}</button>
                      </div> : null}
                    <div className="my-3 flex flex-wrap items-center justify-between gap-2 text-xs surface-muted">
                      <label className="flex cursor-pointer items-center gap-2">
                        <input className="rounded"
                          type="checkbox"
                          checked={allVisibleSelected.value}
                          disabled={props.disabled || !visibleModels.value.length}
                          data-testid="select-visible-models"
                          onChange={($event: any) => selectVisible(($event.target as HTMLInputElement).checked)} />
                        {t('channelMonitorV2.settings.selectResults')}
                      </label>
                      <span>
                        {catalogLoading.value ? t('channelMonitorV2.settings.loading') : t('channelMonitorV2.settings.resultCount', { count: visibleModels.value.length })}
                      </span>
                    </div>
                    <div className="manager-model-container">
                      <div className="manager-models" role="group" aria-label={categoryLabel(tab.value)} aria-busy={catalogLoading.value}>
                        {vFor(visibleModels.value, (model) => (<div className={cls("manager-model", { selected: selection.value.includes(model) })} data-model={model} key={model}>
                            <input className="rounded"
                              type="checkbox"
                              checked={selection.value.includes(model)}
                              disabled={props.disabled}
                              aria-label={t('channelMonitorV2.settings.selectModel', { model })}
                              onChange={($event: any) => toggleModel(model)} />
                            <span className="min-w-0 flex-1 break-all text-sm font-medium">{model}</span>
                            <div className="flex shrink-0 gap-1">
                              {tab.value === 'other' ? <button className="manager-icon"
                                  type="button"
                                  disabled={props.disabled}
                                  aria-label={t('channelMonitorV2.settings.showModel', { model })}
                                  title={t('channelMonitorV2.settings.modelActionTooltips.name')}
                                  data-action="name"
                                  onClick={($event: any) => act('name', [model])}><Icon name="plus" size="sm" /></button> : null}
                              {tab.value === 'named' && displayMode(active.value) === 'selected' ? <button className="manager-icon"
                                  type="button"
                                  disabled={props.disabled}
                                  aria-label={t('channelMonitorV2.settings.moveModel', { model })}
                                  title={t('channelMonitorV2.settings.modelActionTooltips.other')}
                                  data-action="other"
                                  onClick={($event: any) => act('other', [model])}><Icon name="arrowRight" size="sm" /></button> : null}
                              {tab.value !== 'excluded' ? <button className="manager-icon text-red-600 dark:text-red-400"
                                  type="button"
                                  disabled={props.disabled}
                                  aria-label={t('channelMonitorV2.settings.excludeModel', { model })}
                                  title={t('channelMonitorV2.settings.modelActionTooltips.exclude')}
                                  data-action="exclude"
                                  onClick={($event: any) => act('exclude', [model])}><Icon name="eyeOff" size="sm" /></button> : <button className="btn btn-ghost btn-sm"
                                  type="button"
                                  disabled={props.disabled}
                                  title={t('channelMonitorV2.settings.modelActionTooltips.restore')}
                                  data-action="restore"
                                  onClick={($event: any) => act('restore', [model])}>{t('channelMonitorV2.settings.restoreModels')}</button>}
                            </div>
                          </div>))}
                        {!visibleModels.value.length ? <p className="manager-empty text-sm surface-muted">
                            {t(catalogLoading.value ? 'channelMonitorV2.settings.loading' : catalogError.value && tab.value !== 'excluded' ? 'channelMonitorV2.settings.catalogUnavailable' : query.value ? 'channelMonitorV2.settings.noModelResults' : tab.value === 'other' ? 'channelMonitorV2.settings.noOtherModels' : tab.value === 'excluded' ? 'channelMonitorV2.settings.noExcludedModels' : 'channelMonitorV2.settings.noNamedModels')}
                          </p> : null}
                      </div>
                    </div>
                    <p className="mt-3 text-xs surface-muted">{t('channelMonitorV2.settings.modelActionHint')}</p>
                  </section> : <div className="manager-empty text-sm surface-muted">{t('channelMonitorV2.settings.noPlatforms')}</div>}
              </div>
              {undoSnapshot.value ? <div className="manager-undo" role="status">
                  <span>{t('channelMonitorV2.settings.platformChangesPending')}</span>
                  <button className="btn btn-ghost btn-sm" type="button" disabled={props.disabled} data-testid="undo-model-change" onClick={undo}>{t('channelMonitorV2.settings.undo')}</button>
                </div> : null}
              <MonitorModelPicker open={pickerOpen.value}
                anchor={pickerAnchor.value}
                title={t(pickerExclude.value ? 'channelMonitorV2.settings.addExclusion' : 'channelMonitorV2.settings.addModels')}
                candidates={candidates.value}
                unavailable={pickerUnavailable.value}
                onClose={($event: any) => pickerOpen.value = false}
                onApply={applyPicker} />
            </section>
    </>
  )
}
