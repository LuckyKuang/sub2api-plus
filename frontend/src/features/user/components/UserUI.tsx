import { useEffect, useId, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Checkbox, EmptyState, ErrorState, Input, LoadingSpinner, Skeleton, cx } from '@/components/common/primitives'
import { Select } from '@/components/common/Select'
import { Pagination as ConsolePagination } from '@/components/common/Pagination'
import { extractApiErrorMessage } from '@/utils/apiError'
import { adminSupportContext } from '@/utils/adminSupportContext'

export { EmptyState } from '@/components/common/primitives'

export function useReadOnly() {
  return useSyncExternalStore(
    listener => adminSupportContext.subscribe(listener),
    () => adminSupportContext.value !== null,
    () => false,
  )
}

export function formatDate(value?: string | number | null): string {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString()
}

export function localDateInput(date: Date): string {
  const offset = date.getTimezoneOffset() * 60_000
  return new Date(date.getTime() - offset).toISOString().slice(0, 10)
}

export function FeatureSelect({ value, onChange, options, label, className, disabled }: {
  value: string | number | null
  onChange: (value: string | number | null) => void
  options: Array<{ value: string | number | null; label: string }>
  label: string
  className?: string
  disabled?: boolean
}) {
  return <Select value={value} onChange={next => { if (next == null || typeof next === 'string' || typeof next === 'number') onChange(next) }} options={options} ariaLabel={label} placeholder={label} disabled={disabled} searchable={false} clearable={false} className={className} />
}

export function SearchInput({ value, onChange, placeholder, label }: { value: string; onChange: (value: string) => void; placeholder: string; label: string }) {
  return <Input value={value} onChange={onChange} placeholder={placeholder} aria-label={label} type="search" />
}

export function Pagination({ page, pageSize, total, onPage, onPageSize, showSize = true }: {
  page: number; pageSize: number; total: number; onPage: (page: number) => void; onPageSize?: (size: number) => void; showSize?: boolean
}) {
  return <ConsolePagination total={total} page={page} pageSize={pageSize} onPageChange={onPage} onPageSizeChange={onPageSize} showPageSizeSelector={showSize} />
}

export function QueryError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useTranslation()
  return <ErrorState message={extractApiErrorMessage(error, t('common.error'))} onRetry={onRetry} retryLabel={t('common.retry')} />
}

export function TableLoading() {
  const { t } = useTranslation()
  return <div role="status" className="flex justify-center p-10"><LoadingSpinner label={t('common.loading')} /></div>
}

export function TableEmpty({ title, description }: { title?: string; description?: string }) {
  const { t } = useTranslation()
  return <EmptyState title={title ?? t('common.noData')} description={description} />
}

export function CheckboxCell({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
  return <Checkbox checked={checked} onChange={onChange} aria-label={label} />
}

export function PageSkeleton() {
  return <div className="space-y-3" aria-hidden="true"><Skeleton height={80} /><Skeleton height={240} /></div>
}

export function SectionCard({ title, description, children, actions, className, style }: { title?: ReactNode; description?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string; style?: CSSProperties }) {
  return <section className={cx('surface-card rounded-xl', className)} style={style}>
    {(title || actions) && <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--surface-edge)] p-4 sm:p-5">
      <div>{title && <h2 className="font-semibold">{title}</h2>}{description && <p className="mt-1 text-sm surface-muted">{description}</p>}</div>{actions}
    </header>}
    <div className="p-4 sm:p-5">{children}</div>
  </section>
}

export function useNow(interval = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), interval)
    return () => window.clearInterval(timer)
  }, [interval])
  return now
}

export function useAbortScope() {
  const [generation] = useState(() => Symbol())
  return { generation }
}

export function FieldError({ children }: { children?: ReactNode }) {
  const id = useId()
  return children ? <p id={id} role="alert" className="mt-1.5 text-sm text-red-500">{children}</p> : null
}
