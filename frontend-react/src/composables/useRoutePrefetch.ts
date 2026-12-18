import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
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

export function useRoutePrefetch() {
  const { pathname } = useLocation()
  useEffect(() => {
    const paths = adjacency[pathname] ?? []
    if (!paths.length) return
    const idle = (window as Partial<Window>).requestIdleCallback
    const cancel = (window as Partial<Window>).cancelIdleCallback
    let handle: number | undefined
    if (idle && cancel) handle = idle(() => { for (const path of paths) prefetchRoute(path) }, { timeout: 2000 })
    else for (const path of paths) prefetchRoute(path)
    return () => { if (handle != null) cancel?.(handle) }
  }, [pathname])
  return { resetPrefetchState }
}
