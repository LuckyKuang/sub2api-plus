// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/user/monitor/MonitorCardGrid.vue
import { useSetup, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import type { UserMonitorView, UserMonitorDetail } from '@/api/channelMonitor'
import VueEmptyState from '@/components/common/VueEmptyState'
import MonitorCard from './MonitorCard'

interface Props {
  items: UserMonitorView[]
  window: '7d' | '15d' | '30d'
  countdownSeconds: number
  loading: boolean
  detailCache: Record<number, UserMonitorDetail>

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MonitorCardGrid(props: Props) {
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()

    function resolveAvailability(item: UserMonitorView): number | null {
      if (props.window === '7d') {
        return item.availability_7d ?? null
      }
      const detail = props.detailCache[item.id]
      if (!detail) return null
      const primary = detail.models.find(m => m.model === item.primary_model)
      if (!primary) return null
      return props.window === '15d' ? primary.availability_15d ?? null : primary.availability_30d ?? null
    }

    return { t, resolveAvailability, emit }
  }, props)
  const { t, resolveAvailability, emit } = $s
  return (
    <>
      <div className={cls(props.className)}>
              {props.loading && props.items.length === 0 ? <div className="grid gap-5 grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                  {vFor(6, (i) => (<div className="glass-surface p-5 min-h-[280px] animate-pulse" key={i}>
                      <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-lg surface-inset"></div>
                        <div className="flex-1 space-y-2">
                          <div className="h-4 w-2/3 rounded bg-gray-200 dark:bg-dark-700"></div>
                          <div className="h-3 w-1/2 rounded bg-gray-200 dark:bg-dark-700"></div>
                        </div>
                        <div className="h-6 w-16 rounded-md surface-inset"></div>
                      </div>
                      <div className="mt-5 grid grid-cols-2 gap-2">
                        <div className="h-16 rounded-lg surface-inset"></div>
                        <div className="h-16 rounded-lg surface-inset"></div>
                      </div>
                      <div className="mt-6 h-5 w-full rounded surface-inset"></div>
                    </div>))}
                </div> : props.items.length === 0 ? <VueEmptyState title={t('channelStatus.empty.title')} description={t('channelStatus.empty.description')} /> : <div className="grid gap-5 grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                  {vFor(props.items, (item) => (<MonitorCard item={item}
                      window={props.window}
                      availabilityValue={resolveAvailability(item)}
                      countdownSeconds={props.countdownSeconds}
                      onClick={($event: any) => emit('cardClick', item)}
                      key={item.id} />))}
                </div>}
            </div>
    </>
  )
}
