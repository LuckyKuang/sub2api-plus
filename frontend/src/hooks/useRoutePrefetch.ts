import { useContext, useEffect } from 'react'
import { UNSAFE_LocationContext } from 'react-router-dom'
import { prefetchRoute, resetPrefetchState } from '@/app/prefetch'

const adjacency: Record<string, string[]> = {
  '/admin/dashboard': ['/admin/accounts', '/admin/users'],
  '/admin/accounts': ['/admin/dashboard', '/admin/users'],
  '/admin/users': ['/admin/groups', '/admin/dashboard'],
  '/admin/groups': ['/admin/subscriptions', '/admin/users'],
  '/admin/subscriptions': ['/admin/groups', '/admin/redeem'],
  '/dashboard': ['/keys', '/usage'],
  '/keys': ['/dashboard', '/usage'],
  '/usage': ['/keys', '/redeem'],
  '/redeem': ['/usage', '/profile'],
  '/profile': ['/dashboard', '/keys'],
}

function safePrefetch(path: string): void {
  try {
    const result = prefetchRoute(path) as unknown
    if (result && typeof (result as Promise<unknown>).catch === 'function') {
      void (result as Promise<unknown>).catch(() => undefined)
    }
  } catch { /* Prefetch failures must never break navigation. */ }
}

export function useRoutePrefetch() {
  const locationContext = useContext(UNSAFE_LocationContext)
  const pathname = locationContext?.location.pathname ?? ''
  useEffect(() => {
    if (!locationContext) return
    const paths = adjacency[pathname] ?? []
    if (!paths.length) return
    const idle = (window as Partial<Window>).requestIdleCallback
    const cancel = (window as Partial<Window>).cancelIdleCallback
    let handle: number | undefined
    if (idle && cancel) handle = idle(() => { for (const path of paths) safePrefetch(path) }, { timeout: 2000 })
    else for (const path of paths) safePrefetch(path)
    return () => { if (handle != null) cancel?.(handle) }
  }, [locationContext, pathname])
  return { resetPrefetchState }
}
