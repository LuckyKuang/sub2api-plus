// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/common/ProxySelector.vue
import { useSetup, ref, reactive, computed, watch, onMounted, onUnmounted, nextTick, useI18n, cls, vFor, withDefaults } from '@/lib/vueCompat'
import { Fragment, useCallback } from 'react'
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

export default function ProxySelector(rawProps: Props) {
  const props = withDefaults(rawProps, {
  disabled: false
})
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()

    interface Props {
      modelValue: number | null
      proxies: Proxy[]
      disabled?: boolean
    }

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const isOpen = ref(false)
    const searchQuery = ref('')
    const containerRef = ref<HTMLElement | null>(null)
    const searchInputRef = ref<HTMLInputElement | null>(null)

    // Test state
    const testResults = reactive<Record<number, ProxyTestResult>>({})
    const testingProxyIds = reactive(new Set<number>())
    const batchTesting = ref(false)
    const probeOwners = new Map<number, object>()

    watch(() => props.proxies.map(proxyTestSnapshot), (current, previous) => {
      for (const id of Object.keys(testResults).map(Number)) {
        const index = props.proxies.findIndex(proxy => proxy.id === id)
        if (index < 0 || !previous.includes(current[index])) delete testResults[id]
      }
      for (const [id] of probeOwners) {
        const index = props.proxies.findIndex(proxy => proxy.id === id)
        if (index < 0 || !previous.includes(current[index])) {
          probeOwners.delete(id)
          testingProxyIds.delete(id)
        }
      }
    })

    const selectedProxy = computed(() => {
      if (props.modelValue === null) return null
      return props.proxies.find((p) => p.id === props.modelValue) || null
    })

    const selectedLabel = computed(() => {
      if (!selectedProxy.value) {
        return t('admin.accounts.noProxy')
      }
      const proxy = selectedProxy.value
      return `${proxy.name} (${proxy.protocol}://${proxy.host}:${proxy.port})`
    })

    const filteredProxies = computed(() => {
      const query = searchQuery.value.trim().toLowerCase()
      if (!query) {
        return props.proxies
      }
      return props.proxies.filter((proxy) => {
        const name = proxy.name.toLowerCase()
        const host = proxy.host.toLowerCase()
        return name.includes(query) || host.includes(query)
      })
    })

    const toggle = () => {
      if (props.disabled) return
      isOpen.value = !isOpen.value
      if (isOpen.value) {
        nextTick(() => {
          searchInputRef.value?.focus()
        })
      }
    }

    watch(() => props.disabled, (disabled) => {
      if (disabled) {
        isOpen.value = false
        searchQuery.value = ''
      }
    })

    const selectOption = (value: number | null) => {
      emit('update:modelValue', value)
      isOpen.value = false
      searchQuery.value = ''
    }

    const handleTestProxy = async (proxy: Proxy) => {
      if (testingProxyIds.has(proxy.id)) return

      const snapshot = proxyTestSnapshot(proxy)
      const owner = {}
      probeOwners.set(proxy.id, owner)
      const isCurrent = () => probeOwners.get(proxy.id) === owner && props.proxies.some(current => current.id === proxy.id && proxyTestSnapshot(current) === snapshot)
      testingProxyIds.add(proxy.id)
      try {
        const result = await adminAPI.proxies.testProxy(proxy.id)
        if (!isCurrent()) return
        testResults[proxy.id] = result
      } catch (error: any) {
        if (!isCurrent()) return
        testResults[proxy.id] = {
          success: false,
          message: error.response?.data?.detail || 'Test failed'
        }
      } finally {
        if (probeOwners.get(proxy.id) === owner) {
          probeOwners.delete(proxy.id)
          testingProxyIds.delete(proxy.id)
        }
      }
    }

    const handleBatchTest = async () => {
      if (batchTesting.value || props.proxies.length === 0) return

      batchTesting.value = true

      // Test all proxies in parallel
      const testPromises = props.proxies.map(handleTestProxy)

      await Promise.all(testPromises)
      batchTesting.value = false
    }

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.value && !containerRef.value.contains(event.target as Node)) {
        isOpen.value = false
        searchQuery.value = ''
      }
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isOpen.value) {
        isOpen.value = false
        searchQuery.value = ''
      }
    }

    onMounted(() => {
      document.addEventListener('click', handleClickOutside)
      document.addEventListener('keydown', handleEscape)
    })

    onUnmounted(() => {
      document.removeEventListener('click', handleClickOutside)
      document.removeEventListener('keydown', handleEscape)
    })

    return { toggle, t, handleBatchTest, selectOption, testResults, handleTestProxy, testingProxyIds, containerRef, isOpen, selectedLabel, searchInputRef, searchQuery, batchTesting, filteredProxies }
  }, props)
  const { toggle, t, handleBatchTest, selectOption, testResults, handleTestProxy, testingProxyIds, containerRef, isOpen, selectedLabel, searchInputRef, searchQuery, batchTesting, filteredProxies } = $s
  const bindContainerRef = useCallback((el: any) => { containerRef.value = el }, [containerRef])
  const bindSearchInputRef = useCallback((el: any) => { searchInputRef.value = el }, [searchInputRef])
  return (
    <>
      <div className={cls("relative", props.className)} ref={bindContainerRef} data-proxy-selector>
              <button className={cls([
              'select-trigger',
              isOpen.value && 'select-trigger-open',
              props.disabled && 'select-trigger-disabled'
            ])}
                type="button"
                onClick={toggle}
                disabled={props.disabled}>
                <span className="select-value">{selectedLabel.value}</span>
                <span className="select-icon">
                  <Icon className={cls(['transition-transform duration-200', isOpen.value && 'rotate-180'])} name="chevronDown" size="md" />
                </span>
              </button>
              <Fragment>{isOpen.value ? <div className="select-dropdown surface-panel">
                    <div className="select-header">
                      <div className="select-search">
                        <Icon className="text-gray-400" name="search" size="sm" />
                        <input className="select-search-input"
                          type="text"
                          placeholder={t('admin.proxies.searchProxies')}
                          onClick={($event: any) => { $event.stopPropagation() }}
                          value={searchQuery.value ?? ''}
                          onChange={($event: any) => { searchQuery.value = $event.target.value }}
                          ref={bindSearchInputRef} />
                      </div>
                      {props.proxies.length > 0 ? <button className="batch-test-btn surface-control"
                          type="button"
                          onClick={($event: any) => { $event.stopPropagation(); handleBatchTest($event) }}
                          disabled={batchTesting.value}
                          title={t('admin.proxies.batchTest')}>
                          {batchTesting.value ? <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75"
                                fill="currentColor"
                                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg> : <Icon name="play" size="sm" />}
                        </button> : null}
                    </div>
                    <div className="select-options">
                      <div className={cls(['select-option', props.modelValue === null && 'select-option-selected'])}
                        onClick={($event: any) => selectOption(null)}>
                        <span className="select-option-label">{t('admin.accounts.noProxy')}</span>
                        {props.modelValue === null ? <Icon className="text-primary-500" name="check" size="sm" /> : null}
                      </div>
                      {vFor(filteredProxies.value, (proxy) => (<div className={cls(['select-option', props.modelValue === proxy.id && 'select-option-selected'])}
                          onClick={($event: any) => selectOption(proxy.id)}
                          key={proxy.id}>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="truncate font-medium">{proxy.name}</span>
                              {proxy.account_count !== undefined ? <span className="inline-flex flex-shrink-0 items-center rounded surface-inset px-1.5 py-0.5 text-xs surface-muted">{proxy.account_count}</span> : null}
                              {testResults[proxy.id] ? <Fragment>{testResults[proxy.id].success ? <span className="inline-flex flex-shrink-0 items-center gap-1 rounded bg-emerald-100/[0.15] px-1.5 py-0.5 text-xs text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">
                                      {testResults[proxy.id].country ? <span>{testResults[proxy.id].country}</span> : null}
                                      {testResults[proxy.id].latency_ms ? <span>{testResults[proxy.id].latency_ms}ms</span> : null}
                                    </span> : <span className="inline-flex flex-shrink-0 items-center rounded bg-red-100/[0.15] px-1.5 py-0.5 text-xs text-red-700 dark:bg-red-900/30 dark:text-red-400">{t('admin.proxies.testFailed')}</span>}</Fragment> : null}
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
                          {props.modelValue === proxy.id ? <Icon className="flex-shrink-0 text-primary-500" name="check" size="sm" /> : null}
                        </div>))}
                      {filteredProxies.value.length === 0 && searchQuery.value ? <div className="select-empty">{t('common.noOptionsFound')}</div> : null}
                    </div>
                  </div> : null}</Fragment>
            </div>
    </>
  )
}
