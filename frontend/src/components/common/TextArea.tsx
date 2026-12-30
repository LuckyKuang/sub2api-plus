import { useImperativeHandle, useRef, type FormEvent } from 'react'
import { cls } from '@/utils/classNames'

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

export default function TextArea(rawProps: Props) {
  const disabled = rawProps.disabled ?? false
  const required = rawProps.required ?? false
  const readonly = rawProps.readonly ?? false
  const rows = rawProps.rows ?? 3
  const emit = (event: string, ...args: any[]) => { const handler = (rawProps as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null)

  const onInput = (event: FormEvent<HTMLTextAreaElement>) => {
    const value = (event.target as HTMLTextAreaElement).value
    emit('update:modelValue', value)
  }

  useImperativeHandle((rawProps as any).ref, () => ({
    focus: () => textAreaRef.current?.focus(),
    select: () => textAreaRef.current?.select(),
  }), [])

  return (
    <div className={cls("w-full", rawProps.className)}>
      {rawProps.label ? <label className="input-label mb-1.5 block" htmlFor={rawProps.id}>{rawProps.label}{" "}{required ? <span className="text-red-500">*</span> : null}</label> : null}
      <div className="relative">
        <textarea className={cls([
          'input w-full min-h-[80px] transition-all duration-200 resize-y',
          rawProps.error ? 'input-error ring-2 ring-red-500/20' : '',
          disabled ? 'cursor-not-allowed surface-inset opacity-60' : ''
        ])}
          id={rawProps.id}
          value={rawProps.modelValue ?? ''}
          disabled={disabled}
          required={required}
          placeholder={rawProps.placeholder || ''}
          readOnly={readonly}
          rows={Number(rows)}
          onInput={onInput}
          onChange={($event: any) => emit('change', ($event.target as HTMLTextAreaElement).value)}
          onBlur={($event: any) => emit('blur', $event)}
          onFocus={($event: any) => emit('focus', $event)}
          ref={textAreaRef}></textarea>
      </div>
      {rawProps.error ? <p className="input-error-text mt-1.5">{rawProps.error}</p> : rawProps.hint ? <p className="input-hint mt-1.5">{rawProps.hint}</p> : null}
    </div>
  )
}
