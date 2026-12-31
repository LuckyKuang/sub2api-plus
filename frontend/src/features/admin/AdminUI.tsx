import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/common/Icon'
import { Pagination as TablePagination, pageWindow } from '@/components/common/Pagination'
import { useState, type ReactNode } from 'react'
import { Popover } from '@/components/common/overlay'
import { Badge, Button, Checkbox, EmptyState, Input, Skeleton } from '@/components/common/primitives'
import { cx } from '@/components/common/primitives'
import { NumberFlowValue } from '@/components/common/NumberFlowValue'

export type StatTone = 'indigo' | 'emerald' | 'amber' | 'pink' | 'cyan' | 'rose'

export function PageHeader({ title, description, actions }: { title?: string; description?: string; actions: ReactNode }) {
  return <header className="card page-head-card">
    {(title || description) && <div className="page-head-copy">
      {title && <h2 className="page-head-title">{title}</h2>}
      {description && <p className="page-head-desc">{description}</p>}
    </div>}
    {actions && <div className="page-head-actions">{actions}</div>}
  </header>
}

export function Panel({ title, description, actions, children, className }: { title?: string; description?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={cx('modal-section', className)}>
    {(title || actions) && <div className="flex flex-wrap items-start justify-between gap-3"><div className="card-header-stack">{title && <h2 className="modal-section-title">{title}</h2>}{description && <p className="card-desc">{description}</p>}</div>{actions}</div>}
    {children}
  </section>
}

export function StatCard({ label, value, hint, tone = 'indigo', icon }: { label: string; value: ReactNode; hint?: ReactNode; tone?: StatTone; icon?: ReactNode }) {
  return <div className={cx('card kpi-card', 'tone-' + tone)}>
    <div className="kpi-top"><span>{label}</span>{icon && <span className="kpi-icon">{icon}</span>}</div>
    <p className="kpi-value">{typeof value === 'number' ? <NumberFlowValue value={value} locales="en-US" /> : value}</p>
    {hint && <p className="kpi-meta">{hint}</p>}
  </div>
}

export function FilterBar({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return <div className="filter-bar"><div className="flex min-w-0 flex-1 flex-wrap items-end gap-3">{children}</div>{actions && <div className="flex flex-wrap gap-2">{actions}</div>}</div>
}

export function FilterField({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return <label className={cx('filter-field', className)}><span className="input-label mb-1 block">{label}</span>{children}</label>
}

export interface SelectOption { value: string | number; label: string }
export function Select({ value, onChange, options, placeholder: placeholderText, label, ariaLabel, disabled, className, searchable = true }: {
  value: string | number; onChange: (value: string) => void; options: SelectOption[]; placeholder?: string; label?: string; ariaLabel?: string; disabled?: boolean; className?: string; searchable?: boolean
}) {
  const { t } = useTranslation()
  const placeholder = placeholderText ?? t('common.all', { defaultValue: 'All' })
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const filtered = options.filter(option => option.label.toLowerCase().includes(query.toLowerCase()))
  const current = options.find(option => String(option.value) === String(value))
  return <Popover open={open} onOpenChange={setOpen} label={label || placeholder} trigger={({ ref, ...props }) => <button ref={ref} type="button" aria-label={ariaLabel} disabled={disabled} {...props} className={cx('select-trigger flex w-full items-center justify-between gap-2 text-left', open && 'select-trigger-open', className)}>
    <span className={cx('truncate', !current && 'surface-muted')}>{current?.label ?? placeholder}</span><Icon name="chevronDown" size="md" className={cx('shrink-0 surface-muted transition-transform', open && 'rotate-180')} /></button>}>
    {close => <div className="select-dropdown-portal">
      {searchable && <Input autoFocus value={query} onChange={setQuery} placeholder={t('common.search', { defaultValue: 'Search' }) + '…'} aria-label={t('common.search', { defaultValue: 'Search' }) + ' ' + (label || placeholder)} className="mb-2" />}
      <div className="select-options"><button type="button" className="select-option w-full" onClick={() => { onChange(''); close() }}>{placeholder}</button>
        {filtered.map(option => <button key={option.value} type="button" className={cx('select-option w-full', String(option.value) === String(value) && 'select-option-selected')} onClick={() => { onChange(String(option.value)); close() }}>{option.label}</button>)}
        {!filtered.length && <p className="p-3 text-sm surface-muted">{t('channelMonitorV2.filters.empty', { defaultValue: 'No options' })}</p>}</div>
    </div>}
  </Popover>
}

export interface Column<T> { key: string; header: ReactNode; mobileLabel?: string; render: (row: T) => ReactNode; sortable?: boolean; className?: string }
export function DataTable<T>({ columns, rows, loading, empty: emptyText, rowKey }: {
  columns: Column<T>[]; rows: T[]; loading?: boolean; empty?: string; rowKey?: (row: T) => string | number
}) {
  const { t } = useTranslation()
  const empty = emptyText ?? t('adminConsole.noRecords', { defaultValue: 'No records' })
  if (loading) return <div className="space-y-2 p-4" role="status" aria-label={t('adminConsole.loadingRecords', { defaultValue: 'Loading records' })}>{Array.from({ length: 5 }, (_, index) => <Skeleton key={index} height={40} />)}</div>
  if (!rows.length) return <EmptyState title={empty} size="sm" />
  const bulk = columns.find(column => column.key === 'select')
  return <div className="record-table space-y-2">
    {bulk && <div className="px-3 py-1">{bulk.header}</div>}
    {rows.map((row, index) => <article key={rowKey ? rowKey(row) : 'id' in Object(row) ? String(Object(row).id) : index} className="record-row">
      <div className="record-fields">
        {columns.map(column => <div key={column.key} className={cx('record-field', column.key === 'actions' && 'record-actions', column.className)}>
          {column !== bulk && <div className="mb-1 text-xs surface-muted">{column.header}</div>}
          <div className="record-value">{column.render(row)}</div>
        </div>)}
      </div>
    </article>)}
  </div>
}

export function SortButton({ label, active, order, onSort, sortLabel }: { label: string; sortLabel?: string; active: boolean; order: 'asc' | 'desc'; onSort: () => void }) {
  return <button type="button" className="inline-flex items-center gap-1" aria-label={sortLabel} onClick={onSort}>{label}<span className="inline-flex h-5 w-4 flex-col items-center justify-center" aria-hidden="true">
    {(['asc','desc'] as const).map(direction => <svg key={direction} className={cx('h-2.5 w-2.5',active && direction === order ? 'text-primary-600 dark:text-primary-400' : 'text-gray-300 dark:text-dark-500',direction === 'desc' && 'rotate-180')} fill="currentColor" viewBox="0 0 10 10"><path d="M5 2L1.5 6.5h7L5 2z" /></svg>)}
  </span></button>
}

export function Pagination({ page, pageSize, total, pages, onChange, fixed = false }: {
  page: number; pageSize: number; total: number; pages: number; onChange: (page: number, pageSize: number) => void; fixed?: boolean
}) {
  const { t } = useTranslation()
  if (!fixed) return <TablePagination embedded total={total} page={page} pageSize={pageSize}
    onPageChange={next => onChange(next, pageSize)} onPageSizeChange={size => onChange(1, size)} />

  return <nav aria-label={t('admin.ops.openaiTokenStats.viewModePagination', { defaultValue: 'Pagination' })} className="pagination-pages flex-wrap pt-2">
    <button type="button" className="pagination-button" aria-label={t('pagination.previousPage', { defaultValue: 'Previous' })} disabled={page <= 1} onClick={() => onChange(page - 1, pageSize)}>‹</button>
    {pageWindow(Math.max(1, pages), page, 5, 1).map(item => typeof item === 'number'
      ? <button key={item} type="button" aria-current={item === page ? 'page' : undefined} className={cx('pagination-button', item === page && 'pagination-button--current')} onClick={() => onChange(item, pageSize)}>{item}</button>
      : <span key={item} aria-hidden="true">…</span>)}
    <button type="button" className="pagination-button" aria-label={t('pagination.nextPage', { defaultValue: 'Next' })} disabled={page >= pages} onClick={() => onChange(page + 1, pageSize)}>›</button>
  </nav>
}

export function SelectionBar({ selected, total, onToggle, onClear, children }: { selected: number; total: number; onToggle: () => void; onClear: () => void; children?: ReactNode }) {
  const { t } = useTranslation()
  if (!selected) return null
  return <div className="bulk-bar-card" role="status"><Checkbox checked={selected === total} label={t('adminConsole.selectedCount', { count: selected })} onChange={onToggle} /><button type="button" className="table-action" onClick={onClear}>{t('common.clear', { defaultValue: 'Clear' })}</button>{children}</div>
}

export function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation()
  const tone = ['active', 'operational', 'success', 'resolved', 'completed', 'priced'].includes(status) ? 'success' : ['error', 'failed', 'revoked', 'expired', 'disabled'].includes(status) ? 'danger' : ['degraded', 'pending', 'suspended', 'warning', 'inactive'].includes(status) ? 'warning' : 'neutral'
  const labels: Record<string, string> = {
    active: 'common.active', inactive: 'common.inactive', enabled: 'common.enabled', disabled: 'common.disabled',
    expired: 'adminConsole.expiredStatus', failed: 'adminConsole.runtimeCounts.failed', success: 'common.success',
  }
  return <Badge tone={tone}>{Object.hasOwn(labels, status) ? t(labels[status], { defaultValue: status }) : status}</Badge>
}

export function BooleanCell({ value, yes, no }: { value: boolean; yes?: string; no?: string }) {
  const { t } = useTranslation()
  return <span>{value ? yes ?? t('common.yes', { defaultValue: 'Yes' }) : no ?? t('common.no', { defaultValue: 'No' })}</span>
}

export function ToolbarButton({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <Button variant="secondary" size="sm" {...props}>{children}</Button>
}
