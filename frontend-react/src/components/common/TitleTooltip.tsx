import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './TitleTooltip.css'

/**
 * Delegates legacy title attributes so dynamically rendered tables and menus
 * use the same card as the rest of the application, without changing their DOM.
 */
export function TitleTooltip() {
  const id = `title-tooltip-${useId()}`
  const panel = useRef<HTMLDivElement>(null)
  const [content, setContent] = useState('')
  const [visible, setVisible] = useState(false)
  const [position, setPosition] = useState({ left: '0px', top: '0px' })
  const visibleRef = useRef(false)
  const state = useRef({
    owner: null as Element | null, originalTitle: null as string | null, addedLabel: false, labelValue: '',
    hovered: false, focused: false, dismissed: false,
    observer: undefined as MutationObserver | undefined, removalObserver: undefined as MutationObserver | undefined,
  })
  const show = (value: boolean) => { visibleRef.current = value; setVisible(value) }

  useEffect(() => {
    const s = state.current

    function clearDescription() {
      if (!s.owner) return
      const descriptions = (s.owner.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(value => value && value !== id)
      if (descriptions.length) s.owner.setAttribute('aria-describedby', descriptions.join(' '))
      else s.owner.removeAttribute('aria-describedby')
    }

    function release() {
      s.observer?.disconnect()
      s.removalObserver?.disconnect()
      if (s.owner) {
        if (s.owner.getAttribute('title') === '') {
          if (s.originalTitle === null) s.owner.removeAttribute('title')
          else s.owner.setAttribute('title', s.originalTitle)
        }
        clearDescription()
        if (s.addedLabel && s.owner.getAttribute('aria-label') === s.labelValue) s.owner.removeAttribute('aria-label')
      }
      s.owner = null
      s.addedLabel = false
      s.hovered = s.focused = s.dismissed = false
      show(false)
    }

    function updatePosition() {
      if (!s.owner?.isConnected) return release()
      if (!visibleRef.current || !panel.current) return
      const anchor = s.owner.getBoundingClientRect()
      if (anchor.bottom <= 0 || anchor.top >= innerHeight || anchor.right <= 0 || anchor.left >= innerWidth) return release()
      const bounds = panel.current.getBoundingClientRect()
      const inset = 12
      const left = Math.max(inset, Math.min(anchor.left + (anchor.width - bounds.width) / 2, innerWidth - bounds.width - inset))
      const top = anchor.top >= bounds.height + inset + 8
        ? anchor.top - bounds.height - 8
        : Math.min(anchor.bottom + 8, innerHeight - bounds.height - inset)
      setPosition({ left: `${left}px`, top: `${Math.max(inset, top)}px` })
    }

    function describe() {
      if (!s.owner || s.dismissed) return
      show(true)
      const descriptions = new Set((s.owner.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean))
      descriptions.add(id)
      s.owner.setAttribute('aria-describedby', [...descriptions].join(' '))
      updatePosition()
    }

    function activate(target: EventTarget | null, mode: 'hover' | 'focus') {
      if (!(target instanceof Element)) return
      if (target.closest('[role="tooltip"], .help-tooltip-trigger')) {
        release()
        return
      }
      const candidate = target.closest('[title]')
      if (s.owner?.contains(target) && (!candidate || candidate === s.owner || !candidate.getAttribute('title')?.trim())) {
        if (mode === 'hover') s.hovered = true
        else s.focused = true
        describe()
        return
      }
      if (!candidate) return
      const title = candidate.getAttribute('title') ?? ''
      if (!title.trim()) return
      release()
      s.owner = candidate
      s.originalTitle = title
      setContent(title)
      candidate.setAttribute('title', '')
      // Keep title-only icon buttons named while the native tooltip is suppressed.
      const accessibleContent = candidate.cloneNode(true) as Element
      accessibleContent.querySelectorAll('[aria-hidden="true"], [hidden]').forEach(element => element.remove())
      const hasLabel = 'labels' in candidate && !!(candidate as HTMLInputElement).labels?.length
      s.addedLabel = candidate.matches('button, a, input, [role="button"]') && !candidate.hasAttribute('aria-label') && !candidate.hasAttribute('aria-labelledby') && !hasLabel && !accessibleContent.textContent?.trim()
      if (s.addedLabel) {
        s.labelValue = title
        candidate.setAttribute('aria-label', title)
      }
      s.hovered = mode === 'hover'
      s.focused = mode === 'focus'
      s.observer?.observe(candidate, { attributes: true, attributeFilter: ['title'] })
      s.removalObserver?.observe(document.body, { childList: true, subtree: true })
      describe()
    }

    const onOver = (event: PointerEvent) => { if (event.pointerType !== 'touch') activate(event.target, 'hover') }
    const onOut = (event: PointerEvent) => {
      if (!s.owner || (event.relatedTarget instanceof Node && s.owner.contains(event.relatedTarget))) return
      s.hovered = false
      if (!s.focused) release()
    }
    const onFocus = (event: FocusEvent) => activate(event.target, 'focus')
    const onBlur = (event: FocusEvent) => {
      if (!s.owner || (event.relatedTarget instanceof Node && s.owner.contains(event.relatedTarget))) return
      s.focused = false
      if (!s.hovered) release()
    }
    const dismiss = () => {
      s.dismissed = true
      show(false)
      clearDescription()
    }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') dismiss() }

    s.observer = new MutationObserver(() => {
      if (!s.owner) return
      s.originalTitle = s.owner.getAttribute('title')
      setContent(s.originalTitle ?? '')
      s.observer?.disconnect()
      s.owner.setAttribute('title', '')
      s.observer?.observe(s.owner, { attributes: true, attributeFilter: ['title'] })
      if (s.addedLabel && s.originalTitle) {
        s.labelValue = s.originalTitle
        s.owner.setAttribute('aria-label', s.originalTitle)
      }
      if (!s.originalTitle?.trim()) dismiss()
      else if (!s.dismissed) updatePosition()
    })
    s.removalObserver = new MutationObserver(() => { if (s.owner && !s.owner.isConnected) release() })
    document.addEventListener('pointerover', onOver, true)
    document.addEventListener('pointerout', onOut, true)
    document.addEventListener('focusin', onFocus, true)
    document.addEventListener('focusout', onBlur, true)
    document.addEventListener('keydown', onKey)
    document.addEventListener('click', dismiss, true)
    window.addEventListener('scroll', updatePosition, true)
    window.addEventListener('resize', updatePosition)
    return () => {
      release()
      document.removeEventListener('pointerover', onOver, true)
      document.removeEventListener('pointerout', onOut, true)
      document.removeEventListener('focusin', onFocus, true)
      document.removeEventListener('focusout', onBlur, true)
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('click', dismiss, true)
      window.removeEventListener('scroll', updatePosition, true)
      window.removeEventListener('resize', updatePosition)
    }
  }, [id])

  // Re-measure once the panel has rendered with the new content.
  useLayoutEffect(() => {
    const owner = state.current.owner
    if (!visible || !panel.current || !owner?.isConnected) return
    const anchor = owner.getBoundingClientRect()
    const bounds = panel.current.getBoundingClientRect()
    const inset = 12
    const left = Math.max(inset, Math.min(anchor.left + (anchor.width - bounds.width) / 2, innerWidth - bounds.width - inset))
    const top = anchor.top >= bounds.height + inset + 8 ? anchor.top - bounds.height - 8 : Math.min(anchor.bottom + 8, innerHeight - bounds.height - inset)
    setPosition({ left: `${left}px`, top: `${Math.max(inset, top)}px` })
  }, [visible, content])

  if (!visible) return null
  return createPortal(<div id={id} ref={panel} role="tooltip" className="title-tooltip surface-panel" style={position}>{content}</div>, document.body)
}
