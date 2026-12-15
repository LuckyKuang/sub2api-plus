// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/keys/EndpointPopover.vue
import { useSetup, ref, computed, onBeforeUnmount, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useClipboard } from '@/lib/vueCompatServices'
import type { CustomEndpoint } from '@/types'

interface Props {
  apiBaseUrl: string
  customEndpoints: CustomEndpoint[]

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function EndpointPopover(props: Props) {
  const $s = useSetup((props: Props) => {


    const { t } = useI18n()
    const { copyToClipboard } = useClipboard()
    const copiedEndpoint = ref<string | null>(null)

    let copiedResetTimer: number | undefined

    const allEndpoints = computed(() => {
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
    })

    async function copy(url: string) {
      const success = await copyToClipboard(url, t('keys.endpoints.copied'))
      if (!success) return

      copiedEndpoint.value = url
      if (copiedResetTimer !== undefined) {
        window.clearTimeout(copiedResetTimer)
      }
      copiedResetTimer = window.setTimeout(() => {
        if (copiedEndpoint.value === url) {
          copiedEndpoint.value = null
        }
      }, 1800)
    }

    function tooltipHint(endpoint: string): string {
      return copiedEndpoint.value === endpoint
        ? t('keys.endpoints.copiedHint')
        : t('keys.endpoints.clickToCopy')
    }

    function speedTestUrl(endpoint: string): string {
      return `https://www.tcptest.cn/http/${encodeURIComponent(endpoint)}`
    }

    onBeforeUnmount(() => {
      if (copiedResetTimer !== undefined) {
        window.clearTimeout(copiedResetTimer)
      }
    })

    return { t, tooltipHint, copy, speedTestUrl, allEndpoints, copiedEndpoint }
  }, props)
  const { t, tooltipHint, copy, speedTestUrl, allEndpoints, copiedEndpoint } = $s
  return (
    <>
      {allEndpoints.value.length > 0 ? <div className="flex flex-wrap gap-2">
                {vFor(allEndpoints.value, (item, index) => (<div className="surface-subcard flex max-w-full min-w-0 items-center gap-1.5 px-2.5 py-1.5 text-xs transition-colors hover:border-primary-300 dark:hover:border-primary-700"
                    key={index}>
                    <span className="shrink-0 whitespace-nowrap font-medium surface-muted">{item.name}</span>
                    {item.isDefault ? <span className="shrink-0 whitespace-nowrap rounded bg-primary-50/[0.15] px-1 py-px text-[10px] font-medium leading-tight text-primary-600 dark:bg-primary-900/30 dark:text-primary-400">{t('keys.endpoints.default')}</span> : null}
                    <span className="shrink-0 text-gray-300 dark:text-dark-500">|</span>
                    <div className="group/endpoint relative flex min-w-0 items-center gap-1.5">
                      <div className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 w-max max-w-[24rem] -translate-x-1/2 translate-y-1 rounded-lg border border-[var(--surface-edge)] px-3 py-2.5 text-left opacity-0 shadow-lg transition-all duration-150 group-hover/endpoint:translate-y-0 group-hover/endpoint:opacity-100 group-focus-within/endpoint:translate-y-0 group-focus-within/endpoint:opacity-100 surface-panel">
                        {item.description ? <p className="max-w-[24rem] break-words text-xs leading-5 text-slate-600 dark:text-slate-200">{item.description}</p> : null}
                        <p className={cls("flex items-center gap-1.5 text-[11px] leading-4 text-primary-600 dark:text-primary-300", item.description ? 'mt-1.5' : '')}>
                          <span className="h-1.5 w-1.5 rounded-full bg-primary-500 dark:bg-primary-300"></span>
                          {" "}
                          {tooltipHint(item.endpoint)}
                        </p>
                      </div>
                      <code className="min-w-0 cursor-pointer truncate font-mono decoration-gray-400 decoration-dashed underline-offset-2 hover:text-primary-600 hover:underline focus:text-primary-600 focus:underline focus:outline-none dark:decoration-gray-500 dark:hover:text-primary-400 dark:focus:text-primary-400 surface-muted"
                        role="button"
                        tabIndex="0"
                        onClick={($event: any) => copy(item.endpoint)}
                        onKeyDown={($event: any) => { if ($event.key !== "Enter") return; $event.preventDefault(); copy(item.endpoint) }}
                        onKeyDown={($event: any) => { if ($event.key !== " ") return; $event.preventDefault(); copy(item.endpoint) }}>{item.endpoint}</code>
                      <button className={cls("shrink-0 rounded p-0.5 transition-colors hover:surface-hover", copiedEndpoint.value === item.endpoint
                  ? 'text-emerald-500 dark:text-emerald-400'
                  : 'surface-muted hover:text-primary-500 dark:hover:text-primary-400')}
                        type="button"
                        aria-label={tooltipHint(item.endpoint)}
                        onClick={($event: any) => copy(item.endpoint)}>
                        {copiedEndpoint.value === item.endpoint ? <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"></path></svg> : <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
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
                  </div>))}
              </div> : null}
    </>
  )
}
