import './HelpTooltip.css'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { cx } from './primitives'

const interactiveSelector = 'a[href], button, input, select, textarea, summary, [tabindex]'

function isInside(container: HTMLElement | null, target: EventTarget | null) {
  return target instanceof Node && !!container?.contains(target)
}

/** Port of components/common/HelpTooltip.vue: trigger icon + body-portaled tooltip panel. */
export function HelpTooltip({ content, trigger = 'hover', widthClass = 'w-64', triggerContent, children }: {
  content?: string
  trigger?: 'hover' | 'click'
  widthClass?: string
  /** Replaces the default info icon (Vue `#trigger` slot). */
  triggerContent?: ReactNode
  /** Rich tooltip body (Vue default slot). */
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const [show, setShow] = useState(false)
  const [placement, setPlacement] = useState<'above' | 'below'>('above')
  const [style, setStyle] = useState({ top: '0px', left: '0px' })
  const [interactive, setInteractive] = useState(false)
  const tooltipId = `help-tooltip-${useId()}`
  const triggerRef = useRef<HTMLDivElement>(null)
  const tooltipRef = useRef<HTMLDivElement>(null)
  const described = useRef<HTMLElement | null>(null)

  const clearDescription = useCallback(() => {
    const el = described.current
    if (!el) return
    const ids = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(id => id && id !== tooltipId)
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '))
    else el.removeAttribute('aria-describedby')
    described.current = null
  }, [tooltipId])
  const open = () => {
    clearDescription()
    described.current = triggerRef.current?.querySelector<HTMLElement>(interactiveSelector) ?? triggerRef.current
    if (described.current) {
      const ids = (described.current.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)
      described.current.setAttribute('aria-describedby', [...ids, tooltipId].join(' '))
    }
    setShow(true)
  }
  const close = useCallback(() => { setShow(false); clearDescription() }, [clearDescription])
  const updatePosition = useCallback(() => {
    const el = triggerRef.current
    const panel = tooltipRef.current
    if (!el || !panel) return
    const rect = el.getBoundingClientRect()
    const panelRect = panel.getBoundingClientRect()
    const gutter = 12
    const gap = 8
    const spaceAbove = rect.top - gap - gutter
    const spaceBelow = window.innerHeight - rect.bottom - gap - gutter
    const next = panelRect.height <= spaceAbove || spaceAbove > spaceBelow ? 'above' : 'below'
    setPlacement(next)
    const top = next === 'above' ? rect.top - gap - panelRect.height : rect.bottom + gap
    const left = rect.left + rect.width / 2 - panelRect.width / 2
    setStyle({
      top: `${Math.max(gutter, Math.min(top, window.innerHeight - gutter - panelRect.height))}px`,
      left: `${Math.max(gutter, Math.min(left, window.innerWidth - gutter - panelRect.width))}px`,
    })
  }, [])
  useLayoutEffect(() => { if (show) updatePosition() }, [show, updatePosition, content, children])
  useLayoutEffect(() => { setInteractive(!!triggerRef.current?.querySelector(interactiveSelector)) }, [children])
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (trigger !== 'click' || !show) return
      const target = event.target as Node | null
      if (!target || triggerRef.current?.contains(target) || tooltipRef.current?.contains(target)) return
      close()
    }
    const onKey = (event: KeyboardEvent) => {
      if (show && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
    }
    const onViewport = () => { if (show) updatePosition() }
    document.addEventListener('click', onClick, true)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', onViewport)
    window.addEventListener('scroll', onViewport, true)
    return () => {
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', onViewport)
      window.removeEventListener('scroll', onViewport, true)
    }
  }, [trigger, show, close, updatePosition])
  useEffect(() => clearDescription, [clearDescription])

  return <div ref={triggerRef} title=""
    className="help-tooltip-trigger group relative ml-1 inline-flex items-center rounded-full align-middle focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500/50"
    tabIndex={interactive ? undefined : 0} role={!interactive ? 'button' : undefined} aria-label={!interactive ? t('common.info') : undefined}
    aria-expanded={!interactive ? show : undefined}
    onMouseEnter={() => { if (trigger === 'hover') open() }}
    onMouseLeave={event => {
      if (trigger !== 'hover') return
      if (isInside(tooltipRef.current, event.relatedTarget)) return
      if (isInside(triggerRef.current, document.activeElement) || isInside(tooltipRef.current, document.activeElement)) return
      close()
    }}
    onFocus={() => { if (trigger === 'hover') open() }}
    onBlur={event => {
      if (trigger !== 'hover') return
      if (isInside(triggerRef.current, event.relatedTarget) || isInside(tooltipRef.current, event.relatedTarget)) return
      close()
    }}
    onKeyDown={event => {
      if (event.target !== triggerRef.current || ![ 'Enter', ' '].includes(event.key)) return
      event.preventDefault()
      if (trigger === 'click' && show) close(); else open()
    }}
    onClick={event => {
      if (trigger !== 'click') return
      event.stopPropagation()
      if (show) close(); else open()
    }}>
    {triggerContent ?? <svg className="h-4 w-4 cursor-help text-gray-400 transition-colors hover:text-primary-600 dark:text-gray-500 dark:hover:text-primary-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
      <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>}
    {createPortal(<div ref={tooltipRef} id={tooltipId} role="tooltip" data-placement={placement} hidden={!show}
      className={cx('help-tooltip-panel fixed z-[99999] surface-panel p-3 text-xs leading-relaxed shadow-xl ring-1 ring-white/10 selection:bg-primary-200 selection:text-gray-900 dark:selection:bg-primary-200 dark:selection:text-gray-900', widthClass, !show && 'hidden')}
      style={style}
      onMouseLeave={event => {
        if (trigger !== 'hover') return
        if (isInside(triggerRef.current, event.relatedTarget)) return
        if (isInside(triggerRef.current, document.activeElement) || isInside(tooltipRef.current, document.activeElement)) return
        close()
      }}
      onBlur={event => {
        if (trigger !== 'hover') return
        if (isInside(triggerRef.current, event.relatedTarget) || isInside(tooltipRef.current, event.relatedTarget)) return
        close()
      }}>
      {trigger === 'click' && <button type="button" className="absolute right-1.5 top-1.5 rounded-lg p-1 transition-colors hover:surface-hover surface-control surface-muted" aria-label="Close" onClick={event => { event.stopPropagation(); close() }}>
        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
      </button>}
      <div className={cx('help-tooltip-content', trigger === 'click' && 'pr-5')}>{children ?? content}</div>
    </div>, document.body)}
  </div>
}
export default HelpTooltip
