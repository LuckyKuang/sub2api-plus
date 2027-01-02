import { useCallback, useEffect, useRef, useState } from 'react'

export function usePolling(callback: () => Promise<unknown> | unknown, intervalMs: number, enabled = true): { refresh(): void; paused: boolean } {
  const [paused, setPaused] = useState(false)
  const callbackRef = useRef(callback)
  callbackRef.current = callback
  const inFlight = useRef(false)
  const refresh = useCallback(() => {
    if (paused || !enabled || inFlight.current || document.hidden || !navigator.onLine) return
    inFlight.current = true
    void Promise.resolve().then(() => callbackRef.current()).catch(() => undefined).finally(() => { inFlight.current = false })
  }, [paused, enabled])
  useEffect(() => {
    if (!enabled) return
    const timer = window.setInterval(refresh, intervalMs)
    return () => window.clearInterval(timer)
  }, [enabled, intervalMs, refresh])
  useEffect(() => {
    const visibility = () => { if (!document.hidden) refresh() }
    const online = () => { setPaused(false); refresh() }
    const offline = () => setPaused(true)
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    return () => { document.removeEventListener('visibilitychange', visibility); window.removeEventListener('online', online); window.removeEventListener('offline', offline) }
  }, [refresh])
  return { refresh, paused }
}
