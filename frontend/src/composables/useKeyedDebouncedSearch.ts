import { useEffect, useRef } from 'react'

export interface KeyedDebouncedSearchContext {
  key: string
  signal: AbortSignal
}

interface Options<T> {
  delay?: number
  search: (keyword: string, context: KeyedDebouncedSearchContext) => Promise<T>
  onSuccess: (key: string, result: T) => void
  onError?: (key: string, error: unknown) => void
}

/** Port of composables/useKeyedDebouncedSearch.ts: per-key debounce, cancellation and stale-response protection. */
export function createKeyedDebouncedSearch<T>(getOptions: () => Options<T>) {
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const controllers = new Map<string, AbortController>()
  const versions = new Map<string, number>()

  const clearKey = (key: string) => {
    const timer = timers.get(key)
    if (timer) { clearTimeout(timer); timers.delete(key) }
    const controller = controllers.get(key)
    if (controller) { controller.abort(); controllers.delete(key) }
    versions.delete(key)
  }
  const clearAll = () => {
    new Set([...timers.keys(), ...controllers.keys(), ...versions.keys()]).forEach(clearKey)
  }
  const trigger = (key: string, keyword: string) => {
    const nextVersion = (versions.get(key) ?? 0) + 1
    versions.set(key, nextVersion)
    const existing = timers.get(key)
    if (existing) { clearTimeout(existing); timers.delete(key) }
    const inFlight = controllers.get(key)
    if (inFlight) { inFlight.abort(); controllers.delete(key) }
    const timer = setTimeout(async () => {
      timers.delete(key)
      const options = getOptions()
      const controller = new AbortController()
      controllers.set(key, controller)
      const requestVersion = versions.get(key)
      try {
        const result = await options.search(keyword, { key, signal: controller.signal })
        if (controller.signal.aborted || versions.get(key) !== requestVersion) return
        options.onSuccess(key, result)
      } catch (error) {
        if (controller.signal.aborted || versions.get(key) !== requestVersion) return
        options.onError?.(key, error)
      } finally {
        if (controllers.get(key) === controller) controllers.delete(key)
      }
    }, getOptions().delay ?? 300)
    timers.set(key, timer)
  }
  return { trigger, clearKey, clearAll }
}

export function useKeyedDebouncedSearch<T>(options: Options<T>) {
  const latest = useRef(options)
  latest.current = options
  const runner = useRef<ReturnType<typeof createKeyedDebouncedSearch<T>> | null>(null)
  if (!runner.current) runner.current = createKeyedDebouncedSearch<T>(() => latest.current)
  useEffect(() => () => runner.current?.clearAll(), [])
  return runner.current
}
