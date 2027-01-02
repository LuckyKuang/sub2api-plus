import { useMemo, type ComponentProps } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Icon, RechargeSubscriptionIcon } from '@/components/common/Icon'
import { useSidebarNav, type NavItem } from '@/components/layout/useSidebarNav'

// User-portal bottom bar (<768px): the five primary destinations. The drawer
// keeps every remaining entry; the admin console only uses the drawer.
const PRIMARY_KEYS = ['dashboard', 'keys', 'usage', 'purchase', 'profile'] as const
type IconName = ComponentProps<typeof Icon>['name']
const PRIMARY_ICONS: Record<string, IconName | 'rechargeSubscription'> = {
  dashboard: 'grid', keys: 'key', usage: 'chart', purchase: 'rechargeSubscription',
  subscriptions: 'creditCard', profile: 'user',
}

const tailOf = (path: string) => path.split('/').pop() || ''

export function MobileBottomNav() {
  const { pathname } = useLocation()
  const { t } = useTranslation()
  const { isAdmin, userNavSections } = useSidebarNav()

  const items = useMemo(() => {
    const byTail = new Map(userNavSections.flatMap(section => section.items).map(item => [tailOf(item.path), item]))
    // 购买或订阅：充值/订阅入口缺失时（仅订阅站点或功能关闭）退回订阅入口。
    const purchase = byTail.get('purchase') ?? byTail.get('subscriptions')
    return PRIMARY_KEYS
      .map(key => key === 'purchase' ? purchase : byTail.get(key))
      .filter((item): item is NavItem => !!item)
  }, [userNavSections])

  if (isAdmin || items.length === 0) return null

  return <nav className="mobile-bottom-nav" aria-label={t('common.navigation')}>
    {items.map(item => {
      const active = pathname === item.path || pathname.startsWith(item.path + '/')
      const icon = PRIMARY_ICONS[tailOf(item.path)] || 'grid'
      return <Link key={item.path} to={item.path} className={'mobile-bottom-nav-item' + (active ? ' is-active' : '')}
        aria-current={active ? 'page' : undefined}>
        {icon === 'rechargeSubscription' ? <RechargeSubscriptionIcon className="h-5 w-5 shrink-0" /> : <Icon name={icon} size="md" />}
        <span>{item.label}</span>
      </Link>
    })}
  </nav>
}
