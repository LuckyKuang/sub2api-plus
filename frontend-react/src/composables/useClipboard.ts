import { useCallback, useRef, useState } from 'react'
import i18next from 'i18next'
import { useAppStore } from '@/stores/app'

/** Clipboard API needs a secure context (HTTPS/localhost). */
function isClipboardSupported(): boolean {
  return !!(navigator.clipboard && window.isSecureContext)
}

/** Fallback: textarea + execCommand (textarea keeps multi-line text intact). */
function fallbackCopy(text: string): boolean {
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', 'true')
  textarea.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none'
  document.body.appendChild(textarea)
  textarea.focus({ preventScroll: true })
  textarea.select()
  textarea.setSelectionRange(0, textarea.value.length)
  try {
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    document.body.removeChild(textarea)
  }
}

/** React port of Vue composables/useClipboard: copies text and toasts the result. */
export function useClipboard() {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const copyToClipboard = useCallback(async (text: string, successMessage?: string): Promise<boolean> => {
    if (!text) return false
    let success = false
    if (isClipboardSupported()) {
      try {
        await navigator.clipboard.writeText(text)
        success = true
      } catch {
        success = fallbackCopy(text)
      }
    } else {
      success = fallbackCopy(text)
    }
    const app = useAppStore.getState()
    if (success) {
      setCopied(true)
      app.showSuccess(successMessage || i18next.t('common.copiedToClipboard'))
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 2000)
    } else {
      app.showError(i18next.t('common.copyFailed'))
    }
    return success
  }, [])
  return { copied, copyToClipboard }
}
