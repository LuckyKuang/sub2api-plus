/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls, sty } from '@/utils/classNames'
import { useAppStore } from '@/stores/app'
import { extractApiErrorCode, extractApiErrorMessage } from '@/utils/apiError'
import RuntimeOverview from './components/RuntimeOverview'
import EndpointPool from './components/EndpointPool'
import PolicyPanel from './components/PolicyPanel'
import EventWorkspace from './components/EventWorkspace'
import EventDetailDialog from './components/EventDetailDialog'
import FilterDeleteDialog from './components/FilterDeleteDialog'
import promptAuditAPI from './api'
import type {
  PromptAuditDraft,
  PromptAuditEndpointDraft,
  PromptAuditEvent,
  PromptAuditGroup,
  PromptAuditRuntime,
  PromptDeletePreview,
  PromptEventFilters,
  PromptEventPage,
  PromptLoadErrors,
  PromptProbeResult,
} from './types'
import { buildUpdateRequest, cloneData, configToDraft, draftFingerprint, emptyEventFilters } from './viewModel'
import { ConfirmDialog } from '@/components/common/overlay'
import './promptAuditView.css'
import { Toggle } from '@/components/common/Toggle'

type PromptAuditPageTab = 'config' | 'events'

interface LoadingState {
  config: boolean
  runtime: boolean
  groups: boolean
  events: boolean
  saving: boolean
  detail: boolean
  deleting: boolean
  previewing: boolean
}

interface DeleteRequest {
  mode: '' | 'single' | 'batch'
  ids: number[]
}

