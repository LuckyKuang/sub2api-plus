import { Children, cloneElement, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent as ReactFocusEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactElement, type ReactNode, type Ref, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { cx } from './primitives'
import { Button } from './primitives'
import { Icon } from './Icon'
import { useTranslation } from 'react-i18next'

const overlayStack = new Set<symbol>()
let scrollLockCount = 0

export function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return
    scrollLockCount += 1
    document.body.classList.add('modal-open')
    return () => {
      scrollLockCount = Math.max(0, scrollLockCount - 1)
      document.body.classList.toggle('modal-open', scrollLockCount > 0)
    }
  }, [active])
}

export function ScrollLock({ active = true }: { active?: boolean }) {
  useScrollLock(active)
  return null
}

function focusable(panel: HTMLElement | null) {
  if (!panel) return []
  return Array.from(panel.querySelectorAll<HTMLElement>(
    'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex="0"], [contenteditable="true"]',
  )).filter(element => {
    if (element.matches(':disabled') || (element.hasAttribute('tabindex') && element.tabIndex < 0) || element.closest('[inert], [hidden], [aria-hidden="true"]')) return false
    for (let ancestor: HTMLElement | null = element; ancestor; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor)
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false
      if (ancestor instanceof HTMLDetailsElement && !ancestor.open) {
        const summary = ancestor.querySelector(':scope > summary')
        if (!summary?.contains(element)) return false
      }
    }
    return true
  })
}

interface FocusStackOptions {
  open: boolean
  panelRef: RefObject<HTMLElement | null>
  onClose: () => void
  closeOnEscape?: boolean
  lockScroll?: boolean
  restoreFocus?: boolean
  makeInert?: boolean
}

