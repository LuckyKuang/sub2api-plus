/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/features/prompt-audit/PromptAuditView.vue
import { useSetup, ref, reactive, computed, onMounted, useI18n, cls, sty, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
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

export default function PromptAuditView() {
  const $s = useSetup(function useSetupState() {


    const { t, locale } = useI18n()
    const appStore = useAppStore()

    const activeTab = ref<PromptAuditPageTab>('events')
    const pageTabs = computed(() => [
      { id: 'events' as const, label: t('admin.promptAudit.tabs.events') },
      { id: 'config' as const, label: t('admin.promptAudit.tabs.config') },
    ])
    const serverConfig = ref<PromptAuditDraft | null>(null)
    const draft = ref<PromptAuditDraft | null>(null)
    const runtime = ref<PromptAuditRuntime | null>(null)
    const groups = ref<PromptAuditGroup[]>([])
    const events = reactive<PromptEventPage>({ items: [], total: 0, page: 1, page_size: 20, pages: 0 })
    const filters = ref<PromptEventFilters>(emptyEventFilters())
    const appliedFilters = ref<PromptEventFilters>(emptyEventFilters())
    const selectedEventIds = ref<number[]>([])
    const activeEvent = ref<PromptAuditEvent | null>(null)
    const showEventDetail = ref(false)
    const probeResults = reactive<Record<string, PromptProbeResult>>({})
    const probingIds = ref<string[]>([])
    const showFilterDelete = ref(false)
    const deletePreview = ref<PromptDeletePreview | null>(null)
    const deletePreviewFilters = ref<PromptEventFilters | null>(null)
    const showBlockingConfirmation = ref(false)
    const deleteRequest = reactive<{ mode: '' | 'single' | 'batch'; ids: number[] }>({ mode: '', ids: [] })
    const loading = reactive({ config: false, runtime: false, groups: false, events: false, saving: false, detail: false, deleting: false, previewing: false })
    const loadErrors = reactive<PromptLoadErrors>({ config: '', runtime: '', groups: '', events: '' })
    const dirty = computed(() => draftFingerprint(draft.value) !== draftFingerprint(serverConfig.value))

    function errorMessage(error: unknown, fallbackKey: string): string {
      const code = extractApiErrorCode(error)
      if (code) {
        const key = `admin.promptAudit.errors.${code}`
        const translated = t(key)
        if (translated !== key) return translated
      }
      return extractApiErrorMessage(error, t(fallbackKey))
    }

    async function loadConfig() {
      loading.config = true
      loadErrors.config = ''
      try {
        const config = await promptAuditAPI.getConfig()
        serverConfig.value = configToDraft(config)
        draft.value = configToDraft(config)
      } catch (error) {
        loadErrors.config = errorMessage(error, 'admin.promptAudit.errors.loadConfig')
      } finally {
        loading.config = false
      }
    }
    async function loadRuntime() {
      loading.runtime = true
      loadErrors.runtime = ''
      try { runtime.value = await promptAuditAPI.getRuntime() }
      catch (error) { loadErrors.runtime = errorMessage(error, 'admin.promptAudit.errors.loadRuntime') }
      finally { loading.runtime = false }
    }
    async function loadGroups() {
      loading.groups = true
      loadErrors.groups = ''
      try { groups.value = await promptAuditAPI.listGroups() }
      catch (error) { loadErrors.groups = errorMessage(error, 'admin.promptAudit.errors.loadGroups') }
      finally { loading.groups = false }
    }
    async function loadEvents() {
      loading.events = true
      loadErrors.events = ''
      try {
        const result = await promptAuditAPI.listEvents(appliedFilters.value, events.page, events.page_size)
        if (!result || !Array.isArray(result.items)) {
          loadErrors.events = t('admin.promptAudit.errors.loadEvents')
          return
        }
        Object.assign(events, result)
        selectedEventIds.value = []
      } catch (error) {
        loadErrors.events = errorMessage(error, 'admin.promptAudit.errors.loadEvents')
      } finally {
        loading.events = false
      }
    }
    async function loadInitial() {
      await Promise.allSettled([loadConfig(), loadRuntime(), loadGroups(), loadEvents()])
    }

    function replaceDraft(value: PromptAuditDraft) { draft.value = cloneData(value) }
    function updateEndpoints(value: PromptAuditEndpointDraft[]) {
      if (!draft.value) return
      replaceDraft({ ...draft.value, endpoints: value })
    }
    function setEnabled(value: boolean) {
      if (!draft.value) return
      replaceDraft({ ...draft.value, enabled: value, blocking_enabled: value ? draft.value.blocking_enabled : false })
    }
    function setBlocking(value: boolean) {
      if (!draft.value || !draft.value.enabled) return
      if (value && !draft.value.blocking_enabled) { showBlockingConfirmation.value = true; return }
      replaceDraft({ ...draft.value, blocking_enabled: value })
    }
    function confirmBlocking() {
      showBlockingConfirmation.value = false
      if (draft.value) replaceDraft({ ...draft.value, blocking_enabled: true })
    }
    function resetDraft() {
      if (serverConfig.value) draft.value = cloneData(serverConfig.value)
    }
    async function saveConfig() {
      if (!draft.value || !dirty.value) return
      loading.saving = true
      try {
        const saved = await promptAuditAPI.updateConfig(buildUpdateRequest(draft.value))
        serverConfig.value = configToDraft(saved)
        draft.value = configToDraft(saved)
        appStore.showSuccess(t('admin.promptAudit.messages.saved'))
        await loadRuntime()
      } catch (error) {
        const code = extractApiErrorCode(error)
        appStore.showError(errorMessage(error, code === 'prompt_audit_config_conflict' ? 'admin.promptAudit.errors.prompt_audit_config_conflict' : 'admin.promptAudit.errors.saveConfig'))
      } finally {
        loading.saving = false
      }
    }
    async function runProbe(endpoint: PromptAuditEndpointDraft) {
      if (probingIds.value.includes(endpoint.id)) return
      probingIds.value = [...probingIds.value, endpoint.id]
      try {
        const result = await promptAuditAPI.probeEndpoint(endpoint)
        probeResults[endpoint.id] = result
        if (result.ok) appStore.showSuccess(t('admin.promptAudit.messages.probeSucceeded'))
        else appStore.showError(`${result.error_code || result.status}: ${result.message}`)
      } catch (error) {
        appStore.showError(errorMessage(error, 'admin.promptAudit.errors.probe'))
      } finally {
        probingIds.value = probingIds.value.filter((id) => id !== endpoint.id)
      }
    }

    function handleFiltersChanged(value: PromptEventFilters) {
      filters.value = cloneData(value)
      clearDeletePreview()
    }
    function applyEventFilters(value: PromptEventFilters) {
      filters.value = cloneData(value)
      appliedFilters.value = cloneData(value)
      events.page = 1
      clearDeletePreview()
      void loadEvents()
    }
    function changePage(value: number) { events.page = value; void loadEvents() }
    function changePageSize(value: number) { events.page_size = value; events.page = 1; void loadEvents() }
    async function openEvent(id: number) {
      showEventDetail.value = true
      loading.detail = true
      activeEvent.value = null
      try { activeEvent.value = await promptAuditAPI.getEvent(id) }
      catch (error) { appStore.showError(errorMessage(error, 'admin.promptAudit.errors.loadDetail')); showEventDetail.value = false }
      finally { loading.detail = false }
    }
    function closeEventDetail() { showEventDetail.value = false; activeEvent.value = null }
    function requestSingleDelete(id: number) { deleteRequest.mode = 'single'; deleteRequest.ids = [id] }
    function requestBatchDelete() { if (selectedEventIds.value.length) { deleteRequest.mode = 'batch'; deleteRequest.ids = [...selectedEventIds.value] } }
    function clearDeleteRequest() { deleteRequest.mode = ''; deleteRequest.ids = [] }
    async function confirmIDDelete() {
      const mode = deleteRequest.mode
      const ids = [...deleteRequest.ids]
      clearDeleteRequest()
      if (!mode || ids.length === 0) return
      loading.deleting = true
      try {
        const result = mode === 'single' ? await promptAuditAPI.deleteEvent(ids[0]) : await promptAuditAPI.batchDeleteEvents(ids)
        appStore.showSuccess(t('admin.promptAudit.messages.deleted', { count: result.deleted_events }))
        await Promise.allSettled([loadEvents(), loadRuntime()])
      } catch (error) { appStore.showError(errorMessage(error, 'admin.promptAudit.errors.delete')) }
      finally { loading.deleting = false }
    }
    function clearDeletePreview() {
      deletePreview.value = null
      deletePreviewFilters.value = null
    }
    function requestFilterDeletePreview() {
      clearDeletePreview()
      showFilterDelete.value = true
    }
    function closeFilterDelete() {
      showFilterDelete.value = false
      clearDeletePreview()
    }
    async function runFilterDeletePreview(value: PromptEventFilters) {
      loading.previewing = true
      try {
        deletePreview.value = await promptAuditAPI.previewDelete(value)
        deletePreviewFilters.value = cloneData(value)
      } catch (error) {
        clearDeletePreview()
        appStore.showError(errorMessage(error, 'admin.promptAudit.errors.previewDelete'))
      } finally { loading.previewing = false }
    }
    async function confirmFilterDelete(filters?: PromptEventFilters) {
      if (loading.deleting) return
      loading.deleting = true
      try {
        let preview = deletePreview.value
        let previewFilters = deletePreviewFilters.value ? cloneData(deletePreviewFilters.value) : null
        // One-click path: no fresh preview (never requested, or cleared by a
        // criteria change) — mint the confirmation token on the fly from the
        // criteria the dialog just emitted, then delete in the same action.
        if ((!preview || !previewFilters) && filters) {
          preview = await promptAuditAPI.previewDelete(filters)
          previewFilters = cloneData(filters)
        }
        if (!preview || !previewFilters) return
        const result = await promptAuditAPI.deleteEventsByFilter(previewFilters, preview)
        closeFilterDelete()
        appStore.showSuccess(t('admin.promptAudit.messages.deleted', { count: result.deleted_events }))
        await Promise.allSettled([loadEvents(), loadRuntime()])
      } catch (error) {
        clearDeletePreview()
        appStore.showError(errorMessage(error, 'admin.promptAudit.errors.deleteConfirmation'))
      } finally { loading.deleting = false }
    }
    function formatDate(value: string): string {
      return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(value))
    }

    onMounted(loadInitial)

    return { t, formatDate, loadErrors, loadConfig, loading, loadRuntime, probeResults, updateEndpoints, runProbe, replaceDraft, events, handleFiltersChanged, applyEventFilters, changePage, changePageSize, openEvent, requestSingleDelete, requestBatchDelete, requestFilterDeletePreview, setEnabled, setBlocking, resetDraft, saveConfig, confirmBlocking, deleteRequest, confirmIDDelete, clearDeleteRequest, closeFilterDelete, runFilterDeletePreview, confirmFilterDelete, clearDeletePreview, closeEventDetail, draft, pageTabs, activeTab, runtime, probingIds, groups, filters, selectedEventIds, dirty, showBlockingConfirmation, showFilterDelete, deletePreview, showEventDetail, activeEvent }
  })
  const { t, formatDate, loadErrors, loadConfig, loading, loadRuntime, probeResults, updateEndpoints, runProbe, replaceDraft, events, handleFiltersChanged, applyEventFilters, changePage, changePageSize, openEvent, requestSingleDelete, requestBatchDelete, requestFilterDeletePreview, setEnabled, setBlocking, resetDraft, saveConfig, confirmBlocking, deleteRequest, confirmIDDelete, clearDeleteRequest, closeFilterDelete, runFilterDeletePreview, confirmFilterDelete, clearDeletePreview, closeEventDetail, draft, pageTabs, activeTab, runtime, probingIds, groups, filters, selectedEventIds, dirty, showBlockingConfirmation, showFilterDelete, deletePreview, showEventDetail, activeEvent } = $s
  return (
    <>
      <div className="workspace-page">
              <header className="prompt-page-heading card workspace-fixed grid grid-cols-1 items-center gap-4 px-6 py-4 md:grid-cols-[minmax(0,1fr)_auto]">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary-600 dark:text-primary-400">{t('nav.securityAudit')}</p>
                  <h1 className="mt-1 text-2xl font-semibold tracking-tight text-gray-950 dark:text-white">{t('admin.promptAudit.title')}</h1>
                  <p className="mt-2 max-w-3xl text-sm surface-muted">{t('admin.promptAudit.description')}</p>
                </div>
                {draft.value ? <div className="text-right text-xs surface-muted">
                    <p>{t('admin.promptAudit.configVersion', { version: draft.value.config_version })}</p>
                    {draft.value.updated_at ? <p className="mt-1">{formatDate(draft.value.updated_at)}</p> : null}
                  </div> : null}
                <div className="col-span-full w-full">
                  <div className="workspace-tabs workspace-tabs--embedded workspace-fixed"
                    role="tablist"
                    aria-label={t('admin.promptAudit.title')}>
                    {vFor(pageTabs.value, (tab) => (<button className="workspace-tab"
                        type="button"
                        role="tab"
                        aria-selected={activeTab.value === tab.id}
                        data-test={`tab-${tab.id}`}
                        onClick={() => activeTab.value = tab.id}
                        key={tab.id}>{tab.label}</button>))}
                  </div>
                </div>
              </header>
              {loadErrors.config && !draft.value ? <div className="rounded-xl border border-red-200 bg-red-50/[0.15] p-5 dark:border-red-900 dark:bg-red-950/30" role="alert">
                  <p className="text-sm text-red-700 dark:text-red-300">{loadErrors.config}</p>
                  <button className="btn btn-secondary btn-sm mt-3" type="button" onClick={loadConfig}>{t('admin.promptAudit.actions.retry')}</button>
                </div> : <main className="card workspace-shell workspace-body workspace-clip px-4 sm:px-6">
                    <div className="workspace-scroll"
                      data-test="tab-panel-config"
                      style={sty({ display: (activeTab.value === 'config') ? undefined : 'none' })}>
                      <RuntimeOverview runtime={runtime.value} loading={loading.runtime} error={loadErrors.runtime} onRefresh={loadRuntime} />
                      {draft.value ? <Fragment><EndpointPool endpoints={draft.value.endpoints}
                            probeResults={probeResults}
                            probingIds={probingIds.value}
                            onUpdateEndpoints={updateEndpoints}
                            onProbe={runProbe} />{loadErrors.groups ? <div className="mt-5 rounded-lg bg-amber-50/[0.15] px-4 py-3 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
                              role="alert">{loadErrors.groups}</div> : null}<PolicyPanel draft={draft.value} groups={groups.value} onUpdateDraft={replaceDraft} /></Fragment> : null}
                    </div>
                    <div className="workspace-body workspace-clip"
                      data-test="tab-panel-events"
                      style={sty({ display: (activeTab.value === 'events') ? undefined : 'none' })}>
                      {draft.value?.enabled && !draft.value.store_pass_events ? <div className="prompt-events-notice workspace-fixed mt-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/[0.15] px-4 py-3 text-sm text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200"
                          data-test="pass-events-disabled-notice"
                          role="status">
                          <span>{t('admin.promptAudit.events.passEventsDisabled')}</span>
                          <button className="btn btn-secondary btn-sm" type="button" onClick={() => activeTab.value = 'config'}>{t('admin.promptAudit.events.openConfiguration')}</button>
                        </div> : null}
                      <EventWorkspace events={events.items}
                        total={events.total}
                        page={events.page}
                        pageSize={events.page_size}
                        filters={filters.value}
                        selectedIds={selectedEventIds.value}
                        loading={loading.events}
                        error={loadErrors.events}
                        onFiltersChange={handleFiltersChanged}
                        onSearch={applyEventFilters}
                        onSelection={($event: any) => selectedEventIds.value = $event}
                        onPage={changePage}
                        onPageSize={changePageSize}
                        onView={openEvent}
                        onDelete={requestSingleDelete}
                        onBatchDelete={requestBatchDelete}
                        onPreviewDelete={requestFilterDeletePreview} />
                    </div>
                  </main>}
              {draft.value && activeTab.value === 'config' ? <div className="card workspace-fixed px-4 py-3" data-test="prompt-save-bar">
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                      <SaveToggle label={t('admin.promptAudit.saveBar.enabled')}
                        modelValue={draft.value.enabled}
                        data-test="enabled-toggle"
                        onUpdateModelValue={setEnabled} />
                      <SaveToggle label={t('admin.promptAudit.saveBar.blocking')}
                        modelValue={draft.value.blocking_enabled}
                        disabled={!draft.value.enabled}
                        data-test="blocking-toggle"
                        onUpdateModelValue={setBlocking} />
                      <SaveToggle label={t('admin.promptAudit.saveBar.storePass')}
                        modelValue={draft.value.store_pass_events}
                        data-test="store-pass-toggle"
                        onUpdateModelValue={($event: any) => replaceDraft({ ...draft.value!, store_pass_events: $event })} />
                    </div>
                    <div className="flex items-center gap-3">
                      <span className={cls("text-sm", dirty.value ? 'text-amber-700 dark:text-amber-300' : 'surface-muted')}>
                        {dirty.value ? t('admin.promptAudit.saveBar.dirty') : t('admin.promptAudit.saveBar.synced')}
                      </span>
                      <button className="btn btn-secondary" type="button" disabled={!dirty.value || loading.saving} onClick={resetDraft}>{t('common.reset')}</button>
                      <button className="btn btn-primary"
                        type="button"
                        disabled={!dirty.value || loading.saving}
                        data-test="save-config"
                        onClick={saveConfig}>{loading.saving ? t('common.saving') : t('common.save')}</button>
                    </div>
                  </div>
                </div> : null}
            </div>
      <ConfirmDialog open={showBlockingConfirmation.value}
              title={t('admin.promptAudit.blockingConfirm.title')}
              message={t('admin.promptAudit.blockingConfirm.message')}
              confirmText={t('admin.promptAudit.blockingConfirm.confirm')}
              danger
              onConfirm={confirmBlocking}
              onClose={() => { showBlockingConfirmation.value = false }} />
      <ConfirmDialog open={deleteRequest.mode !== ''}
              title={t('admin.promptAudit.events.deleteConfirmTitle')}
              message={t('admin.promptAudit.events.deleteConfirmMessage', { count: deleteRequest.ids.length })}
              confirmText={t('common.delete')}
              danger
              onConfirm={confirmIDDelete}
              onClose={clearDeleteRequest} />
      <FilterDeleteDialog show={showFilterDelete.value}
              initialFilters={filters.value}
              preview={deletePreview.value}
              previewing={loading.previewing}
              deleting={loading.deleting}
              onClose={closeFilterDelete}
              onPreview={runFilterDeletePreview}
              onConfirm={confirmFilterDelete}
              onCriteriaChange={clearDeletePreview} />
      <EventDetailDialog show={showEventDetail.value} event={activeEvent.value} loading={loading.detail} onClose={closeEventDetail} />
    </>
  )
}

// Local Vue render-function SaveToggle ported as a React component.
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
