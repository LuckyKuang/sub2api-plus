import { isValidElement, useEffect, useState, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Checkbox, EmptyState, Skeleton, cx } from '@/components/common/primitives'
import { Icon } from '@/components/common/Icon'
import { Popover } from '@/components/common/overlay'
import { Pagination } from '@/components/common/Pagination'
import { platformBadgeLightClass, platformLabel } from '@/utils/platformColors'
import type { Column } from './AdminUI'
import './listWorkspace.css'

export function ListToolbar({ search, apply, placeholder, filters, count, actions, refresh, fetching }: {
  search: string; apply: (value: string) => void; placeholder: string; filters?: ReactNode; count: number
  actions: ReactNode; refresh: () => void; fetching: boolean
}) {
  const { t } = useTranslation()
  const [value, setValue] = useState(search)
  const [expanded, setExpanded] = useState(false)
  const commit = useRef(apply)
  useEffect(() => { commit.current = apply })
  useEffect(() => {
    if (search === value.trim()) return
    const timer = window.setTimeout(() => commit.current(value.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [value, search])
  return <div className="layout-section-fixed workspace-fixed">
    {count >= 3 && <button className="mobile-filters-toggle lg:hidden" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <span className="flex items-center gap-2"><Icon name="filter" />{t('common.filters')}</span>
      <span className="flex items-center gap-1 text-xs surface-muted">{t(expanded ? 'common.hideFilters' : 'common.showFilters')}<Icon name="chevronDown" className={expanded ? 'rotate-180' : ''} /></span>
    </button>}
    <div className={cx('filter-bar', count >= 3 && !expanded && 'mobile-filters-collapsed')}>
      <div className="filter-field filter-field--search relative">
        <Icon name="search" size="md" className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input className="input pl-10" type="text" aria-label={placeholder} placeholder={placeholder} value={value} onChange={event => setValue(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) apply(value.trim()) }} />
      </div>
      {filters}
      <div className="filter-actions">
        <Button variant="secondary" disabled={fetching} title={t('common.refresh')} aria-label={t('common.refresh')} onClick={refresh}>
          <Icon name="refresh" size="md" className={fetching ? 'animate-spin' : ''} />
        </Button>
        {actions}
      </div>
    </div>
  </div>
}

export function ColumnPicker({ label, labels, hidden, toggle, children }: {
  label: string; labels: Record<string,string>; hidden: Set<string>; toggle: (key: string) => void; children?: ReactNode
}) {
  return <Popover align="end" label={label} trigger={props =>
    <Button {...props} variant="secondary" title={label} aria-label={label} className="px-2 md:px-3"><svg className="h-4 w-4 md:mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m6-15v15m-10.875 0h15.75c.621 0 1.125-.504 1.125-1.125V5.625c0-.621-.504-1.125-1.125-1.125H4.125C3.504 4.5 3 5.004 3 5.625v12.75c0 .621.504 1.125 1.125 1.125z" /></svg><span className="hidden md:inline">{label}</span></Button>}>
    <div className="max-h-80 min-w-48 space-y-0.5 overflow-auto p-1">
      {Object.entries(labels).map(([key, name]) => <button key={key} className="select-option flex w-full items-center justify-between gap-2"
        aria-pressed={!hidden.has(key)} onClick={() => toggle(key)}>
        {name}{!hidden.has(key) && <Icon name="check" className="text-primary-500" />}
      </button>)}
      {children}
    </div>
  </Popover>
}

export function PlatformTag({ value }: { value: string }) {
  return <span className={cx('inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium', platformBadgeLightClass(value))}>{platformLabel(value)}</span>
}

export function StatusDot({ active, label }: { active: boolean; label: string }) {
  return <span className="inline-flex items-center gap-1"><span className={cx('h-2 w-2 rounded-full', active ? 'bg-green-500' : 'bg-gray-400')} />{label}</span>
}

export function SelectPage({ label, rows, selected, onChange }: {
  label: string; rows: { id: number }[]; selected: number[]; onChange: (ids: number[]) => void
}) {
  const ids = new Set(rows.map(row => row.id))
  const count = selected.filter(id => ids.has(id)).length
  return <Checkbox aria-label={label} disabled={!ids.size} checked={!!ids.size && count === ids.size}
    indeterminate={count > 0 && count < ids.size}
    onChange={checked => onChange(checked ? [...new Set([...selected, ...ids])] : selected.filter(id => !ids.has(id)))} />
}

export function ListTable<T extends { id: number }>({ columns, rows, loading, error, pagination, total, selected }: {
  columns: Column<T>[]; rows: T[]; loading: boolean; error: Error | null; total: number; selected: number[]
  pagination: { page: number; pageSize: number; setPagination: (page: number, size: number) => void }
}) {
  const { t } = useTranslation()
  const [desktop,setDesktop] = useState(() => window.innerWidth >= 768)
  useEffect(() => {
    const resize = () => setDesktop(window.innerWidth >= 768)
    window.addEventListener('resize',resize)
    return () => window.removeEventListener('resize',resize)
  }, [])
  const { page, pageSize, setPagination } = pagination
  const classes = (col: Column<T>) => cx('px-5 py-4 text-left whitespace-nowrap surface-muted', desktop && col.key === 'actions' && 'sticky-col sticky-col-right', desktop && col === columns[0] && 'sticky-col sticky-col-left', col.className)
  const selection = columns.find(col => col.key === 'select')
  const fields = columns.filter(col => col.key !== 'select' && col.key !== 'actions')
  const actions = columns.find(col => col.key === 'actions')
  const message = error ? <p role="alert" className="p-3 text-red-600">{error.message}</p> : loading ?
    <div role="status" className="p-4"><Skeleton height={40} /></div> : !rows.length && <EmptyState title={t('adminConsole.noRecords')} size="sm" />
  return <>
    {!desktop ? <div className="record-cards space-y-3">
      {message}
      {selection && !!rows.length && <div className="surface-subcard flex items-center gap-2 px-3 py-2 text-xs surface-muted">{selection.header}{t('common.selectAll')}</div>}
      {rows.map(row => <div key={row.id} className={cx('surface-card rounded-xl p-3.5 sm:p-4', selected.includes(row.id) && 'table-row-selected')}>
        <div className="record-card-fields">
          {selection && <div className="record-card-selection flex items-center justify-between border-b border-[var(--surface-edge)] pb-2.5">
            <span className="text-xs surface-muted">#{row.id}</span>{selection.render(row)}</div>}
          {fields.map((col,index) => <div key={col.key} data-field={col.key} className={cx('flex min-w-0', !index && 'record-card-primary')}>
            <span className="text-xs font-medium surface-muted">{col.mobileLabel ?? (isValidElement<{label?:string}>(col.header) ? col.header.props.label ?? col.header : col.header)}</span>
            <div className="min-w-0 text-sm">{col.render(row)}</div>
          </div>)}
          {actions && <div className="record-card-actions border-t border-[var(--surface-edge)] pt-3">{actions.render(row)}</div>}
        </div>
      </div>)}
    </div> : <div className="layout-section-scrollable workspace-scroll">
      <div className="card table-scroll-container workspace-shell workspace-table-card">
        <div className="table-wrapper record-table-scroll workspace-table-viewport"
          onScroll={event => event.currentTarget.style.setProperty('--list-scroll-top',event.currentTarget.scrollTop+'px')}>
          <table className="record-table w-full min-w-max">
            <thead><tr>{columns.map(col => <th key={col.key} scope="col" className={classes(col)} data-field={col.key}>{col.header}</th>)}</tr></thead>
            <tbody>{rows.map(row => <tr key={row.id} aria-selected={selected.includes(row.id)}>
              {columns.map(col => <td key={col.key} className={classes(col)} data-field={col.key}>{col.render(row)}</td>)}
            </tr>)}</tbody>
          </table>
          {message}
        </div>
      </div>
    </div>}
    {total > 0 && <div className="layout-section-fixed table-page-pagination workspace-fixed">
      <Pagination page={page} total={total} pageSize={pageSize} onPageChange={next => setPagination(next, pageSize)} onPageSizeChange={size => setPagination(1, size)} />
    </div>}
  </>
}
