// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/common/TextArea.vue
import { useSetup, ref, computed, cls, withDefaults } from '@/lib/vueCompat'
import { Fragment, useImperativeHandle } from 'react'

interface Props {
  modelValue: string | null | undefined
  label?: string
  placeholder?: string
  disabled?: boolean
  required?: boolean
  readonly?: boolean
  error?: string
  hint?: string
  id?: string
  rows?: number | string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

const __refCache = new WeakMap<object, (el: any) => void>()
function __refSetter(refObj: any) {
  let fn = __refCache.get(refObj)
  if (!fn) {
    fn = (el: any) => { refObj.value = el }
    __refCache.set(refObj, fn)
  }
  return fn
}

export default function TextArea(rawProps: Props) {
  const props = withDefaults(rawProps, {
  disabled: false,
  required: false,
  readonly: false,
  rows: 3
})
  const $s = useSetup((props: Props) => {


    interface Props {
      modelValue: string | null | undefined
      label?: string
      placeholder?: string
      disabled?: boolean
      required?: boolean
      readonly?: boolean
      error?: string
      hint?: string
      id?: string
      rows?: number | string
    }

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const textAreaRef = ref<HTMLTextAreaElement | null>(null)
    const placeholderText = computed(() => props.placeholder || '')

    const onInput = (event: Event) => {
      const value = (event.target as HTMLTextAreaElement).value
      emit('update:modelValue', value)
    }

    // Expose focus method


    const $expose = { focus: () => textAreaRef.value?.focus(), select: () => textAreaRef.value?.select() }
    return { onInput, textAreaRef, placeholderText, $expose }
  }, props)
  const { onInput, textAreaRef, placeholderText } = $s
  useImperativeHandle((props as any).ref, () => $s.$expose, [])
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <div className={cls("w-full", props.className)}>
              {props.label ? <label className="input-label mb-1.5 block" htmlFor={props.id}>{props.label}{" "}{props.required ? <span className="text-red-500">*</span> : null}</label> : null}
              <div className="relative">
                <textarea className={cls([
                'input w-full min-h-[80px] transition-all duration-200 resize-y',
                props.error ? 'input-error ring-2 ring-red-500/20' : '',
                props.disabled ? 'cursor-not-allowed surface-inset opacity-60' : ''
              ])}
                  id={props.id}
                  value={props.modelValue}
                  disabled={props.disabled}
                  required={props.required}
                  placeholder={placeholderText.value}
                  readOnly={props.readonly}
                  rows={props.rows}
                  onInput={onInput}
                  onChange={($event: any) => $emit('change', ($event.target as HTMLTextAreaElement).value)}
                  onBlur={($event: any) => $emit('blur', $event)}
                  onFocus={($event: any) => $emit('focus', $event)}
                  ref={__refSetter(textAreaRef)}></textarea>
              </div>
              {props.error ? <p className="input-error-text mt-1.5">{props.error}</p> : props.hint ? <p className="input-hint mt-1.5">{props.hint}</p> : null}
            </div>
    </>
  )
}
