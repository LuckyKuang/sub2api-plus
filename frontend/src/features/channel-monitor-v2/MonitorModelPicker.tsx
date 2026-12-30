/* eslint-disable @typescript-eslint/no-explicit-any */
import './MonitorModelPicker.css'

import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls, sty } from '@/utils/classNames'
import { Portal } from '@/components/common/overlay'
import { parseModelIds } from './monitorModelSettings'
import { Icon } from '@/components/common/Icon'

interface Props {
  open: boolean
  anchor: HTMLElement | null
  title: string
  candidates: Array<{ model: string; source: 'preset' | 'observed' | 'configured' | 'excluded' }>
  unavailable: string[]

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MonitorModelPicker(props: Props) {
  const { t } = useTranslation()
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const [panel, setPanel] = useState<HTMLDivElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const setPanelRef = useCallback((el: HTMLDivElement | null) => {
    panelRef.current = el
    setPanel(el)
  }, [])
  const [mode, setMode] = useState<'catalog' | 'bulk'>('catalog')
  const [query, setQuery] = useState('')
  const [bulk, setBulk] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [position, setPosition] = useState({ left: '16px', top: '16px' })

  const available = props.candidates.filter(item => !props.unavailable.includes(item.model))
  const filtered = available.filter(item => item.model.toLowerCase().includes(query.trim().toLowerCase()))
  const filteredLength = filtered.length
  const pending = (mode === 'bulk' ? parseModelIds(bulk) : selected).filter(model => !props.unavailable.includes(model))

  const reposition = useCallback(() => {
    const { open, anchor } = propsRef.current
    const el = panelRef.current
    if (!open || !el || !anchor) return
    const anchorRect = anchor.getBoundingClientRect()
    const rect = el.getBoundingClientRect()
    const left = Math.max(16, Math.min(anchorRect.right - rect.width, window.innerWidth - rect.width - 16))
    const preferredTop = anchorRect.bottom + 8 + rect.height <= window.innerHeight - 16 ? anchorRect.bottom + 8 : anchorRect.top - rect.height - 8
    const top = Math.max(16, Math.min(preferredTop, window.innerHeight - rect.height - 16))
    const next = { left: `${left}px`, top: `${top}px` }
    setPosition(prev => (next.left !== prev.left || next.top !== prev.top ? next : prev))
  }, [])

  function toggle(model: string) {
    setSelected(current => current.includes(model) ? current.filter(value => value !== model) : [...current, model])
  }
  function close() { emit('close') }
  function apply() { if (pending.length) { emit('apply', [...pending]); close() } }

  useEffect(() => {
    if (!props.open) return
    setMode('catalog'); setQuery(''); setBulk(''); setSelected([])
  }, [props.open])

  useEffect(() => {
    reposition()
  }, [props.open, mode, filteredLength, panel, reposition])

  useEffect(() => {
    if (!panel || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(reposition)
    observer.observe(panel)
    return () => observer.disconnect()
  }, [panel, reposition])

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const el = panelRef.current
      if (propsRef.current.open && event.target instanceof Node && !el?.contains(event.target) && !propsRef.current.anchor?.contains(event.target)) emit('close')
    }
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', reposition)
    window.addEventListener('scroll', reposition, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
    }
  }, [emit, reposition])

  useEffect(() => {
    if (!props.open) { props.anchor?.focus(); return }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { emit('close'); return }
      const el = panelRef.current
      if (event.key !== 'Tab' || !el) return
      const focusable = [...el.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex="0"]')]
      const first = focusable[0]; const last = focusable.at(-1)
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [props.open, props.anchor, emit])

  useEffect(() => {
    if (!props.open || !panel || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => window.dispatchEvent(new Event('resize')))
    observer.observe(panel)
    return () => observer.disconnect()
  }, [props.open, panel])

  return (
    <>
      <Portal>{props.open ? <div className="monitor-model-picker card"
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
        tabIndex={-1}
        data-testid="model-picker"
        style={sty(position)}
        ref={setPanelRef}>
        <div className="flex items-center justify-between gap-3">
          <h4 className="text-sm font-semibold">{props.title}</h4>
          <button className="btn btn-ghost btn-sm" type="button" aria-label={t('common.close')} onClick={close}><Icon name="x" size="sm" /></button>
        </div>
        <div className="tabs mt-3" role="group" aria-label={t('channelMonitorV2.settings.picker.inputMode')}>
          <button className={cls("tab", mode === 'catalog' && 'tab-active')}
            type="button"
            aria-pressed={mode === 'catalog'}
            onClick={() => setMode('catalog')}>{t('channelMonitorV2.settings.picker.candidates')}</button>
          <button className={cls("tab", mode === 'bulk' && 'tab-active')}
            type="button"
            aria-pressed={mode === 'bulk'}
            onClick={() => setMode('bulk')}>{t('channelMonitorV2.settings.picker.bulk')}</button>
        </div>
        {mode === 'catalog' ? <Fragment><input className="input mt-3"
          type="search"
          aria-label={t('channelMonitorV2.settings.picker.search')}
          placeholder={t('channelMonitorV2.settings.picker.search')}
          value={query}
          onChange={($event: any) => setQuery($event.target.value)} /><div className="monitor-picker-options mt-2">
          {filtered.map((candidate) => (<label className="flex cursor-pointer items-center gap-3 rounded-lg p-3 hover:surface-hover" key={candidate.model}>
            <input className="rounded"
              type="checkbox"
              checked={selected.includes(candidate.model)}
              onChange={() => toggle(candidate.model)} />
            <span className="min-w-0 flex-1 break-all text-sm">{candidate.model}</span>
            <span className="badge badge-gray">{t(`channelMonitorV2.settings.picker.${candidate.source}`)}</span>
          </label>))}
          {!filtered.length ? <p className="p-6 text-center text-sm surface-muted">{t('channelMonitorV2.settings.picker.empty')}</p> : null}
        </div><p className="mt-2 text-xs surface-muted">{t('channelMonitorV2.settings.picker.candidateHint')}</p></Fragment> : <Fragment><p className="my-3 text-xs surface-muted">{t('channelMonitorV2.settings.picker.bulkHint')}</p><textarea className="input min-h-36 resize-y"
          aria-label={t('channelMonitorV2.settings.picker.bulkLabel')}
          placeholder={t('channelMonitorV2.settings.picker.bulkPlaceholder')}
          value={bulk}
          onChange={($event: any) => setBulk($event.target.value)}></textarea><p className="mt-2 text-xs surface-muted">{t('channelMonitorV2.settings.picker.bulkCount', { count: pending.length })}</p></Fragment>}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--surface-edge)] pt-3">
          <span className="text-xs surface-muted">{t('channelMonitorV2.settings.picker.pending', { count: pending.length })}</span>
          <div className="flex gap-2">
            <button className="btn btn-ghost btn-sm" type="button" onClick={close}>{t('common.cancel')}</button>
            <button className="btn btn-primary btn-sm"
              type="button"
              disabled={!pending.length}
              data-testid="picker-apply"
              onClick={apply}>{t('channelMonitorV2.settings.picker.apply', { count: pending.length })}</button>
          </div>
        </div>
      </div> : null}</Portal>
    </>
  )
}
