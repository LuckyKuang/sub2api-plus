import { UserTableLayout } from '@/components/common/DataTable'
import { Suspense, useEffect, useLayoutEffect, type ReactNode } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { AppSidebar } from '@/components/layout/AppSidebar'
import { AdminSupportBanner } from '@/components/admin/support/AdminSupportBanner'
import { LoadingSpinner } from '@/components/common'
import { usePortalArea } from '@/hooks/usePortalArea'
import { useUserView } from '@/hooks/useUserView'
import { useRoutePrefetch } from '@/hooks/useRoutePrefetch'
import { startNavigation, endNavigation } from '@/hooks/useNavigationLoading'
import { useSignal } from '@/lib/useSignal'
import { useAppStore } from '@/stores/app'
import { selfPaths, supportResourceFromPath } from '@/utils/adminSupport'
import { adminSupportContext, supportTransitioning } from '@/utils/adminSupportContext'
import { Onboarding } from './Onboarding'
import { AppHeader } from './AppHeader'
import { CommandPalette } from '@/components/layout/CommandPalette'
import { MobileBottomNav } from '@/components/layout/MobileBottomNav'

const userWorkspaces = new Set([
  '/dashboard', '/keys', '/image-tasks', '/async-image', '/batch-image', '/usage', '/monitor',
  '/available-channels', '/orders', '/purchase', '/subscriptions', '/redeem', '/affiliate',
])

function useSupportTransition() {
  const transitioning = useSignal(supportTransitioning)
  // Portalled dialogs sit outside the inert content area.
  useLayoutEffect(() => {
    if (!transitioning) return
    const block = (event: Event) => {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    const blockSubmitKey = (event: KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') block(event)
    }
    document.addEventListener('click', block, true)
    document.addEventListener('submit', block, true)
    document.addEventListener('keydown', blockSubmitKey, true)
    return () => {
      document.removeEventListener('click', block, true)
      document.removeEventListener('submit', block, true)
      document.removeEventListener('keydown', blockSubmitKey, true)
    }
  }, [transitioning])
  return transitioning
}

// Lazy route chunks load inside the page area so the shell never unmounts.
function ContentPending(): ReactNode {
  useEffect(() => {
    startNavigation()
    return endNavigation
  }, [])
  return <div className="flex min-h-[12rem] items-center justify-center"><LoadingSpinner /></div>
}

export function AppShell() {
  const { pathname } = useLocation()
  useRoutePrefetch()
  const area = usePortalArea()
  const collapsed = useAppStore(state => state.sidebarCollapsed)
  const mobileOpen = useAppStore(state => state.mobileOpen)
  const transitioning = useSupportTransition()
  const support = useSignal(adminSupportContext)
  const { user } = useUserView()
  const resource = supportResourceFromPath(pathname)
  const workspace = area === 'admin'
    ? pathname.startsWith('/admin/') && !['/admin/orders/dashboard', '/admin/backup'].includes(pathname)
    : userWorkspaces.has(resource ? selfPaths[resource] : pathname)

  // The MCP page wraps the shell without an appearance prop, so it renders
  // with the admin layout width even though the portal is the user one.
  const layoutAppearance = pathname === '/settings/mcp' ? 'admin' : area
  return <div className={'app-layout app-layout-' + layoutAppearance + (workspace ? ' app-layout-workspace' : '') + (collapsed ? ' sidebar-is-collapsed' : '')}>
    <AppHeader />
    <AppSidebar />
    <div className="app-content" inert={mobileOpen || transitioning} aria-busy={transitioning || undefined}>
      <main className="app-main"><div className="app-page">
        {support && user && <AdminSupportBanner target={user} className="support-banner-spacing" />}
        <UserTableLayout.Provider value={area === 'user'}>
          <Suspense fallback={<ContentPending />}><Outlet /></Suspense>
        </UserTableLayout.Provider>
      </div></main>
    </div>
    <MobileBottomNav />
    {transitioning && <div className="support-transition-blocker fixed inset-0 z-[120] cursor-wait" aria-hidden="true" />}
    <CommandPalette />
    <Onboarding />
  </div>
}
