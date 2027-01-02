import { Icon } from './Icon'
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Portal, useFloatingPanel, useFocusStack } from './overlay'
import { Checkbox, cx } from './primitives'
import { useTranslation } from 'react-i18next'

export type SelectValue = string | number | boolean | null
export interface SelectOption { value: SelectValue; label: string; disabled?: boolean; kind?: 'group'; description?: string | null; _creatable?: boolean; [key: string]: unknown }

export interface SearchableSelectProps {
  value?: SelectValue
  options: SelectOption[]
  onChange?: (value: SelectValue, option: SelectOption | null) => void
  onSearch?: (query: string) => void
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  disabled?: boolean
  error?: boolean
  searchable?: boolean | 'auto'
  clearable?: boolean
  creatable?: boolean
  creatablePrefix?: string
  remote?: boolean
  loading?: boolean
  id?: string
  ariaLabel?: string
  ariaDescribedby?: string
  className?: string
  triggerClass?: string
  title?: string
  valueKey?: string
  labelKey?: string
  renderSelected?: (option: SelectOption | null) => ReactNode
  renderOption?: (option: SelectOption, selected: boolean) => ReactNode
  'data-testid'?: string
  'data-test'?: string
  'data-tour'?: string
}

export function SearchableSelect({ value, options = [], onChange, onSearch, placeholder, searchPlaceholder, emptyText, disabled = false, error = false, searchable = 'auto', clearable = false, creatable = false, creatablePrefix = 'Search', remote = false, loading = false, id, ariaLabel, ariaDescribedby, className, triggerClass, title, valueKey = 'value', labelKey = 'label', renderSelected, renderOption, 'data-testid': dataTestId, 'data-test': dataTest, 'data-tour': dataTour }: SearchableSelectProps) {
  const generatedId = useId()
  const { t } = useTranslation()
  const placeholderText = placeholder ?? t('common.selectOption', { defaultValue: 'Select an option' })
  const searchPlaceholderText = searchPlaceholder ?? t('common.searchPlaceholder', { defaultValue: 'Search' })
  const emptyTextDisplay = emptyText ?? t('common.noOptionsFound', { defaultValue: 'No options found' })
  const listId = id || `select-${generatedId}`
  const triggerRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const optionsRef = useRef<HTMLDivElement>(null)
  const remoteTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [focused, setFocused] = useState(-1)
  const focusedRef = useRef(-1)
  const focusOption = (index: number) => { focusedRef.current = index; setFocused(index) }
  const searchVisible = remote || creatable || searchable === true || (searchable === 'auto' && options.length > 5)
  const close = useCallback((restore = true) => {
    clearTimeout(remoteTimer.current)
    setOpen(false)
    setQuery('')
    focusedRef.current = -1
    setFocused(-1)
    if (restore) triggerRef.current?.focus()
  }, [])
  const getValue = useCallback((option: SelectOption) => option[valueKey] as SelectValue, [valueKey])
  const getLabel = useCallback((option: SelectOption) => String(option[labelKey] ?? ''), [labelKey])
  const unavailable = (option: SelectOption) => !!option.disabled || option.kind === 'group'
  const selected = useMemo(() => options.find(option => option.kind !== 'group' && getValue(option) === value) ?? null, [options, value, getValue])
  const filtered = useMemo(() => {
    let result = options
    if (searchVisible && query && !remote) {
      const normalized = query.toLowerCase()
      result = options.filter(option => getLabel(option).toLowerCase().includes(normalized) || String(option.description ?? '').toLowerCase().includes(normalized))
      if (creatable && query.trim()) result = [{ value: query.trim(), label: `${creatablePrefix} "${query.trim()}"`, _creatable: true }, ...result]
    }
    return result
  }, [options, query, remote, creatable, creatablePrefix, searchVisible, getLabel])
  const { style, place } = useFloatingPanel({ open, anchorRef: triggerRef, panelRef })
  useFocusStack({ open, panelRef, onClose: () => close(), lockScroll: false, makeInert: false })
  useEffect(() => { if (disabled) close(false) }, [disabled, close])
  useEffect(() => () => clearTimeout(remoteTimer.current), [])
  useEffect(() => {
    if (!open) return
    const selectedIndex = filtered.findIndex(option => !unavailable(option) && getValue(option) === value)
    const initial = focusedRef.current >= 0 ? focusedRef.current : selectedIndex >= 0 ? selectedIndex : filtered.findIndex(option => !unavailable(option))
    focusOption(initial)
    if (searchVisible) searchRef.current?.focus()
    else panelRef.current?.focus()
    place()
    const outside = (event: PointerEvent) => {
      const target = event.target as Node
      if (!triggerRef.current?.contains(target) && !panelRef.current?.contains(target)) close(false)
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
    // Opening resets the draft query; filtered changes must not steal focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  useEffect(() => {
    if (!open || !remote || !onSearch) return
    clearTimeout(remoteTimer.current)
    remoteTimer.current = setTimeout(() => onSearch(query.trim()), 300)
    return () => clearTimeout(remoteTimer.current)
  }, [query, open, remote, onSearch])
  useEffect(() => {
    if (!open || focused < 0) return
    optionsRef.current?.querySelector<HTMLElement>(`[data-option-index="${focused}"]`)?.scrollIntoView?.({ block: 'nearest' })
  }, [focused, open, filtered.length])
  const choose = (option: SelectOption) => {
    if (disabled || unavailable(option)) return
    const next = getValue(option) ?? null
    onChange?.(next, option)
    close()
  }
  const move = (from: number, delta: number) => {
    if (!filtered.length) return
    let index = from
    for (let count = 0; count < filtered.length; count += 1) {
      index = (index + delta + filtered.length) % filtered.length
      if (!unavailable(filtered[index]!)) { focusOption(index); return }
    }
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (disabled || event.nativeEvent.isComposing) return
    if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      const selectedIndex = filtered.findIndex(option => !unavailable(option) && getValue(option) === value)
      focusOption(selectedIndex >= 0 ? selectedIndex : filtered.findIndex(option => !unavailable(option)))
      setOpen(true)
      return
    }
    if (!open) return
    if (event.key === 'ArrowDown') { event.preventDefault(); move(focusedRef.current, 1) }
    else if (event.key === 'ArrowUp') { event.preventDefault(); move(focusedRef.current, -1) }
    else if (event.key === 'Home' && event.target !== searchRef.current) { event.preventDefault(); move(0, 1) }
    else if (event.key === 'End' && event.target !== searchRef.current) { event.preventDefault(); let last = -1; filtered.forEach((option, index) => { if (!unavailable(option)) last = index }); focusOption(last) }
    else if (event.key === 'Enter') {
      event.preventDefault()
      if (event.target === searchRef.current && !filtered[focusedRef.current]) return
      const option = filtered[focusedRef.current]
      if (option) choose(option)
    } else if (event.key === ' ') {
      event.preventDefault()
      const option = filtered[focusedRef.current]
      if (option) choose(option)
    } else if (event.key === 'Tab') close(false)
  }
  const hasValue = value !== null && value !== undefined && value !== ''
  return <div className={cx('relative min-w-0', className)} data-testid={dataTestId} data-tour={dataTour}>
    <div ref={triggerRef} id={listId} data-test={dataTest} role="combobox" tabIndex={disabled ? -1 : 0} aria-disabled={disabled || undefined}
      aria-expanded={open} aria-haspopup="listbox" aria-controls={open ? `${listId}-listbox` : undefined}
      aria-activedescendant={open && focused >= 0 ? `${listId}-option-${focused}` : undefined}
      aria-label={ariaLabel ?? placeholderText} aria-describedby={ariaDescribedby} aria-invalid={error || undefined} title={title}
      onKeyDown={onKeyDown} onClick={() => { if (!disabled) setOpen(current => !current) }}
      className={cx('select-trigger flex w-full items-center justify-between gap-2', triggerClass, open && 'select-trigger-open', error && 'select-trigger-error', disabled && 'select-trigger-disabled')}>
      <span className="select-value flex-1 truncate text-left">{renderSelected ? renderSelected(selected) : selected ? getLabel(selected) : creatable && hasValue ? String(value) : placeholderText}</span>
      {clearable && hasValue && !disabled && <button type="button" className="select-clear" aria-label="Clear selection" tabIndex={-1}
        onMouseDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); onChange?.(null, null) }}>×</button>}
      <Icon name="chevronDown" size="md" className={cx('select-icon shrink-0 surface-muted transition-transform', open && 'rotate-180')} />
    </div>
    {open && <Portal stackId="select"><div ref={panelRef} id={`${listId}-listbox`} role="listbox" tabIndex={-1} aria-label={ariaLabel ?? placeholderText}
      aria-busy={loading || undefined} onKeyDown={onKeyDown} className="select-dropdown-portal surface-panel" style={style}>
      {searchVisible && <div className="select-search"><Icon name="search" size="sm" className="text-gray-400" /><input ref={searchRef} type="text" value={query}
        placeholder={searchPlaceholderText} aria-label={searchPlaceholderText} className="select-search-input" onChange={event => { setQuery(event.target.value); focusedRef.current = -1; setFocused(-1) }} /></div>}
      <div ref={optionsRef} className="select-options" role="presentation">
        {filtered.map((option, index) => {
          const isSelected = option.kind !== 'group' && getValue(option) === value
          return <div key={`${String(getValue(option))}-${index}`} id={`${listId}-option-${index}`} data-option-index={index}
            role={option.kind === 'group' ? 'presentation' : 'option'} aria-selected={option.kind === 'group' ? undefined : isSelected}
            aria-disabled={unavailable(option) || undefined} onMouseEnter={() => { if (!unavailable(option)) focusOption(index) }}
            onClick={() => choose(option)} className={cx('select-option', option.kind === 'group' && 'select-option-group', isSelected && 'select-option-selected', unavailable(option) && 'select-option-disabled', focused === index && 'select-option-focused')}>
            {renderOption ? renderOption(option, isSelected) : <><span className={cx('select-option-label flex-1 min-w-0 truncate text-left', option._creatable && 'italic surface-muted')}>{getLabel(option)}</span>{isSelected && <span className="text-primary-500" aria-hidden="true">✓</span>}</>}
          </div>
        })}
        {!filtered.length && <div className="select-empty" role="status">{loading ? 'Loading…' : emptyTextDisplay}</div>}
      </div>
    </div></Portal>}
  </div>
}

