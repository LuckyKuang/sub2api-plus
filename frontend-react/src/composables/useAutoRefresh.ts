import { useEffect, useReducer, useRef } from 'react'

/** Port of frontend/src/composables/useAutoRefresh.ts (same options, timing and persistence). */
export interface UseAutoRefreshOptions {
  storageKey: string
  intervals?: readonly number[]
  defaultInterval?: number
  defaultEnabled?: boolean
  minimumIntervalSeconds?: () => number
  onRefresh: () => Promise<void> | void
  shouldPause?: () => boolean
  /** Usage pages: off lasts only for this visit; persist only the interval. */
  temporaryPause?: boolean
  active?: () => boolean
}

export interface AutoRefreshState {
  enabled: boolean
  intervalSeconds: number
  countdown: number
  fetching: boolean
  paused: boolean
  error: unknown
  lastUpdated: number | null
  intervals: readonly number[]
  setEnabled(value: boolean): void
  setInterval(seconds: number): void
  setError(error: unknown): void
  resetCountdown(): void
  start(): void
  stop(): void
  refresh(): Promise<void>
  activate(): void
}

export function retryAfterSeconds(error: unknown, now = Date.now()): number | null {
  const e = error as { retryAfter?: string | number; response?: { headers?: Record<string, string> } } | null
  const raw = e?.retryAfter ?? e?.response?.headers?.['retry-after']
  if (raw == null) return null
  const seconds = Number(raw)
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds)
  const deadline = Date.parse(String(raw))
  return Number.isFinite(deadline) ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null
}

interface Internals {
  enabled: boolean
  intervalSeconds: number
  countdown: number
  fetching: boolean
  paused: boolean
  error: unknown
  lastUpdated: number | null
  timerId: ReturnType<typeof setInterval> | undefined
  deadline: number
  failures: number
  disposed: boolean
  pending: Promise<void> | null
  retryNotBefore: number
  storageKey: string
}

function load(options: UseAutoRefreshOptions, intervals: readonly number[]): Pick<Internals, 'enabled' | 'intervalSeconds'> {
  let enabled = options.defaultEnabled ?? false
  let intervalSeconds = options.defaultInterval ?? intervals[intervals.length - 1]
  try {
    const saved = JSON.parse(localStorage.getItem(options.storageKey) ?? 'null')
    if (saved) {
      if (!options.temporaryPause) enabled = saved.enabled === true
      if (intervals.includes(Number(saved.interval_seconds))) intervalSeconds = Number(saved.interval_seconds)
    }
  } catch { /* Invalid or restricted storage uses defaults. */ }
  return { enabled, intervalSeconds }
}

const DEFAULT_INTERVALS: readonly number[] = [5, 10, 15, 30]

