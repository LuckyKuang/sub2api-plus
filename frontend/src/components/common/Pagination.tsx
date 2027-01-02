import { useTranslation } from 'react-i18next'
import { useId, useMemo, useState, type ReactNode } from 'react'
import { Select } from './Select'
import { Button, cx } from './primitives'
import { Icon } from './Icon'

export type PageItem = number | 'gap-start' | 'gap-end'
export function pageWindow(totalPages: number, page: number, maxVisible = 7, siblings = 2): PageItem[] {
  if (totalPages <= maxVisible) return Array.from({ length: totalPages }, (_, index) => index + 1)
  const pages: PageItem[] = [1]
  const start = Math.max(2, page - siblings)
  const end = Math.min(totalPages - 1, page + siblings)
  if (start > 2) pages.push('gap-start')
  for (let index = start; index <= end; index += 1) pages.push(index)
  if (end < totalPages - 1) pages.push('gap-end')
  pages.push(totalPages)
  return pages
}

export function getPersistedPageSize(fallback = 10) {
  try {
    const stored = localStorage.getItem('table-page-size')
    const parsed = stored === null ? fallback : Number(stored)
    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
  } catch { return fallback }
}

export function setPersistedPageSize(size: number) {
  if (!Number.isInteger(size) || size <= 0) return
  try { localStorage.setItem('table-page-size', String(size)) } catch { /* Storage is optional. */ }
}

export function usePersistedPageSize(fallback = 10) {
  const [pageSize, setPageSize] = useState(() => getPersistedPageSize(fallback))
  const updatePageSize = (size: number) => { setPersistedPageSize(size); setPageSize(size) }
  return [pageSize, updatePageSize] as const
}

export function usePagination({ total, pageSize, page = 1, hasMore = false, onPageChange }: {  total: number | null; pageSize: number; page?: number; hasMore?: boolean; onPageChange?: (page: number) => void
}) {
  const totalPages = total === null ? Math.max(1, page + (hasMore ? 1 : 0)) : Math.max(1, Math.ceil(total / pageSize))
  const current = Math.max(1, Math.min(page, totalPages))
  const setPage = (next: number) => {
    const clamped = Math.max(1, Math.min(next, totalPages))
    if (clamped !== current) onPageChange?.(clamped)
  }
  return { page: current, totalPages, setPage }
}

export interface PaginationProps {
  total: number | null
  /** Set when `total` is a known lower bound (lookahead count) rather than exact. */
  totalIsLowerBound?: boolean
  page: number
  pageSize: number
  onPageChange?: (page: number) => void
  onPageSizeChange?: (pageSize: number) => void
  pageSizeOptions?: number[]
  showPageSizeSelector?: boolean
  showJump?: boolean
  hasMore?: boolean
  embedded?: boolean
  disabled?: boolean
  renderInfo?: ReactNode | (() => ReactNode)
  dataTest?: string
  className?: string
}

