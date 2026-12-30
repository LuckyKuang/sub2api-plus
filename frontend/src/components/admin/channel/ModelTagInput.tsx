import { useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { getPlatformTagClass } from './types'
import { Icon } from '@/components/common/Icon'

interface Props {
  models: string[]
  placeholder?: string
  platform?: string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function ModelTagInput(props: Props) {
  const { t } = useTranslation()
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  const [inputValue, setInputValue] = useState('')

  function addModel() {
    const val = inputValue.trim()
    if (!val) return
    if (!props.models.includes(val)) {
      emit('update:models', [...props.models, val])
    }
    setInputValue('')
  }

  function handleTab(event: KeyboardEvent<HTMLInputElement>) {
    if (!inputValue.trim()) return
    event.preventDefault()
    addModel()
  }

  function removeModel(idx: number) {
    const newModels = [...props.models]
    newModels.splice(idx, 1)
    emit('update:models', newModels)
  }

  function handleBackspace() {
    if (inputValue === '' && props.models.length > 0) {
      removeModel(props.models.length - 1)
    }
  }

  function handlePaste(e: ClipboardEvent<HTMLInputElement>) {
    e.preventDefault()
    const text = e.clipboardData?.getData('text') || ''
    const items = text.split(/[,\n;]+/).map(s => s.trim()).filter(Boolean)
    if (items.length === 0) return
    const unique = [...new Set([...props.models, ...items])]
    emit('update:models', unique)
    setInputValue('')
  }

  return (
    <div className={cls(props.className)}>
      <div className="flex flex-wrap gap-1.5 rounded-lg border border-[var(--surface-edge)] surface-inset p-2 min-h-[2.5rem]">
        {props.models.map((model, idx) => (
          <span className={cls("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-sm", getPlatformTagClass(props.platform || ''))}
            key={idx}>
            {model}
            {" "}
            <button className="ml-0.5 rounded-full p-0.5 hover:bg-primary-200/25 dark:hover:bg-primary-800/25 surface-control"
              type="button"
              onClick={() => removeModel(idx)}><Icon name="x" size="xs" /></button>
          </span>
        ))}
        <input className="flex-1 min-w-[120px] border-none bg-transparent text-sm outline-hidden placeholder:text-gray-400 dark:text-white"
          type="text"
          placeholder={props.models.length === 0 ? props.placeholder : ''}
          onKeyDown={($event: any) => {
            if ($event.key === 'Enter') { $event.preventDefault(); addModel() }
            else if ($event.key === 'Tab') handleTab($event)
            else if (['Delete', 'Backspace'].includes($event.key)) handleBackspace()
          }}
          onPaste={handlePaste}
          onBlur={addModel}
          value={inputValue ?? ''}
          onChange={($event: any) => { setInputValue($event.target.value) }} />
      </div>
      <p className="mt-1 text-xs surface-muted">
        {t('admin.channels.form.modelInputHint', 'Press Enter to add, supports paste for batch import.')}
      </p>
    </div>
  )
}
