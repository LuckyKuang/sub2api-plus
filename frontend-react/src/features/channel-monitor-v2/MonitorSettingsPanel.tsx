/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks */ // @ts-nocheck
import './MonitorSettingsPanel.css'// Ported 1:1 from frontend/src/features/channel-monitor-v2/MonitorSettingsPanel.vue
import { useSetup, ref, computed, watch, onMounted, useI18n, cls, vFor, toNumber } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { platformLabel as getPlatformLabel } from '@/utils/platformColors'
import MonitorPlatformManager from './MonitorPlatformManager'
import { normalizePlatform } from './monitorModelSettings'
import { useAppStore } from '@/lib/vueCompatServices'
import { extractApiErrorMessage } from '@/utils/apiError'
import { getChannelMonitorMode, isChannelMonitorV2Mode } from '@/utils/featureFlags'
import {
  getConfig,
  updateConfig,
  MONITOR_ERROR_CATEGORIES,
  type MonitorConfig,
} from '@/api/channelMonitorV2'
import { adminAPI } from '@/api/admin'
import type { AdminGroup } from '@/types'
import { Icon } from '@/components/common/Icon'
import { Link as RouterLink } from 'react-router-dom'
import { Toggle } from '@/components/common/Toggle'

export default function MonitorSettingsPanel(props: any) {
  const $s = useSetup((props: any) => {


    const { t, te } = useI18n()
    const appStore = useAppStore()
    const loading = ref(true)
    const saving = ref(false)
    const draft = ref<MonitorConfig | null>(null)
    const original = ref('')
    const groups = ref<AdminGroup[]>([])
    const groupQuery = ref('')
    const configRevision = ref(0)
    const saveConflict = ref(false)
    const filteredGroups = computed(() => groups.value.filter(group =>
      `${group.name} ${getPlatformLabel(group.platform)} ${group.id}`.toLowerCase().includes(groupQuery.value.trim().toLowerCase())
    ))
    const dirty = computed(() => (draft.value ? JSON.stringify(draft.value) !== original.value : false))
    const errorCategories = MONITOR_ERROR_CATEGORIES
    const countedErrorCategoryCount = computed(
      () => errorCategories.length - (draft.value?.ignored_error_categories?.length || 0)
    )
    /** System settings mode must be v2 for aggregation to run; config remains editable for prep. */
    const systemModeV2 = computed(() => isChannelMonitorV2Mode())
    const systemModeLabel = computed(() => {
      if (!appStore.cachedPublicSettings?.channel_monitor_enabled) {
        return t('channelMonitorV2.settings.modeClosed')
      }
      const mode = getChannelMonitorMode()
      if (mode === 'v3') return t('channelMonitorV3.modeV3')
      return mode === 'v1'
        ? t('channelMonitorV2.settings.modeV1')
        : t('channelMonitorV2.settings.modeV2')
    })
    const defaultThresholds = {
      minimum_sample: 50,
      warning_error_rate: 0.05,
      critical_error_rate: 0.20,
      target_ttft_ms: 3000,
      warning_ttft_ms: 3000,
      critical_ttft_ms: 10000,
      // Higher is better: below 85% watch, below 60% critical.
      warning_cache_rate: 0.85,
      critical_cache_rate: 0.60,
      error_weight: 0.60,
      ttft_weight: 0.20,
      cache_weight: 0.20,
    }

    /** Factory ignored categories (matches backend DefaultChannelMonitorV2IgnoredErrorCategories). */
    const defaultIgnoredErrorCategories = [
      'authentication',
      'client_cancelled',
      'content_policy',
      'context_limit',
      'group_access',
      'model_unsupported',
      'not_found',
      'quota_or_balance',
    ] as const
    function percentModel(key: 'warning_error_rate' | 'critical_error_rate' | 'warning_cache_rate' | 'critical_cache_rate') {
      return computed({
        get: () => ((draft.value?.health_thresholds?.[key] ?? defaultThresholds[key]) * 100),
        set: (value: number) => {
          if (!draft.value) return
          draft.value.health_thresholds[key] = Math.max(0, Math.min(100, Number(value) || 0)) / 100
        },
      })
    }
    const warningErrorPercent = percentModel('warning_error_rate')
    const criticalErrorPercent = percentModel('critical_error_rate')
    const warningCachePercent = percentModel('warning_cache_rate')
    const criticalCachePercent = percentModel('critical_cache_rate')

    function toggleGroup(id: number) {
      if (!draft.value) return
      draft.value.group_ids = draft.value.group_ids.includes(id)
        ? draft.value.group_ids.filter((value) => value !== id)
        : [...draft.value.group_ids, id].sort((a, b) => a - b)
    }

    function isCategoryIgnored(category: string): boolean {
      return Boolean(draft.value?.ignored_error_categories?.includes(category))
    }

    function toggleIgnoredCategory(category: string) {
      if (!draft.value) return
      const current = new Set(draft.value.ignored_error_categories || [])
      if (current.has(category)) current.delete(category)
      else current.add(category)
      draft.value.ignored_error_categories = [...current].sort()
    }

    function categoryLabel(category: string) {
      const key = `channelMonitorV2.errorCategories.${category}`
      return te(key) ? t(key) : category
    }

    const platformLabel = getPlatformLabel

    function normalizeConfig(value: MonitorConfig): MonitorConfig {
      const ignored = value.ignored_error_categories
      return {
        ...value,
        platforms: value.platforms.map(normalizePlatform),
        group_ids: [...value.group_ids],
        health_thresholds: { ...defaultThresholds, ...(value.health_thresholds || {}) },
        // Preserve explicit empty arrays from the server (operator cleared all).
        ignored_error_categories: [
          ...(ignored == null ? [...defaultIgnoredErrorCategories] : ignored),
        ].sort(),
      }
    }

    function cloneConfig(value: MonitorConfig): MonitorConfig {
      return JSON.parse(JSON.stringify(value)) as MonitorConfig
    }

    function resetDraft() {
      if (!original.value || saving.value) return
      draft.value = JSON.parse(original.value) as MonitorConfig
      configRevision.value++
    }

    async function load() {
      loading.value = true
      try {
        const [value, groupRows] = await Promise.all([getConfig(), adminAPI.groups.getAllIncludingInactive()])
        const normalized = normalizeConfig(value)
        draft.value = cloneConfig(normalized)
        groups.value = groupRows
        original.value = JSON.stringify(normalized)
        saveConflict.value = false
        configRevision.value++
      } catch (error) {
        appStore.showError(extractApiErrorMessage(error, t('channelMonitorV2.settings.loadFailed')))
      } finally {
        loading.value = false
      }
    }

    async function save() {
      if (!draft.value || saving.value || saveConflict.value) return
      saving.value = true
      try {
        const payload = normalizeConfig(draft.value)
        const value = await updateConfig(payload)
        const normalized = normalizeConfig(value)
        draft.value = cloneConfig(normalized)
        original.value = JSON.stringify(normalized)
        saveConflict.value = false
        configRevision.value++
        appStore.showSuccess(t('channelMonitorV2.settings.saveSuccess'))
      } catch (error) {
        appStore.showError(extractApiErrorMessage(error, t('channelMonitorV2.settings.saveFailed')))
        const status = (error as { status?: number; response?: { status?: number } })?.status ?? (error as { response?: { status?: number } })?.response?.status
        saveConflict.value = status === 409
      } finally {
        saving.value = false
      }
    }

    onMounted(load)

    return { t, save, load, toggleGroup, platformLabel, errorCategories, isCategoryIgnored, toggleIgnoredCategory, categoryLabel, warningErrorPercent, criticalErrorPercent, warningCachePercent, criticalCachePercent, resetDraft, saving, dirty, saveConflict, systemModeLabel, systemModeV2, loading, draft, configRevision, groupQuery, filteredGroups, countedErrorCategoryCount }
  }, props)
  const { t, save, load, toggleGroup, platformLabel, errorCategories, isCategoryIgnored, toggleIgnoredCategory, categoryLabel, warningErrorPercent, criticalErrorPercent, warningCachePercent, criticalCachePercent, resetDraft, saving, dirty, saveConflict, systemModeLabel, systemModeV2, loading, draft, configRevision, groupQuery, filteredGroups, countedErrorCategoryCount } = $s
  return (
    <>
      <section className={cls("w-full space-y-5 py-2", props.className)}>
              <header className="page-header glass-surface workspace-shell mb-0 flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6">
                <div className="min-w-0">
                  <h2 className="page-title flex items-center gap-2 text-xl font-black text-gray-900 dark:text-white">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50/[0.15] text-blue-500 dark:bg-blue-900/30 dark:text-blue-400"><Icon name="chart" size="sm" /></span>
                    {" "}
                    {t('channelMonitorV2.settings.title')}
                  </h2>
                  <p className="page-description mt-1.5 text-xs surface-muted">{t('channelMonitorV2.settings.description')}</p>
                </div>
                <button className="btn btn-primary" type="button" disabled={saving.value || !dirty.value || saveConflict.value} onClick={save}><Icon name="check" size="sm" />{" "}{t('channelMonitorV2.settings.save')}</button>
              </header>
              {!systemModeV2.value ? <div className="rounded-lg border border-amber-200 bg-amber-50/90 px-4 py-3 text-sm text-amber-900 dark:border-amber-800/50 dark:bg-amber-900/20 dark:text-amber-100"
                  role="status">
                  {t('channelMonitorV2.settings.modeBanner', {
                mode: systemModeLabel.value,
                modeV2: t('channelMonitorV2.settings.modeV2'),
              })}
                  {" "}
                  <RouterLink className="ml-1 font-medium underline" to="/admin/settings">{t('admin.settings.tabs.features')}</RouterLink>
                </div> : null}
              {loading.value ? <div className="card workspace-shell flex min-h-[200px] items-center justify-center text-sm surface-muted"><span className="animate-pulse">{t('channelMonitorV2.settings.loading')}</span></div> : !draft.value ? <div className="card workspace-shell p-5">
                  <button className="btn btn-secondary" type="button" onClick={load}>{t('channelMonitorV2.settings.retry')}</button>
                </div> : draft.value ? <fieldset className="min-w-0 space-y-5" disabled={saving.value}>
                  {saveConflict.value ? <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-100"
                      role="alert">
                      <p>{t('channelMonitorV2.settings.saveConflict')}</p>
                      <button className="btn btn-secondary btn-sm mt-3" type="button" data-testid="reload-conflict" onClick={load}>{t('channelMonitorV2.settings.reloadConfig')}</button>
                    </div> : null}
                  <div className="card workspace-shell">
                    <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                      <div>
                        <strong className="text-sm font-semibold text-gray-900 dark:text-white">{t('channelMonitorV2.settings.enableTitle')}</strong>
                        <p className="mt-0.5 text-xs surface-muted">{t('channelMonitorV2.settings.enableHint')}</p>
                      </div>
                      <Toggle modelValue={draft.value.enabled} onChange={(v: any) => { draft.value.enabled = v }} />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                      <div>
                        <strong className="text-sm font-semibold text-gray-900 dark:text-white">{t('channelMonitorV2.settings.refreshTitle')}</strong>
                        <p className="mt-0.5 text-xs surface-muted">{t('channelMonitorV2.settings.refreshHint')}</p>
                      </div>
                      <div className="tabs inline-flex w-auto" role="group" aria-label={t('channelMonitorV2.settings.refreshAria')}>
                        <button className={cls("tab", draft.value.refresh_interval_seconds === 60 ? 'tab-active' : '')}
                          type="button"
                          onClick={($event: any) => draft.value.refresh_interval_seconds = 60}>{" 1 min "}</button>
                        <button className={cls("tab", draft.value.refresh_interval_seconds === 300 ? 'tab-active' : '')}
                          type="button"
                          onClick={($event: any) => draft.value.refresh_interval_seconds = 300}>{" 5 min "}</button>
                      </div>
                    </div>
                  </div>
                  <MonitorPlatformManager groupIds={draft.value.group_ids}
                    disabled={saving.value}
                    modelValue={draft.value.platforms}
                    onUpdateModelValue={(v: any) => { draft.value.platforms = v }}
                    key={configRevision.value} />
                  <details className="card settings-collapsible overflow-hidden">
                    <summary className="card-header cursor-pointer list-none flex flex-wrap items-center justify-between gap-2 !py-3">
                      <div>
                        <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{t('channelMonitorV2.settings.groupsTitle')}</h3>
                        <p className="mt-0.5 text-xs surface-muted">
                          {draft.value.group_ids.length
                        ? t('channelMonitorV2.settings.groupsSelected', { count: draft.value.group_ids.length })
                        : t('channelMonitorV2.settings.groupsAll')}
                        </p>
                      </div>
                      {draft.value.group_ids.length ? <button className="btn btn-ghost btn-sm"
                          type="button"
                          onClick={($event: any) => { $event.stopPropagation(); $event.preventDefault(); draft.value.group_ids = [] }}>{t('channelMonitorV2.settings.groupsAll')}</button> : null}
                    </summary>
                    <div className="px-5 pt-3">
                      <input className="input"
                        type="search"
                        aria-label={t('channelMonitorV2.settings.searchGroups')}
                        placeholder={t('channelMonitorV2.settings.searchGroups')}
                        value={groupQuery.value ?? ''}
                        onChange={($event: any) => { groupQuery.value = $event.target.value }} />
                    </div>
                    <div className="max-h-[min(40vh,280px)] overflow-y-auto px-3 py-2 sm:px-4">
                      <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                        {vFor(filteredGroups.value, (group) => (<label className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition hover:surface-hover"
                            key={group.id}>
                            <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500/40"
                              type="checkbox"
                              checked={draft.value.group_ids.includes(group.id)}
                              onChange={($event: any) => toggleGroup(group.id)} />
                            <span className="min-w-0 flex-1 truncate font-medium text-gray-800 dark:text-gray-100">{group.name}</span>
                            <small className="shrink-0 text-xs surface-muted">{platformLabel(group.platform)}{" · #"}{group.id}</small>
                          </label>))}
                      </div>
                      {filteredGroups.value.length === 0 ? <p className="empty-state py-8 text-sm surface-muted">{t('channelMonitorV2.settings.groupsEmpty')}</p> : null}
                    </div>
                  </details>
                  <details className="card settings-collapsible overflow-hidden">
                    <summary className="card-header cursor-pointer list-none !py-3">
                      <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{t('channelMonitorV2.settings.errorsTitle')}</h3>
                      <p className="mt-0.5 text-xs surface-muted">{t('channelMonitorV2.settings.errorsHint')}</p>
                    </summary>
                    <div className="max-h-[min(40vh,320px)] overflow-y-auto px-3 py-2 sm:px-4">
                      <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                        {vFor(errorCategories, (category) => (<label className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition hover:surface-hover"
                            key={category}>
                            <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500/40"
                              type="checkbox"
                              checked={isCategoryIgnored(category)}
                              onChange={($event: any) => toggleIgnoredCategory(category)} />
                            <span className="min-w-0 flex-1 truncate font-medium text-gray-800 dark:text-gray-100">{categoryLabel(category)}</span>
                            <small className="shrink-0 font-mono text-[10px] surface-muted">{category}</small>
                          </label>))}
                      </div>
                    </div>
                    <div className="border-t border-[var(--surface-edge)] px-5 py-3 text-xs surface-muted">
                      {t('channelMonitorV2.settings.ignoredSummary', {
                    ignored: draft.value.ignored_error_categories?.length || 0,
                    counted: countedErrorCategoryCount.value,
                  })}
                    </div>
                  </details>
                  <details className="card settings-collapsible overflow-hidden">
                    <summary className="card-header cursor-pointer list-none !py-3">
                      <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{t('channelMonitorV2.settings.healthTitle')}</h3>
                      <p className="mt-0.5 text-xs surface-muted">{t('channelMonitorV2.settings.healthHint')}</p>
                    </summary>
                    <div className="grid grid-cols-1 gap-4 px-5 py-4 sm:grid-cols-2 lg:grid-cols-4">
                      <label className="block">
                        <span className="input-label">{t('channelMonitorV2.settings.fields.minimumSample')}</span>
                        <input className="input"
                          type="number"
                          min="1"
                          max="10000"
                          value={draft.value.health_thresholds.minimum_sample ?? ''}
                          onChange={($event: any) => { draft.value.health_thresholds.minimum_sample = toNumber($event.target.value) }} />
                      </label>
                      <label className="block">
                        <span className="input-label">{t('channelMonitorV2.settings.fields.warningError')}</span>
                        <input className="input"
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          value={warningErrorPercent.value ?? ''}
                          onChange={($event: any) => { warningErrorPercent.value = toNumber($event.target.value) }} />
                      </label>
                      <label className="block">
                        <span className="input-label">{t('channelMonitorV2.settings.fields.criticalError')}</span>
                        <input className="input"
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          value={criticalErrorPercent.value ?? ''}
                          onChange={($event: any) => { criticalErrorPercent.value = toNumber($event.target.value) }} />
                      </label>
                      <label className="block">
                        <span className="input-label">{t('channelMonitorV2.settings.fields.targetTtft')}</span>
                        <input className="input"
                          type="number"
                          min="1"
                          step="100"
                          value={draft.value.health_thresholds.target_ttft_ms ?? ''}
                          onChange={($event: any) => { draft.value.health_thresholds.target_ttft_ms = toNumber($event.target.value) }} />
                      </label>
                      <label className="block">
                        <span className="input-label">{t('channelMonitorV2.settings.fields.warningTtft')}</span>
                        <input className="input"
                          type="number"
                          min="1"
                          step="100"
                          value={draft.value.health_thresholds.warning_ttft_ms ?? ''}
                          onChange={($event: any) => { draft.value.health_thresholds.warning_ttft_ms = toNumber($event.target.value) }} />
                      </label>
                      <label className="block">
                        <span className="input-label">{t('channelMonitorV2.settings.fields.criticalTtft')}</span>
                        <input className="input"
                          type="number"
                          min="1"
                          step="100"
                          value={draft.value.health_thresholds.critical_ttft_ms ?? ''}
                          onChange={($event: any) => { draft.value.health_thresholds.critical_ttft_ms = toNumber($event.target.value) }} />
                      </label>
                      <label className="block">
                        <span className="input-label">{t('channelMonitorV2.settings.fields.warningCache')}</span>
                        <input className="input"
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          value={warningCachePercent.value ?? ''}
                          onChange={($event: any) => { warningCachePercent.value = toNumber($event.target.value) }} />
                      </label>
                      <label className="block">
                        <span className="input-label">{t('channelMonitorV2.settings.fields.criticalCache')}</span>
                        <input className="input"
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          value={criticalCachePercent.value ?? ''}
                          onChange={($event: any) => { criticalCachePercent.value = toNumber($event.target.value) }} />
                      </label>
                    </div>
                  </details>
                  <div className="space-y-2">
                    <div className="surface-subcard px-4 py-3 text-xs surface-muted">
                      <p className="font-medium text-gray-800 dark:text-gray-100">{t('channelMonitorV2.settings.userContractTitle')}</p>
                      <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
                        <li>{t('channelMonitorV2.settings.userContract.health')}</li>
                        <li>{t('channelMonitorV2.settings.userContract.trend')}</li>
                        <li>{t('channelMonitorV2.settings.userContract.latency')}</li>
                        <li>{t('channelMonitorV2.settings.userContract.models')}</li>
                      </ul>
                    </div>
                  </div>
                  <div className="surface-subcard flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs surface-muted">
                    <span>
                      {t(dirty.value ? 'channelMonitorV2.settings.unsavedChanges' : 'channelMonitorV2.settings.noChanges')}
                    </span>
                    <button className="btn btn-ghost btn-sm"
                      type="button"
                      disabled={!dirty.value || saving.value}
                      data-testid="reset-draft"
                      onClick={resetDraft}>{t('channelMonitorV2.settings.resetChanges')}</button>
                  </div>
                </fieldset> : null}
            </section>
    </>
  )
}
