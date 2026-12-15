/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */ // @ts-nocheck
// Ported 1:1 from frontend/src/components/account/QuotaNotifyToggle.vue
import { useSetup, cls } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { QUOTA_THRESHOLD_TYPE_FIXED, QUOTA_THRESHOLD_TYPE_PERCENTAGE, type QuotaThresholdType } from '@/constants/account'
import { Toggle } from '@/components/common/Toggle'
import { Select } from '@/components/common/Select'

interface Props {
  enabled: boolean | null
  threshold: number | null
  thresholdType: QuotaThresholdType | null

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function QuotaNotifyToggle(props: Props) {
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    return { emit }
  }, props)
  const { emit } = $s
  return (
    <>
      <div className={cls("flex items-center gap-1.5", props.className)}>
              <Toggle modelValue={!!props.enabled} onUpdateModelValue={($event: any) => emit('update:enabled', $event)} />
              {props.enabled ? <Fragment><input className="input py-1 text-sm flex-1 min-w-0"
                    value={props.threshold}
                    onInput={($event: any) => emit('update:threshold', parseFloat(($event.target as HTMLInputElement).value) || null)}
                    type="number"
                    min="0"
                    max={props.thresholdType === QUOTA_THRESHOLD_TYPE_PERCENTAGE ? 100 : undefined}
                    step={props.thresholdType === QUOTA_THRESHOLD_TYPE_PERCENTAGE ? 1 : 0.01} /><Select className="w-20 flex-shrink-0"
                    modelValue={props.thresholdType || QUOTA_THRESHOLD_TYPE_FIXED}
                    onUpdateModelValue={($event: any) => emit('update:thresholdType', $event as QuotaThresholdType)}
                    triggerClass="py-1 text-xs text-center"
                    searchable={false}
                    options={[{ value: QUOTA_THRESHOLD_TYPE_FIXED, label: '$' }, { value: QUOTA_THRESHOLD_TYPE_PERCENTAGE, label: '%' }]} /></Fragment> : null}
            </div>
    </>
  )
}