export function Select(props: SearchableSelectProps) {
  return <SearchableSelect {...props} />
}

export interface CheckboxOption<T extends string | number = string | number> { value: T; label: string; disabled?: boolean }
export function CheckboxDropdown<T extends string | number>({ value, options, onChange, label, disabled = false, searchable = false, searchPlaceholder, renderSelected, renderOption, className }: {
  value: T[]; options: CheckboxOption<T>[]; onChange?: (value: T[]) => void; label: string; disabled?: boolean; searchable?: boolean; searchPlaceholder?: string; className?: string
  renderSelected?: (options: CheckboxOption<T>[]) => ReactNode; renderOption?: (option: CheckboxOption<T>, selected: boolean) => ReactNode
}) {
  const generatedId = useId()
  const panelId = `checkbox-dropdown-${generatedId}`
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const close = useCallback((restore = true) => { setOpen(false); setQuery(''); if (restore) triggerRef.current?.focus() }, [])
  const { style, place } = useFloatingPanel({ open, anchorRef: triggerRef, panelRef, minWidth: 0, maxWidth: 480 })
  useFocusStack({ open, panelRef, onClose: () => close(), lockScroll: false, makeInert: false })
  const filtered = options.filter(option => option.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  const selected = options.filter(option => value.includes(option.value))
  const checkboxes = () => Array.from(panelRef.current?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:not(:disabled)') ?? [])
  useEffect(() => {
    if (!open) return
    if (searchable) searchRef.current?.focus()
    else checkboxes()[0]?.focus()
    place()
    const outside = (event: PointerEvent) => {
      const target = event.target as Node
      if (!triggerRef.current?.contains(target) && !panelRef.current?.contains(target)) close(false)
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  useEffect(() => { if (disabled) close(false) }, [disabled, close])
  const openAt = (last = false) => {
    setQuery(''); setOpen(true)
    requestAnimationFrame(() => { if (searchable && !last) searchRef.current?.focus(); else { const items = checkboxes(); items[last ? items.length - 1 : 0]?.focus() } })
  }
  const onPanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return
    const items = checkboxes()
    const index = items.indexOf(document.activeElement as HTMLInputElement)
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
    else if (document.activeElement === searchRef.current && event.key === 'ArrowDown') { event.preventDefault(); items[0]?.focus() }
    else if (document.activeElement === searchRef.current && event.key === 'Enter') event.preventDefault()
    else if (event.key === 'Tab') {
      if (event.shiftKey && (document.activeElement === searchRef.current || (!searchable && index === 0))) { event.preventDefault(); close() }
      else if (!event.shiftKey && (index === items.length - 1 || items.length === 0)) close()
    } else if (document.activeElement !== searchRef.current && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) && items.length) {
      event.preventDefault()
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
      items[next]?.focus()
    } else if (event.key === 'Enter' && index >= 0) { event.preventDefault(); items[index]?.click() }
  }
  return <div className={cx('relative min-w-0', className)}>
    <button ref={triggerRef} type="button" disabled={disabled} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panelId : undefined}
      className={cx('select-trigger flex items-center gap-2', open && 'select-trigger-open')} onClick={() => open ? close() : openAt()}
      onKeyDown={event => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); if (!disabled) openAt(event.key === 'ArrowUp') } }}>
      <span className="min-w-0 flex-1 whitespace-normal text-left [overflow-wrap:anywhere]">{selected.length ? renderSelected?.(selected) ?? selected.map(option => option.label).join(', ') : label}</span>
      <Icon name="chevronDown" size="md" className={cx('select-icon shrink-0 surface-muted transition-transform', open && 'rotate-180')} />
    </button>
    {open && <Portal stackId="checkbox-dropdown"><div ref={panelRef} id={panelId} role="dialog" aria-label={label} tabIndex={-1} onKeyDown={onPanelKeyDown} className="select-dropdown-portal surface-panel" style={style}>
      {searchable && <div className="select-search"><input ref={searchRef} type="search" value={query} className="select-search-input" placeholder={searchPlaceholder || label} aria-label={searchPlaceholder || label} onChange={event => setQuery(event.target.value)} /></div>}
      <div className="select-options">{filtered.map(option => <label key={option.value} className={cx('select-option hover:surface-hover', value.includes(option.value) && 'select-option-selected')}>
        <Checkbox checked={value.includes(option.value)} disabled={disabled || option.disabled} aria-label={option.label} onChange={checked => onChange?.(checked ? [...value, option.value] : value.filter(item => item !== option.value))} />
        <span className="min-w-0 flex-1 break-words">{renderOption?.(option, value.includes(option.value)) ?? option.label}</span>
      </label>)}</div>
    </div></Portal>}
  </div>
}
