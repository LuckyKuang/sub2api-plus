import { useEffect } from 'react'
import { adminSupportContext, supportTransitioning } from '@/utils/adminSupportContext'

function isLocked(): boolean {
  return adminSupportContext.value !== null || supportTransitioning.value
}

/** React host for the dropped Vue `v-support-readonly` directives inside transpiled pages. */
export function useSupportReadonlyDom(): void {
  useEffect(() => {
    const changed = new Map<HTMLElement, Set<string>>()
    const restore = () => {
      for (const [control, attributes] of changed) for (const attribute of attributes) control.removeAttribute(attribute)
      changed.clear()
    }
    const add = (control: HTMLElement, attribute: string) => {
      if (control.hasAttribute(attribute)) return
      if (!changed.has(control)) changed.set(control, new Set())
      changed.get(control)!.add(attribute)
      control.setAttribute(attribute, '')
    }
    const lock = () => {
      if (!isLocked()) return restore()
      for (const element of Array.from(document.querySelectorAll<HTMLElement>('[data-support-readonly]'))) {
        const controls = [element, ...Array.from(element.querySelectorAll<HTMLElement>('button, input, textarea, select'))]
        for (const control of controls) {
          if ((control instanceof HTMLInputElement && !['checkbox', 'radio', 'file', 'submit', 'button'].includes(control.type)) || control instanceof HTMLTextAreaElement) {
            add(control, 'readonly')
          } else if (control.matches('button,input,select') && !control.hasAttribute('disabled')) {
            add(control, 'disabled')
          }
        }
      }
    }
    const block = (event: Event) => {
      if (!isLocked()) return
      const target = event.target
      if (target instanceof Element && target.closest('[data-support-readonly]')) {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
    }
    const types = ['click', 'submit', 'change', 'input']
    for (const type of types) document.addEventListener(type, block, true)
    const observer = new MutationObserver(lock)
    observer.observe(document.body, { childList: true, subtree: true })
    const offContext = adminSupportContext.subscribe(lock)
    const offTransition = supportTransitioning.subscribe(lock)
    lock()
    return () => {
      offContext(); offTransition(); observer.disconnect(); restore()
      for (const type of types) document.removeEventListener(type, block, true)
    }
  }, [])
}
