import { UserTableLayout } from '@/components/common/DataTable'
import { useLayoutEffect } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { AppSidebar } from '@/components/layout/AppSidebar'
import { AdminSupportBanner } from '@/components/admin/support/AdminSupportBanner'
import { usePortalArea } from '@/composables/usePortalArea'
import { useUserView } from '@/composables/useUserView'
import { useRoutePrefetch } from '@/composables/useRoutePrefetch'
import { useSignal } from '@/lib/useSignal'
import { useAppStore } from '@/stores/app'
import { selfPaths, supportResourceFromPath } from '@/utils/adminSupport'
import { adminSupportContext, supportTransitioning } from '@/utils/adminSupportContext'
import { Onboarding } from './Onboarding'
import { AppHeader } from './AppHeader'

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

  // MCPView.vue wraps <AppLayout> without an appearance prop, so Vue renders
  // this route with the admin layout width even though the portal is the user one.
  const layoutAppearance = pathname === '/settings/mcp' ? 'admin' : area
  return <div className={'app-layout app-layout-' + layoutAppearance + (workspace ? ' app-layout-workspace' : '') + (collapsed ? ' sidebar-is-collapsed' : '')}>
    <AppSidebar />
    <div className="app-content" inert={mobileOpen || transitioning} aria-busy={transitioning || undefined}>
      <AppHeader />
      <main className="app-main"><div className="app-page">
        {support && user && <AdminSupportBanner target={user} className="support-banner-spacing" />}
        <UserTableLayout.Provider value={area === 'user'}><Outlet /></UserTableLayout.Provider>
      </div></main>
    </div>
    {transitioning && <div className="support-transition-blocker fixed inset-0 z-[120] cursor-wait" aria-hidden="true" />}
    <Onboarding />
  </div>
}