export function useAutoRefresh(options: UseAutoRefreshOptions): AutoRefreshState {
  const [, render] = useReducer((n: number) => n + 1, 0)
  const optionsRef = useRef(options)
  optionsRef.current = options
  const intervals = options.intervals ?? DEFAULT_INTERVALS
  const stateRef = useRef<Internals | null>(null)
  const apiRef = useRef<Omit<AutoRefreshState, keyof Internals | 'intervals'> | null>(null)
  if (!stateRef.current || stateRef.current.storageKey !== options.storageKey) {
    const previous = stateRef.current
    const loaded = load(options, intervals)
    stateRef.current = {
      ...loaded, countdown: 0, fetching: false, paused: false, error: null, lastUpdated: previous?.lastUpdated ?? null,
      timerId: previous?.timerId, deadline: previous?.deadline ?? 0, failures: 0, disposed: false,
      pending: previous?.pending ?? null, retryNotBefore: 0, storageKey: options.storageKey,
    }
  }
  const s = stateRef.current

  if (!apiRef.current) {
    const opts = () => optionsRef.current
    const ints = () => opts().intervals ?? DEFAULT_INTERVALS
    const st = () => stateRef.current as Internals
    const notify = () => { if (!st().disposed) render() }
    const save = () => {
      const o = opts()
      try { localStorage.setItem(st().storageKey, JSON.stringify({ ...(!o.temporaryPause ? { enabled: st().enabled } : {}), interval_seconds: st().intervalSeconds })) } catch { /* optional preference */ }
    }
    const resetCountdown = () => {
      const x = st()
      x.deadline = Math.max(Date.now() + Math.max(x.intervalSeconds, opts().minimumIntervalSeconds?.() ?? 0) * 1000, x.retryNotBefore)
      x.countdown = x.enabled ? Math.max(0, Math.ceil((x.deadline - Date.now()) / 1000)) : 0
      notify()
    }
    const isPaused = () => {
      return document.hidden || navigator.onLine === false || opts().active?.() === false || opts().shouldPause?.() === true
    }
    const run = (): Promise<void> => {
      const x = st()
      if (x.pending) return x.pending
      // Manual refresh cannot bypass the server's Retry-After backoff.
      if (x.disposed || document.hidden || navigator.onLine === false || Date.now() < x.retryNotBefore) return Promise.resolve()
      x.fetching = true
      notify()
      const promise: Promise<void> = Promise.resolve().then(async () => {
        try {
          await opts().onRefresh()
          if (x.disposed) return
          x.error = null
          x.failures = 0
          x.retryNotBefore = 0
          x.lastUpdated = Date.now()
        } catch (failure) {
          if (x.disposed) return
          x.error = failure
          x.failures++
          const delay = retryAfterSeconds(failure) ?? Math.min(300, x.intervalSeconds * 2 ** Math.min(x.failures, 5) * (1 + Math.random() * 0.2))
          x.retryNotBefore = Date.now() + Math.max(x.intervalSeconds, delay) * 1000
        } finally {
          if (x.pending === promise) x.pending = null
          x.fetching = false
          if (!x.disposed) resetCountdown()
        }
      })
      x.pending = promise
      return promise
    }
    const tick = () => {
      const x = st()
      if (!x.enabled || x.disposed) return
      const wasPaused = x.paused
      x.paused = isPaused()
      if (x.paused || x.fetching) { x.countdown = 0; notify(); return }
      if (wasPaused) x.deadline = Math.max(Date.now(), x.retryNotBefore)
      x.countdown = Math.max(0, Math.ceil((x.deadline - Date.now()) / 1000))
      notify()
      if (x.countdown === 0) void run()
    }
    const start = () => {
      const x = st()
      if (x.timerId != null || x.disposed) return
      resetCountdown()
      x.timerId = setInterval(tick, 1000)
    }
    const stop = () => {
      const x = st()
      if (x.timerId != null) clearInterval(x.timerId)
      x.timerId = undefined
    }
    const setEnabled = (value: boolean) => {
      const x = st()
      x.enabled = value
      save()
      if (value) { start(); if (opts().temporaryPause && !isPaused()) void run() }
      else { stop(); x.countdown = 0; x.paused = false }
      notify()
    }
    const setIntervalSeconds = (seconds: number) => {
      if (!ints().includes(seconds)) return
      st().intervalSeconds = seconds
      save()
      resetCountdown()
    }
    const activate = () => {
      const x = st()
      if (opts().active?.() === false) return
      if (opts().temporaryPause) { x.enabled = true; start() }
      x.paused = isPaused()
      if (x.enabled && !x.paused) void run()
      notify()
    }
    const visibilityChanged = () => {
      const x = st()
      if (document.hidden) { x.paused = true; x.countdown = 0; notify() }
      else if (opts().temporaryPause) activate()
      else tick()
    }
    const setError = (error: unknown) => { st().error = error; notify() }
    apiRef.current = Object.assign(
      { setEnabled, setInterval: setIntervalSeconds, setError, resetCountdown, start, stop, refresh: () => run(), activate },
      { __tick: tick, __visibility: visibilityChanged },
    )
  }
  const api = apiRef.current as typeof apiRef.current & { __tick(): void; __visibility(): void }

  const active = options.active?.()
  useEffect(() => {
    const x = stateRef.current as Internals
    x.disposed = false
    if (x.enabled) api.start()
    const visibility = () => api.__visibility()
    const tick = () => api.__tick()
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('online', tick)
    window.addEventListener('offline', tick)
    if (optionsRef.current.temporaryPause) api.activate()
    return () => {
      x.disposed = true
      api.stop()
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('online', tick)
      window.removeEventListener('offline', tick)
    }
  }, [api, s.storageKey])
  const previousActive = useRef(active)
  useEffect(() => {
    const before = previousActive.current
    previousActive.current = active
    if (before === active) return
    if (active && !before) api.activate()
    else api.__tick()
  }, [active, api])

  return {
    enabled: s.enabled, intervalSeconds: s.intervalSeconds, countdown: s.countdown, fetching: s.fetching, paused: s.paused,
    error: s.error, lastUpdated: s.lastUpdated, intervals,
    setEnabled: api.setEnabled, setInterval: api.setInterval, setError: api.setError, resetCountdown: api.resetCountdown,
    start: api.start, stop: api.stop, refresh: api.refresh, activate: api.activate,
  }
}
