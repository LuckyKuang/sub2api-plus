import { useEffect, type ReactNode } from 'react'
import { cx } from '@/components/common/primitives'
import { useUiChrome } from '@/stores/uiChrome'

/** Main column + optional sticky right rail (280px, collapses to 0, hidden
 * below 1280px). Rail state persists per `pageKey`; the top bar renders the
 * matching collapse/expand toggle while a rail is registered. */
export function PageLayout({ children, rail, pageKey = 'page', className }: {
  children: ReactNode
  rail?: ReactNode
  pageKey?: string
  className?: string
}) {
  const hasRail = !!rail
  useEffect(() => {
    if (!hasRail) return
    useUiChrome.getState().registerRail(pageKey)
    return () => useUiChrome.getState().unregisterRail()
  }, [hasRail, pageKey])
  const railOpen = useUiChrome(state => state.railOpen)
  return <div className={cx('page-layout', hasRail && railOpen && 'rail-is-open', className)}>
    <div className="page-layout-content">{children}</div>
    {hasRail && <aside className="page-rail">{rail}</aside>}
  </div>
}
