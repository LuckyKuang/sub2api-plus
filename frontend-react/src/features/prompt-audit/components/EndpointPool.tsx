/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/features/prompt-audit/components/EndpointPool.vue
import { useSetup, ref, useI18n, cls, vFor, toNumber, chkChecked, chkNext } from '@/lib/vueCompat'
import { Fragment } from 'react'
import type { PromptAuditEndpointDraft, PromptProbeResult } from '../types'
import {
  cloneData,
  createDefaultEndpoint,
  MAX_GUARD_INPUT_LIMIT,
  MAX_GUARD_TIMEOUT_MS,
  MIN_GUARD_INPUT_LIMIT,
  MIN_GUARD_TIMEOUT_MS,
} from '../viewModel'
import { Toggle } from '@/components/common/Toggle'
import { Dialog as BaseDialog } from '@/components/common/overlay'

interface Props {
  endpoints: PromptAuditEndpointDraft[]
  probeResults: Record<string, PromptProbeResult>
  probingIds: string[]

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function EndpointPool(props: Props) {
  const $s = useSetup(function useSetupState(props: Props) {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
    const { t } = useI18n()
    const editing = ref<PromptAuditEndpointDraft | null>(null)
    const editingIndex = ref(-1)
    const editorForm = ref<HTMLFormElement | null>(null)

    function openCreate() {
      editingIndex.value = -1
      editing.value = createDefaultEndpoint(props.endpoints.length + 1)
    }
    function openEdit(endpoint: PromptAuditEndpointDraft) {
      editingIndex.value = props.endpoints.findIndex((item) => item.id === endpoint.id)
      editing.value = cloneData(endpoint)
    }
    function closeEditor() {
      editing.value = null
      editingIndex.value = -1
    }
    function saveEditor() {
      if (!editorForm.value?.reportValidity()) return
      const current = editing.value
      if (!current?.id.trim() || !current.name.trim() || !current.base_url.trim()) return
      const next = props.endpoints.map((item) => cloneData(item))
      const value = cloneData(current)
      if (value.token.trim()) value.clear_token = false
      if (editingIndex.value < 0) next.push(value)
      else next.splice(editingIndex.value, 1, value)
      emit('update:endpoints', next)
      closeEditor()
    }

    function formatNumber(value: number): string {
      return new Intl.NumberFormat().format(value)
    }
    function toggleEndpoint(id: string) {
      emit('update:endpoints', props.endpoints.map((item) => item.id === id ? { ...item, enabled: !item.enabled } : cloneData(item)))
    }
    function removeEndpoint(endpoint: PromptAuditEndpointDraft) {
      if (!window.confirm(t('admin.promptAudit.pool.deleteConfirm', { name: endpoint.name }))) return
      emit('update:endpoints', props.endpoints.filter((item) => item.id !== endpoint.id).map((item) => cloneData(item)))
    }
    function hasCredential(endpoint: PromptAuditEndpointDraft): boolean {
      return Boolean(endpoint.token.trim() || (endpoint.has_token && !endpoint.clear_token))
    }
    function credentialInvalid(endpoint: PromptAuditEndpointDraft): boolean {
      return endpoint.token_status === 'invalid' && !endpoint.token.trim() && !endpoint.clear_token
    }

    return { t, openCreate, toggleEndpoint, credentialInvalid, hasCredential, openEdit, removeEndpoint, closeEditor, saveEditor, formatNumber, editing, editingIndex, editorForm }
  }, props)
  const { t, openCreate, toggleEndpoint, credentialInvalid, hasCredential, openEdit, removeEndpoint, closeEditor, saveEditor, formatNumber, editing, editingIndex, editorForm } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <section className={cls("border-b border-[var(--surface-edge)] py-6", props.className)} aria-labelledby="prompt-pool-title">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-gray-950 dark:text-white" id="prompt-pool-title">{t('admin.promptAudit.pool.title')}</h2>
                  <p className="mt-1 text-sm surface-muted">{t('admin.promptAudit.pool.description')}</p>
                </div>
                <button className="btn btn-primary btn-sm" type="button" data-test="add-endpoint" onClick={openCreate}>{t('admin.promptAudit.pool.add')}</button>
              </div>
              {props.endpoints.length === 0 ? <div className="mt-5 rounded-lg border border-dashed border-[var(--surface-edge)] px-5 py-10 text-center text-sm surface-muted">{t('admin.promptAudit.pool.empty')}</div> : <div className="mt-5 overflow-hidden rounded-lg border border-[var(--surface-edge)] surface-inset">
                  <div className="hidden grid-cols-[minmax(260px,1.45fr)_minmax(210px,1fr)_minmax(190px,.8fr)_minmax(230px,1.15fr)_auto] gap-5 border-x border-b border-x-transparent border-b-[var(--surface-edge)] surface-inset px-7 py-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] xl:grid surface-muted">
                    <span>{t('admin.promptAudit.pool.node')}</span>
                    <span>{t('admin.promptAudit.pool.model')}</span>
                    <span>{t('admin.promptAudit.pool.limits')}</span>
                    <span>{t('admin.promptAudit.pool.credential')}</span>
                    <span className="text-right">{t('admin.promptAudit.common.actions')}</span>
                  </div>
                  <div className="space-y-2 p-2">
                    {vFor(props.endpoints, (endpoint) => (<article className="group grid gap-4 rounded-lg border border-[var(--surface-edge)] px-4 py-4 transition-[background-color,border-color] duration-200 hover:border-primary-500 hover:surface-hover sm:px-5 xl:grid-cols-[minmax(260px,1.45fr)_minmax(210px,1fr)_minmax(190px,.8fr)_minmax(230px,1.15fr)_auto] xl:items-center xl:gap-5"
                        data-test={`endpoint-${endpoint.id}`}
                        key={endpoint.id}>
                        <div className="flex min-w-0 items-center gap-3">
                          <Toggle modelValue={!!endpoint.enabled}
                            onChange={() => toggleEndpoint(endpoint.id)}
                            aria-label={t('admin.promptAudit.pool.toggleNode', { name: endpoint.name })} />
                          <div className="min-w-0">
                            <div className="flex min-w-0 items-center gap-2">
                              <p className="truncate font-semibold text-gray-950 dark:text-white">{endpoint.name}</p>
                              <span className={cls("console-data-mark h-1.5 w-1.5 shrink-0 rounded-full", endpoint.enabled ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-dark-500')}
                                aria-hidden="true"></span>
                            </div>
                            <p className="mt-0.5 truncate font-mono text-[11px] surface-muted" title={endpoint.base_url}>{endpoint.base_url}</p>
                          </div>
                        </div>
                        <div className="min-w-0 xl:block">
                          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider xl:hidden surface-muted">{t('admin.promptAudit.pool.model')}</p>
                          <p className="truncate text-sm font-medium surface-muted" title={endpoint.model}>{endpoint.model}</p>
                        </div>
                        <div>
                          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider xl:hidden surface-muted">{t('admin.promptAudit.pool.limits')}</p>
                          <div className="flex flex-wrap gap-1.5 text-xs surface-muted">
                            <span className="rounded-md surface-inset px-2 py-1 tabular-nums">{endpoint.timeout_ms}{" ms"}</span>
                            <span className="rounded-md surface-inset px-2 py-1 tabular-nums">{endpoint.input_limit}{" chars"}</span>
                          </div>
                        </div>
                        <div className="min-w-0">
                          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider xl:hidden surface-muted">{t('admin.promptAudit.pool.credential')}</p>
                          <div className={cls("flex items-center gap-1.5 text-xs font-medium", credentialInvalid(endpoint) ? 'text-red-600 dark:text-red-300' : hasCredential(endpoint) ? 'text-emerald-700 dark:text-emerald-300' : 'surface-muted')}>
                            <span className={cls("console-data-mark h-1.5 w-1.5 rounded-full", credentialInvalid(endpoint) ? 'bg-red-500' : hasCredential(endpoint) ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-dark-500')}
                              aria-hidden="true"></span>
                            {" "}
                            {credentialInvalid(endpoint) ? t('admin.promptAudit.pool.invalid') : hasCredential(endpoint) ? t('admin.promptAudit.pool.configured') : t('admin.promptAudit.pool.missing')}
                          </div>
                          {props.probingIds.includes(endpoint.id) ? <p className="mt-1.5 text-xs text-primary-600 dark:text-primary-300">{t('admin.promptAudit.pool.probeProgress')}</p> : null}
                          {props.probeResults[endpoint.id] ? <p className={cls("mt-1.5 line-clamp-2 text-xs leading-5", props.probeResults[endpoint.id].ok ? 'text-emerald-600 dark:text-emerald-300' : 'text-red-600 dark:text-red-300')}>
                              {t('admin.promptAudit.pool.probeResult', { status: props.probeResults[endpoint.id].status, http: props.probeResults[endpoint.id].http_status || '—', latency: props.probeResults[endpoint.id].latency_ms })}
                              {" · "}
                              {props.probeResults[endpoint.id].message}
                            </p> : null}
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-1 border-t border-[var(--surface-edge)] pt-3 xl:flex-nowrap xl:border-0 xl:pt-0">
                          <button className="btn btn-secondary btn-sm"
                            type="button"
                            disabled={props.probingIds.includes(endpoint.id)}
                            onClick={() => $emit('probe', endpoint)}>
                            {props.probingIds.includes(endpoint.id) ? t('admin.promptAudit.pool.probing') : t('admin.promptAudit.pool.probe')}
                          </button>
                          <button className="btn btn-ghost btn-sm" type="button" onClick={() => openEdit(endpoint)}>{t('common.edit')}</button>
                          <button className="btn btn-ghost btn-sm text-red-600 hover:bg-red-50/25 dark:text-red-300 dark:hover:bg-red-950/30"
                            type="button"
                            onClick={() => removeEndpoint(endpoint)}>{t('common.delete')}</button>
                        </div>
                      </article>))}
                  </div>
                </div>}
              <BaseDialog open={Boolean(editing.value)}
                title={editingIndex.value < 0 ? t('admin.promptAudit.pool.add') : t('admin.promptAudit.pool.edit')}
                width="wide"
                onClose={closeEditor}
                footer={<Fragment><div className="flex justify-end gap-3">
                    <button className="btn btn-secondary" type="button" onClick={closeEditor}>{t('common.cancel')}</button>
                    <button className="btn btn-primary" type="button" data-test="save-endpoint" onClick={saveEditor}>{t('common.save')}</button>
                  </div></Fragment>}>
                {editing.value ? <form className="grid gap-4 sm:grid-cols-2"
                    onSubmit={($event: any) => { $event.preventDefault(); saveEditor() }}
                    ref={el => { if (el) editorForm.value = el }}>
                    <label className="space-y-1 text-sm surface-muted">
                      <span>{t('admin.promptAudit.pool.name')}</span>
                      <input className="input w-full"
                        required
                        aria-label={t('admin.promptAudit.pool.name')}
                        value={editing.value!.name ?? ''}
                        onChange={($event: any) => { editing.value!.name = $event.target.value }} />
                    </label>
                    <label className="space-y-1 text-sm surface-muted">
                      <span>{t('admin.promptAudit.pool.id')}</span>
                      <input className="input w-full"
                        required
                        disabled={editingIndex.value >= 0}
                        aria-label={t('admin.promptAudit.pool.id')}
                        value={editing.value!.id ?? ''}
                        onChange={($event: any) => { editing.value!.id = $event.target.value }} />
                    </label>
                    <label className="space-y-1 text-sm sm:col-span-2 surface-muted">
                      <span>{t('admin.promptAudit.pool.baseUrl')}</span>
                      <input className="input w-full"
                        required
                        inputMode="url"
                        aria-label={t('admin.promptAudit.pool.baseUrl')}
                        value={editing.value!.base_url ?? ''}
                        onChange={($event: any) => { editing.value!.base_url = $event.target.value }} />
                    </label>
                    <label className="space-y-1 text-sm sm:col-span-2 surface-muted">
                      <span>{t('admin.promptAudit.pool.apiKey')}</span>
                      <input className="input w-full"
                        type="password"
                        autoComplete="new-password"
                        placeholder={editing.value!.has_token ? (editing.value!.token_status === 'invalid' ? t('admin.promptAudit.pool.reenterSecret') : t('admin.promptAudit.pool.keepSecret')) : ''}
                        aria-label={t('admin.promptAudit.pool.apiKey')}
                        value={editing.value!.token ?? ''}
                        onChange={($event: any) => { editing.value!.token = $event.target.value }} />
                      <span className="block text-xs surface-muted">{t('admin.promptAudit.pool.secretHint')}</span>
                    </label>
                    {editing.value!.has_token ? <label className="flex items-center gap-2 text-sm text-red-600 dark:text-red-300 sm:col-span-2">
                        <input type="checkbox"
                          aria-label={t('admin.promptAudit.pool.clearSecret')}
                          checked={chkChecked(editing.value!.clear_token, undefined, undefined)}
                          onChange={($event: any) => { editing.value!.clear_token = chkNext(editing.value!.clear_token, undefined, $event.target.checked, undefined) as any }} />
                        {" "}
                        {t('admin.promptAudit.pool.clearSecret')}
                      </label> : null}
                    <label className="space-y-1 text-sm sm:col-span-2 surface-muted">
                      <span>{t('admin.promptAudit.pool.model')}</span>
                      <input className="input w-full"
                        aria-label={t('admin.promptAudit.pool.model')}
                        value={editing.value!.model ?? ''}
                        onChange={($event: any) => { editing.value!.model = $event.target.value }} />
                    </label>
                    <label className="space-y-1 text-sm surface-muted">
                      <span>{t('admin.promptAudit.pool.timeout')}</span>
                      <input className="input w-full"
                        type="number"
                        min={MIN_GUARD_TIMEOUT_MS}
                        max={MAX_GUARD_TIMEOUT_MS}
                        step="1"
                        required
                        aria-label={t('admin.promptAudit.pool.timeout')}
                        value={editing.value!.timeout_ms ?? ''}
                        onChange={($event: any) => { editing.value!.timeout_ms = toNumber($event.target.value) }} />
                      <span className="block text-xs surface-muted">
                        {t('admin.promptAudit.pool.timeoutRange', { min: formatNumber(MIN_GUARD_TIMEOUT_MS), max: formatNumber(MAX_GUARD_TIMEOUT_MS) })}
                      </span>
                    </label>
                    <label className="space-y-1 text-sm surface-muted">
                      <span>{t('admin.promptAudit.pool.inputLimit')}</span>
                      <input className="input w-full"
                        type="number"
                        min={MIN_GUARD_INPUT_LIMIT}
                        max={MAX_GUARD_INPUT_LIMIT}
                        step="1"
                        required
                        aria-label={t('admin.promptAudit.pool.inputLimit')}
                        value={editing.value!.input_limit ?? ''}
                        onChange={($event: any) => { editing.value!.input_limit = toNumber($event.target.value) }} />
                      <span className="block text-xs surface-muted">
                        {t('admin.promptAudit.pool.inputLimitRange', { min: formatNumber(MIN_GUARD_INPUT_LIMIT), max: formatNumber(MAX_GUARD_INPUT_LIMIT) })}
                      </span>
                    </label>
                    <p className="text-xs leading-5 sm:col-span-2 surface-muted">{t('admin.promptAudit.pool.inputLimitBehavior')}</p>
                  </form> : null}
              </BaseDialog>
            </section>
    </>
  )
}
