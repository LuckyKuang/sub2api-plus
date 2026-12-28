import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/common/Icon'
import { monitorIntlLocale } from './monitorFormat'
import './FilterMultiSelect.css'

interface FilterOption { value: string; label: string; count?: number }
interface Props {
  label: string
  allLabel: string
  options: FilterOption[]
  value?: string[]
  modelValue?: string[]
  compact?: boolean
  className?: string
  onChange?: (value: string[]) => void
  onUpdateModelValue?: (value: string[]) => void
}

/** Port of frontend/src/features/channel-monitor-v2/FilterMultiSelect.vue. */
export default function FilterMultiSelect(props: Props) {
  const { label, allLabel, options, compact = false } = props
  const selected = props.value ?? props.modelValue ?? []
  const emitValue = (next: string[]) => props.onChange ? props.onChange(next) : props.onUpdateModelValue?.(next)
  const { t, i18n } = useTranslation()
  const locale = i18n.language || monitorIntlLocale()
  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [style, setStyle] = useState<Record<string, string>>({})
  const [instanceId] = useState(() => `filter-select-${Math.random().toString(36).slice(2, 9)}`)
  const selectionLabel = selected.length === 0
    ? allLabel
    : selected.length === 1
      ? options.find(item => item.value === selected[0])?.label || selected[0]
      : t('channelMonitorV2.filters.selectedCount', { count: selected.length })
  const computeStyle = () => {
    const trigger = triggerRef.current
    if (!trigger) return
    const rect = trigger.getBoundingClientRect()
    const padding = 8
    const viewportRight = Math.max(padding, window.innerWidth - padding)
    const left = Math.min(Math.max(padding, rect.left), viewportRight)
    const availableWidth = Math.max(0, viewportRight - left)
    const preferredMinWidth = Math.max(200, rect.width)
    const minWidth = Math.min(preferredMinWidth, availableWidth)
    setStyle({
      position: 'fixed', left: `${left}px`, top: `${rect.bottom + 4}px`,
      minWidth: `${minWidth}px`, maxWidth: `${availableWidth}px`, zIndex: '100000020',
    })
  }
  const close = () => setIsOpen(false)
  const open = () => { computeStyle(); setIsOpen(true) }
  useEffect(() => {
    if (!isOpen) return
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (containerRef.current?.contains(target)) return
      if (dropdownRef.current?.contains(target)) return
      close()
    }
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
    const onWindowChange = () => computeStyle()
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', onWindowChange)
    window.addEventListener('scroll', onWindowChange, true)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onWindowChange)
      window.removeEventListener('scroll', onWindowChange, true)
    }
  }, [isOpen])
  useLayoutEffect(() => { if (isOpen) computeStyle() }, [isOpen])
  const formatCount = (value: number) => Intl.NumberFormat(locale || monitorIntlLocale(), {
    notation: value >= 10000 ? 'compact' : 'standard',
  }).format(value)
  return <div ref={containerRef}
    className={'filter-menu relative ' + (compact ? 'min-w-[6.5rem] sm:min-w-[7.25rem]' : 'min-w-[150px] sm:min-w-[160px]') + (props.className ? ' ' + props.className : '')}>
    <button ref={triggerRef} type="button"
      className={'select-trigger flex cursor-pointer list-none items-center justify-between gap-1.5 text-left ' + (isOpen ? 'select-trigger-open ' : '') + (compact ? 'h-8 rounded-lg !px-2 !py-1 text-xs' : 'h-[42px]')}
      aria-expanded={isOpen} aria-haspopup="listbox" aria-label={label}
      onClick={() => isOpen ? close() : open()}>
      <span className={'select-value min-w-0 truncate ' + (compact ? 'max-w-[5.5rem] sm:max-w-[6.5rem]' : 'max-w-[11rem]')}>
        {t('channelMonitorV2.filters.labelValue', { label, value: selectionLabel })}
      </span>
      <span className={'select-icon shrink-0 transition-transform surface-muted ' + (isOpen ? 'rotate-180' : '')}>
        <Icon name="chevronDown" size="sm" />
      </span>
    </button>
    {isOpen && createPortal(<div ref={dropdownRef}
      className={'select-dropdown-portal dropdown filter-dropdown surface-panel ' + instanceId}
      style={style} role="listbox" aria-multiselectable="true"
      onClick={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()}>
      <button type="button"
        className="dropdown-item select-option select-option-group flex w-full items-center justify-between border-b border-[var(--surface-edge)] px-4 py-2 text-left text-sm font-semibold hover:surface-hover surface-muted"
        onClick={() => emitValue([])}>
        <span>{allLabel}</span>
        {selected.length === 0 && <Icon name="check" size="sm" className="text-primary-500" />}
      </button>
      {options.map(option => <button key={option.value} type="button" role="option"
        className={'dropdown-item select-option flex w-full items-center justify-between gap-3 px-4 py-2 text-left text-sm hover:surface-hover surface-muted' + (selected.includes(option.value) ? ' select-option-selected' : '')}
        aria-selected={selected.includes(option.value)}
        onClick={() => emitValue(selected.includes(option.value) ? selected.filter(item => item !== option.value) : [...selected, option.value])}>
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className={'checkbox flex h-4 w-4 items-center justify-center rounded border border-gray-300 bg-white text-primary-500 dark:border-dark-600 dark:bg-dark-900' + (selected.includes(option.value) ? ' border-primary-500 bg-primary-50/[0.15] dark:bg-primary-900/30' : '')}>
            {selected.includes(option.value) && <Icon name="check" size="sm" className="text-primary-500" />}
          </span>
          <span className="min-w-0 flex-1 truncate">{option.label}</span>
        </span>
        {option.count != null && <small className="text-xs surface-muted">{formatCount(option.count)}</small>}
      </button>)}
      {options.length === 0 && <p className="px-4 py-3 text-center text-xs surface-muted">{t('channelMonitorV2.filters.empty')}</p>}
    </div>, document.body)}
  </div>
}
