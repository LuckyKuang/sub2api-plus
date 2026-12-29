import { useCallback } from 'react'
import { adminSupportContext, supportTransitioning } from '@/utils/adminSupportContext'

function isLocked(): boolean {
  return adminSupportContext.value !== null || supportTransitioning.value
}

/**
 * React equivalent of the legacy support-readonly directive.
 *
 * Explicitly marks mutation controls/forms: while administrator assistance is
 * active (or a target switch is in flight) text inputs become readonly, other
 * controls become disabled, and click/submit/change/input events are swallowed.
 * Browse, filter and copy controls that are not inside the marked element keep
 * their ordinary behavior.
 *
 * Usage: `const readonlyRef = useSupportReadonly<HTMLFormElement>()` then
 * `<form ref={readonlyRef}>`.
 */
export function useSupportReadonly<T extends HTMLElement = HTMLElement>() {
  return useCallback((element: T | null) => {
    if (!element) return
    const block = (event: Event) => {
      if (!isLocked()) return
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    const types = ['click', 'submit', 'change', 'input']
    for (const type of types) element.addEventListener(type, block, true)
    const changed = new Map<HTMLElement, Set<string>>()
    const restore = () => {
      for (const [control, attributes] of changed) {
        for (const attribute of attributes) control.removeAttribute(attribute)
      }
      changed.clear()
    }
    const lock = () => {
      if (!isLocked()) return restore()
      const add = (control: HTMLElement, attribute: string) => {
        if (control.hasAttribute(attribute)) return
        if (!changed.has(control)) changed.set(control, new Set())
        changed.get(control)!.add(attribute)
        control.setAttribute(attribute, '')
      }
      const controls = [element as HTMLElement, ...element.querySelectorAll<HTMLElement>('button, input, textarea, select')]
      for (const control of controls) {
        if ((control instanceof HTMLInputElement && !['checkbox', 'radio', 'file', 'submit', 'button'].includes(control.type)) || control instanceof HTMLTextAreaElement) {
          add(control, 'readonly')
        } else if (control.matches('button,input,select') && !control.hasAttribute('disabled')) {
          add(control, 'disabled')
        }
      }
    }
    const observer = new MutationObserver(lock)
    observer.observe(element, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'readonly'] })
    const unsubscribeContext = adminSupportContext.subscribe(lock)
    const unsubscribeTransition = supportTransitioning.subscribe(lock)
    lock()
    return () => {
      unsubscribeContext()
      unsubscribeTransition()
      observer.disconnect()
      restore()
      for (const type of types) element.removeEventListener(type, block, true)
    }
  }, [])
}
