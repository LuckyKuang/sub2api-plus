import { useMemo } from 'react'
import { useLocation } from 'react-router-dom'
import { useAdminSettingsStore } from '@/stores/adminSettings'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { supportResourceFromPath } from '@/utils/adminSupport'
import { resolvePortalArea, type PortalArea } from '@/utils/portalArea'

// Presentation area for the current route. Authentication always stays with the
// real login; this only selects admin console or personal/user chrome.
export function usePortalArea(): PortalArea {
  const { pathname } = useLocation()
  const isAdmin = useAuthStore(state => state.isAdmin)
  const settings = useAppStore(state => state.cachedPublicSettings)
  const adminItems = useAdminSettingsStore(state => state.customMenuItems)
  return useMemo(() => resolvePortalArea({
    isAdmin,
    path: pathname,
    routeName: pathname.startsWith('/custom/') ? 'CustomPage' : undefined,
    supportResource: supportResourceFromPath(pathname),
    userCustomIds: (settings?.custom_menu_items ?? []).filter(item => item.visibility === 'user').map(item => item.id),
    adminCustomIds: adminItems.filter(item => item.visibility === 'admin').map(item => item.id),
  }), [isAdmin, pathname, settings, adminItems])
}
