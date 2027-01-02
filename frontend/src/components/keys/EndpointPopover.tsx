import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useClipboard } from '@/hooks/useClipboard'
import type { CustomEndpoint } from '@/types'
import './endpointPopover.css'

interface Props {
  apiBaseUrl: string
  customEndpoints: CustomEndpoint[]

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

type EndpointLatency =
  | { state: 'pending' }
  | { state: 'ok'; ms: number }
  | { state: 'unreachable' }

const LATENCY_TIMEOUT_MS = 6000

function healthUrl(endpoint: string): string {
  try {
    // Probe the route root so endpoints configured with a path prefix (for
    // example /v1) still time the same /health endpoint.
    return new URL('/health', endpoint).toString()
  } catch {
    return endpoint.replace(/\/+$/, '') + '/health'
  }
}

async function probeLatency(endpoint: string): Promise<EndpointLatency> {
  const url = healthUrl(endpoint)
  const started = performance.now()
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), LATENCY_TIMEOUT_MS)
  try {
    // no-cors keeps the timing usable when the route does not answer a CORS
    // preflight; a resolved opaque response means the route is reachable.
    await fetch(url, { mode: 'no-cors', cache: 'no-store', signal: controller.signal })
    return { state: 'ok', ms: Math.round(performance.now() - started) }
  } catch {
    return { state: 'unreachable' }
  } finally {
    window.clearTimeout(timer)
  }
}

