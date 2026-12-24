import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { adminSupportContext, supportRequestGeneration } from '@/utils/adminSupportContext'
import { useAuthStore } from '@/stores/auth'
import { getLocale } from '@/i18n'

/** Every user query is isolated by owner, assistance target and locale. */
export function userQueryKey(feature: string, ...parts: unknown[]) {
  return ['user', useAuthStore.getState().user?.id ?? 'anonymous', adminSupportContext.value?.userId ?? 'self', feature, getLocale(), ...parts] as const
}

/** Late results are never applied after unmount, target switch or newer request. */
export function useLatestRequest<T>() {
  const sequence = useRef(0)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; sequence.current += 1 }
  }, [])
  return useCallback(async (request: (signal: AbortSignal) => Promise<T>): Promise<T | undefined> => {
    const seq = ++sequence.current
    const scope = supportRequestGeneration()
    const controller = new AbortController()
    try {
      const result = await request(controller.signal)
      if (!mounted.current || seq !== sequence.current || scope !== supportRequestGeneration()) return undefined
      return result
    } finally {
      if (seq === sequence.current) controller.abort()
    }
  }, [])
}

export function usePolling(active: boolean, callback: () => void | Promise<void>, intervalMs: number) {
  const callbackRef = useRef(callback)
  callbackRef.current = callback
  useEffect(() => {
    if (!active || intervalMs <= 0) return
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void callbackRef.current() }, intervalMs)
    return () => window.clearInterval(timer)
  }, [active, intervalMs])
}

export function useMutationFeedback() {
  const { t } = useTranslation()
  return useCallback((error: unknown, fallback: string) => {
    const message = typeof (error as { message?: unknown })?.message === 'string' ? (error as { message: string }).message : t(fallback)
    return message
  }, [t])
}

export function useDebouncedValue<T>(value: T, delay = 300) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay)
    return () => window.clearTimeout(timer)
  }, [value, delay])
  return debounced
}
