import { useEffect, useRef, useState } from 'react'
import { cnOAuthRequest, type CNOAuthAccountInput, type CNOAuthPlatform, type CNOAuthSession } from '@/api/admin/cnOAuth'

export function useCNOAuth(platform: CNOAuthPlatform) {
  const [session, setSessionState] = useState<CNOAuthSession | null>(null)
  const [busy, setBusyState] = useState(false)
  const [failed, setFailedState] = useState(false)
  const [expired, setExpiredState] = useState(false)
  const sessionRef = useRef<CNOAuthSession | null>(null)
  const busyRef = useRef(false)
  const expiredRef = useRef(false)
  const generation = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const setSession = (value: CNOAuthSession | null) => { sessionRef.current = value; setSessionState(value) }
  const setBusy = (value: boolean) => { busyRef.current = value; setBusyState(value) }
  const setFailed = (value: boolean) => { setFailedState(value) }
  const setExpired = (value: boolean) => { expiredRef.current = value; setExpiredState(value) }
  const clearTimer = () => { if (timer.current) clearTimeout(timer.current); timer.current = undefined }
  const discard = (id: string) => { void cnOAuthRequest(platform, 'cancel', { session_id: id }).catch(() => {}) }

  function cancel() {
    generation.current++
    clearTimer()
    const current = sessionRef.current
    if (current && current.status !== 'completed') discard(current.session_id)
    setSession(null)
    setBusy(false)
    setFailed(false)
    setExpired(false)
  }
  function schedule() {
    clearTimer()
    const current = sessionRef.current
    if (!current || (current.status !== 'pending' && current.status !== 'ready')) return
    const remaining = Date.parse(current.expires_at) - Date.now()
    if (remaining <= 0) { setExpired(true); return }
    timer.current = setTimeout(() => {
      if (Date.now() >= Date.parse(current.expires_at)) { setExpired(true); return }
      if (platform === 'deepseek' || current.status === 'ready') schedule()
      else void advance()
    }, Math.min(remaining, Math.max(1, current.interval_seconds) * 1000))
  }
  async function start(input: { region: string; proxy_id?: number; account_id?: number }) {
    cancel()
    const run = generation.current
    setBusy(true)
    try {
      const result = await cnOAuthRequest(platform, 'start', input)
      if (run !== generation.current) { discard(result.session_id); return }
      setSession(result)
      schedule()
    } catch { if (run === generation.current) setFailed(true) }
    finally { if (run === generation.current) setBusy(false) }
  }
  async function advance(callback?: string) {
    const current = sessionRef.current
    if (!current || busyRef.current || expiredRef.current) return
    const run = generation.current
    clearTimer()
    setBusy(true)
    setFailed(false)
    try {
      const result = await cnOAuthRequest(platform, callback ? 'exchange' : 'poll', {
        session_id: current.session_id, ...(callback ? { callback } : {})
      })
      if (run !== generation.current) return
      setSession(result)
      if (result.status === 'cancelled') setFailed(true)
    } catch { if (run === generation.current) setFailed(true) }
    finally { if (run === generation.current) { setBusy(false); schedule() } }
  }
  async function complete(input: CNOAuthAccountInput): Promise<number | undefined> {
    const current = sessionRef.current
    if (!current || current.status !== 'ready' || busyRef.current || expiredRef.current) return
    const run = generation.current
    setBusy(true)
    setFailed(false)
    try {
      const result = await cnOAuthRequest(platform, 'complete', { ...input, session_id: current.session_id })
      if (run !== generation.current) return
      setSession(result)
      clearTimer()
      return result.account_id
    } catch { if (run === generation.current) setFailed(true) }
    finally { if (run === generation.current) setBusy(false) }
  }
  useEffect(() => {
    return () => { cancel() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return { session, busy, failed, expired, start, advance, complete, cancel }
}
