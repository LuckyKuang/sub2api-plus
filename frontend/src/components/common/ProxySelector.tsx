/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { adminAPI } from '@/api/admin'
import type { Proxy } from '@/types'
import { proxyTestSnapshot } from '@/utils/proxyTestSnapshot'
import { Icon } from '@/components/common/Icon'
import './proxySelector.css'

interface ProxyTestResult {
  success: boolean
  message: string
  latency_ms?: number
  ip_address?: string
  city?: string
  region?: string
  country?: string
}

interface Props {
  modelValue: number | null
  proxies: Proxy[]
  disabled?: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function ProxySelector(props: Props) {
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t
  const propsRef = useRef(props)
  propsRef.current = props
  const disabled = props.disabled ?? false
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const [isOpen, setIsOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const containerRef = useRef<HTMLDivElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const isOpenRef = useRef(isOpen)
  isOpenRef.current = isOpen

  // Test state
  const [testResults, setTestResults] = useState<Record<number, ProxyTestResult>>({})
  const [testingProxyIds, setTestingProxyIds] = useState<Set<number>>(() => new Set())
  const [batchTesting, setBatchTesting] = useState(false)
  const probeOwners = useRef(new Map<number, object>())
  const previousSnapshots = useRef(props.proxies.map(proxyTestSnapshot))

  useEffect(() => {
    const current = props.proxies.map(proxyTestSnapshot)
    const previous = previousSnapshots.current
    previousSnapshots.current = current
    setTestResults(prev => {
      let changed = false
      const next = { ...prev }
      for (const id of Object.keys(prev).map(Number)) {
        const index = props.proxies.findIndex(proxy => proxy.id === id)
        if (index < 0 || !previous.includes(current[index])) {
          delete next[id]
          changed = true
        }
      }
      return changed ? next : prev
    })
    for (const [id] of probeOwners.current) {
      const index = props.proxies.findIndex(proxy => proxy.id === id)
      if (index < 0 || !previous.includes(current[index])) {
        probeOwners.current.delete(id)
        setTestingProxyIds(prev => {
          if (!prev.has(id)) return prev
          const next = new Set(prev)
          next.delete(id)
          return next
        })
      }
    }
  }, [props.proxies])

  const selectedProxy = props.modelValue === null
    ? null
    : props.proxies.find((p) => p.id === props.modelValue) || null

  const selectedLabel = (() => {
    if (!selectedProxy) {
      return t('admin.accounts.noProxy')
    }
    const proxy = selectedProxy
    return `${proxy.name} (${proxy.protocol}://${proxy.host}:${proxy.port})`
  })()

  const filteredProxies = (() => {
    const query = searchQuery.trim().toLowerCase()
    if (!query) {
      return props.proxies
    }
    return props.proxies.filter((proxy) => {
      const name = proxy.name.toLowerCase()
      const host = proxy.host.toLowerCase()
      return name.includes(query) || host.includes(query)
    })
  })()

  const toggle = () => {
    if (disabled) return
    setIsOpen(!isOpen)
  }

  useEffect(() => {
    if (isOpen) searchInputRef.current?.focus()
  }, [isOpen])

  useEffect(() => {
    if (disabled) {
      setIsOpen(false)
      setSearchQuery('')
    }
  }, [disabled])

  const selectOption = (value: number | null) => {
    emit('update:modelValue', value)
    setIsOpen(false)
    setSearchQuery('')
  }

  const handleTestProxy = async (proxy: Proxy) => {
    if (testingProxyIds.has(proxy.id)) return

    const snapshot = proxyTestSnapshot(proxy)
    const owner = {}
    probeOwners.current.set(proxy.id, owner)
    const isCurrent = () => probeOwners.current.get(proxy.id) === owner && propsRef.current.proxies.some(current => current.id === proxy.id && proxyTestSnapshot(current) === snapshot)
    setTestingProxyIds(prev => {
      const next = new Set(prev)
      next.add(proxy.id)
      return next
    })
    try {
      const result = await adminAPI.proxies.testProxy(proxy.id)
      if (!isCurrent()) return
      setTestResults(prev => ({ ...prev, [proxy.id]: result }))
    } catch (error: any) {
      if (!isCurrent()) return
      setTestResults(prev => ({
        ...prev,
        [proxy.id]: {
          success: false,
          message: error.response?.data?.detail || 'Test failed'
        }
      }))
    } finally {
      if (probeOwners.current.get(proxy.id) === owner) {
        probeOwners.current.delete(proxy.id)
        setTestingProxyIds(prev => {
          if (!prev.has(proxy.id)) return prev
          const next = new Set(prev)
          next.delete(proxy.id)
          return next
        })
      }
    }
  }

  const handleBatchTest = async () => {
    if (batchTesting || props.proxies.length === 0) return

    setBatchTesting(true)

    // Test all proxies in parallel
    const testPromises = props.proxies.map(handleTestProxy)

    await Promise.all(testPromises)
    setBatchTesting(false)
  }

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false)
        setSearchQuery('')
      }
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isOpenRef.current) {
        setIsOpen(false)
        setSearchQuery('')
      }
    }

    document.addEventListener('click', handleClickOutside)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('click', handleClickOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [])

  return (
    <>
      <div className={cls("relative", props.className)} ref={containerRef} data-proxy-selector>
        <button className={cls([
          'select-trigger',
          isOpen && 'select-trigger-open',
          disabled && 'select-trigger-disabled'
        ])}
          type="button"
          onClick={toggle}
          disabled={disabled}>
          <span className="select-value">{selectedLabel}</span>
          <span className="select-icon">
            <Icon className={cls(['transition-transform duration-200', isOpen && 'rotate-180'])} name="chevronDown" size="md" />
          </span>
        </button>
        <Fragment>{isOpen ? <div className="select-dropdown surface-panel">
          <div className="select-header">
            <div className="select-search">
              <Icon className="text-gray-400" name="search" size="sm" />
              <input className="select-search-input"
                type="text"
                placeholder={t('admin.proxies.searchProxies')}
                onClick={($event: any) => { $event.stopPropagation() }}
                value={searchQuery ?? ''}
                onChange={($event: any) => setSearchQuery($event.target.value)}
                ref={searchInputRef} />
            </div>
            {props.proxies.length > 0 ? <button className="batch-test-btn surface-control"
              type="button"
              onClick={($event: any) => { $event.stopPropagation(); handleBatchTest() }}
              disabled={batchTesting}
              title={t('admin.proxies.batchTest')}>
              {batchTesting ? <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg> : <Icon name="play" size="sm" />}
            </button> : null}
          </div>
          <div className="select-options">
            <div className={cls(['select-option', props.modelValue === null && 'select-option-selected'])}
              onClick={() => selectOption(null)}>
              <span className="select-option-label">{t('admin.accounts.noProxy')}</span>
              {props.modelValue === null ? <Icon className="text-primary-500" name="check" size="sm" /> : null}
            </div>
            {filteredProxies.map((proxy) => (<div className={cls(['select-option', props.modelValue === proxy.id && 'select-option-selected'])}
              onClick={() => selectOption(proxy.id)}
              key={proxy.id}>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate font-medium">{proxy.name}</span>
                  {proxy.account_count !== undefined ? <span className="inline-flex shrink-0 items-center rounded surface-inset px-1.5 py-0.5 text-xs surface-muted">{proxy.account_count}</span> : null}
                  {testResults[proxy.id] ? <Fragment>{testResults[proxy.id].success ? <span className="inline-flex shrink-0 items-center gap-1 rounded bg-emerald-100/[0.15] px-1.5 py-0.5 text-xs text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">
                    {testResults[proxy.id].country ? <span>{testResults[proxy.id].country}</span> : null}
                    {testResults[proxy.id].latency_ms ? <span>{testResults[proxy.id].latency_ms}ms</span> : null}
                  </span> : <span className="inline-flex shrink-0 items-center rounded bg-red-100/[0.15] px-1.5 py-0.5 text-xs text-red-700 dark:bg-red-900/30 dark:text-red-400">{t('admin.proxies.testFailed')}</span>}</Fragment> : null}
                </div>
                <div className="truncate text-xs surface-muted">{proxy.protocol}://{proxy.host}:{proxy.port}</div>
              </div>
              <button className="test-btn surface-control"
                type="button"
                onClick={($event: any) => { $event.stopPropagation(); handleTestProxy(proxy) }}
                disabled={testingProxyIds.has(proxy.id)}
                title={t('admin.proxies.testConnection')}>
                {testingProxyIds.has(proxy.id) ? <svg className="h-3.5 w-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg> : <Icon name="play" size="xs" />}
              </button>
              {props.modelValue === proxy.id ? <Icon className="shrink-0 text-primary-500" name="check" size="sm" /> : null}
            </div>))}
            {filteredProxies.length === 0 && searchQuery ? <div className="select-empty">{t('common.noOptionsFound')}</div> : null}
          </div>
        </div> : null}</Fragment>
      </div>
    </>
  )
}
