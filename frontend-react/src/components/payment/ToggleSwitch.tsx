// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/payment/ToggleSwitch.vue
import { useSetup, cls } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { Toggle } from '@/components/common/Toggle'

interface Props { label: string; checked: boolean 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function ToggleSwitch(props: Props) {
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    return { emit }
  }, props)
  const { emit } = $s
  return (
    <>
      <label className={cls("flex flex-col items-center gap-0.5 cursor-pointer", props.className)}>
              <span className="text-xs whitespace-nowrap surface-muted">{props.label}</span>
              <Toggle modelValue={!!props.checked} onChange={($event: any) => emit('toggle')} aria-label={props.label} />
            </label>
    </>
  )
}
