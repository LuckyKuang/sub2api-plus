// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/user/monitor/MonitorMetricPair.vue
import { useSetup, cls } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { Icon } from '@/components/common/Icon'

interface Props {
  primaryLabel: string
  primaryValue: string
  primaryUnit: string
  primaryIcon: 'bolt' | 'globe' | 'clock' | 'link'
  secondaryLabel: string
  secondaryValue: string
  secondaryUnit: string
  secondaryIcon: 'bolt' | 'globe' | 'clock' | 'link'

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MonitorMetricPair(props: Props) {
  const $s = useSetup((props: Props) => {



    return {  }
  }, props)
  return (
    <>
      <div className={cls("mt-5 grid grid-cols-2 gap-2", props.className)}>
              <div className="surface-subcard p-3">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider surface-muted"><Icon name={props.primaryIcon} size="xs" /><span>{props.primaryLabel}</span></div>
                <div className="mt-1.5 text-lg font-bold font-mono tabular-nums text-gray-900 dark:text-gray-100">
                  {props.primaryValue}
                  <span className="text-xs font-normal ml-0.5 surface-muted">{props.primaryUnit}</span>
                </div>
              </div>
              <div className="surface-subcard p-3">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider surface-muted"><Icon name={props.secondaryIcon} size="xs" /><span>{props.secondaryLabel}</span></div>
                <div className="mt-1.5 text-lg font-bold font-mono tabular-nums text-gray-900 dark:text-gray-100">
                  {props.secondaryValue}
                  <span className="text-xs font-normal ml-0.5 surface-muted">{props.secondaryUnit}</span>
                </div>
              </div>
            </div>
    </>
  )
}
