/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Ported 1:1 from frontend/src/views/admin/ops/components/OpsDashboardSkeleton.vue
import { useSetup, cls, vFor, withDefaults } from '@/lib/vueCompat'
import { Fragment } from 'react'

interface Props {
  fullscreen?: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function OpsDashboardSkeleton(rawProps: Props) {
  const props = withDefaults(rawProps, {
  fullscreen: false
})
  const $s = useSetup((props: Props) => {

    interface Props {
      fullscreen?: boolean
    }


    return {  }
  }, props)
  return (
    <>
      <div className={cls("space-y-6", props.className)}>
              <div className={cls(['card', props.fullscreen ? 'p-8' : 'p-6'])}>
                <div className="flex flex-col gap-3 border-b border-[var(--surface-edge)] pb-4">
                  <div className="flex flex-wrap items-baseline gap-3">
                    <div className="h-6 w-44 animate-pulse rounded bg-gray-200 dark:bg-dark-700"></div>
                    <div className="h-3 w-64 max-w-full animate-pulse rounded bg-gray-100 dark:bg-dark-700/70"></div>
                  </div>
                  {!props.fullscreen ? <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="h-8 w-56 animate-pulse rounded-lg bg-gray-100 dark:bg-dark-700/70"></div>
                      <div className="flex flex-wrap items-center gap-2.5 lg:ml-auto">
                        <div className="h-8 w-[140px] animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
                        <div className="h-8 w-[160px] animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
                        <div className="h-8 w-[150px] animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
                        <div className="h-8 w-8 animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
                        <div className="h-8 w-24 animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
                        <div className="h-8 w-24 animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
                        <div className="h-8 w-8 animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
                      </div>
                    </div> : null}
                </div>
                <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
                  <div className="flex flex-col gap-3 lg:col-span-5">
                    <div className="surface-subcard flex-1 p-4">
                      <div className="grid h-full grid-cols-1 gap-4 md:grid-cols-[190px_1fr] md:items-center">
                        <div className="h-28 animate-pulse rounded-lg bg-gray-100 dark:bg-dark-700/70"></div>
                        <div className="space-y-3">
                          <div className="h-4 w-32 animate-pulse rounded bg-gray-200 dark:bg-dark-700"></div>
                          <div className="grid grid-cols-2 gap-3">
                            {vFor(4, (i) => (<div className="h-12 animate-pulse rounded-lg bg-gray-100 dark:bg-dark-700/70" key={i}></div>))}
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      {vFor(6, (i) => (<div className="h-16 animate-pulse rounded-lg bg-gray-100 dark:bg-dark-700/70" key={i}></div>))}
                    </div>
                  </div>
                  <div className="lg:col-span-7">
                    <div className="grid h-full grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {vFor(7, (i) => (<div className="h-24 animate-pulse rounded-lg bg-gray-100 dark:bg-dark-700/70" key={i}></div>))}
                    </div>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
                <div className={cls(['h-[360px] card lg:col-span-1', props.fullscreen ? 'p-8' : 'p-6'])}>
                  <div className="h-4 w-44 animate-pulse rounded bg-gray-200 dark:bg-dark-700"></div>
                  <div className="mt-6 h-64 animate-pulse rounded-lg bg-gray-100 dark:bg-dark-700/70"></div>
                </div>
                <div className={cls(['h-[360px] card lg:col-span-1', props.fullscreen ? 'p-8' : 'p-6'])}>
                  <div className="h-4 w-44 animate-pulse rounded bg-gray-200 dark:bg-dark-700"></div>
                  <div className="mt-6 h-64 animate-pulse rounded-lg bg-gray-100 dark:bg-dark-700/70"></div>
                </div>
                <div className={cls(['h-[360px] card lg:col-span-2', props.fullscreen ? 'p-8' : 'p-6'])}>
                  <div className="h-4 w-56 animate-pulse rounded bg-gray-200 dark:bg-dark-700"></div>
                  <div className="mt-6 h-64 animate-pulse rounded-lg bg-gray-100 dark:bg-dark-700/70"></div>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
                {vFor(3, (i) => (<div className={cls(['card', props.fullscreen ? 'p-8' : 'p-6'])} key={i}>
                    <div className="h-4 w-44 animate-pulse rounded bg-gray-200 dark:bg-dark-700"></div>
                    <div className="mt-6 h-56 animate-pulse rounded-lg bg-gray-100 dark:bg-dark-700/70"></div>
                  </div>))}
              </div>
              <div className={cls(['card', props.fullscreen ? 'p-8' : 'p-6'])}>
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="h-4 w-48 animate-pulse rounded bg-gray-200 dark:bg-dark-700"></div>
                  {!props.fullscreen ? <div className="flex flex-wrap items-center gap-2">
                      <div className="h-9 w-[140px] animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
                      <div className="h-9 w-[120px] animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
                      <div className="h-9 w-[120px] animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
                    </div> : null}
                </div>
                <div className="mt-6 space-y-3">
                  {vFor(6, (i) => (<div className="surface-subcard flex items-center justify-between gap-4 p-4" key={i}>
                      <div className="flex-1 space-y-2">
                        <div className="h-3 w-56 animate-pulse rounded bg-gray-200 dark:bg-dark-700"></div>
                        <div className="h-3 w-80 max-w-full animate-pulse rounded bg-gray-100 dark:bg-dark-700/70"></div>
                      </div>
                      <div className="h-7 w-20 animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
                    </div>))}
                </div>
              </div>
            </div>
    </>
  )
}