export function useFocusStack({ open, panelRef, onClose, closeOnEscape = true, lockScroll = true, restoreFocus = true, makeInert = true }: FocusStackOptions) {
  const closeRef = useRef(onClose)
  const escapeRef = useRef(closeOnEscape)
  closeRef.current = onClose
  escapeRef.current = closeOnEscape
  useScrollLock(open && lockScroll)

  useLayoutEffect(() => {
    if (!open) return
    const id = Symbol('focus-stack')
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    overlayStack.add(id)
    const portal = panelRef.current?.closest<HTMLElement>('[data-focus-stack]')
    const inertBefore = new Map<HTMLElement, string | null>()
    if (makeInert) {
      for (const sibling of Array.from(document.body.children)) {
        if (!(sibling instanceof HTMLElement) || sibling === portal || portal?.contains(sibling)) continue
        inertBefore.set(sibling, sibling.getAttribute('inert'))
        sibling.setAttribute('inert', '')
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || [...overlayStack].at(-1) !== id) return
      if (event.key === 'Escape' && escapeRef.current) {
        event.preventDefault()
        event.stopPropagation()
        closeRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const elements = focusable(panelRef.current)
      const first = elements[0]
      const last = elements.at(-1)
      const panel = panelRef.current
      if (!first) {
        event.preventDefault()
        panel?.focus()
      } else if (!panel?.contains(document.activeElement) || document.activeElement === panel) {
        event.preventDefault()
        ;(event.shiftKey ? last : first)?.focus()
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    ;(focusable(panelRef.current)[0] ?? panelRef.current)?.focus({ preventScroll: true })
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      const wasTop = [...overlayStack].at(-1) === id
      overlayStack.delete(id)
      for (const [element, value] of inertBefore) {
        if (value === null) element.removeAttribute('inert')
        else element.setAttribute('inert', value)
      }
      if (wasTop && restoreFocus && previous?.isConnected && !previous.closest('[inert]')) previous.focus({ preventScroll: true })
    }
  }, [open, panelRef, lockScroll, restoreFocus, makeInert])
}

export function Portal({ children, className, style, stackId }: { children: ReactNode; className?: string; style?: CSSProperties; stackId?: string }) {
  if (typeof document === 'undefined') return null
  return createPortal(<div className={className} style={style} data-focus-stack={stackId}>{children}</div>, document.body)
}

export interface FocusStackProps {
  open: boolean
  onClose: () => void
  closeOnEscape?: boolean
  lockScroll?: boolean
  restoreFocus?: boolean
  makeInert?: boolean
  className?: string
  style?: CSSProperties
  role?: string
  ariaLabel?: string
  ariaLabelledby?: string
  onClick?: (event: ReactMouseEvent<HTMLDivElement>) => void
  children: ReactNode
}

export function FocusStack({ open, onClose, closeOnEscape = true, lockScroll = true, restoreFocus = true, makeInert = true, className, style, role = 'dialog', ariaLabel, ariaLabelledby, onClick, children }: FocusStackProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  useFocusStack({ open, panelRef, onClose, closeOnEscape, lockScroll, restoreFocus, makeInert })
  if (!open) return null
  return <Portal stackId="focus-stack"><div ref={panelRef} tabIndex={-1} role={role} aria-modal={lockScroll ? 'true' : undefined}
    aria-label={ariaLabel} aria-labelledby={ariaLabelledby} className={className} style={style} onClick={onClick}>{children}</div></Portal>
}

export interface DialogProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  children?: ReactNode
  footer?: ReactNode
  headerActions?: ReactNode
  width?: 'narrow' | 'normal' | 'wide' | 'extra-wide' | 'full'
  placement?: 'center' | 'right'
  closeOnEscape?: boolean
  closeOnClickOutside?: boolean
  showCloseButton?: boolean
  zIndex?: number
  className?: string
}

const widths = {
  narrow: 'max-w-md', normal: 'max-w-lg', wide: 'w-full sm:max-w-2xl md:max-w-3xl lg:max-w-4xl',
  'extra-wide': 'w-full sm:max-w-3xl md:max-w-4xl lg:max-w-5xl xl:max-w-6xl', full: 'w-full sm:max-w-4xl md:max-w-5xl lg:max-w-6xl xl:max-w-7xl',
}

export function Dialog({ open, onClose, title, children, footer, headerActions, width = 'normal', placement = 'center', closeOnEscape = true, closeOnClickOutside = false, showCloseButton = true, zIndex = 50, className }: DialogProps) {
  const generatedId = useId()
  const titleId = `dialog-title-${generatedId}`
  const bodyRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const [titleOverflows, setTitleOverflows] = useState(false)
  useEffect(() => {
    if (!open) return
    if (bodyRef.current) bodyRef.current.scrollTop = 0
    const check = () => setTitleOverflows(!!titleRef.current && titleRef.current.scrollHeight > titleRef.current.clientHeight + 1)
    check()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(check)
    if (titleRef.current) observer.observe(titleRef.current)
    return () => observer.disconnect()
  }, [open, title])
  return <FocusStack open={open} onClose={onClose} closeOnEscape={closeOnEscape} ariaLabelledby={titleId} onClick={event => { if (closeOnClickOutside && event.target === event.currentTarget) onClose() }}
    className={cx('modal-overlay', 'fixed inset-0 z-50 flex p-3 sm:p-6')} style={{ zIndex }}>
    <div className={cx('modal-content flex w-full flex-col overflow-hidden', placement === 'right' ? 'detail-dialog ml-auto' : 'mx-auto', placement !== 'right' && widths[width], className)}
      onClick={event => event.stopPropagation()}>
      <div className="modal-header">
        <h2 ref={titleRef} id={titleId} tabIndex={titleOverflows ? 0 : undefined} className="modal-title">{title}</h2>
        <div className="flex shrink-0 items-center gap-1.5">{headerActions}
          {showCloseButton && <button type="button" onClick={onClose} aria-label="Close modal"
            className="-mr-1.5 shrink-0 rounded-lg p-1.5 transition-colors hover:surface-hover hover:text-gray-600 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500/30 focus-visible:ring-offset-2 dark:hover:text-dark-300 dark:focus-visible:ring-offset-dark-900 surface-control surface-muted"><Icon name="x" size="sm" /></button>}
        </div>
      </div>
      <div ref={bodyRef} className="modal-body min-h-0 flex-1 overflow-y-auto">{children}</div>
      {footer && <div className="modal-footer">{footer}</div>}
    </div>
  </FocusStack>
}

export function Drawer(props: Omit<DialogProps, 'placement' | 'width'>) {
  return <Dialog {...props} placement="right" width="normal" />
}

export function ConfirmDialog({ open, onClose, onConfirm, title, message, children, confirmText, cancelText, danger = false, loading = false }: {
  open: boolean; onClose: () => void; onConfirm: () => void; title: string; message: ReactNode; children?: ReactNode
  confirmText?: string; cancelText?: string; danger?: boolean; loading?: boolean
}) {
  const { t } = useTranslation()
  const confirmLabel = confirmText ?? t('common.confirm', { defaultValue: 'Confirm' })
  const cancelLabel = cancelText ?? t('common.cancel', { defaultValue: 'Cancel' })
  return <Dialog open={open} onClose={() => { if (!loading) onClose() }} title={title} width="narrow" closeOnEscape={!loading} showCloseButton={!loading}
    footer={<div className="flex min-w-0 max-w-full flex-wrap justify-end gap-3 [overflow-wrap:anywhere]">
      <Button variant="secondary" disabled={loading} onClick={() => { if (!loading) onClose() }}>{cancelLabel}</Button>
      <Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={() => { if (!loading) onConfirm() }}>{confirmLabel}</Button>
    </div>}>
    <div className="space-y-4"><p className="text-sm surface-muted">{message}</p>{children}</div>
  </Dialog>}

interface FloatingPanelOptions {
  open: boolean
  anchorRef: RefObject<HTMLElement | null>
  panelRef: RefObject<HTMLElement | null>
  align?: 'start' | 'end'
  minWidth?: number
  maxWidth?: number
}

export function useFloatingPanel({ open, anchorRef, panelRef, align = 'start', minWidth = 176, maxWidth = 480 }: FloatingPanelOptions) {
  const [style, setStyle] = useState<CSSProperties>({})
  const place = useCallback(() => {
    const anchor = anchorRef.current
    const panel = panelRef.current
    if (!anchor || !panel || !open) return
    const viewport = window.visualViewport
    const leftInset = (viewport?.offsetLeft ?? 0) + 8
    const topInset = (viewport?.offsetTop ?? 0) + 8
    const right = leftInset + (viewport?.width ?? window.innerWidth) - 16
    const bottom = topInset + (viewport?.height ?? window.innerHeight) - 16
    const anchorRect = anchor.getBoundingClientRect()
    const anchorLeft = anchorRect.left - (viewport?.offsetLeft ?? 0)
    const anchorTop = anchorRect.top - (viewport?.offsetTop ?? 0)
    const anchorRight = anchorLeft + anchorRect.width
    const naturalWidth = minWidth === 0 ? Math.max(panel.scrollWidth, panel.offsetWidth) : anchorRect.width
    const preferredWidth = Math.min(maxWidth, Math.max(minWidth, naturalWidth))
    const width = Math.min(preferredWidth, Math.max(0, right - leftInset))
    const left = align === 'end' ? Math.max(leftInset, Math.min(anchorRight - width, right - width)) : Math.max(leftInset, Math.min(anchorLeft, right - width))
    const availableWidth = Math.max(0, right - left)
    const cappedWidth = Math.min(maxWidth, availableWidth)
    const belowTop = anchorTop + anchorRect.height + 4
    const spaceAbove = Math.max(0, anchorTop - topInset - 4)
    const spaceBelow = Math.max(0, bottom - belowTop)
    const placeBelow = panel.offsetHeight <= spaceBelow || spaceBelow >= spaceAbove
    const maxHeight = placeBelow ? spaceBelow : spaceAbove
    const top = placeBelow ? belowTop : anchorTop - 4 - Math.min(panel.offsetHeight, maxHeight)
    setStyle({ position: 'fixed', left, top, minWidth: width, maxWidth: cappedWidth, maxHeight, zIndex: 100000020 })
  }, [open, anchorRef, panelRef, align, minWidth, maxWidth])
  useLayoutEffect(() => {
    if (!open) return
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    window.visualViewport?.addEventListener('resize', place)
    window.visualViewport?.addEventListener('scroll', place)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      window.visualViewport?.removeEventListener('resize', place)
      window.visualViewport?.removeEventListener('scroll', place)
    }
  }, [open, place])
  return { style, place }
}

