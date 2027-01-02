const loaders: Record<string, () => Promise<unknown>> = {
  '/dashboard': () => import('@/features/user/DashboardPage'),
  '/keys': () => import('@/features/user/KeysPage'),
  '/image-tasks': () => import('@/features/user/ImageTasksPage'),
  '/usage': () => import('@/features/user/UsagePage'),
  '/available-channels': () => import('@/features/user/AvailableChannelsPage'),
  '/monitor': () => import('@/features/user/ChannelStatusPage'),
  '/subscriptions': () => import('@/features/payment/SubscriptionsPage'),
  '/orders': () => import('@/features/payment/OrdersPage'),
  '/profile': () => import('@/features/user/ProfilePage'),
  '/admin/dashboard': () => import('@/features/admin/DashboardPage'),
  '/admin/ops': () => import('@/features/admin/OpsDashboardView'),
  '/admin/quality-inspection': () => import('@/features/admin/QualityInspectionView'),
  '/admin/accounts': () => import('@/features/admin/AccountsPage'),
  '/admin/users': () => import('@/features/admin/UsersView'),
  '/admin/groups': () => import('@/features/admin/GroupsView'),
  '/admin/channels/pricing': () => import('@/features/admin/ChannelsView'),
  '/admin/settings': () => import('@/features/admin-advanced/SettingsPage'),
}
const pending = new Map<string, Promise<unknown>>()
export function resetPrefetchState(): void { pending.clear() }
export function prefetchRoute(path: string): void {
  const loader = loaders[path]
  if (!loader || pending.has(path)) return
  pending.set(path, loader().catch(() => undefined))
}
