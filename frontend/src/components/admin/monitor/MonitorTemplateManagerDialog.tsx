/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { supportsStreamProbe } from '@/constants/channelMonitor'
import { useAppStore } from '@/stores/app'
import { extractApiErrorMessage } from '@/utils/apiError'
import { adminAPI } from '@/api/admin'
import type {
  APIMode,
  BodyOverrideMode,
  Provider,
} from '@/api/admin/channelMonitor'
import type { ChannelMonitorTemplate } from '@/api/admin/channelMonitorTemplate'
import { providerPickerClass as channelProviderPickerClass } from '@/hooks/useChannelMonitorFormat'
import {
  PROVIDER_ANTHROPIC,
  PROVIDER_OPENAI,
  PROVIDER_GEMINI,
  PROVIDER_GROK,
  PROVIDER_ANTIGRAVITY,
  PROVIDER_KIMI,
  PROVIDER_ZHIPU,
  PROVIDER_DEEPSEEK,
  PROVIDER_MINIMAX,
  PROVIDER_STEPFUN,
  PROVIDER_OPENCODE_GO,
  PROVIDER_OLLAMA_CLOUD,
  PROVIDERS,
  API_MODE_CHAT_COMPLETIONS,
  API_MODE_RESPONSES,
} from '@/constants/channelMonitor'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import MonitorAdvancedRequestConfig from '@/components/admin/monitor/MonitorAdvancedRequestConfig'
import MonitorTemplateApplyPickerDialog from '@/components/admin/monitor/MonitorTemplateApplyPickerDialog'
import { ConfirmDialog } from '@/components/common/overlay'

interface TemplateForm {
  id: number | null
  name: string
  provider: Provider
  api_mode: APIMode
  description: string
  extra_headers: Record<string, string>
  stream_probe: boolean
  body_override_mode: BodyOverrideMode
  body_override: Record<string, unknown> | null
}

