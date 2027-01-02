import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDateLocalInput as format } from '@/utils/format'
import { DateTimePicker } from './DateTimePicker'
import { Icon } from './Icon'
import { Portal, useFocusStack } from './overlay'

function presets(now: Date) {
  const day = (offset: number) => format(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset))
  const today = day(0)
  return [
    { key: 'today', value: 'today', start: today, end: today },
    { key: 'yesterday', value: 'yesterday', start: day(-1), end: day(-1) },
    { key: 'last24Hours', value: 'last24Hours', start: format(new Date(now.getTime() - 86400000)), end: today },
    ...[7, 14, 30].map(days => ({ key: 'last' + days + 'Days', value: days + 'days', start: day(1 - days), end: today })),
    { key: 'thisMonth', value: 'thisMonth', start: day(1 - now.getDate()), end: today },
    { key: 'lastMonth', value: 'lastMonth', start: format(new Date(now.getFullYear(), now.getMonth() - 1, 1)), end: day(-now.getDate()) },
  ]
}

interface Range {
  startDate: string
  endDate: string
}

export function DateRangePicker({ startDate, endDate, onChange }: Range & {
  onChange: (range: Range & { preset: string | null }) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState({ startDate, endDate })
  // Presets can resolve to the same calendar days (for example "This Month"
  // and "Last 24 Hours" both span month start through today on the 2nd).
  // Remember the preset the user picked so the label and active state keep it
  // instead of falling back to the first range match.
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null)
  const [draftPreset, setDraftPreset] = useState<string | null>(null)
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  const options = presets(new Date())
  const find = (range: Range, preferred: string | null = null) => {
    if (preferred) {
      const option = options.find(item => item.value === preferred)
      if (option && option.start === range.startDate && option.end === range.endDate) return option
    }
    return options.find(option => option.start === range.startDate && option.end === range.endDate)
  }
  const active = find(draft, draftPreset)
  const current = find({ startDate, endDate }, selectedPreset)
  const label = current ? t('dates.' + current.key) : !startDate || !endDate ? t('dates.selectDateRange')
    : startDate === endDate ? startDate : startDate + ' - ' + endDate
  const close = () => {
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }
  useFocusStack({ open, panelRef, onClose: close, lockScroll: false, makeInert: false, restoreFocus: false })
  useEffect(() => {
    if (!open) return
    const outside = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element) || target.closest('.date-time-panel') || trigger.current?.contains(target) || panelRef.current?.contains(target)) return
      setOpen(false)
    }
    document.addEventListener('click', outside, true)
    return () => document.removeEventListener('click', outside, true)
  }, [open])
  useLayoutEffect(() => {
    if (!open) return
    const viewport = window.visualViewport
    const place = () => {
      if (!trigger.current || !panelRef.current) return
      const anchor = trigger.current.getBoundingClientRect()
      const panel = panelRef.current
      const x = (viewport?.offsetLeft ?? 0) + 12
      const y = (viewport?.offsetTop ?? 0) + 12
      const width = Math.max(0, (viewport?.width ?? window.innerWidth) - 24)
      const bottom = y + Math.max(0, (viewport?.height ?? window.innerHeight) - 24)
      panel.style.maxWidth = width + 'px'
      const box = panel.getBoundingClientRect()
      const below = Math.max(y, Math.min(anchor.bottom + 8, bottom))
      const above = Math.max(y, Math.min(anchor.top - 8, bottom))
      const full = Math.max(box.height, panel.scrollHeight + panel.offsetHeight - panel.clientHeight)
      const flip = full > bottom - below && above - y > bottom - below
      const available = flip ? above - y : bottom - below
      panel.style.maxHeight = available + 'px'
      panel.style.top = (flip ? above - Math.min(available, full) : below) + 'px'
      panel.style.left = Math.max(x, Math.min(anchor.left, x + width - box.width)) + 'px'
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    viewport?.addEventListener('resize', place)
    viewport?.addEventListener('scroll', place)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      viewport?.removeEventListener('resize', place)
      viewport?.removeEventListener('scroll', place)
    }
  }, [open])

  return <div className="date-picker-container relative">
    <button ref={trigger} type="button" className={'date-picker-trigger surface-control' + (open ? ' date-picker-trigger-open' : '')}
      aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => { const opening = !open; if (opening) { setDraft({ startDate, endDate }); setDraftPreset(selectedPreset) } setOpen(opening) }}>
      <span aria-hidden="true" className="date-picker-icon"><Icon name="calendar" size="sm" /></span>
      <span className="date-picker-value">{label}</span>
      <span aria-hidden="true" className="date-picker-chevron"><Icon name="chevronDown" size="sm" className={'transition-transform duration-200' + (open ? ' rotate-180' : '')} /></span>
    </button>
    {open && <Portal stackId="date-range">
      <div id={id} role="dialog" tabIndex={-1} ref={panelRef} aria-label={t('dates.selectDateRange')} className="date-picker-dropdown surface-panel">
        <div className="date-picker-presets">
          {options.map(option => <button key={option.value} type="button" aria-pressed={active === option}
            className={'date-picker-preset' + (active === option ? ' date-picker-preset-active' : '')}
            onClick={() => { setDraft({ startDate: option.start, endDate: option.end }); setDraftPreset(option.value) }}>{t('dates.' + option.key)}</button>)}
        </div>
        <div className="date-picker-divider" />
        <div className="date-picker-custom">
          <div className="date-picker-field">
            <label className="date-picker-label">{t('dates.startDate')}</label>
            <DateTimePicker type="date" className="date-picker-input" aria-label={t('dates.startDate')} value={draft.startDate} max={draft.endDate || format(tomorrow)}
              onChange={value => { setDraft({ ...draft, startDate: value }); setDraftPreset(null) }} />
          </div>
          <div className="date-picker-separator" aria-hidden="true"><Icon name="arrowRight" size="sm" className="text-gray-400" /></div>
          <div className="date-picker-field">
            <label className="date-picker-label">{t('dates.endDate')}</label>
            <DateTimePicker type="date" className="date-picker-input" aria-label={t('dates.endDate')} value={draft.endDate} min={draft.startDate} max={format(tomorrow)}
              onChange={value => { setDraft({ ...draft, endDate: value }); setDraftPreset(null) }} />
          </div>
        </div>
        <div className="date-picker-actions">
          <button className="date-picker-apply surface-control" type="button"
            onClick={() => {
              const preset = active?.value ?? null
              onChange({ ...draft, preset })
              setSelectedPreset(preset)
              close()
            }}>{t('dates.apply')}</button>
        </div>
      </div>
    </Portal>}
  </div>
}
