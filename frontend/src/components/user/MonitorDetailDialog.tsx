import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useAppStore } from '@/stores/app'
import { extractApiErrorMessage } from '@/utils/apiError'
import {
  status as fetchChannelMonitorDetail,
  type UserMonitorDetail,
} from '@/api/channelMonitor'
import { useChannelMonitorFormat } from '@/hooks/useChannelMonitorFormat'
import { Dialog as BaseDialog } from '@/components/common/overlay'

interface Props {
  show: boolean
  monitorId: number | null
  title: string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MonitorDetailDialog(props: Props) {
  const { t } = useTranslation()
  const { statusLabel, statusBadgeClass, formatLatency, formatPercent, formatMonitorModel } = useChannelMonitorFormat()
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

  const [detail, setDetail] = useState<UserMonitorDetail | null>(null)
  const [loading, setLoading] = useState(false)

  async function load(id: number) {
    setDetail(null)
    setLoading(true)
    try {
      setDetail(await fetchChannelMonitorDetail(id))
    } catch (err: unknown) {
      useAppStore.getState().showError(extractApiErrorMessage(err, t('channelStatus.detailLoadError')))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!props.show) {
      setDetail(null)
      return
    }
    if (props.monitorId != null) void load(props.monitorId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.show, props.monitorId])

  return (
    <BaseDialog open={props.show}
      title={props.title}
      width="wide"
      onClose={() => emit('close')}
      footer={<><div className="flex justify-end">
        <button className="btn btn-secondary" onClick={() => emit('close')}>{t('channelStatus.closeDetail')}</button>
      </div></>}>
      {loading ? <div className="py-8 text-center text-sm surface-muted">{t('common.loading')}</div> : !detail ? <div className="py-8 text-center text-sm surface-muted">{t('channelStatus.detailLoadError')}</div> : <div className="record-table-scroll record-table-dialog-scroll table-container overflow-x-auto">
        <table className="record-table record-table-cards table">
          <thead className="border-b border-[var(--surface-edge)]">
            <tr className="text-xs uppercase tracking-wider surface-muted">
              <th>{t('channelStatus.detailColumns.model')}</th>
              <th>{t('channelStatus.detailColumns.latestStatus')}</th>
              <th>{t('monitorCommon.latestFirstText')}</th>
              <th>{t('monitorCommon.latestFirstByte')}</th>
              <th>{t('usage.latestTotalDuration')}</th>
              <th>{t('channelStatus.detailColumns.availability7d')}</th>
              <th>{t('channelStatus.detailColumns.availability15d')}</th>
              <th>{t('channelStatus.detailColumns.availability30d')}</th>
              <th>{t('monitorCommon.avgFirstText7d')}</th>
              <th>{t('monitorCommon.avgFirstByte7d')}</th>
              <th>{t('usage.avgTotalDuration7d')}</th>
            </tr>
          </thead>
          <tbody>
            {detail.models.map(m => (
              <tr className="border-b border-[var(--surface-edge)] tabular-nums" key={m.model}>
                <td data-label={t('channelStatus.detailColumns.model')} data-primary className="font-medium text-gray-900 dark:text-gray-100">{formatMonitorModel(m.model)}</td>
                <td data-label={t('channelStatus.detailColumns.latestStatus')}>
                  <span className={cls("inline-flex items-center rounded-md px-2 py-0.5 text-[11px]", statusBadgeClass(m.latest_status))}>{statusLabel(m.latest_status)}</span>
                </td>
                <td data-label={t('monitorCommon.latestFirstText')}>{formatLatency(m.latest_first_text_ms)}</td>
                <td data-label={t('monitorCommon.latestFirstByte')}>{formatLatency(m.latest_first_byte_ms)}</td>
                <td data-label={t('usage.latestTotalDuration')}>{formatLatency(m.latest_latency_ms)}</td>
                <td data-label={t('channelStatus.detailColumns.availability7d')}>{formatPercent(m.availability_7d)}</td>
                <td data-label={t('channelStatus.detailColumns.availability15d')}>{formatPercent(m.availability_15d)}</td>
                <td data-label={t('channelStatus.detailColumns.availability30d')}>{formatPercent(m.availability_30d)}</td>
                <td data-label={t('monitorCommon.avgFirstText7d')} title={t('monitorCommon.timingHint')}>
                  {formatLatency(m.avg_first_text_7d_ms)}
                  <span className="block text-xs surface-muted">{t('monitorCommon.textSamples', { n: m.first_text_samples_7d ?? 0 })}</span>
                </td>
                <td data-label={t('monitorCommon.avgFirstByte7d')} title={t('monitorCommon.timingHint')}>
                  {formatLatency(m.avg_first_byte_7d_ms)}
                  <span className="block text-xs surface-muted">{t('usage.firstByteSamples', { n: m.first_byte_samples_7d ?? 0 })}</span>
                </td>
                <td data-label={t('usage.avgTotalDuration7d')}>{formatLatency(m.avg_latency_7d_ms)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
    </BaseDialog>
  )
}
