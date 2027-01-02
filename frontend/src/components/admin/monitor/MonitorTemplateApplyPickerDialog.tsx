import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/stores/app'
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
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  const { t } = useTranslation()

  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [monitors, setMonitors] = useState<AssociatedMonitorBrief[]>([])
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const selectedSet = new Set(selectedIds)
  const requestGeneration = useRef(0)

  useEffect(() => {
    const generation = ++requestGeneration.current
    if (!props.show || props.templateId == null) return
    void fetchMonitors(props.templateId, generation)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.show, props.templateId])

  async function fetchMonitors(id: number, generation: number) {
    setLoading(true)
    setSubmitting(false)
    setMonitors([])
    setSelectedIds([])
    try {
      const { items } = await adminAPI.channelMonitorTemplate.listAssociatedMonitors(id)
      if (generation !== requestGeneration.current) return
      setMonitors(items)
      // 默认全选
      setSelectedIds(items.map((m) => m.id))
    } catch (err: unknown) {
      if (generation !== requestGeneration.current) return
      useAppStore.getState().showError(extractApiErrorMessage(err, t('common.error')))
    } finally {
      if (generation === requestGeneration.current) setLoading(false)
    }
  }

  function toggle(id: number) {
    setSelectedIds(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id])
  }

  function selectAll() {
    setSelectedIds(monitors.map((m) => m.id))
  }

  function selectNone() {
    setSelectedIds([])
  }

  async function handleApply() {
    if (props.templateId == null || selectedIds.length === 0 || submitting) return
    const generation = requestGeneration.current
    setSubmitting(true)
    try {
      const { affected } = await adminAPI.channelMonitorTemplate.apply(
        props.templateId,
        [...selectedIds],
      )
      if (generation !== requestGeneration.current) return
      useAppStore.getState().showSuccess(t('admin.channelMonitor.template.applySuccess', { n: affected }))
      emit('applied', affected)
      emit('close')
    } catch (err: unknown) {
      if (generation !== requestGeneration.current) return
      useAppStore.getState().showError(extractApiErrorMessage(err, t('common.error')))
    } finally {
      if (generation === requestGeneration.current) setSubmitting(false)
    }
  }

  return (
    <BaseDialog open={props.show}
      title={t('admin.channelMonitor.template.applyPickerTitle', { name: props.templateName })}
      onClose={() => emit('close')}
      footer={<Fragment><div className="flex justify-end gap-2">
        <button className="btn btn-secondary" onClick={() => emit('close')}>{t('common.cancel')}</button>
        <button className="btn btn-primary" disabled={submitting || selectedIds.length === 0} onClick={handleApply}>
          {submitting
            ? t('common.submitting')
            : t('admin.channelMonitor.template.applyPickerConfirm', { n: selectedIds.length })}
        </button>
      </div></Fragment>}>
      <div className="modal-section">
      <p className="text-sm surface-muted">{t('admin.channelMonitor.template.applyPickerHint')}</p>
      {loading ? <div className="py-6 text-center text-sm surface-muted">{t('common.loading')}</div> : monitors.length === 0 ? <div className="py-6 text-center text-sm surface-muted">{t('admin.channelMonitor.template.applyPickerEmpty')}</div> : <div>
        <div className="mb-2 flex items-center gap-3 text-xs">
          <button className="text-primary-600 hover:underline dark:text-primary-400 surface-control" type="button" onClick={selectAll}>{t('common.selectAll')}</button>
          <button className="hover:underline surface-control surface-muted" type="button" onClick={selectNone}>{t('admin.channelMonitor.template.selectNone')}</button>
          <span className="ml-auto surface-muted">
            {t('admin.channelMonitor.template.selectedCount', {
              n: selectedIds.length,
              total: monitors.length,
            })}
          </span>
        </div>
        <ul className="max-h-80 divide-y divide-[var(--surface-edge)] overflow-y-auto surface-subcard">
          {monitors.map(m => (
            <li className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:surface-hover"
              onClick={() => toggle(m.id)}
              key={m.id}>
              <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                type="checkbox"
                readOnly
                checked={selectedSet.has(m.id)}
                onClick={($event: any) => { $event.stopPropagation(); toggle(m.id) }} />
              <span className="font-medium text-gray-900 dark:text-white">{m.name}</span>
              <span className="text-xs surface-muted">{m.provider}</span>
              {m.provider === 'openai' ? <span className="text-xs surface-muted">{m.api_mode}</span> : null}
              {!m.enabled ? <span className="ml-auto rounded border border-[var(--surface-edge)] px-1.5 py-0.5 text-xs surface-muted">{t('admin.channelMonitor.onlyDisabled').replace(/^仅|^Only /, '')}</span> : null}
            </li>
          ))}
        </ul>
      </div>}
      </div>
    </BaseDialog>
  )
}
