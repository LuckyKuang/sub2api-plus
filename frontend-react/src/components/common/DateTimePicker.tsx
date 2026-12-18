import '@/styles/datePicker.css'
import { Icon } from './Icon'
import { useTranslation } from 'react-i18next'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { Portal, useFocusStack } from './overlay'
import { Button, cx } from './primitives'

type TimePart = 'hours' | 'minutes' | 'seconds'
const pad = (value: number | string) => String(value).padStart(2, '0')
const padPart = (value: number | string) => { const [whole, fraction] = String(value).split('.'); return `${pad(whole!)}${fraction === undefined ? '' : `.${fraction}`}` }
function dateValue(date: Date) { return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` }
function localDate(value: string) { const [year, month, day] = value.split('-').map(Number); const date = new Date(0); date.setFullYear(year!, month! - 1, day!); date.setHours(12, 0, 0, 0); return date }
function compareDates(left: string, right: string) {
  const a = left.split('T')[0]!.split('-').map(Number)
  const b = right.split('T')[0]!.split('-').map(Number)
  for (let index = 0; index < 3; index += 1) { const difference = a[index]! - b[index]!; if (difference) return difference }
  return 0
}
function milliseconds(value: string) { return value.replace(/\.(\d{1,2})$/, (_, digits: string) => `.${digits.padEnd(3, '0')}`) }

export interface DateTimePickerProps {
  value?: string | null
  onChange?: (value: string) => void
  type?: 'date' | 'datetime-local' | 'time'
  min?: string
  max?: string
  step?: string | number
  disabled?: boolean
  readonly?: boolean
  required?: boolean
  name?: string
  id?: string
  placeholder?: string
  className?: string
  title?: string
  'aria-label'?: string
}

export function DateTimePicker({ value, onChange, type = 'datetime-local', min, max, step, disabled = false, readonly = false, required = false, name, id, placeholder: customPlaceholder, className, title, 'aria-label': ariaLabel }: DateTimePickerProps) {
  const { t, i18n } = useTranslation()
  const locale = i18n?.language ?? 'en'
  const placeholder = customPlaceholder ?? t(type === 'time' ? 'dates.selectTime' : type === 'date' ? 'dates.selectDate' : 'dates.selectDateTime', { defaultValue: type === 'time' ? 'Select time' : type === 'date' ? 'Select date' : 'Select date and time' })
  const generatedId = useId()
  const panelId = `date-time-${generatedId}`
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [draftDate, setDraftDate] = useState('')
  const [focusedDate, setFocusedDate] = useState('')
  const [clock, setClock] = useState<Record<TimePart, string>>({ hours: '00', minutes: '00', seconds: '00' })
  const [month, setMonth] = useState(() => new Date())
  const [panelStyle, setPanelStyle] = useState<CSSProperties>({})
  const close = () => setOpen(false)
  useFocusStack({ open, panelRef, onClose: close, lockScroll: false, makeInert: false })
  const includeSeconds = type !== 'date' && (step === 'any' || (Number(step) > 0 && Number(step) < 60) || [value, min, max].some(item => /:\d{2}:\d{2}/.test(`T${item ?? ''}`)))
  const fractionalSeconds = step === 'any' || (Number(step) > 0 && Number(step) < 1)
  const timeParts = useMemo(() => [
    { key: 'hours' as const, label: t('dates.hours', { defaultValue: 'Hours' }), max: 23 }, { key: 'minutes' as const, label: t('dates.minutes', { defaultValue: 'Minutes' }), max: 59 },
    ...(includeSeconds ? [{ key: 'seconds' as const, label: t('dates.seconds', { defaultValue: 'Seconds' }), max: fractionalSeconds ? undefined : 59 }] : []),
  ], [includeSeconds, fractionalSeconds, t])
  const today = dateValue(new Date())
  const dateDisabled = (date: string) => !!((min && compareDates(date, min) < 0) || (max && compareDates(date, max) > 0))
  const weekdays = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { weekday: 'short' })
    return Array.from({ length: 7 }, (_, index) => format.format(new Date(2024, 0, index + 1)))
  }, [locale])
  const monthLabel = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long' }).format(month)
  const days = useMemo(() => {
    const first = localDate(dateValue(month))
    first.setDate(1)
    first.setDate(1 - (first.getDay() + 6) % 7)
    const formatter = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric' })
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(first); date.setDate(first.getDate() + index)
      const dateString = dateValue(date)
      return { value: dateString, number: date.getDate(), outside: date.getMonth() !== month.getMonth(), disabled: dateDisabled(dateString), label: formatter.format(date) }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, min, max, locale])
  const draftValue = type === 'date' ? draftDate : `${clock.hours}:${padPart(Number(clock.minutes))}${includeSeconds ? `:${padPart(Number(clock.seconds))}` : ''}`
  const completeValue = type === 'date' ? draftValue : type === 'time' ? draftValue : `${draftDate}T${draftValue}`
  const valid = useMemo(() => {
    if (type !== 'date' && timeParts.some(part => {
      const text = clock[part.key]
      return !(part.key === 'seconds' && fractionalSeconds ? /^\d+(?:\.\d+)?$/ : /^\d+$/).test(text) || Number(text) < 0 || Number(text) >= (part.key === 'hours' ? 24 : 60)
    })) return false
    const input = document.createElement('input'); input.type = type
    if (min) input.min = milliseconds(min)
    if (max) input.max = milliseconds(max)
    if (step !== undefined) input.step = String(step)
    input.value = milliseconds(completeValue)
    return !!input.value && input.validity.valid
  }, [completeValue, type, min, max, step, timeParts, clock, fractionalSeconds])
  const place = () => {
    if (!open || !panelRef.current || !triggerRef.current) return
    const anchor = triggerRef.current.getBoundingClientRect()
    const popup = panelRef.current.getBoundingClientRect()
    const viewport = window.visualViewport
    const offsetLeft = viewport?.offsetLeft ?? 0
    const offsetTop = viewport?.offsetTop ?? 0
    const width = viewport?.width ?? window.innerWidth
    const height = viewport?.height ?? window.innerHeight
    const left = Math.max(offsetLeft + 12, Math.min(anchor.left, offsetLeft + width - popup.width - 12))
    const bottom = offsetTop + height - 12
    const top = anchor.bottom + 8 + popup.height <= bottom ? anchor.bottom + 8 : Math.max(offsetTop + 12, Math.min(anchor.top - popup.height - 8, bottom - popup.height))
    setPanelStyle({ left, top, maxWidth: Math.max(0, width - 24), maxHeight: Math.max(0, height - 24) })
  }
  useLayoutEffect(() => {
    if (!open) return
    place()
    window.addEventListener('resize', place); window.addEventListener('scroll', place, true)
    window.visualViewport?.addEventListener('resize', place); window.visualViewport?.addEventListener('scroll', place)
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); window.visualViewport?.removeEventListener('resize', place); window.visualViewport?.removeEventListener('scroll', place) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, draftDate, includeSeconds, valid])
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      const target = event.target as Node
      if (!rootRef.current?.contains(target) && !panelRef.current?.contains(target)) close()
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [open])
  useEffect(() => { if (disabled || readonly) close() }, [disabled, readonly])
  const initialize = () => {
    const current = value ?? ''
    const datePart = type === 'time' ? '' : current.split('T')[0]
    const time = current.includes('T') ? current.split('T')[1] || '' : type === 'time' ? current : ''
    const match = /^(\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?$/.exec(time)
    setClock({ hours: match?.[1] ?? '00', minutes: match?.[2] ?? '00', seconds: `${match?.[3] ?? '00'}${match?.[4] ?? ''}` })
    let date = datePart && /^\d{4,}-\d{2}-\d{2}$/.test(datePart) ? datePart : today
    if (type !== 'time' && dateDisabled(date)) date = (min || max)?.split('T')[0] || date
    setDraftDate(date); setFocusedDate(date); setMonth(localDate(date))
  }
  const domGuarded = () => !!rootRef.current?.querySelector<HTMLInputElement>('.date-time-value-proxy')?.readOnly || !!triggerRef.current?.disabled
  const openPicker = () => { if (disabled || readonly || domGuarded() || open) return; initialize(); setOpen(true) }
  const commit = (next: string) => { if (disabled || readonly || domGuarded()) { close(); return } close(); if (next !== String(value ?? '')) onChange?.(next) }
  const monthStart = (delta: number) => {
    const next = new Date(month)
    next.setMonth(next.getMonth() + delta, 1)
    return next
  }
  const canMoveMonth = (delta: number) => {
    const next = monthStart(delta)
    if (next.getFullYear() < 1) return false
    const last = new Date(next); last.setMonth(last.getMonth() + 1, 0)
    return !(min && compareDates(dateValue(last), min) < 0) && !(max && compareDates(dateValue(next), max) > 0)
  }
  const moveMonth = (delta: number) => { if (!canMoveMonth(delta)) return; const next = monthStart(delta); setMonth(next); setFocusedDate(min && compareDates(dateValue(next), min) < 0 ? min.split('T')[0]! : dateValue(next)) }
  const selectDay = (date: string) => { setDraftDate(date); setFocusedDate(date); setMonth(localDate(date)) }
  const onDayKey = (event: KeyboardEvent<HTMLButtonElement>, date: string) => {
    const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    const next = localDate(date)
    if (event.key in offsets) next.setDate(next.getDate() + offsets[event.key]!)
    else if (event.key === 'Home') next.setDate(next.getDate() - (next.getDay() + 6) % 7)
    else if (event.key === 'End') next.setDate(next.getDate() + 6 - (next.getDay() + 6) % 7)
    else if (event.key === 'PageUp' || event.key === 'PageDown') { const day = next.getDate(); next.setDate(1); next.setMonth(next.getMonth() + (event.key === 'PageUp' ? -1 : 1)); const last = new Date(next); last.setMonth(last.getMonth() + 1, 0); next.setDate(Math.min(day, last.getDate())) }
    else return
    event.preventDefault()
    const valueString = dateValue(next)
    if (next.getFullYear() < 1 || dateDisabled(valueString)) return
    setFocusedDate(valueString); setMonth(next)
    requestAnimationFrame(() => panelRef.current?.querySelector<HTMLButtonElement>(`[data-date="${valueString}"]`)?.focus())
  }
  const adjust = (part: TimePart, delta: number) => {
    const limit = part === 'hours' ? 24 : 60
    const amount = part === 'seconds' && Number(step) > 0 && Number(step) < 60 ? Number(step) : 1
    const units = limit * 1000
    const next = Math.round(Number(clock[part] || 0) * 1000) + delta * Math.round(amount * 1000)
    setClock(current => ({ ...current, [part]: padPart(((next % units + units) % units) / 1000) }))
  }
  return <div ref={rootRef} className={cx('date-time-picker input', disabled && 'date-time-picker-disabled', className)} title={title}>
    <input type={type} name={name} value={value ?? ''} min={min} max={max} step={step} required={required} disabled={disabled} readOnly={readonly} onChange={() => undefined}
      tabIndex={-1} aria-hidden="true" className="date-time-value-proxy" onClick={event => { event.preventDefault(); openPicker() }} onInvalid={event => { event.preventDefault(); openPicker(); triggerRef.current?.focus() }} />
    <button ref={triggerRef} id={id} type="button" disabled={disabled} aria-readonly={readonly || undefined} aria-required={required || undefined}
      aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panelId : undefined} aria-label={ariaLabel ?? placeholder}
      onClick={() => open ? close() : openPicker()} onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); openPicker() } }}
      className={cx('date-time-trigger', !value && 'date-time-trigger-empty')}>
      <span className="date-time-trigger-value">{value ? String(value).replace('T', ' ') : placeholder}</span><Icon name={type === 'time' ? 'clock' : 'calendar'} size="sm" className="shrink-0 surface-muted" />
    </button>
    {open && <Portal stackId="date-time"><div ref={panelRef} id={panelId} role="dialog" aria-label={placeholder} tabIndex={-1} className="date-time-panel surface-panel" style={panelStyle}>
      {type !== 'time' && <div className="date-time-calendar"><div className="date-time-month-nav">
        <button type="button" className="date-time-icon-button" aria-label={t('dates.previousMonth', { defaultValue: 'Previous month' })} disabled={!canMoveMonth(-1)} onClick={() => moveMonth(-1)}><Icon name="chevronLeft" size="sm" /></button>
        <span className="date-time-month-label" aria-live="polite">{monthLabel}</span>
        <button type="button" className="date-time-icon-button" aria-label={t('dates.nextMonth', { defaultValue: 'Next month' })} disabled={!canMoveMonth(1)} onClick={() => moveMonth(1)}><Icon name="chevronRight" size="sm" /></button>
      </div><div className="date-time-weekdays" aria-hidden="true">{weekdays.map(day => <span key={day}>{day}</span>)}</div>
        <div className="date-time-days" role="grid" aria-label={monthLabel}>{Array.from({ length: 6 }, (_, week) => <div key={week} role="row" className="date-time-week">
          {days.slice(week * 7, week * 7 + 7).map(day => <button key={day.value} type="button" role="gridcell" data-date={day.value} aria-label={day.label}
            aria-selected={day.value === draftDate} aria-current={day.value === today ? 'date' : undefined} disabled={day.disabled} tabIndex={day.value === focusedDate ? 0 : -1}
            onClick={() => selectDay(day.value)} onKeyDown={event => onDayKey(event, day.value)}
            className={cx('date-time-day', day.outside && 'date-time-day-outside', day.value === draftDate && 'date-time-day-selected', day.value === today && 'date-time-day-today')}>{day.number}</button>)}
        </div>)}</div>
      </div>}
      {type !== 'date' && <div className="date-time-clock" aria-label={t('dates.time', { defaultValue: 'Time' })}>{timeParts.map(part => <div key={part.key} className="date-time-clock-part">
        <label htmlFor={`${panelId}-${part.key}`}>{part.label}</label><div className="date-time-stepper">
          <button type="button" aria-label={t('dates.decrease', { unit: part.label })} onClick={() => adjust(part.key, -1)}><svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path strokeLinecap="round" d="M5 12h14" /></svg></button>
          <input id={`${panelId}-${part.key}`} type="number" min={0} max={part.max} step={part.key === 'seconds' && (step === 'any' || (Number(step) > 0 && Number(step) < 60)) ? step : 1}
            value={clock[part.key]} aria-label={part.label} onChange={event => setClock(current => ({ ...current, [part.key]: event.target.value }))}
            onBlur={() => { if (clock[part.key] !== '') setClock(current => ({ ...current, [part.key]: padPart(Number(current[part.key])) })) }} />
          <button type="button" aria-label={t('dates.increase', { unit: part.label })} onClick={() => adjust(part.key, 1)}><Icon name="plus" size="sm" /></button>
        </div></div>)}</div>}
      {!valid && <p className="date-time-validation" role="status">{t('dates.outOfRange', { defaultValue: 'Value is out of range' })}</p>}
      <div className="date-time-actions"><Button variant="ghost" size="sm" className="date-time-clear" onClick={() => commit('')}>{t('common.clear', { defaultValue: 'Clear' })}</Button><Button variant="secondary" size="sm" onClick={close}>{t('common.cancel', { defaultValue: 'Cancel' })}</Button><Button size="sm" disabled={!valid} onClick={() => commit(completeValue)}>{t('dates.apply', { defaultValue: 'Apply' })}</Button></div>
    </div></Portal>}
  </div>
}
