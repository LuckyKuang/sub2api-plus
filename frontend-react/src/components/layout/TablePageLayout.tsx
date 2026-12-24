import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/common/Icon'
import { cx } from '@/components/common/primitives'
import './TablePageLayout.css'

/**
 * Port of Vue components/layout/TablePageLayout.vue: fixed actions / filters /
 * bulk-actions zones, one scrollable table zone and a fixed pagination zone.
 */
export function TablePageLayout({ actions, filters, bulkActions, table, pagination }: {
  actions?: ReactNode; filters?: ReactNode; bulkActions?: ReactNode; table: ReactNode; pagination?: ReactNode
}) {
  const { t } = useTranslation()
  const layoutRef = useRef<HTMLDivElement>(null)
  const filtersBodyRef = useRef<HTMLDivElement>(null)
  const [isMobile, setIsMobile] = useState(false)
  const [availableHeight, setAvailableHeight] = useState('auto')
  const [filterFieldCount, setFilterFieldCount] = useState(0)
  const [activeFilterCount, setActiveFilterCount] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const shouldCollapse = isMobile && filterFieldCount >= 3

  const inspectFilters = useCallback(() => {
    const container = filtersBodyRef.current
    if (!container) { setFilterFieldCount(0); setActiveFilterCount(0); return }
    const fields = container.querySelectorAll('.filter-field')
    let active = 0
    fields.forEach(field => {
      const input = field.querySelector<HTMLInputElement>('input')
      if (input && input.value.trim().length > 0) { active += 1; return }
      if (field.querySelector('[aria-label="Clear"], [data-clear], .select-clear')) active += 1
    })
    setFilterFieldCount(fields.length)
    setActiveFilterCount(active)
  }, [])

  const checkMobile = useCallback(() => {
    const mobile = window.innerWidth < 1024
    setIsMobile(mobile)
    const layout = layoutRef.current
    if (!layout || mobile) { setAvailableHeight('auto'); return }
    const top = layout.getBoundingClientRect().top + window.scrollY
    const main = layout.closest('main')
    const shell = layout.closest('.app-layout')
    const parent = shell ?? main
    const padding = parent ? parseFloat(getComputedStyle(parent).paddingBottom) || 0 : 24
    setAvailableHeight(`${Math.max(320, window.innerHeight - top - padding)}px`)
  }, [])

  useLayoutEffect(() => {
    checkMobile()
    window.addEventListener('resize', checkMobile)
    let observer: ResizeObserver | undefined
    const parent = layoutRef.current?.parentElement
    if (typeof ResizeObserver !== 'undefined' && parent) { observer = new ResizeObserver(checkMobile); observer.observe(parent) }
    return () => { window.removeEventListener('resize', checkMobile); observer?.disconnect() }
  }, [checkMobile])

  useEffect(() => {
    inspectFilters()
    const body = filtersBodyRef.current
    if (typeof MutationObserver === 'undefined' || !body) return
    const observer = new MutationObserver(inspectFilters)
    observer.observe(body, { childList: true, subtree: true, attributes: true })
    return () => observer.disconnect()
  }, [inspectFilters, filters])

  return <div ref={layoutRef} className={cx('table-page-layout workspace-page', isMobile && 'mobile-mode')}
    style={{ '--table-page-height': availableHeight } as CSSProperties}>
    {actions && <div className="layout-section-fixed workspace-fixed">{actions}</div>}
    {filters && <div className="layout-section-fixed workspace-fixed">
      {shouldCollapse && <button type="button" className="mobile-filters-toggle" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
        <span className="flex items-center gap-2 font-medium">
          <Icon name="filter" size="sm" />
          <span>{t('common.filters')}</span>
          {activeFilterCount > 0 && <span className="badge badge-primary">{activeFilterCount}</span>}
        </span>
        <span className="flex items-center gap-1 text-xs surface-muted">
          <span>{t(expanded ? 'common.hideFilters' : 'common.showFilters')}</span>
          <Icon name="chevronDown" size="sm" className={cx('transition-transform duration-200', expanded && 'rotate-180')} />
        </span>
      </button>}
      <div ref={filtersBodyRef} onInput={inspectFilters} className={cx(shouldCollapse && 'mt-3', shouldCollapse && !expanded && 'mobile-filters-collapsed')}>{filters}</div>
    </div>}
    {bulkActions && <div className="layout-section-fixed workspace-fixed">{bulkActions}</div>}
    <div className="layout-section-scrollable workspace-scroll">
      <div className="card table-scroll-container workspace-shell workspace-table-card">{table}</div>
    </div>
    {pagination && <div className="layout-section-fixed table-page-pagination workspace-fixed">{pagination}</div>}
  </div>
}
