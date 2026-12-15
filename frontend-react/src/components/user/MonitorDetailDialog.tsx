// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/user/MonitorDetailDialog.vue
import { useSetup, ref, watch, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
import { extractApiErrorMessage } from '@/utils/apiError'
import {
  status as fetchChannelMonitorDetail,
  type UserMonitorDetail,
} from '@/api/channelMonitor'
import { useChannelMonitorFormat } from '@/composables/useChannelMonitorFormat'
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
  const $s = useSetup((props: Props) => {

    const { t } = useI18n()
    const appStore = useAppStore()
    const { statusLabel, statusBadgeClass, formatLatency, formatPercent, formatMonitorModel } = useChannelMonitorFormat()

    const detail = ref<UserMonitorDetail | null>(null)
    const loading = ref(false)

    async function load(id: number) {
      detail.value = null
      loading.value = true
      try {
        detail.value = await fetchChannelMonitorDetail(id)
      } catch (err: unknown) {
        appStore.showError(extractApiErrorMessage(err, t('channelStatus.detailLoadError')))
      } finally {
        loading.value = false
      }
    }

    watch(
      () => [props.show, props.monitorId] as const,
      ([show, id]) => {
        if (!show) {
          detail.value = null
          return
        }
        if (id != null) void load(id)
      },
      { immediate: true },
    )

    return { t, formatMonitorModel, statusBadgeClass, statusLabel, formatLatency, formatPercent, loading, detail }
  }, props)
  const { t, formatMonitorModel, statusBadgeClass, statusLabel, formatLatency, formatPercent, loading, detail } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <BaseDialog open={props.show}
              title={props.title}
              width="wide"
              onClose={($event: any) => $emit('close')}
              footer={<Fragment><div className="flex justify-end">
                  <button className="btn btn-secondary" onClick={($event: any) => $emit('close')}>{t('channelStatus.closeDetail')}</button>
                </div></Fragment>}>
              {loading.value ? <div className="py-8 text-center text-sm surface-muted">{t('common.loading')}</div> : !detail.value ? <div className="py-8 text-center text-sm surface-muted">{t('channelStatus.detailLoadError')}</div> : <div className="record-table-scroll record-table-dialog-scroll table-container overflow-x-auto">
                  <table className="record-table table">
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
                      {vFor(detail.value.models, (m) => (<tr className="border-b border-[var(--surface-edge)] tabular-nums" key={m.model}>
                          <td className="font-medium text-gray-900 dark:text-gray-100">{formatMonitorModel(m.model)}</td>
                          <td>
                            <span className={cls("inline-flex items-center rounded-md px-2 py-0.5 text-[11px]", statusBadgeClass(m.latest_status))}>{statusLabel(m.latest_status)}</span>
                          </td>
                          <td>{formatLatency(m.latest_first_text_ms)}</td>
                          <td>{formatLatency(m.latest_first_byte_ms)}</td>
                          <td>{formatLatency(m.latest_latency_ms)}</td>
                          <td>{formatPercent(m.availability_7d)}</td>
                          <td>{formatPercent(m.availability_15d)}</td>
                          <td>{formatPercent(m.availability_30d)}</td>
                          <td title={t('monitorCommon.timingHint')}>
                            {formatLatency(m.avg_first_text_7d_ms)}
                            <span className="block text-xs surface-muted">{t('monitorCommon.textSamples', { n: m.first_text_samples_7d ?? 0 })}</span>
                          </td>
                          <td title={t('monitorCommon.timingHint')}>
                            {formatLatency(m.avg_first_byte_7d_ms)}
                            <span className="block text-xs surface-muted">{t('usage.firstByteSamples', { n: m.first_byte_samples_7d ?? 0 })}</span>
                          </td>
                          <td>{formatLatency(m.avg_latency_7d_ms)}</td>
                        </tr>))}
                    </tbody>
                  </table>
                </div>}
            </BaseDialog>
    </>
  )
}