export function Pagination({ total, totalIsLowerBound = false, page, pageSize, onPageChange, onPageSizeChange, pageSizeOptions = [10, 20, 50, 100], showPageSizeSelector = true, showJump = false, hasMore = false, embedded = false, disabled = false, renderInfo, dataTest, className }: PaginationProps) {
  const id = useId()
  const { t } = useTranslation()
  const [jumpPage, setJumpPage] = useState('')
  const pager = usePagination({ total, pageSize, page, hasMore, onPageChange })
  const options = useMemo(() => Array.from(new Set([...pageSizeOptions, pageSize])).sort((a, b) => a - b), [pageSizeOptions, pageSize])
  const known = total !== null
  const from = !total ? 0 : (pager.page - 1) * pageSize + 1
  const to = total === null ? pager.page * pageSize : Math.min(pager.page * pageSize, total)
  const go = (next: number) => { if (!disabled) pager.setPage(next) }
  const submitJump = () => {
    const parsed = Number.parseInt(jumpPage, 10)
    setJumpPage('')
    if (Number.isFinite(parsed)) go(parsed)
  }
  const buttons = (compact: boolean) => pageWindow(pager.totalPages, pager.page, compact ? 5 : 7, compact ? 1 : 2).map((item, index) => typeof item === 'number'
    ? <button key={`${item}-${index}`} type="button" disabled={disabled && item !== pager.page} aria-current={item === pager.page ? 'page' : undefined}
      aria-label={t('pagination.goToPage', { page: item, defaultValue: `Go to page ${item}` })} onClick={() => go(item)} className={cx('pagination-button', item === pager.page && 'pagination-button--current')}>{item}</button>
    : <span key={item} aria-hidden="true" className="pagination-button pagination-button--gap">…</span>)
  return <div data-test={dataTest} className={cx('pagination-container min-w-0', embedded ? 'pagination-embedded' : 'pagination-card card px-3 py-2 sm:px-4', className)}>
    <nav className="pagination-mobile" aria-label="Pagination">
      <button type="button" className="pagination-button" aria-label={t('pagination.previousPage', { defaultValue: 'Previous page' })} disabled={disabled || pager.page <= 1} onClick={() => go(pager.page - 1)}><Icon name="chevronLeft" size="md" /></button>
      {buttons(true)}
      <button type="button" className="pagination-button" aria-label={t('pagination.nextPage', { defaultValue: 'Next page' })} disabled={disabled || pager.page >= pager.totalPages} onClick={() => go(pager.page + 1)}><Icon name="chevronRight" size="md" /></button>
    </nav>
    <div className="pagination-desktop">
      <div className="pagination-info flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <p className="whitespace-nowrap text-xs surface-muted">{renderInfo ? (typeof renderInfo === 'function' ? renderInfo() : renderInfo) : known
          ? <>{t('pagination.showing', { defaultValue: 'Showing' })} <span className="font-medium">{from}</span> {t('pagination.to', { defaultValue: 'to' })} <span className="font-medium">{to}</span> {totalIsLowerBound ? t('pagination.ofAtLeast', { defaultValue: 'of at least' }) : t('pagination.of', { defaultValue: 'of' })} <span className="font-medium">{total}</span> {t('pagination.results', { defaultValue: 'results' })}</>
          : t('pagination.pageOf', { page: pager.page, total: pager.totalPages, defaultValue: `Page ${pager.page} of ${pager.totalPages}` })}</p>
        {showPageSizeSelector && <div className="flex shrink-0 items-center space-x-1.5 whitespace-nowrap"><span className="text-xs surface-muted">{t('pagination.perPage', { defaultValue: 'Per page' })}:</span>
          <div className="page-size-select w-20"><Select value={pageSize} options={options.map(size => ({ value: size, label: String(size) }))} ariaLabel={t('pagination.perPage', { defaultValue: 'Rows per page' })} disabled={disabled}
            onChange={next => { if (next !== null && typeof next !== 'boolean') { const size = Number(next); setPersistedPageSize(size); onPageSizeChange?.(size) } }} /></div>
        </div>}
        {showJump && <div className="flex shrink-0 items-center space-x-1.5 whitespace-nowrap"><label htmlFor={`${id}-jump`} className="text-xs surface-muted">{t('pagination.jumpTo', { defaultValue: 'Jump to' })}</label>
          <input id={`${id}-jump`} type="number" min={1} max={pager.totalPages} value={jumpPage} placeholder={t('pagination.jumpPlaceholder', { defaultValue: 'Page' })} className="input w-16 text-xs"
            onChange={event => setJumpPage(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') submitJump() }} />
          <Button variant="ghost" size="sm" disabled={disabled} onClick={submitJump}>{t('pagination.jumpAction', { defaultValue: 'Go' })}</Button>
        </div>}
      </div>
      <nav className="pagination-pages" aria-label="Pagination">
        <button type="button" className="pagination-button" aria-label={t('pagination.previousPage', { defaultValue: 'Previous page' })} disabled={disabled || pager.page <= 1} onClick={() => go(pager.page - 1)}><Icon name="chevronLeft" size="md" /></button>
        {buttons(false)}
        <button type="button" className="pagination-button" aria-label={t('pagination.nextPage', { defaultValue: 'Next page' })} disabled={disabled || pager.page >= pager.totalPages} onClick={() => go(pager.page + 1)}><Icon name="chevronRight" size="md" /></button>
      </nav>
    </div>
  </div>
}