export default function PromptAuditView() {
  const { t, i18n } = useTranslation()
  const locale = i18n?.resolvedLanguage || i18n?.language || 'en'
  const tRef = useRef(t)
  tRef.current = t

  const [activeTab, setActiveTab] = useState<PromptAuditPageTab>('events')
  const pageTabs = [
    { id: 'events' as const, label: t('admin.promptAudit.tabs.events') },
    { id: 'config' as const, label: t('admin.promptAudit.tabs.config') },
  ]
  const [serverConfig, setServerConfig] = useState<PromptAuditDraft | null>(null)
  const [draft, setDraft] = useState<PromptAuditDraft | null>(null)
  const [runtime, setRuntime] = useState<PromptAuditRuntime | null>(null)
  const [groups, setGroups] = useState<PromptAuditGroup[]>([])
  const [events, setEvents] = useState<PromptEventPage>({ items: [], total: 0, page: 1, page_size: 20, pages: 0 })
  const [filters, setFilters] = useState<PromptEventFilters>(emptyEventFilters)
  const [appliedFilters, setAppliedFilters] = useState<PromptEventFilters>(emptyEventFilters)
  const [selectedEventIds, setSelectedEventIds] = useState<number[]>([])
  const [activeEvent, setActiveEvent] = useState<PromptAuditEvent | null>(null)
  const [showEventDetail, setShowEventDetail] = useState(false)
  const [probeResults, setProbeResults] = useState<Record<string, PromptProbeResult>>({})
  const [probingIds, setProbingIds] = useState<string[]>([])
  const [showFilterDelete, setShowFilterDelete] = useState(false)
  const [deletePreview, setDeletePreview] = useState<PromptDeletePreview | null>(null)
  const [deletePreviewFilters, setDeletePreviewFilters] = useState<PromptEventFilters | null>(null)
  const [showBlockingConfirmation, setShowBlockingConfirmation] = useState(false)
  const [deleteRequest, setDeleteRequest] = useState<DeleteRequest>({ mode: '', ids: [] })
  const [loading, setLoading] = useState<LoadingState>({ config: false, runtime: false, groups: false, events: false, saving: false, detail: false, deleting: false, previewing: false })
  const [loadErrors, setLoadErrors] = useState<PromptLoadErrors>({ config: '', runtime: '', groups: '', events: '' })
  const dirty = draftFingerprint(draft) !== draftFingerprint(serverConfig)

  const draftRef = useRef(draft)
  draftRef.current = draft
  const serverConfigRef = useRef(serverConfig)
  serverConfigRef.current = serverConfig
  const eventsRef = useRef(events)
  eventsRef.current = events
  const appliedFiltersRef = useRef(appliedFilters)
  appliedFiltersRef.current = appliedFilters
  const selectedEventIdsRef = useRef(selectedEventIds)
  selectedEventIdsRef.current = selectedEventIds
  const probingIdsRef = useRef(probingIds)
  probingIdsRef.current = probingIds
  const deletePreviewRef = useRef(deletePreview)
  deletePreviewRef.current = deletePreview
  const deletePreviewFiltersRef = useRef(deletePreviewFilters)
  deletePreviewFiltersRef.current = deletePreviewFilters
  const deleteRequestRef = useRef(deleteRequest)
  deleteRequestRef.current = deleteRequest

  function errorMessage(error: unknown, fallbackKey: string): string {
    const code = extractApiErrorCode(error)
    if (code) {
      const key = `admin.promptAudit.errors.${code}`
      const translated = tRef.current(key)
      if (translated !== key) return translated
    }
    return extractApiErrorMessage(error, tRef.current(fallbackKey))
  }

  async function loadConfig() {
    setLoading(prev => ({ ...prev, config: true }))
    setLoadErrors(prev => ({ ...prev, config: '' }))
    try {
      const config = await promptAuditAPI.getConfig()
      setServerConfig(configToDraft(config))
      setDraft(configToDraft(config))
    } catch (error) {
      setLoadErrors(prev => ({ ...prev, config: errorMessage(error, 'admin.promptAudit.errors.loadConfig') }))
    } finally {
      setLoading(prev => ({ ...prev, config: false }))
    }
  }
  async function loadRuntime() {
    setLoading(prev => ({ ...prev, runtime: true }))
    setLoadErrors(prev => ({ ...prev, runtime: '' }))
    try { setRuntime(await promptAuditAPI.getRuntime()) }
    catch (error) { setLoadErrors(prev => ({ ...prev, runtime: errorMessage(error, 'admin.promptAudit.errors.loadRuntime') })) }
    finally { setLoading(prev => ({ ...prev, runtime: false })) }
  }
  async function loadGroups() {
    setLoading(prev => ({ ...prev, groups: true }))
    setLoadErrors(prev => ({ ...prev, groups: '' }))
    try { setGroups(await promptAuditAPI.listGroups()) }
    catch (error) { setLoadErrors(prev => ({ ...prev, groups: errorMessage(error, 'admin.promptAudit.errors.loadGroups') })) }
    finally { setLoading(prev => ({ ...prev, groups: false })) }
  }
  async function loadEvents() {
    const currentEvents = eventsRef.current
    const currentFilters = appliedFiltersRef.current
    setLoading(prev => ({ ...prev, events: true }))
    setLoadErrors(prev => ({ ...prev, events: '' }))
    try {
      const result = await promptAuditAPI.listEvents(currentFilters, currentEvents.page, currentEvents.page_size)
      if (!result || !Array.isArray(result.items)) {
        setLoadErrors(prev => ({ ...prev, events: tRef.current('admin.promptAudit.errors.loadEvents') }))
        return
      }
      setEvents(prev => ({ ...prev, ...result }))
      selectedEventIdsRef.current = []
      setSelectedEventIds([])
    } catch (error) {
      setLoadErrors(prev => ({ ...prev, events: errorMessage(error, 'admin.promptAudit.errors.loadEvents') }))
    } finally {
      setLoading(prev => ({ ...prev, events: false }))
    }
  }
  async function loadInitial() {
    await Promise.allSettled([loadConfig(), loadRuntime(), loadGroups(), loadEvents()])
  }

  useEffect(() => {
    void loadInitial()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function replaceDraft(value: PromptAuditDraft) { setDraft(cloneData(value)) }
  function updateEndpoints(value: PromptAuditEndpointDraft[]) {
    if (!draftRef.current) return
    replaceDraft({ ...draftRef.current, endpoints: value })
  }
  function setEnabled(value: boolean) {
    if (!draftRef.current) return
    replaceDraft({ ...draftRef.current, enabled: value, blocking_enabled: value ? draftRef.current.blocking_enabled : false })
  }
  function setBlocking(value: boolean) {
    if (!draftRef.current || !draftRef.current.enabled) return
    if (value && !draftRef.current.blocking_enabled) { setShowBlockingConfirmation(true); return }
    replaceDraft({ ...draftRef.current, blocking_enabled: value })
  }
  function confirmBlocking() {
    setShowBlockingConfirmation(false)
    if (draftRef.current) replaceDraft({ ...draftRef.current, blocking_enabled: true })
  }
  function resetDraft() {
    if (serverConfigRef.current) setDraft(cloneData(serverConfigRef.current))
  }
  async function saveConfig() {
    const currentDraft = draftRef.current
    if (!currentDraft || draftFingerprint(currentDraft) === draftFingerprint(serverConfigRef.current)) return
    setLoading(prev => ({ ...prev, saving: true }))
    try {
      const saved = await promptAuditAPI.updateConfig(buildUpdateRequest(currentDraft))
      setServerConfig(configToDraft(saved))
      setDraft(configToDraft(saved))
      useAppStore.getState().showSuccess(t('admin.promptAudit.messages.saved'))
      await loadRuntime()
    } catch (error) {
      const code = extractApiErrorCode(error)
      useAppStore.getState().showError(errorMessage(error, code === 'prompt_audit_config_conflict' ? 'admin.promptAudit.errors.prompt_audit_config_conflict' : 'admin.promptAudit.errors.saveConfig'))
    } finally {
      setLoading(prev => ({ ...prev, saving: false }))
    }
  }
  async function runProbe(endpoint: PromptAuditEndpointDraft) {
    if (probingIdsRef.current.includes(endpoint.id)) return
    const nextIds = [...probingIdsRef.current, endpoint.id]
    probingIdsRef.current = nextIds
    setProbingIds(nextIds)
    try {
      const result = await promptAuditAPI.probeEndpoint(endpoint)
      setProbeResults(prev => ({ ...prev, [endpoint.id]: result }))
      if (result.ok) useAppStore.getState().showSuccess(t('admin.promptAudit.messages.probeSucceeded'))
      else useAppStore.getState().showError(`${result.error_code || result.status}: ${result.message}`)
    } catch (error) {
      useAppStore.getState().showError(errorMessage(error, 'admin.promptAudit.errors.probe'))
    } finally {
      const remaining = probingIdsRef.current.filter((id) => id !== endpoint.id)
      probingIdsRef.current = remaining
      setProbingIds(remaining)
    }
  }

  function handleFiltersChanged(value: PromptEventFilters) {
    setFilters(cloneData(value))
    clearDeletePreview()
  }
  function applyEventFilters(value: PromptEventFilters) {
    const cloned = cloneData(value)
    setFilters(cloned)
    setAppliedFilters(cloned)
    appliedFiltersRef.current = cloned
    const nextEvents = { ...eventsRef.current, page: 1 }
    eventsRef.current = nextEvents
    setEvents(nextEvents)
    clearDeletePreview()
    void loadEvents()
  }
  function changePage(value: number) {
    const nextEvents = { ...eventsRef.current, page: value }
    eventsRef.current = nextEvents
    setEvents(nextEvents)
    void loadEvents()
  }
  function changePageSize(value: number) {
    const nextEvents = { ...eventsRef.current, page_size: value, page: 1 }
    eventsRef.current = nextEvents
    setEvents(nextEvents)
    void loadEvents()
  }
  async function openEvent(id: number) {
    setShowEventDetail(true)
    setLoading(prev => ({ ...prev, detail: true }))
    setActiveEvent(null)
    try { setActiveEvent(await promptAuditAPI.getEvent(id)) }
    catch (error) { useAppStore.getState().showError(errorMessage(error, 'admin.promptAudit.errors.loadDetail')); setShowEventDetail(false) }
    finally { setLoading(prev => ({ ...prev, detail: false })) }
  }
  function closeEventDetail() { setShowEventDetail(false); setActiveEvent(null) }
  function requestSingleDelete(id: number) {
    const next = { mode: 'single' as const, ids: [id] }
    deleteRequestRef.current = next
    setDeleteRequest(next)
  }
  function requestBatchDelete() {
    if (selectedEventIdsRef.current.length) {
      const next = { mode: 'batch' as const, ids: [...selectedEventIdsRef.current] }
      deleteRequestRef.current = next
      setDeleteRequest(next)
    }
  }
  function clearDeleteRequest() {
    const next = { mode: '' as const, ids: [] }
    deleteRequestRef.current = next
    setDeleteRequest(next)
  }
  async function confirmIDDelete() {
    const mode = deleteRequestRef.current.mode
    const ids = [...deleteRequestRef.current.ids]
    clearDeleteRequest()
    if (!mode || ids.length === 0) return
    setLoading(prev => ({ ...prev, deleting: true }))
    try {
      const result = mode === 'single' ? await promptAuditAPI.deleteEvent(ids[0]) : await promptAuditAPI.batchDeleteEvents(ids)
      useAppStore.getState().showSuccess(t('admin.promptAudit.messages.deleted', { count: result.deleted_events }))
      await Promise.allSettled([loadEvents(), loadRuntime()])
    } catch (error) { useAppStore.getState().showError(errorMessage(error, 'admin.promptAudit.errors.delete')) }
    finally { setLoading(prev => ({ ...prev, deleting: false })) }
  }
  function clearDeletePreview() {
    deletePreviewRef.current = null
    setDeletePreview(null)
    deletePreviewFiltersRef.current = null
    setDeletePreviewFilters(null)
  }
  function requestFilterDeletePreview() {
    clearDeletePreview()
    setShowFilterDelete(true)
  }
  function closeFilterDelete() {
    setShowFilterDelete(false)
    clearDeletePreview()
  }
  async function runFilterDeletePreview(value: PromptEventFilters) {
    setLoading(prev => ({ ...prev, previewing: true }))
    try {
      const preview = await promptAuditAPI.previewDelete(value)
      deletePreviewRef.current = preview
      setDeletePreview(preview)
      const cloned = cloneData(value)
      deletePreviewFiltersRef.current = cloned
      setDeletePreviewFilters(cloned)
    } catch (error) {
      clearDeletePreview()
      useAppStore.getState().showError(errorMessage(error, 'admin.promptAudit.errors.previewDelete'))
    } finally { setLoading(prev => ({ ...prev, previewing: false })) }
  }
  async function confirmFilterDelete(filtersArg?: PromptEventFilters) {
    if (loading.deleting) return
    setLoading(prev => ({ ...prev, deleting: true }))
    try {
      let preview = deletePreviewRef.current
      let previewFilters = deletePreviewFiltersRef.current ? cloneData(deletePreviewFiltersRef.current) : null
      // One-click path: no fresh preview (never requested, or cleared by a
      // criteria change) — mint the confirmation token on the fly from the
      // criteria the dialog just emitted, then delete in the same action.
      if ((!preview || !previewFilters) && filtersArg) {
        preview = await promptAuditAPI.previewDelete(filtersArg)
        previewFilters = cloneData(filtersArg)
      }
      if (!preview || !previewFilters) return
      const result = await promptAuditAPI.deleteEventsByFilter(previewFilters, preview)
      closeFilterDelete()
      useAppStore.getState().showSuccess(t('admin.promptAudit.messages.deleted', { count: result.deleted_events }))
      await Promise.allSettled([loadEvents(), loadRuntime()])
    } catch (error) {
      clearDeletePreview()
      useAppStore.getState().showError(errorMessage(error, 'admin.promptAudit.errors.deleteConfirmation'))
    } finally { setLoading(prev => ({ ...prev, deleting: false })) }
  }
  function formatDate(value: string): string {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(value))
  }

  return (
    <>
      <div className="workspace-page">
        <header className="prompt-page-heading page-head-card card workspace-fixed tone-indigo grid grid-cols-1 items-center gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary-600 dark:text-primary-400">{t('nav.securityAudit')}</p>
            <h1 className="page-head-title mt-1 text-2xl font-semibold tracking-tight text-gray-950 dark:text-white">{t('admin.promptAudit.title')}</h1>
            <p className="page-head-desc mt-2 max-w-3xl text-sm surface-muted">{t('admin.promptAudit.description')}</p>
          </div>
          {draft ? <div className="text-right text-xs surface-muted">
            <p>{t('admin.promptAudit.configVersion', { version: draft.config_version })}</p>
            {draft.updated_at ? <p className="mt-1">{formatDate(draft.updated_at)}</p> : null}
          </div> : null}
          <div className="col-span-full w-full">
            <div className="workspace-tabs workspace-tabs--embedded workspace-fixed"
              role="tablist"
              aria-label={t('admin.promptAudit.title')}>
              {pageTabs.map((tab) => (<button className="workspace-tab"
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                data-test={`tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                key={tab.id}>{tab.label}</button>))}
            </div>
          </div>
        </header>
        {loadErrors.config && !draft ? <div className="card border-red-200 bg-red-50/[0.15] p-5 dark:border-red-900 dark:bg-red-950/30" role="alert">
          <p className="text-sm text-red-700 dark:text-red-300">{loadErrors.config}</p>
          <button className="btn btn-secondary btn-sm mt-3" type="button" onClick={loadConfig}>{t('admin.promptAudit.actions.retry')}</button>
        </div> : <main className="card workspace-shell workspace-body workspace-clip px-4 sm:px-6">
          <div className="workspace-scroll"
            data-test="tab-panel-config"
            style={sty({ display: (activeTab === 'config') ? undefined : 'none' })}>
            <RuntimeOverview runtime={runtime} loading={loading.runtime} error={loadErrors.runtime} onRefresh={loadRuntime} />
            {draft ? <Fragment><EndpointPool endpoints={draft.endpoints}
              probeResults={probeResults}
              probingIds={probingIds}
              onUpdateEndpoints={updateEndpoints}
              onProbe={runProbe} />{loadErrors.groups ? <div className="mt-5 rounded-lg bg-amber-50/[0.15] px-4 py-3 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
                role="alert">{loadErrors.groups}</div> : null}<PolicyPanel draft={draft} groups={groups} onUpdateDraft={replaceDraft} /></Fragment> : null}
          </div>
          <div className="workspace-body workspace-clip"
            data-test="tab-panel-events"
            style={sty({ display: (activeTab === 'events') ? undefined : 'none' })}>
            {draft?.enabled && !draft.store_pass_events ? <div className="prompt-events-notice workspace-fixed mt-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/[0.15] px-4 py-3 text-sm text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200"
              data-test="pass-events-disabled-notice"
              role="status">
              <span>{t('admin.promptAudit.events.passEventsDisabled')}</span>
              <button className="btn btn-secondary btn-sm" type="button" onClick={() => setActiveTab('config')}>{t('admin.promptAudit.events.openConfiguration')}</button>
            </div> : null}
            <EventWorkspace events={events.items}
              total={events.total}
              page={events.page}
              pageSize={events.page_size}
              filters={filters}
              selectedIds={selectedEventIds}
              loading={loading.events}
              error={loadErrors.events}
              onFiltersChange={handleFiltersChanged}
              onSearch={applyEventFilters}
              onSelection={($event: any) => { selectedEventIdsRef.current = $event; setSelectedEventIds($event) }}
              onPage={changePage}
              onPageSize={changePageSize}
              onView={openEvent}
              onDelete={requestSingleDelete}
              onBatchDelete={requestBatchDelete}
              onPreviewDelete={requestFilterDeletePreview} />
          </div>
        </main>}
        {draft && activeTab === 'config' ? <div className="card workspace-fixed px-4 py-3" data-test="prompt-save-bar">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <SaveToggle label={t('admin.promptAudit.saveBar.enabled')}
                modelValue={draft.enabled}
                data-test="enabled-toggle"
                onUpdateModelValue={setEnabled} />
              <SaveToggle label={t('admin.promptAudit.saveBar.blocking')}
                modelValue={draft.blocking_enabled}
                disabled={!draft.enabled}
                data-test="blocking-toggle"
                onUpdateModelValue={setBlocking} />
              <SaveToggle label={t('admin.promptAudit.saveBar.storePass')}
                modelValue={draft.store_pass_events}
                data-test="store-pass-toggle"
                onUpdateModelValue={($event: any) => replaceDraft({ ...draftRef.current!, store_pass_events: $event })} />
            </div>
            <div className="flex items-center gap-3">
              <span className={cls("text-sm", dirty ? 'text-amber-700 dark:text-amber-300' : 'surface-muted')}>
                {dirty ? t('admin.promptAudit.saveBar.dirty') : t('admin.promptAudit.saveBar.synced')}
              </span>
              <button className="btn btn-secondary" type="button" disabled={!dirty || loading.saving} onClick={resetDraft}>{t('common.reset')}</button>
              <button className="btn btn-primary"
                type="button"
                disabled={!dirty || loading.saving}
                data-test="save-config"
                onClick={saveConfig}>{loading.saving ? t('common.saving') : t('common.save')}</button>
            </div>
          </div>
        </div> : null}
      </div>
      <ConfirmDialog open={showBlockingConfirmation}
        title={t('admin.promptAudit.blockingConfirm.title')}
        message={t('admin.promptAudit.blockingConfirm.message')}
        confirmText={t('admin.promptAudit.blockingConfirm.confirm')}
        danger
        onConfirm={confirmBlocking}
        onClose={() => setShowBlockingConfirmation(false)} />
      <ConfirmDialog open={deleteRequest.mode !== ''}
        title={t('admin.promptAudit.events.deleteConfirmTitle')}
        message={t('admin.promptAudit.events.deleteConfirmMessage', { count: deleteRequest.ids.length })}
        confirmText={t('common.delete')}
        danger
        onConfirm={confirmIDDelete}
        onClose={clearDeleteRequest} />
      <FilterDeleteDialog show={showFilterDelete}
        initialFilters={filters}
        preview={deletePreview}
        previewing={loading.previewing}
        deleting={loading.deleting}
        onClose={closeFilterDelete}
        onPreview={runFilterDeletePreview}
        onConfirm={confirmFilterDelete}
        onCriteriaChange={clearDeletePreview} />
      <EventDetailDialog show={showEventDetail} event={activeEvent} loading={loading.detail} onClose={closeEventDetail} />
    </>
  )
}

// Local legacy render-function SaveToggle ported as a React component.
function SaveToggle({ label, modelValue, disabled = false, onUpdateModelValue, 'data-test': dataTest }: {
  label: string; modelValue: boolean; disabled?: boolean
  onUpdateModelValue?: (value: boolean) => void; 'data-test'?: string
}) {
  return <label className={cls('flex items-center gap-2.5 text-sm', disabled ? 'cursor-not-allowed' : 'cursor-pointer')}>
    <Toggle
      data-test={dataTest}
      modelValue={modelValue}
      aria-label={label}
      disabled={disabled}
      onClick={event => event.preventDefault()}
      onChange={(value: boolean) => onUpdateModelValue?.(value)}
    />
    <span className={cls('select-none surface-muted', disabled && 'opacity-50')}>{label}</span>
  </label>
}