export default function EndpointPopover(props: Props) {
  const { t } = useTranslation()
  const { copyToClipboard } = useClipboard()
  const [copiedEndpoint, setCopiedEndpoint] = useState<string | null>(null)
  const copiedResetTimer = useRef<number | undefined>(undefined)
  const [latencies, setLatencies] = useState<Record<string, EndpointLatency>>({})
  const [refreshing, setRefreshing] = useState(false)
  const probeSeq = useRef(0)
  const mounted = useRef(true)

  const allEndpoints = (() => {
    const items: Array<{ name: string; endpoint: string; description: string; isDefault: boolean }> = []
    if (props.apiBaseUrl) {
      items.push({
        name: t('keys.endpoints.title'),
        endpoint: props.apiBaseUrl,
        description: '',
        isDefault: true,
      })
    }
    for (const ep of props.customEndpoints) {
      items.push({ ...ep, isDefault: false })
    }
    return items
  })()
  const endpointsKey = allEndpoints.map(item => item.endpoint).join('|')

  const probeAll = useCallback(async (endpoints: string[], spin: boolean) => {
    const seq = ++probeSeq.current
    if (spin) setRefreshing(true)
    setLatencies(prev => {
      const next = { ...prev }
      endpoints.forEach(endpoint => { next[endpoint] = { state: 'pending' } })
      return next
    })
    const results = await Promise.all(endpoints.map(async endpoint => [endpoint, await probeLatency(endpoint)] as const))
    if (!mounted.current || seq !== probeSeq.current) return
    setLatencies(prev => {
      const next = { ...prev }
      results.forEach(([endpoint, latency]) => { next[endpoint] = latency })
      return next
    })
    if (spin) setRefreshing(false)
  }, [])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    const endpoints = endpointsKey ? endpointsKey.split('|').filter(Boolean) : []
    if (endpoints.length) void probeAll(endpoints, false)
  }, [endpointsKey, probeAll])

  async function copy(url: string) {
    const success = await copyToClipboard(url, t('keys.endpoints.copied'))
    if (!success) return

    setCopiedEndpoint(url)
    if (copiedResetTimer.current !== undefined) {
      window.clearTimeout(copiedResetTimer.current)
    }
    copiedResetTimer.current = window.setTimeout(() => {
      setCopiedEndpoint(current => current === url ? null : current)
    }, 1800)
  }

  function refreshLatency() {
    const endpoints = endpointsKey ? endpointsKey.split('|').filter(Boolean) : []
    if (endpoints.length) void probeAll(endpoints, true)
  }

  function tooltipHint(endpoint: string): string {
    return copiedEndpoint === endpoint
      ? t('keys.endpoints.copiedHint')
      : t('keys.endpoints.clickToCopy')
  }

  function speedTestUrl(endpoint: string): string {
    return `https://www.tcptest.cn/http/${encodeURIComponent(endpoint)}`
  }

  function latencyLabel(latency: EndpointLatency): string {
    if (latency.state === 'pending') return t('keys.endpoints.latencyTesting')
    if (latency.state === 'ok') return `${latency.ms} ms`
    return t('keys.endpoints.unreachable')
  }

  useEffect(() => () => {
    if (copiedResetTimer.current !== undefined) {
      window.clearTimeout(copiedResetTimer.current)
    }
  }, [])

  return allEndpoints.length > 0 ? <div className="space-y-1.5">
    <div className="flex flex-wrap items-center gap-2">
      {allEndpoints.map((item, index) => {
        const copied = copiedEndpoint === item.endpoint
        const latency = latencies[item.endpoint] ?? { state: 'pending' }
        return <div className="surface-subcard flex max-w-full min-w-0 items-center gap-1.5 px-2.5 py-1.5 text-xs transition-colors hover:border-primary-300 dark:hover:border-primary-700"
          key={index}>
          <span className={cls('shrink-0 whitespace-nowrap font-medium', item.isDefault ? 'surface-muted' : 'endpoint-name-custom')}>{item.name}</span>
          {item.isDefault ? <span className="shrink-0 whitespace-nowrap rounded bg-primary-50/[0.15] px-1 py-px text-[10px] font-medium leading-tight text-primary-600 dark:bg-primary-900/30 dark:text-primary-400">{t('keys.endpoints.default')}</span> : null}
          <span className="shrink-0 text-gray-300 dark:text-dark-500">|</span>
          <div className="relative flex min-w-0 items-center gap-1.5">
            <div className={cls(
              'endpoint-tooltip pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 w-max max-w-[24rem] -translate-x-1/2 rounded-lg border border-[var(--surface-edge)] px-3 py-2.5 text-left shadow-lg transition-all duration-150 surface-panel',
              copied ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0',
            )}
              role="status"
              aria-hidden={!copied}>
              {item.description ? <p className="max-w-[24rem] break-words text-xs leading-5 text-slate-600 dark:text-slate-200">{item.description}</p> : null}
              <p className={cls("flex items-center gap-1.5 text-[11px] leading-4 text-primary-600 dark:text-primary-300", item.description ? 'mt-1.5' : '')}>
                <span className="h-1.5 w-1.5 rounded-full bg-primary-500 dark:bg-primary-300"></span>
                {" "}
                {tooltipHint(item.endpoint)}
              </p>
            </div>
            <code className="min-w-0 cursor-pointer truncate font-mono decoration-gray-400 decoration-dashed underline-offset-2 hover:text-primary-600 hover:underline focus:text-primary-600 focus:underline focus:outline-hidden dark:decoration-gray-500 dark:hover:text-primary-400 dark:focus:text-primary-400 surface-muted"
              role="button"
              tabIndex={0}
              onClick={() => copy(item.endpoint)}
              onKeyDown={($event: any) => { if ($event.key !== "Enter" && $event.key !== " ") return; $event.preventDefault(); copy(item.endpoint) }}>{item.endpoint}</code>
            <span className={cls('endpoint-latency', 'is-' + latency.state)} data-testid="endpoint-latency">
              <span className="endpoint-latency-dot" aria-hidden="true"></span>
              <span className="endpoint-latency-text">{latencyLabel(latency)}</span>
            </span>
            <button className={cls("shrink-0 rounded p-0.5 transition-colors hover:surface-hover", copied
              ? 'text-emerald-500 dark:text-emerald-400'
              : 'surface-muted hover:text-primary-500 dark:hover:text-primary-400')}
              type="button"
              aria-label={tooltipHint(item.endpoint)}
              onClick={() => copy(item.endpoint)}>
              {copied ? <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"></path></svg> : <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"></path>
              </svg>}
            </button>
            <a className="rounded p-0.5 transition-colors hover:text-amber-500 dark:hover:text-amber-400 surface-muted"
              href={speedTestUrl(item.endpoint)}
              target="_blank"
              rel="noopener noreferrer"
              title={t('keys.endpoints.speedTest')}>
              <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z"></path></svg>
            </a>
          </div>
        </div>
      })}
      <button type="button" className={cls('endpoint-latency-refresh', refreshing && 'is-spinning')}
        aria-label={t('keys.endpoints.refreshLatency')} title={t('keys.endpoints.refreshLatency')} onClick={refreshLatency}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"></path><path d="M21 3v6h-6"></path></svg>
      </button>
    </div>
    <p className="endpoint-latency-hint">{t('keys.endpoints.latencyHint')}</p>
  </div> : null
}
