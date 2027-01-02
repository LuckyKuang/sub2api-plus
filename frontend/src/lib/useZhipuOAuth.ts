/* eslint-disable @typescript-eslint/ban-ts-comment, @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from 'react'
import {
  createZhipuAccountFromLink,
  exchangeZhipuLink,
  getZhipuOAuthCapabilities,
  pollZhipuLink,
  startZhipuLink,
  type ZhipuCreateAccountRequest,
  type ZhipuLinkPoll,
  type ZhipuLinkSession,
  type ZhipuLinkToken,
  type ZhipuOAuthCapabilities,
  type ZhipuPlanKind,
  type ZhipuProvider
} from '@/api/admin/zhipu'

/** Human labels for the plan kinds, kept next to the wire values. */
export const zhipuPlanKindLabels: Record<ZhipuPlanKind, string> = {
  'individual-coding-plan': 'Individual Coding Plan',
  'team-coding-plan': 'Team Coding Plan',
  'start-plan': 'Start Plan',
  'off-peak': 'Off-peak Idle Plan'
}

/** Plan kinds whose credential derivation needs an organization and project. */
export function zhipuPlanNeedsTeamScope(planKind: ZhipuPlanKind): boolean {
  return planKind === 'team-coding-plan'
}

/**
 * Drives the GLM account link.
 *
 * The server owns the poll credential, so this hook only forwards the
 * session handle and stops polling as soon as the platform reports the
 * authorization is ready or the session expires. Polling is timer-based rather
 * than reactive so a slow platform interval never stacks requests, and it is
 * cleaned up with the owning component.
 */