interface Props {
  show: boolean
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

function emptyForm(provider: Provider): TemplateForm {
  return {
    id: null,
    name: '',
    provider,
    api_mode: API_MODE_CHAT_COMPLETIONS,
    description: '',
    extra_headers: {},
    stream_probe: false,
    body_override_mode: 'off',
    body_override: null,
  }
}

function normalizeAPIMode(mode: APIMode | undefined | null): APIMode {
  return mode === API_MODE_RESPONSES ? API_MODE_RESPONSES : API_MODE_CHAT_COMPLETIONS
}

export default function MonitorTemplateManagerDialog(props: Props) {
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t
  const providerPickerClass = channelProviderPickerClass

  const providerTabs: { value: Provider; label: string }[] = [
    { value: PROVIDER_ANTHROPIC, label: t('monitorCommon.providers.anthropic') },
    { value: PROVIDER_OPENAI, label: t('monitorCommon.providers.openai') },
    { value: PROVIDER_GEMINI, label: t('monitorCommon.providers.gemini') },
    { value: PROVIDER_GROK, label: t('monitorCommon.providers.grok') },
    { value: PROVIDER_ANTIGRAVITY, label: t('monitorCommon.providers.antigravity') },
    { value: PROVIDER_KIMI, label: t('monitorCommon.providers.kimi') },
    { value: PROVIDER_ZHIPU, label: t('monitorCommon.providers.zhipu') },
    { value: PROVIDER_DEEPSEEK, label: t('monitorCommon.providers.deepseek') },
    { value: PROVIDER_MINIMAX, label: t('monitorCommon.providers.minimax') },
    { value: PROVIDER_STEPFUN, label: t('monitorCommon.providers.stepfun') },
    { value: PROVIDER_OPENCODE_GO, label: t('monitorCommon.providers.opencode_go') },
    { value: PROVIDER_OLLAMA_CLOUD, label: t('monitorCommon.providers.ollama_cloud') },
  ]

  const [activeProvider, setActiveProvider] = useState<Provider>(PROVIDER_ANTHROPIC)
  const [templates, setTemplates] = useState<ChannelMonitorTemplate[]>([])
  const [loading, setLoading] = useState(false)
  const listRequestId = useRef(0)
  useEffect(() => () => { listRequestId.current += 1 }, [])

  const templatesForActiveProvider = templates.filter((tpl) => tpl.provider === activeProvider)

  const countByProvider = (() => {
    const out = Object.fromEntries(PROVIDERS.map((p) => [p, 0])) as Record<Provider, number>
    for (const tpl of templates) out[tpl.provider]++
    return out
  })()

  // --- form state ---

  const [editing, setEditing] = useState<null | 'new' | number>(null) // null = list view; 'new' = create; <id> = edit
  const [submitting, setSubmitting] = useState(false)
  const [form, setForm] = useState<TemplateForm>(() => emptyForm(PROVIDER_ANTHROPIC))

  function loadForm(tpl: ChannelMonitorTemplate) {
    setForm({
      id: tpl.id,
      name: tpl.name,
      provider: tpl.provider,
      api_mode: tpl.provider === PROVIDER_OPENAI ? normalizeAPIMode(tpl.api_mode) : API_MODE_CHAT_COMPLETIONS,
      description: tpl.description,
      extra_headers: { ...(tpl.extra_headers || {}) },
      stream_probe: supportsStreamProbe(tpl.provider) ? (tpl.stream_probe ?? false) : false,
      body_override_mode: tpl.body_override_mode,
      body_override: tpl.body_override ? { ...tpl.body_override } : null,
    })
  }

  function openCreateForm() {
    setForm(emptyForm(activeProvider))
    setEditing('new')
  }

  function openEditForm(tpl: ChannelMonitorTemplate) {
    loadForm(tpl)
    setEditing(tpl.id)
  }

  function backToList() {
    setEditing(null)
  }

  // --- data fetch ---
  async function fetchTemplates() {
    const requestId = ++listRequestId.current
    setLoading(true)
    try {
      const { items } = await adminAPI.channelMonitorTemplate.list()
      if (requestId !== listRequestId.current) return
      setTemplates(items)
    } catch (err: unknown) {
      if (requestId !== listRequestId.current) return
      useAppStore.getState().showError(extractApiErrorMessage(err, tRef.current('common.error')))
    } finally {
      if (requestId === listRequestId.current) setLoading(false)
    }
  }

  useEffect(() => {
    if (props.show) {
      setEditing(null)
      void fetchTemplates()
    } else {
      listRequestId.current++
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.show])

  // --- submit ---
  async function handleSubmit() {
    if (submitting) return
    if (!form.name.trim()) {
      useAppStore.getState().showError(tRef.current('admin.channelMonitor.template.missingName'))
      return
    }
    setSubmitting(true)
    try {
      if (editing === 'new') {
        await adminAPI.channelMonitorTemplate.create({
          name: form.name.trim(),
          provider: form.provider,
          api_mode: form.provider === PROVIDER_OPENAI ? form.api_mode : API_MODE_CHAT_COMPLETIONS,
          description: form.description.trim(),
          extra_headers: form.extra_headers,
          stream_probe: form.stream_probe && supportsStreamProbe(form.provider),
          body_override_mode: form.body_override_mode,
          body_override: form.body_override,
        })
        useAppStore.getState().showSuccess(tRef.current('admin.channelMonitor.template.createSuccess'))
      } else if (typeof editing === 'number') {
        await adminAPI.channelMonitorTemplate.update(editing, {
          name: form.name.trim(),
          api_mode: form.provider === PROVIDER_OPENAI ? form.api_mode : API_MODE_CHAT_COMPLETIONS,
          description: form.description.trim(),
          extra_headers: form.extra_headers,
          stream_probe: form.stream_probe && supportsStreamProbe(form.provider),
          body_override_mode: form.body_override_mode,
          body_override: form.body_override,
        })
        useAppStore.getState().showSuccess(tRef.current('admin.channelMonitor.template.updateSuccess'))
      }
      await fetchTemplates()
      emit('updated')
      setEditing(null)
    } catch (err: unknown) {
      useAppStore.getState().showError(extractApiErrorMessage(err, tRef.current('common.error')))
    } finally {
      setSubmitting(false)
    }
  }

  // --- apply to monitors (picker 流程) ---
  const [applyPicker, setApplyPicker] = useState<{ show: boolean; tpl: ChannelMonitorTemplate | null }>({
    show: false,
    tpl: null,
  })

  function confirmApply(tpl: ChannelMonitorTemplate) {
    setApplyPicker({ show: true, tpl })
  }

  // picker 提交后触发：刷新模板列表（拿最新 associated_monitors）+ 通知父组件
  async function onApplied(_affected: number) {
    await fetchTemplates()
    emit('updated')
  }

  // --- delete ---
  const [confirmDelete, setConfirmDelete] = useState<{ show: boolean; tpl: ChannelMonitorTemplate | null }>({
    show: false,
    tpl: null,
  })

  function handleDelete(tpl: ChannelMonitorTemplate) {
    setConfirmDelete({ show: true, tpl })
  }

  const confirmDeleteMessage = (() => {
    const tpl = confirmDelete.tpl
    if (!tpl) return ''
    return t(`admin.channelMonitor.template.deleteConfirm`, {
      name: tpl.name,
      n: tpl.associated_monitors,
    })
  })()

  async function doDelete() {
    const tpl = confirmDelete.tpl
    setConfirmDelete((current) => ({ ...current, show: false }))
    if (!tpl) return
    try {
      await adminAPI.channelMonitorTemplate.del(tpl.id)
      useAppStore.getState().showSuccess(tRef.current('admin.channelMonitor.template.deleteSuccess'))
      await fetchTemplates()
      emit('updated')
    } catch (err: unknown) {
      useAppStore.getState().showError(extractApiErrorMessage(err, tRef.current('common.error')))
    }
  }

  // --- misc ---
  function modeBadgeClass(mode: BodyOverrideMode): string {
    switch (mode) {
      case 'merge':
        return 'bg-amber-100/[0.15] text-amber-700 dark:bg-amber-500/[0.15] dark:text-amber-300'
      case 'replace':
        return 'bg-purple-100/[0.15] text-purple-700 dark:bg-purple-500/[0.15] dark:text-purple-300'
      default:
        return 'border border-[var(--surface-edge)] surface-muted'
    }
  }

  function modeLabel(mode: BodyOverrideMode): string {
    return t(`admin.channelMonitor.advanced.bodyMode${mode.charAt(0).toUpperCase()}${mode.slice(1)}`)
  }

  const apiModeOptions: { value: APIMode; label: string; hint: string }[] = [
    {
      value: API_MODE_CHAT_COMPLETIONS,
      label: t('admin.channelMonitor.form.apiModeChatCompletions'),
      hint: t('admin.channelMonitor.form.apiModeChatCompletionsHint'),
    },
    {
      value: API_MODE_RESPONSES,
      label: t('admin.channelMonitor.form.apiModeResponses'),
      hint: t('admin.channelMonitor.form.apiModeResponsesHint'),
    },
  ]

  function updateProvider(provider: Provider) {
    setForm((current) => ({
      ...current,
      provider,
      stream_probe: supportsStreamProbe(provider) ? current.stream_probe : false,
      api_mode: provider === PROVIDER_OPENAI ? current.api_mode : API_MODE_CHAT_COMPLETIONS,
    }))
  }

  function apiModeButtonClass(mode: APIMode): string {
    const active = form.api_mode === mode
    if (active) {
      return 'border-primary-500 bg-primary-50/[0.15] text-primary-700 shadow-sm dark:border-primary-400 dark:bg-primary-500/[0.15] dark:text-primary-300'
    }
    return 'border-[var(--surface-edge)] surface-muted hover:border-primary-300'
  }

  function apiModeLabel(mode: APIMode): string {
    return normalizeAPIMode(mode) === API_MODE_RESPONSES
      ? t('admin.channelMonitor.form.apiModeResponses')
      : t('admin.channelMonitor.form.apiModeChatCompletions')
  }

  function apiModeBadgeClass(mode: APIMode): string {
    if (normalizeAPIMode(mode) === API_MODE_RESPONSES) {
      return 'bg-blue-100/[0.15] text-blue-700 dark:bg-blue-500/[0.15] dark:text-blue-300'
    }
    return 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-500/[0.15] dark:text-emerald-300'
  }

  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.channelMonitor.template.managerTitle')}
              width="wide"
              onClose={() => emit('close')}
              footer={<Fragment><div className="flex w-full items-center justify-between">
                  <div>
                    {editing ? <button className="btn btn-secondary" onClick={backToList}>{t('common.back')}</button> : null}
                  </div>
                  <div className="flex gap-2">
                    <button className="btn btn-secondary" onClick={() => emit('close')}>{t('common.close')}</button>
                    {editing ? <button className="btn btn-primary" disabled={submitting} onClick={handleSubmit}>
                        {submitting ? t('common.submitting') : editing === 'new' ? t('common.create') : t('common.update')}
                      </button> : null}
                  </div>
                </div></Fragment>}>
              <div className="mb-4">
                <div className="card-tabs" role="tablist">
                  {providerTabs.map((tab) => (<button className="card-tab"
                      type="button"
                      role="tab"
                      aria-selected={activeProvider === tab.value}
                      onClick={() => setActiveProvider(tab.value)}
                      key={tab.value}>
                      {tab.label}
                      {" "}
                      {countByProvider[tab.value] > 0 ? <span className="ml-1.5 rounded-md border border-[var(--surface-edge)] px-2 py-0.5 text-xs tabular-nums">{countByProvider[tab.value]}</span> : null}
                    </button>))}
                </div>
              </div>
              {!editing ? <div className="modal-section">
                  <div className="flex justify-end">
                    <button className="btn btn-primary btn-sm" onClick={openCreateForm}>
                      <Icon className="mr-1" name="plus" size="sm" />
                      {" "}
                      {t('admin.channelMonitor.template.createButton')}
                    </button>
                  </div>
                  {loading ? <div className="py-8 text-center text-sm surface-muted">{t('common.loading')}</div> : templatesForActiveProvider.length === 0 ? <div className="py-8 text-center text-sm surface-muted">{t('admin.channelMonitor.template.emptyState')}</div> : templatesForActiveProvider.map((tpl) => (<div className="surface-subcard p-4" key={tpl.id}>
                        <div className="flex flex-col items-start justify-between gap-3 sm:flex-row">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="min-w-0 [overflow-wrap:anywhere] font-medium text-gray-900 dark:text-white">{tpl.name}</span>
                              <span className={cls("inline-flex items-center rounded-md px-1.5 py-0.5 text-xs", modeBadgeClass(tpl.body_override_mode))}>{modeLabel(tpl.body_override_mode)}</span>
                              {tpl.provider === PROVIDER_OPENAI ? <span className={cls("inline-flex items-center rounded-md px-1.5 py-0.5 text-xs", apiModeBadgeClass(tpl.api_mode))}>{apiModeLabel(tpl.api_mode)}</span> : null}
                              {tpl.associated_monitors > 0 ? <span className="text-xs surface-muted">{t('admin.channelMonitor.template.associatedCount', { n: tpl.associated_monitors })}</span> : null}
                            </div>
                            {tpl.description ? <p className="mt-0.5 text-xs surface-muted">{tpl.description}</p> : null}
                            <p className="mt-1 text-xs surface-muted">
                              {t('admin.channelMonitor.template.headersSummary', {
                      n: Object.keys(tpl.extra_headers || {}).length,
                    })}
                            </p>
                          </div>
                          <div className="flex max-w-full flex-wrap gap-2 sm:shrink-0">
                            <button className="btn btn-secondary btn-sm"
                              disabled={tpl.associated_monitors === 0}
                              title={t('admin.channelMonitor.template.applyTooltip')}
                              onClick={() => confirmApply(tpl)}>
                              <Icon className="mr-1" name="refresh" size="sm" />
                              {" "}
                              {t('admin.channelMonitor.template.applyButton')}
                            </button>
                            <button className="btn btn-secondary btn-sm" onClick={() => openEditForm(tpl)}>{t('common.edit')}</button>
                            <button className="btn btn-secondary btn-sm text-red-600" onClick={() => handleDelete(tpl)}>{t('common.delete')}</button>
                          </div>
                        </div>
                      </div>))}
                </div> : <div className="modal-section">
                  <div>
                    <label className="input-label">{t('admin.channelMonitor.template.form.name')}{" "}<span className="text-red-500">*</span></label>
                    <input className="input"
                      type="text"
                      required
                      placeholder={t('admin.channelMonitor.template.form.namePlaceholder')}
                      value={form.name ?? ''}
                      onChange={($event: any) => { setForm((current) => ({ ...current, name: $event.target.value })) }} />
                  </div>
                  {editing === 'new' ? <div>
                      <label className="input-label">{t('admin.channelMonitor.form.provider')}{" "}<span className="text-red-500">*</span></label>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        {providerTabs.map((opt) => (<button className={cls("rounded-lg border-2 px-3 py-2 text-sm font-medium transition-colors surface-control", providerPickerClass(opt.value, form.provider === opt.value))}
                            type="button"
                            onClick={() => updateProvider(opt.value)}
                            key={opt.value}>{opt.label}</button>))}
                      </div>
                    </div> : null}
                  {form.provider === PROVIDER_OPENAI ? <div className="surface-subcard border-blue-100 bg-blue-50/50 p-3 dark:border-blue-500/20 dark:bg-blue-500/10">
                      <label className="input-label">{t('admin.channelMonitor.form.apiMode')}</label>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {apiModeOptions.map((opt) => (<button className={cls("rounded-lg border-2 px-3 py-2 text-left transition-colors surface-control", apiModeButtonClass(opt.value))}
                            type="button"
                            onClick={() => setForm((current) => ({ ...current, api_mode: opt.value }))}
                            key={opt.value}>
                            <span className="block text-sm font-semibold">{opt.label}</span>
                            <span className="mt-0.5 block text-xs opacity-80">{opt.hint}</span>
                          </button>))}
                      </div>
                    </div> : null}
                  <div>
                    <label className="input-label">{t('admin.channelMonitor.template.form.description')}</label>
                    <input className="input"
                      type="text"
                      placeholder={t('admin.channelMonitor.template.form.descriptionPlaceholder')}
                      value={form.description ?? ''}
                      onChange={($event: any) => { setForm((current) => ({ ...current, description: $event.target.value })) }} />
                  </div>
                  <MonitorAdvancedRequestConfig provider={form.provider}
                    apiMode={form.api_mode}
                    extraHeaders={form.extra_headers}
                    bodyOverrideMode={form.body_override_mode}
                    bodyOverride={form.body_override}
                    onUpdateExtraHeaders={($event: any) => setForm((current) => ({ ...current, extra_headers: $event }))}
                    onUpdateBodyOverrideMode={($event: any) => setForm((current) => ({ ...current, body_override_mode: $event }))}
                    onUpdateBodyOverride={($event: any) => setForm((current) => ({ ...current, body_override: $event }))}
                    streamProbe={form.stream_probe}
                    onUpdateStreamProbe={(v: any) => { setForm((current) => ({ ...current, stream_probe: v })) }} />
                </div>}
            </BaseDialog>
      <MonitorTemplateApplyPickerDialog show={applyPicker.show}
              templateId={applyPicker.tpl ? applyPicker.tpl.id : null}
              templateName={applyPicker.tpl ? applyPicker.tpl.name : ''}
              onClose={() => setApplyPicker((current) => ({ ...current, show: false }))}
              onApplied={onApplied} />
      <ConfirmDialog open={confirmDelete.show}
              title={t('common.delete')}
              message={confirmDeleteMessage}
              confirmText={t('common.delete')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={doDelete}
              onClose={() => setConfirmDelete((current) => ({ ...current, show: false }))} />
    </>
  )
}
