/* eslint-disable @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/admin/monitor/MonitorRunResultDialog.vue
import { useSetup, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import type { CheckResult } from '@/api/admin/channelMonitor'
import { useChannelMonitorFormat } from '@/composables/useChannelMonitorFormat'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import MonitorQuotaView from '@/components/common/MonitorQuotaView'

interface Props {
  show: boolean
  results: CheckResult[]

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MonitorRunResultDialog(props: Props) {
  const $s = useSetup((props: Props) => {

    const { t } = useI18n()
    const { statusLabel, statusBadgeClass, formatLatency, formatMonitorModel } = useChannelMonitorFormat()

    return { t, formatMonitorModel, statusBadgeClass, statusLabel, formatLatency }
  }, props)
  const { t, formatMonitorModel, statusBadgeClass, statusLabel, formatLatency } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.channelMonitor.runResultTitle')}
              width="normal"
              onClose={($event: any) => $emit('close')}
              footer={<Fragment><div className="flex justify-end">
                  <button className="btn btn-primary" onClick={($event: any) => $emit('close')}>{t('common.close')}</button>
                </div></Fragment>}>
              <div className="space-y-2">
                {vFor(props.results, (r) => (<div className="surface-subcard flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm" key={r.model}>
                    <div className="flex flex-col">
                      <span className="font-medium text-gray-900 dark:text-white">{formatMonitorModel(r.model)}</span>
                      {r.message ? <span className="text-xs surface-muted">{r.message}</span> : null}
                      <MonitorQuotaView className="mt-1" snapshot={r.quota} />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={cls("inline-flex items-center rounded-md px-2 py-0.5 text-[11px]", statusBadgeClass(r.status))}>{statusLabel(r.status)}</span>
                      <span className="text-xs tabular-nums surface-muted" title={t('monitorCommon.timingHint')}>
                        {t('monitorCommon.firstText')}
                        {" "}
                        {formatLatency(r.first_text_ms)}
                        {" ms · "}
                        {t('monitorCommon.firstByte')}
                        {" "}
                        {formatLatency(r.first_byte_ms)}
                        {" ms · "}
                        {t('usage.latencyDuration')}
                        {" "}
                        {formatLatency(r.latency_ms)}
                        {" ms"}
                      </span>
                    </div>
                  </div>))}
              </div>
            </BaseDialog>
    </>
  )
}