export function useZhipuOAuth() {
  const [capabilities, setCapabilitiesState] = useState<ZhipuOAuthCapabilities | undefined>(undefined)
  const [session, setSessionState] = useState<ZhipuLinkSession | undefined>(undefined)
  const [ready, setReadyState] = useState<ZhipuLinkToken | undefined>(undefined)
  const [loading, setLoadingState] = useState(false)
  const [polling, setPollingState] = useState(false)
  const [error, setErrorState] = useState('')
  const [expired, setExpiredState] = useState(false)
  const capabilitiesRef = useRef<ZhipuOAuthCapabilities | undefined>(undefined)
  const sessionRef = useRef<ZhipuLinkSession | undefined>(undefined)
  const readyRef = useRef<ZhipuLinkToken | undefined>(undefined)
  const loadingRef = useRef(false)
  const pollingRef = useRef(false)
  const expiredRef = useRef(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const expiryTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const generationRef = useRef(0)
  const disposedRef = useRef(false)
  const pollRequestRef = useRef<Promise<ZhipuLinkPoll | undefined> | undefined>(undefined)

  const setCapabilities = (value: ZhipuOAuthCapabilities | undefined) => { capabilitiesRef.current = value; setCapabilitiesState(value) }
  const setSession = (value: ZhipuLinkSession | undefined) => { sessionRef.current = value; setSessionState(value) }
  const setReady = (value: ZhipuLinkToken | undefined) => { readyRef.current = value; setReadyState(value) }
  const setLoading = (value: boolean) => { loadingRef.current = value; setLoadingState(value) }
  const setPolling = (value: boolean) => { pollingRef.current = value; setPollingState(value) }
  const setError = (value: string) => { setErrorState(value) }
  const setExpired = (value: boolean) => { expiredRef.current = value; setExpiredState(value) }

  function clearTimer() {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = undefined
  }

  function stopPolling() {
    generationRef.current += 1
    setPolling(false)
    setLoading(false)
    pollRequestRef.current = undefined
    clearTimer()
  }

  function cancelLink() {
    stopPolling()
    if (expiryTimerRef.current) clearTimeout(expiryTimerRef.current)
    expiryTimerRef.current = undefined
    setSession(undefined)
    setReady(undefined)
    setExpired(false)
    setError('')
  }

  function expireSession(): boolean {
    if (!sessionRef.current || Date.parse(sessionRef.current.expires_at) > Date.now()) return false
    cancelLink()
    setExpired(true)
    return true
  }

  function scheduleExpiry() {
    if (expiryTimerRef.current) clearTimeout(expiryTimerRef.current)
    if (sessionRef.current) expiryTimerRef.current = setTimeout(expireSession, Math.max(0, Date.parse(sessionRef.current.expires_at) - Date.now()))
  }

  async function loadCapabilities(): Promise<ZhipuOAuthCapabilities | undefined> {
    try {
      const result = await getZhipuOAuthCapabilities()
      if (disposedRef.current) return undefined
      setCapabilities(result)
      return result
    } catch (err) {
      if (!disposedRef.current) setError(describeError(err, 'Failed to load GLM link capabilities'))
      return undefined
    }
  }

  async function startLink(provider: ZhipuProvider, proxyId?: number): Promise<boolean> {
    cancelLink()
    const run = generationRef.current
    setLoading(true)
    try {
      const result = await startZhipuLink({ provider, ...(proxyId ? { proxy_id: proxyId } : {}) })
      if (disposedRef.current || run !== generationRef.current) return false
      setSession(result)
      if (!Number.isFinite(Date.parse(result.expires_at)) || expireSession()) {
        cancelLink()
        setExpired(true)
        return false
      }
      scheduleExpiry()
      schedulePoll()
      return true
    } catch (err) {
      if (run === generationRef.current) setError(describeError(err, 'Failed to start the GLM authorization'))
      return false
    } finally {
      if (run === generationRef.current) setLoading(false)
    }
  }

  function schedulePoll() {
    if (timerRef.current) clearTimeout(timerRef.current)
    const current = sessionRef.current
    if (!current || readyRef.current || expireSession()) return
    const run = generationRef.current
    setPolling(true)
    timerRef.current = setTimeout(async () => {
      if (run !== generationRef.current) return
      await pollOnce()
      if (run === generationRef.current && sessionRef.current && !readyRef.current) schedulePoll()
    }, Math.max(1, current.interval_seconds || 2) * 1000)
  }

  function pollOnce(): Promise<ZhipuLinkPoll | undefined> {
    const current = sessionRef.current
    if (!current || loadingRef.current || expireSession()) return Promise.resolve(undefined)
    if (readyRef.current) return Promise.resolve({ pending: false, ready: readyRef.current })
    if (pollRequestRef.current) return pollRequestRef.current
    const run = generationRef.current
    pollRequestRef.current = (async () => {
      try {
        const result = await pollZhipuLink(current.session_id)
        if (run !== generationRef.current || expireSession()) return undefined
        if (result.ready) {
          setReady(result.ready)
          setPolling(false)
          clearTimer()
        }
        setError('')
        return result
      } catch (err) {
        if (run !== generationRef.current || expireSession()) return undefined
        // The server uses 400 for expired/denied sessions; 5xx is retryable.
        if ((err as { response?: { status?: number } }).response?.status === 400) cancelLink()
        setError(describeError(err, 'Failed to check the GLM authorization'))
        return { pending: true }
      } finally {
        if (run === generationRef.current) pollRequestRef.current = undefined
      }
    })()
    return pollRequestRef.current
  }

  async function exchangeLink(callback: string, proxyId?: number): Promise<boolean> {
    const current = sessionRef.current
    if (loadingRef.current || expireSession()) return false
    if (!current || !callback.trim()) {
      setError('An authorization code or callback URL is required')
      return false
    }
    stopPolling()
    const run = generationRef.current
    setLoading(true)
    setError('')
    try {
      const result = await exchangeZhipuLink(current.session_id, callback.trim(), proxyId)
      if (run !== generationRef.current || expireSession()) return false
      if (result.ready) {
        setReady(result.ready)
        return true
      }
      setError('The authorization did not return a usable credential')
      return false
    } catch (err) {
      if (run === generationRef.current) setError(describeError(err, 'Failed to exchange the GLM authorization code'))
      return false
    } finally {
      if (run === generationRef.current) {
        setLoading(false)
        if (!readyRef.current) schedulePoll()
      }
    }
  }

  async function createAccount(payload: Omit<ZhipuCreateAccountRequest, 'session_id' | 'provider'>): Promise<boolean> {
    const current = sessionRef.current
    const token = readyRef.current
    if (loadingRef.current || expireSession()) return false
    if (!current || !token) {
      setError('Authorize the account before creating it')
      return false
    }
    stopPolling()
    const run = generationRef.current
    setLoading(true)
    setError('')
    // Once submitted, let the server decide whether consumption preceded expiry.
    // A successful create must still be reported when its response arrives later.
    if (expiryTimerRef.current) clearTimeout(expiryTimerRef.current)
    expiryTimerRef.current = undefined
    try {
      await createZhipuAccountFromLink({
        ...payload,
        session_id: current.session_id,
        provider: token.provider,
        access_token: token.access_token,
        ...(token.refresh_token ? { refresh_token: token.refresh_token } : {}),
        ...(token.zcode_jwt_token ? { zcode_jwt_token: token.zcode_jwt_token } : {})
      })
      if (run !== generationRef.current) return false
      cancelLink()
      return true
    } catch (err) {
      if (run === generationRef.current) setError(describeError(err, 'Failed to create the GLM account'))
      return false
    } finally {
      if (run === generationRef.current) {
        setLoading(false)
        if (!expireSession()) scheduleExpiry()
      }
    }
  }

  useEffect(() => {
    disposedRef.current = false
    return () => { disposedRef.current = true; cancelLink() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return {
    capabilities,
    session,
    ready,
    loading,
    polling,
    error,
    loadCapabilities,
    startLink,
    pollOnce,
    exchangeLink,
    createAccount,
    stopPolling,
    cancelLink,
    expired
  }
}

function describeError(err: unknown, fallback: string): string {
  const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
  if (typeof message === 'string' && message.trim()) return message
  if (err instanceof Error && err.message) return err.message
  return fallback
}
