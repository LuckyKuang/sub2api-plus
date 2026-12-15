/* eslint-disable @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/admin/monitor/MonitorPrimaryModelCell.vue
import { useSetup, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import type { ChannelMonitor } from '@/api/admin/channelMonitor'
import { useChannelMonitorFormat } from '@/composables/useChannelMonitorFormat'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import MonitorQuotaView from '@/components/common/MonitorQuotaView'

interface Props {
  row: ChannelMonitor

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MonitorPrimaryModelCell(props: Props) {
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()
    const { statusLabel, statusBadgeClass, formatLatency, formatMonitorModel } = useChannelMonitorFormat()

    return { formatMonitorModel, statusBadgeClass, statusLabel, t, formatLatency }
  }, props)
  const { formatMonitorModel, statusBadgeClass, statusLabel, t, formatLatency } = $s
  return (
    <>
      <div className={cls("flex flex-col gap-0.5", props.className)}>
              <div className="flex items-center gap-2">
                <span className="text-sm text-gray-900 dark:text-gray-100">{formatMonitorModel(props.row.primary_model)}</span>
                <HelpTooltip triggerContent={<Fragment><span className={cls("inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium", statusBadgeClass(props.row.primary_status))}>{statusLabel(props.row.primary_status)}</span></Fragment>}>
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-gray-100">
                      {formatMonitorModel(props.row.primary_model)}
                      {" "}
                      <span className={cls("ml-1 inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium", statusBadgeClass(props.row.primary_status))}>{statusLabel(props.row.primary_status)}</span>
                    </div>
                    {(props.row.extra_models?.length ?? 0) === 0 ? <div className="text-[11px] text-gray-300">{t('monitorCommon.extraModelsEmpty')}</div> : <div className="record-table-scroll space-y-1">
                        <div className="text-[11px] font-semibold uppercase tracking-wide surface-muted">{t('monitorCommon.extraModelsHeader')}</div>
                        <table className="record-table record-table-compact record-table-dense w-full text-left text-[11px]">
                          <thead>
                            <tr className="surface-muted">
                              <th className="py-0.5 pr-2 font-medium">{t('admin.channelMonitor.columns.primaryModel')}</th>
                              <th className="py-0.5 pr-2 font-medium">{t('admin.channelMonitor.columns.actions')}</th>
                              <th className="py-0.5 font-medium">
                                {t('monitorCommon.firstText')}
                                {" / "}
                                {t('monitorCommon.firstByte')}
                                {" / "}
                                {t('usage.latencyDuration')}
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {vFor((props.row.extra_models_status || []), (m) => (<tr key={m.model}>
                                <td className="py-0.5 pr-2 text-[var(--surface-text)]">{m.model}</td>
                                <td className="py-0.5 pr-2">
                                  <span className={cls("inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px]", statusBadgeClass(m.status))}>{statusLabel(m.status)}</span>
                                </td>
                                <td className="py-0.5 text-[var(--surface-text)]">
                                  {formatLatency(m.first_text_ms)}
                                  {" / "}
                                  {formatLatency(m.first_byte_ms)}
                                  {" / "}
                                  {formatLatency(m.latency_ms)}
                                </td>
                              </tr>))}
                          </tbody>
                        </table>
                      </div>}
                  </div>
                </HelpTooltip>
              </div>
              <MonitorQuotaView snapshot={props.row.latest_quota} />
            </div>
    </>
  )
}
