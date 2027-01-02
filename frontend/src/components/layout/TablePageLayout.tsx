import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/common/Icon'
import { cx } from '@/components/common/primitives'
import './TablePageLayout.css'

/**
 * T1 list page template: the page title/description live in the shell top bar,
 * and the body is three independent cards:
 *   1. query card  — optional header row (e.g. image-task mode bar) plus
 *                    filters/search/actions, with the bulk selection bar
 *                    attached inside its bottom edge;
 *   2. table card  — fixed height on desktop (fills the remaining viewport),
 *                    scrolls internally with its own header rail and clips the
 *                    scrolling rows inside the card;
 *   3. pagination  — separate card pinned at the bottom of the main column with
 *                    the normal card gap (document-scroll pages keep it sticky).
 */
export function TablePageLayout({ actions, header, filters, bulkActions, table, pagination }: {
  actions?: ReactNode; header?: ReactNode; filters?: ReactNode; bulkActions?: ReactNode; table: ReactNode; pagination?: ReactNode
}) {
  const { t } = useTranslation()
  const layoutRef = useRef<HTMLDivElement>(null)
  const filtersBodyRef = useRef<HTMLDivElement>(null)
  const [isMobile, setIsMobile] = useState(false)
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

  useLayoutEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 1024)
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])

  useEffect(() => {
    inspectFilters()
    const body = filtersBodyRef.current
    if (typeof MutationObserver === 'undefined' || !body) return
    const observer = new MutationObserver(inspectFilters)
    observer.observe(body, { childList: true, subtree: true, attributes: true })
    return () => observer.disconnect()
  }, [inspectFilters, filters])

  return <div ref={layoutRef} className={cx('table-page-layout workspace-page', isMobile && 'mobile-mode')}>
    {actions && <div className="table-page-head workspace-fixed layout-section-fixed">{actions}</div>}
    {(header || filters || bulkActions) && <section className={cx('table-page-query workspace-fixed layout-section-fixed', Boolean(header) && 'table-page-query--headed')}>
      {header && <div className="table-page-query-head">{header}</div>}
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
      {filters && <div ref={filtersBodyRef} onInput={inspectFilters} className={cx('table-page-filters', shouldCollapse && 'mt-3', shouldCollapse && !expanded && 'mobile-filters-collapsed')}>{filters}</div>}
      {bulkActions && <div className="table-page-bulk">{bulkActions}</div>}
    </section>}
    <div className="layout-section-scrollable workspace-scroll">
      <div className="table-scroll-container card workspace-shell workspace-table-card">{table}</div>
    </div>
    {pagination && <div className="table-page-pagination workspace-fixed layout-section-fixed">{pagination}</div>}
  </div>
}
