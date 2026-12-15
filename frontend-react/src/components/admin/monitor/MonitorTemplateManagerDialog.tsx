/* eslint-disable @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/admin/monitor/MonitorTemplateManagerDialog.vue
import { useSetup, ref, reactive, computed, watch, onBeforeUnmount, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { supportsStreamProbe } from '@/constants/channelMonitor'
import { useAppStore } from '@/lib/vueCompatServices'
import { extractApiErrorMessage } from '@/utils/apiError'
import { adminAPI } from '@/api/admin'
import type {
  APIMode,
  BodyOverrideMode,
  Provider,
} from '@/api/admin/channelMonitor'
import type { ChannelMonitorTemplate } from '@/api/admin/channelMonitorTemplate'
import { useChannelMonitorFormat } from '@/composables/useChannelMonitorFormat'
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

interface Props { show: boolean 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MonitorTemplateManagerDialog(props: Props) {
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const appStore = useAppStore()
    const { providerPickerClass } = useChannelMonitorFormat()

    const providerTabs = computed<{ value: Provider; label: string }[]>(() => [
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
    ])

    const activeProvider = ref<Provider>(PROVIDER_ANTHROPIC)
    const templates = ref<ChannelMonitorTemplate[]>([])
    const loading = ref(false)
    let listRequestId = 0
    onBeforeUnmount(() => { listRequestId++ })

    const templatesForActiveProvider = computed(() =>
      templates.value.filter((t) => t.provider === activeProvider.value),
    )

    const countByProvider = computed<Record<Provider, number>>(() => {
      const out = Object.fromEntries(PROVIDERS.map((p) => [p, 0])) as Record<Provider, number>
      for (const t of templates.value) out[t.provider]++
      return out
    })

    // --- form state ---

    const editing = ref<null | 'new' | number>(null) // null = list view; 'new' = create; <id> = edit
    const submitting = ref(false)
    const form = reactive<TemplateForm>(emptyForm(PROVIDER_ANTHROPIC))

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

    function loadForm(tpl: ChannelMonitorTemplate) {
      form.id = tpl.id
      form.name = tpl.name
      form.provider = tpl.provider
      form.api_mode = normalizeAPIMode(tpl.api_mode)
      form.description = tpl.description
      form.extra_headers = { ...(tpl.extra_headers || {}) }
      form.stream_probe = tpl.stream_probe ?? false
      form.body_override_mode = tpl.body_override_mode
      form.body_override = tpl.body_override ? { ...tpl.body_override } : null
    }

    function openCreateForm() {
      Object.assign(form, emptyForm(activeProvider.value))
      editing.value = 'new'
    }

    function openEditForm(tpl: ChannelMonitorTemplate) {
      loadForm(tpl)
      editing.value = tpl.id
    }

    function backToList() {
      editing.value = null
    }

    // --- data fetch ---
    async function fetchTemplates() {
      const requestId = ++listRequestId
      loading.value = true
      try {
        const { items } = await adminAPI.channelMonitorTemplate.list()
        if (requestId !== listRequestId) return
        templates.value = items
      } catch (err: unknown) {
        if (requestId !== listRequestId) return
        appStore.showError(extractApiErrorMessage(err, t('common.error')))
      } finally {
        if (requestId === listRequestId) loading.value = false
      }
    }

    watch(
      () => props.show,
      (show) => {
        if (show) {
          editing.value = null
          fetchTemplates()
        } else {
          listRequestId++
          loading.value = false
        }
      },
      { immediate: true },
    )

    // --- submit ---
    async function handleSubmit() {
      if (submitting.value) return
      if (!form.name.trim()) {
        appStore.showError(t('admin.channelMonitor.template.missingName'))
        return
      }
      submitting.value = true
      try {
        if (editing.value === 'new') {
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
          appStore.showSuccess(t('admin.channelMonitor.template.createSuccess'))
        } else if (typeof editing.value === 'number') {
          await adminAPI.channelMonitorTemplate.update(editing.value, {
            name: form.name.trim(),
            api_mode: form.provider === PROVIDER_OPENAI ? form.api_mode : API_MODE_CHAT_COMPLETIONS,
            description: form.description.trim(),
            extra_headers: form.extra_headers,
            stream_probe: form.stream_probe && supportsStreamProbe(form.provider),
            body_override_mode: form.body_override_mode,
            body_override: form.body_override,
          })
          appStore.showSuccess(t('admin.channelMonitor.template.updateSuccess'))
        }
        await fetchTemplates()
        emit('updated')
        editing.value = null
      } catch (err: unknown) {
        appStore.showError(extractApiErrorMessage(err, t('common.error')))
      } finally {
        submitting.value = false
      }
    }

    // --- apply to monitors (picker 流程) ---
    const applyPicker = reactive<{ show: boolean; tpl: ChannelMonitorTemplate | null }>({
      show: false,
      tpl: null,
    })

    function confirmApply(tpl: ChannelMonitorTemplate) {
      applyPicker.tpl = tpl
      applyPicker.show = true
    }

    // picker 提交后触发：刷新模板列表（拿最新 associated_monitors）+ 通知父组件
    async function onApplied(_affected: number) {
      await fetchTemplates()
      emit('updated')
    }

    // --- delete ---
    const confirmDelete = reactive<{ show: boolean; tpl: ChannelMonitorTemplate | null }>({
      show: false,
      tpl: null,
    })

    function handleDelete(tpl: ChannelMonitorTemplate) {
      confirmDelete.tpl = tpl
      confirmDelete.show = true
    }

    const confirmDeleteMessage = computed(() => {
      const tpl = confirmDelete.tpl
      if (!tpl) return ''
      return t('admin.channelMonitor.template.deleteConfirm', {
        name: tpl.name,
        n: tpl.associated_monitors,
      })
    })

    async function doDelete() {
      const tpl = confirmDelete.tpl
      confirmDelete.show = false
      if (!tpl) return
      try {
        await adminAPI.channelMonitorTemplate.del(tpl.id)
        appStore.showSuccess(t('admin.channelMonitor.template.deleteSuccess'))
        await fetchTemplates()
        emit('updated')
      } catch (err: unknown) {
        appStore.showError(extractApiErrorMessage(err, t('common.error')))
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

    const apiModeOptions = computed<{ value: APIMode; label: string; hint: string }[]>(() => [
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
    ])

    watch(() => form.provider, (provider) => {
      if (!supportsStreamProbe(provider)) form.stream_probe = false
      if (provider !== PROVIDER_OPENAI) {
        form.api_mode = API_MODE_CHAT_COMPLETIONS
      }
    })

    function normalizeAPIMode(mode: APIMode | undefined | null): APIMode {
      return mode === API_MODE_RESPONSES ? API_MODE_RESPONSES : API_MODE_CHAT_COMPLETIONS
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

    return { t, backToList, handleSubmit, openCreateForm, modeBadgeClass, modeLabel, apiModeBadgeClass, apiModeLabel, confirmApply, openEditForm, handleDelete, form, providerPickerClass, apiModeButtonClass, applyPicker, onApplied, confirmDelete, doDelete, editing, submitting, providerTabs, activeProvider, countByProvider, loading, templatesForActiveProvider, apiModeOptions, confirmDeleteMessage }
  }, props)
  const { t, backToList, handleSubmit, openCreateForm, modeBadgeClass, modeLabel, apiModeBadgeClass, apiModeLabel, confirmApply, openEditForm, handleDelete, form, providerPickerClass, apiModeButtonClass, applyPicker, onApplied, confirmDelete, doDelete, editing, submitting, providerTabs, activeProvider, countByProvider, loading, templatesForActiveProvider, apiModeOptions, confirmDeleteMessage } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.channelMonitor.template.managerTitle')}
              width="wide"
              onClose={($event: any) => $emit('close')}
              footer={<Fragment><div className="flex w-full items-center justify-between">
                  <div>
                    {editing.value ? <button className="btn btn-secondary" onClick={backToList}>{t('common.back')}</button> : null}
                  </div>
                  <div className="flex gap-2">
                    <button className="btn btn-secondary" onClick={($event: any) => $emit('close')}>{t('common.close')}</button>
                    {editing.value ? <button className="btn btn-primary" disabled={submitting.value} onClick={handleSubmit}>
                        {submitting.value ? t('common.submitting') : editing.value === 'new' ? t('common.create') : t('common.update')}
                      </button> : null}
                  </div>
                </div></Fragment>}>
              <div className="mb-4">
                <div className="card-tabs" role="tablist">
                  {vFor(providerTabs.value, (tab) => (<button className="card-tab"
                      type="button"
                      role="tab"
                      aria-selected={activeProvider.value === tab.value}
                      onClick={($event: any) => activeProvider.value = tab.value}
                      key={tab.value}>
                      {tab.label}
                      {" "}
                      {countByProvider.value[tab.value] > 0 ? <span className="ml-1.5 rounded-md border border-[var(--surface-edge)] px-2 py-0.5 text-xs tabular-nums">{countByProvider.value[tab.value]}</span> : null}
                    </button>))}
                </div>
              </div>
              {!editing.value ? <div className="space-y-2">
                  <div className="flex justify-end">
                    <button className="btn btn-primary btn-sm" onClick={openCreateForm}>
                      <Icon className="mr-1" name="plus" size="sm" />
                      {" "}
                      {t('admin.channelMonitor.template.createButton')}
                    </button>
                  </div>
                  {loading.value ? <div className="py-8 text-center text-sm surface-muted">{t('common.loading')}</div> : templatesForActiveProvider.value.length === 0 ? <div className="py-8 text-center text-sm surface-muted">{t('admin.channelMonitor.template.emptyState')}</div> : vFor(templatesForActiveProvider.value, (tpl) => (<div className="surface-subcard p-4" key={tpl.id}>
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
                          <div className="flex max-w-full flex-wrap gap-2 sm:flex-shrink-0">
                            <button className="btn btn-secondary btn-sm"
                              disabled={tpl.associated_monitors === 0}
                              title={t('admin.channelMonitor.template.applyTooltip')}
                              onClick={($event: any) => confirmApply(tpl)}>
                              <Icon className="mr-1" name="refresh" size="sm" />
                              {" "}
                              {t('admin.channelMonitor.template.applyButton')}
                            </button>
                            <button className="btn btn-secondary btn-sm" onClick={($event: any) => openEditForm(tpl)}>{t('common.edit')}</button>
                            <button className="btn btn-secondary btn-sm text-red-600" onClick={($event: any) => handleDelete(tpl)}>{t('common.delete')}</button>
                          </div>
                        </div>
                      </div>))}
                </div> : <div className="space-y-4">
                  <div>
                    <label className="input-label">{t('admin.channelMonitor.template.form.name')}{" "}<span className="text-red-500">*</span></label>
                    <input className="input"
                      type="text"
                      required
                      placeholder={t('admin.channelMonitor.template.form.namePlaceholder')}
                      value={form.name ?? ''}
                      onChange={($event: any) => { form.name = $event.target.value }} />
                  </div>
                  {editing.value === 'new' ? <div>
                      <label className="input-label">{t('admin.channelMonitor.form.provider')}{" "}<span className="text-red-500">*</span></label>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        {vFor(providerTabs.value, (opt) => (<button className={cls("rounded-lg border-2 px-3 py-2 text-sm font-medium transition-colors surface-control", providerPickerClass(opt.value, form.provider === opt.value))}
                            type="button"
                            onClick={($event: any) => form.provider = opt.value}
                            key={opt.value}>{opt.label}</button>))}
                      </div>
                    </div> : null}
                  {form.provider === PROVIDER_OPENAI ? <div className="rounded-lg border border-blue-100 bg-blue-50/50 p-3 dark:border-blue-500/20 dark:bg-blue-500/10">
                      <label className="input-label">{t('admin.channelMonitor.form.apiMode')}</label>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {vFor(apiModeOptions.value, (opt) => (<button className={cls("rounded-lg border-2 px-3 py-2 text-left transition-colors surface-control", apiModeButtonClass(opt.value))}
                            type="button"
                            onClick={($event: any) => form.api_mode = opt.value}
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
                      onChange={($event: any) => { form.description = $event.target.value }} />
                  </div>
                  <MonitorAdvancedRequestConfig provider={form.provider}
                    apiMode={form.api_mode}
                    extraHeaders={form.extra_headers}
                    bodyOverrideMode={form.body_override_mode}
                    bodyOverride={form.body_override}
                    onUpdateExtraHeaders={($event: any) => form.extra_headers = $event}
                    onUpdateBodyOverrideMode={($event: any) => form.body_override_mode = $event}
                    onUpdateBodyOverride={($event: any) => form.body_override = $event}
                    streamProbe={form.stream_probe}
                    onUpdateStreamProbe={(v: any) => { form.stream_probe = v }} />
                </div>}
            </BaseDialog>
      <MonitorTemplateApplyPickerDialog show={applyPicker.show}
              templateId={applyPicker.tpl ? applyPicker.tpl.id : null}
              templateName={applyPicker.tpl ? applyPicker.tpl.name : ''}
              onClose={($event: any) => applyPicker.show = false}
              onApplied={onApplied} />
      <ConfirmDialog open={confirmDelete.show}
              title={t('common.delete')}
              message={confirmDeleteMessage.value}
              confirmText={t('common.delete')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={doDelete}
              onClose={($event: any) => confirmDelete.show = false} />
    </>
  )
}