function useOpenState(open: boolean | undefined, onOpenChange: ((open: boolean) => void) | undefined) {
  const [internalOpen, setInternalOpen] = useState(false)
  const setOpen = useCallback((next: boolean) => {
    if (open === undefined) setInternalOpen(next)
    onOpenChange?.(next)
  }, [open, onOpenChange])
  return [open ?? internalOpen, setOpen] as const
}

export function Popover({ open, onOpenChange, trigger, children, align = 'start', minWidth, maxWidth, label, className }: {
  open?: boolean; onOpenChange?: (open: boolean) => void; trigger: (props: { ref: RefObject<HTMLButtonElement | null>; 'aria-expanded': boolean; 'aria-haspopup': 'dialog'; onClick: () => void }) => ReactNode
  children: ReactNode | ((close: () => void) => ReactNode); align?: 'start' | 'end'; minWidth?: number; maxWidth?: number; label?: string; className?: string
}) {
  const anchorRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [isOpen, setOpen] = useOpenState(open, onOpenChange)
  const close = useCallback(() => { setOpen(false); anchorRef.current?.focus() }, [setOpen])
  const { style } = useFloatingPanel({ open: isOpen, anchorRef, panelRef, align, minWidth, maxWidth })
  useFocusStack({ open: isOpen, panelRef, onClose: close, lockScroll: false, makeInert: false })
  useEffect(() => {
    if (!isOpen) return
    const outside = (event: PointerEvent) => {
      const target = event.target as Node
      if (!anchorRef.current?.contains(target) && !panelRef.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [isOpen, setOpen])
  return <>{trigger({ ref: anchorRef, 'aria-expanded': isOpen, 'aria-haspopup': 'dialog', onClick: () => setOpen(!isOpen) })}
    {isOpen && <Portal stackId="popover"><div ref={panelRef} tabIndex={-1} role="dialog" aria-label={label} className={cx('select-dropdown-portal surface-panel', className)} style={style}>{typeof children === 'function' ? children(close) : children}</div></Portal>}
  </>
}

export interface DropdownItem { key: string; label: ReactNode; icon?: ReactNode | string; disabled?: boolean; danger?: boolean; warning?: boolean; hidden?: boolean; title?: string }
export function Dropdown({ open, onOpenChange, trigger, items, onSelect, label = 'Actions', align = 'end', className, minWidth, maxWidth }: {
  open?: boolean; onOpenChange?: (open: boolean) => void; trigger: (props: { ref: RefObject<HTMLButtonElement | null>; 'aria-expanded': boolean; 'aria-haspopup': 'menu'; onClick: () => void; onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => void }) => ReactNode
  items: DropdownItem[]; onSelect: (key: string) => void; label?: string; align?: 'start' | 'end'; className?: string; minWidth?: number; maxWidth?: number
}) {
  const anchorRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [isOpen, setOpen] = useOpenState(open, onOpenChange)
  const close = useCallback(() => { setOpen(false); anchorRef.current?.focus() }, [setOpen])
  const { style } = useFloatingPanel({ open: isOpen, anchorRef, panelRef, align, minWidth, maxWidth })
  useFocusStack({ open: isOpen, panelRef, onClose: close, lockScroll: false, makeInert: false })
  useEffect(() => {
    if (!isOpen) return
    panelRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus()
    const outside = (event: PointerEvent) => {
      const target = event.target as Node
      if (!anchorRef.current?.contains(target) && !panelRef.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [isOpen, setOpen])
  const onKeyDown = (event: ReactKeyboardEvent) => {
    const buttons = Array.from(panelRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!buttons.length) return
      buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus()
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      buttons[event.key === 'Home' ? 0 : buttons.length - 1]?.focus()
    } else if (event.key === 'Tab') setOpen(false)
  }
  return <>{trigger({ ref: anchorRef, 'aria-expanded': isOpen, 'aria-haspopup': 'menu', onClick: () => setOpen(!isOpen), onKeyDown: event => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); if (!isOpen) setOpen(true) } } })}
    {isOpen && <Portal stackId="dropdown"><div ref={panelRef} tabIndex={-1} role="menu" aria-label={label} onKeyDown={onKeyDown} className={cx('action-menu-content surface-panel', className)} style={style}>
      {items.filter(item => !item.hidden).map(item => <button key={item.key} type="button" role="menuitem" disabled={item.disabled} title={item.title}
        className={cx('action-menu-item', item.danger && 'action-menu-item--danger', item.warning && 'action-menu-item--warning')} onClick={() => { close(); onSelect(item.key) }}>
        {typeof item.icon === 'string' ? <Icon name={item.icon as any} size="sm" /> : item.icon}<span>{item.label}</span>
      </button>)}
    </div></Portal>}
  </>
}

export function Tooltip({ content, children, placement = 'top', delay = 250 }: { content: ReactNode; children: ReactElement; placement?: 'top' | 'bottom'; delay?: number }) {
  const [open, setOpen] = useState(false)
  const [style, setStyle] = useState<CSSProperties>({})
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const id = useId()
  const childRef = useRef<HTMLElement | null>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const show = () => { timer.current = setTimeout(() => setOpen(true), delay) }
  const hide = () => { clearTimeout(timer.current); setOpen(false) }
  useEffect(() => () => clearTimeout(timer.current), [])
  useLayoutEffect(() => {
    if (!open || !childRef.current || !tipRef.current) return
    const anchor = childRef.current.getBoundingClientRect()
    const tip = tipRef.current.getBoundingClientRect()
    const left = Math.max(8, Math.min(anchor.left + anchor.width / 2 - tip.width / 2, window.innerWidth - tip.width - 8))
    const top = placement === 'top' ? Math.max(8, anchor.top - tip.height - 8) : Math.min(window.innerHeight - tip.height - 8, anchor.bottom + 8)
    setStyle({ position: 'fixed', left, top, zIndex: 100000040 })
  }, [open, content, placement])
  useEffect(() => {
    if (!open) return
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); event.preventDefault(); event.stopImmediatePropagation() }
    }
    document.addEventListener('keydown', escape, true)
    return () => document.removeEventListener('keydown', escape, true)
  }, [open])
  const child = Children.only(children)
  if (!isValidElement(child)) return <>{children}</>
  const childProps = child.props as { ref?: Ref<HTMLElement>; onMouseEnter?: (event: ReactMouseEvent) => void; onMouseLeave?: (event: ReactMouseEvent) => void; onFocus?: (event: ReactFocusEvent) => void; onBlur?: (event: ReactFocusEvent) => void }
  return <>{cloneElement(child as ReactElement<Record<string, unknown>>, {
    ref: (node: HTMLElement | null) => {
      childRef.current = node
      if (typeof childProps.ref === 'function') return childProps.ref(node)
      if (childProps.ref) childProps.ref.current = node
      return undefined
    },
    'aria-describedby': open ? id : undefined,
    onMouseEnter: (event: ReactMouseEvent) => { childProps.onMouseEnter?.(event); show() },
    onMouseLeave: (event: ReactMouseEvent) => { childProps.onMouseLeave?.(event); hide() },
    onFocus: (event: ReactFocusEvent) => { childProps.onFocus?.(event); show() },
    onBlur: (event: ReactFocusEvent) => { childProps.onBlur?.(event); hide() },
  })}{open && <Portal><div ref={tipRef} id={id} role="tooltip" className="surface-panel rounded-lg px-3 py-2 text-xs shadow-lg" style={style}>{content}</div></Portal>}</>
}
