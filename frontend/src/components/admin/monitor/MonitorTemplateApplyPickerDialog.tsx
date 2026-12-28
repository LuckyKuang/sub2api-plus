/* eslint-disable @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/admin/monitor/MonitorTemplateApplyPickerDialog.vue
import { useSetup, ref, computed, watch, useI18n, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
import { extractApiErrorMessage } from '@/utils/apiError'
import { adminAPI } from '@/api/admin'
import type { AssociatedMonitorBrief } from '@/api/admin/channelMonitorTemplate'
import { Dialog as BaseDialog } from '@/components/common/overlay'

interface Props {
  show: boolean
  templateId: number | null
  templateName: string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MonitorTemplateApplyPickerDialog(props: Props) {
  const $s = useSetup(function useSetupState(props: Props) {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const appStore = useAppStore()

    const loading = ref(false)
    const submitting = ref(false)
    const monitors = ref<AssociatedMonitorBrief[]>([])
    const selectedIds = ref<number[]>([])

    const selectedSet = computed(() => new Set(selectedIds.value))
    let requestGeneration = 0

    watch(
      () => [props.show, props.templateId] as const,
      ([show, id]) => {
        const generation = ++requestGeneration
        if (!show || id == null) return
        void fetchMonitors(id, generation)
      },
      { immediate: true },
    )

    async function fetchMonitors(id: number, generation: number) {
      loading.value = true
      submitting.value = false
      monitors.value = []
      selectedIds.value = []
      try {
        const { items } = await adminAPI.channelMonitorTemplate.listAssociatedMonitors(id)
        if (generation !== requestGeneration) return
        monitors.value = items
        // 默认全选
        selectedIds.value = items.map((m) => m.id)
      } catch (err: unknown) {
        if (generation !== requestGeneration) return
        appStore.showError(extractApiErrorMessage(err, t('common.error')))
      } finally {
        if (generation === requestGeneration) loading.value = false
      }
    }

    function toggle(id: number) {
      const idx = selectedIds.value.indexOf(id)
      if (idx >= 0) selectedIds.value.splice(idx, 1)
      else selectedIds.value.push(id)
    }

    function selectAll() {
      selectedIds.value = monitors.value.map((m) => m.id)
    }

    function selectNone() {
      selectedIds.value = []
    }

    async function handleApply() {
      if (props.templateId == null || selectedIds.value.length === 0 || submitting.value) return
      const generation = requestGeneration
      submitting.value = true
      try {
        const { affected } = await adminAPI.channelMonitorTemplate.apply(
          props.templateId,
          [...selectedIds.value],
        )
        if (generation !== requestGeneration) return
        appStore.showSuccess(t('admin.channelMonitor.template.applySuccess', { n: affected }))
        emit('applied', affected)
        emit('close')
      } catch (err: unknown) {
        if (generation !== requestGeneration) return
        appStore.showError(extractApiErrorMessage(err, t('common.error')))
      } finally {
        if (generation === requestGeneration) submitting.value = false
      }
    }

    return { t, handleApply, selectAll, selectNone, toggle, submitting, selectedIds, loading, monitors, selectedSet }
  }, props)
  const { t, handleApply, selectAll, selectNone, toggle, submitting, selectedIds, loading, monitors, selectedSet } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.channelMonitor.template.applyPickerTitle', { name: props.templateName })}
              onClose={() => $emit('close')}
              footer={<Fragment><div className="flex justify-end gap-2">
                  <button className="btn btn-secondary" onClick={() => $emit('close')}>{t('common.cancel')}</button>
                  <button className="btn btn-primary" disabled={submitting.value || selectedIds.value.length === 0} onClick={handleApply}>
                    {submitting.value
                  ? t('common.submitting')
                  : t('admin.channelMonitor.template.applyPickerConfirm', { n: selectedIds.value.length })}
                  </button>
                </div></Fragment>}>
              <p className="mb-3 text-sm surface-muted">{t('admin.channelMonitor.template.applyPickerHint')}</p>
              {loading.value ? <div className="py-6 text-center text-sm surface-muted">{t('common.loading')}</div> : monitors.value.length === 0 ? <div className="py-6 text-center text-sm surface-muted">{t('admin.channelMonitor.template.applyPickerEmpty')}</div> : <div>
                  <div className="mb-2 flex items-center gap-3 text-xs">
                    <button className="text-primary-600 hover:underline dark:text-primary-400 surface-control" type="button" onClick={selectAll}>{t('common.selectAll')}</button>
                    <button className="hover:underline surface-control surface-muted" type="button" onClick={selectNone}>{t('admin.channelMonitor.template.selectNone')}</button>
                    <span className="ml-auto surface-muted">
                      {t('admin.channelMonitor.template.selectedCount', {
                  n: selectedIds.value.length,
                  total: monitors.value.length,
                })}
                    </span>
                  </div>
                  <ul className="max-h-80 divide-y divide-[var(--surface-edge)] overflow-y-auto rounded-lg border border-[var(--surface-edge)]">
                    {vFor(monitors.value, (m) => (<li className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:surface-hover"
                        onClick={() => toggle(m.id)}
                        key={m.id}>
                        <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                          type="checkbox"
                          checked={selectedSet.value.has(m.id)}
                          onClick={($event: any) => { $event.stopPropagation(); toggle(m.id) }} />
                        <span className="font-medium text-gray-900 dark:text-white">{m.name}</span>
                        <span className="text-xs surface-muted">{m.provider}</span>
                        {m.provider === 'openai' ? <span className="text-xs surface-muted">{m.api_mode}</span> : null}
                        {!m.enabled ? <span className="ml-auto rounded border border-[var(--surface-edge)] px-1.5 py-0.5 text-xs surface-muted">{t('admin.channelMonitor.onlyDisabled').replace(/^仅|^Only /, '')}</span> : null}
                      </li>))}
                  </ul>
                </div>}
            </BaseDialog>
    </>
  )
}
