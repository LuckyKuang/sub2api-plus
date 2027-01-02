/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { cls, sty } from '@/utils/classNames'
import type { PromptAuditEvent, PromptEventFilters } from '../types'
import { cloneData, emptyEventFilters, SCANNER_CATALOG } from '../viewModel'
import { Select } from '@/components/common/Select'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { Pagination } from '@/components/common/Pagination'
import './eventWorkspace.css'
import { useSplitTableHeader } from './useSplitTableHeader'

interface Props {
  events: PromptAuditEvent[]; total: number; page: number; pageSize: number
  filters: PromptEventFilters; selectedIds: number[]; loading: boolean; error: string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function EventWorkspace(props: Props) {
  const { t, i18n } = useTranslation()
  const locale = i18n?.resolvedLanguage || i18n?.language || 'en'
  const isMobile = useMediaQuery('(max-width: 767px)')
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])
  const filterFormId = `prompt-event-filters-${useId()}`

  const [localFilters, setLocalFilters] = useState<PromptEventFilters>(() => cloneData(props.filters))
  const [showAdvanced, setShowAdvanced] = useState(false)
  const ADVANCED_FILTER_KEYS: ReadonlyArray<keyof PromptEventFilters> = [
    'endpoint',
    'group_id',
    'user_id',
    'api_key_id',
    'request_id',
    'prompt_hash',
    'start_at',
    'end_at',
  ]
  const activeAdvancedCount = ADVANCED_FILTER_KEYS.filter((key) => String(localFilters[key] ?? '').trim() !== '').length

  const propsFiltersJson = JSON.stringify(props.filters ?? {})
  const previousFiltersJson = useRef(propsFiltersJson)
  useEffect(() => {
    if (propsFiltersJson === previousFiltersJson.current) return
    previousFiltersJson.current = propsFiltersJson
    setLocalFilters(cloneData(props.filters))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propsFiltersJson])

  const allSelected = props.events.length > 0 && props.events.every((event) => props.selectedIds.includes(event.id))

  function updateFilter(patch: Partial<PromptEventFilters>) {
    const next = { ...localFilters, ...patch }
    setLocalFilters(next)
    emit('filters-change', cloneData(next))
  }
  function applyFilters() {
    const value = cloneData(localFilters)
    emit('filters-change', value)
    emit('search', value)
  }
  function resetFilters() {
    const next = emptyEventFilters()
    setLocalFilters(next)
    const value = cloneData(next)
    emit('filters-change', value)
    emit('search', value)
  }
  function filterByIP(value: string) {
    const next = { ...localFilters, client_ip: value }
    setLocalFilters(next)
    const cloned = cloneData(next)
    emit('filters-change', cloned)
    emit('search', cloned)
  }
  function toggleOne(id: number) {
    const selected = new Set(props.selectedIds)
    if (selected.has(id)) selected.delete(id)
    else selected.add(id)
    emit('selection', [...selected])
  }
  function toggleAll() {
    emit('selection', allSelected ? [] : props.events.map((event) => event.id))
  }
  function formatDate(value: string): string {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' }).format(new Date(value))
  }
  function formatDuration(value?: number | null): string {
    if (value == null) return '—'
    if (value < 1000) return `${value} ms`
    return `${(value / 1000).toFixed(value < 10000 ? 2 : 1)} s`
  }
  function formatMode(mode?: string): string {
    if (!mode) return '—'
    const key = `admin.promptAudit.mode.${mode}`
    const label = t(key)
    return label === key ? mode : label
  }
  function decisionClass(decision: string): string {
    if (decision === 'critical') return 'bg-rose-100/[0.15] text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
    if (decision === 'flag') return 'bg-amber-100/[0.15] text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
    return 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
  }
  const DECISIONS = new Set(['pass', 'flag', 'critical'])
  const RISK_LEVELS = new Set(['low', 'medium', 'high', 'critical'])

  function translateDecision(decision: string): string {
    return DECISIONS.has(decision) ? t(`admin.promptAudit.decisions.${decision}`) : decision
  }
  function translateRiskLevel(riskLevel: string): string {
    return RISK_LEVELS.has(riskLevel) ? t(`admin.promptAudit.riskLevels.${riskLevel}`) : riskLevel
  }
  function translateCategory(category: string): string {
    return SCANNER_CATALOG.some((scanner) => scanner.id === category)
      ? t(`admin.promptAudit.scanners.${category}`)
      : category
  }
  function formatDecisionRisk(decision: string, riskLevel: string): string {
    return `${translateDecision(decision)} · ${translateRiskLevel(riskLevel)}`
  }
  function formatCategories(categories: string[]): string {
    if (!categories.length) return '—'
    return categories.map(translateCategory).join(', ')
  }

  const viewportRef = useRef<HTMLDivElement>(null)
  const tableRef = useRef<HTMLTableElement>(null)
  const railRef = useRef<HTMLDivElement>(null)
  const [headerGeometry, setHeaderGeometry] = useState<any>(null)
  useSplitTableHeader(viewportRef, tableRef, railRef, headerGeometry, setHeaderGeometry)
  const eventTableHead = (measure: boolean) => (
    <thead className={cls("text-xs uppercase tracking-wide surface-muted", measure && "static-table-measure-head")}>
      <tr>
        <th className="w-10 px-3 py-3">
          <input type="checkbox" checked={allSelected} aria-label={t('admin.promptAudit.events.selectAll')} onChange={toggleAll} />
        </th>
        <th className="px-3 py-3 font-medium">{t('admin.promptAudit.events.time')}</th>
        <th className="px-3 py-3 font-medium">{t('admin.promptAudit.events.clientIp')}</th>
        <th className="px-3 py-3 font-medium">{t('admin.promptAudit.events.identity')}</th>
        <th className="px-3 py-3 font-medium">{t('admin.promptAudit.events.group')}</th>
        <th className="px-3 py-3 font-medium">{t('admin.promptAudit.events.route')}</th>
        <th className="px-3 py-3 font-medium">{t('admin.promptAudit.events.result')}</th>
        <th className="px-3 py-3 font-medium">{t('admin.promptAudit.events.durations')}</th>
        <th className="px-3 py-3 font-medium">{t('admin.promptAudit.events.preview')}</th>
        <th className="px-3 py-3 text-right font-medium">{t('admin.promptAudit.common.actions')}</th>
      </tr>
    </thead>
  )
  return (
    <>
      <section className={cls("event-workspace workspace-body workspace-clip pt-4", props.className)}
        aria-labelledby="prompt-events-title">
        <div className="event-heading workspace-fixed">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-gray-950 dark:text-white" id="prompt-events-title">{t('admin.promptAudit.events.title')}</h2>
            <p className="mt-1 text-sm surface-muted">{t('admin.promptAudit.events.description')}</p>
          </div>
        </div>
        <form className="event-filters workspace-fixed flex flex-col gap-2.5"
          id={filterFormId}
          onSubmit={($event: any) => { $event.preventDefault(); applyFilters() }}>
          <div className="event-filters-primary filter-bar" data-testid="event-primary-filters">
            <label className="filter-field text-xs surface-muted">
              <span className="input-label">{t('admin.promptAudit.events.decision')}</span>
              <Select className="w-full"
                options={[{ value: '', label: t('common.all') }, { value: 'pass', label: t('admin.promptAudit.decisions.pass') }, { value: 'flag', label: t('admin.promptAudit.decisions.flag') }, { value: 'critical', label: t('admin.promptAudit.decisions.critical') }]}
                searchable={false}
                aria-label={t('admin.promptAudit.events.decision')}
                value={localFilters.decision}
                onChange={(v: any) => updateFilter({ decision: v })} />
            </label>
            <label className="filter-field text-xs surface-muted">
              <span className="input-label">{t('admin.promptAudit.events.risk')}</span>
              <Select className="w-full"
                options={[{ value: '', label: t('common.all') }, { value: 'low', label: t('admin.promptAudit.riskLevels.low') }, { value: 'medium', label: t('admin.promptAudit.riskLevels.medium') }, { value: 'high', label: t('admin.promptAudit.riskLevels.high') }, { value: 'critical', label: t('admin.promptAudit.riskLevels.critical') }]}
                searchable={false}
                aria-label={t('admin.promptAudit.events.risk')}
                value={localFilters.risk_level}
                onChange={(v: any) => updateFilter({ risk_level: v })} />
            </label>
            <FilterInput label={t('admin.promptAudit.events.clientIp')}
              modelValue={localFilters.client_ip}
              onUpdateModelValue={(v: any) => updateFilter({ client_ip: v })} />
            <FilterInput label={t('admin.promptAudit.events.keyword')}
              modelValue={localFilters.keyword}
              onUpdateModelValue={(v: any) => updateFilter({ keyword: v })} />
            <button className={cls("event-filters-more btn btn-secondary btn-sm inline-flex items-center gap-1.5", { 'border-primary-500/60 bg-primary-50/[0.15] text-primary-700 dark:border-primary-400/50 dark:bg-primary-900/20 dark:text-primary-300': showAdvanced })}
              type="button"
              aria-expanded={showAdvanced}
              data-testid="event-advanced-toggle"
              onClick={() => setShowAdvanced(v => !v)}>
              <span>{showAdvanced ? t('admin.usage.fewerFilters') : t('admin.usage.moreFilters')}</span>
              {!showAdvanced && activeAdvancedCount > 0 ? <span className="inline-flex min-w-4 items-center justify-center rounded-md bg-primary-600 px-1 text-[11px] font-semibold leading-4 text-white tabular-nums"
                data-testid="event-advanced-count">{activeAdvancedCount}</span> : null}
            </button>
            <div className="event-actions filter-actions">
              <button className="btn btn-primary btn-sm" type="submit" form={filterFormId} data-test="event-search">{t('common.search')}</button>
              <button className="btn btn-ghost btn-sm" type="button" data-test="event-reset" onClick={resetFilters}>{t('common.reset')}</button>
              <button className="btn btn-danger btn-sm"
                type="button"
                data-test="filter-delete"
                onClick={() => emit('preview-delete')}>{t('admin.promptAudit.events.deleteByFilter')}</button>
            </div>
          </div>
          <div className="event-filters-advanced filter-bar border-t border-[var(--surface-edge)] pt-2.5"
            data-testid="event-advanced-panel"
            style={sty({ display: (showAdvanced) ? undefined : 'none' })}>
            <FilterInput label={t('admin.promptAudit.events.endpoint')}
              modelValue={localFilters.endpoint}
              onUpdateModelValue={(v: any) => updateFilter({ endpoint: v })} />
            <FilterInput label={t('admin.promptAudit.events.groupId')}
              type="number"
              modelValue={localFilters.group_id}
              onUpdateModelValue={(v: any) => updateFilter({ group_id: v })} />
            <FilterInput label={t('admin.promptAudit.events.userId')}
              type="number"
              modelValue={localFilters.user_id}
              onUpdateModelValue={(v: any) => updateFilter({ user_id: v })} />
            <FilterInput label={t('admin.promptAudit.events.apiKeyId')}
              type="number"
              modelValue={localFilters.api_key_id}
              onUpdateModelValue={(v: any) => updateFilter({ api_key_id: v })} />
            <FilterInput label={t('admin.promptAudit.events.requestId')}
              modelValue={localFilters.request_id}
              onUpdateModelValue={(v: any) => updateFilter({ request_id: v })} />
            <FilterInput label={t('admin.promptAudit.events.promptHash')}
              modelValue={localFilters.prompt_hash}
              onUpdateModelValue={(v: any) => updateFilter({ prompt_hash: v })} />
            <label className="filter-field filter-field--date event-date-field text-xs surface-muted">
              <span className="input-label">{t('admin.promptAudit.events.startAt')}</span>
              <DateTimePicker className="input"
                type="datetime-local"
                aria-label={t('admin.promptAudit.events.startAt')}
                value={localFilters.start_at}
                onChange={(v: any) => updateFilter({ start_at: v })} />
            </label>
            <label className="filter-field filter-field--date event-date-field text-xs surface-muted">
              <span className="input-label">{t('admin.promptAudit.events.endAt')}</span>
              <DateTimePicker className="input"
                type="datetime-local"
                aria-label={t('admin.promptAudit.events.endAt')}
                value={localFilters.end_at}
                onChange={(v: any) => updateFilter({ end_at: v })} />
            </label>
          </div>
        </form>
        {props.error ? <div className="workspace-fixed rounded-lg bg-red-50/[0.15] px-4 py-3 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300"
          role="alert">{props.error}</div> : null}
        {props.selectedIds.length > 0 && <div className="bulk-bar-card event-bulk-bar justify-between workspace-fixed" data-test="prompt-events-bulk-actions">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-primary-800 dark:text-primary-200">{t('admin.promptAudit.events.selectedCount', { count: props.selectedIds.length })}</span>
            <button type="button" className="bulk-bar-link" onClick={() => emit('selection', [])}>{t('admin.promptAudit.events.clearSelection')}</button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn btn-danger btn-sm" type="button" onClick={() => emit('batch-delete')}>
              {t('admin.promptAudit.events.deleteSelected', { count: props.selectedIds.length })}
            </button>
          </div>
        </div>}
        {isMobile ? <div className="record-cards space-y-3" data-testid="prompt-events-mobile">
          {props.events.length > 0 ? <div className="surface-subcard flex items-center justify-between gap-2 px-3 py-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium surface-muted">
              <input type="checkbox" checked={allSelected} aria-label={t('admin.promptAudit.events.selectAll')} onChange={toggleAll} />
              <span>{t('admin.promptAudit.events.selectAll')}</span>
            </label>
            {props.selectedIds.length > 0 ? <span className="badge badge-primary">{t('admin.promptAudit.events.selectedCount', { count: props.selectedIds.length })}</span> : null}
          </div> : null}
          {props.loading ? <div className="surface-card rounded-xl p-6 text-center text-sm surface-muted" aria-busy="true">{t('common.loading')}</div>
            : props.events.length === 0 ? <div className="surface-card rounded-xl p-6 text-center text-sm surface-muted">{t('admin.promptAudit.events.empty')}</div>
            : props.events.map((event) => (<div className="surface-card rounded-xl p-3.5" data-test={`event-${event.id}`} key={event.id}>
              <div className="record-card-fields space-y-3">
                <div className="record-card-primary flex items-start justify-between gap-3">
                  <label className="flex min-w-0 items-center gap-2">
                    <input type="checkbox"
                      checked={props.selectedIds.includes(event.id)}
                      aria-label={t('admin.promptAudit.events.selectEvent', { id: event.id })}
                      onChange={() => toggleOne(event.id)} />
                    <span className="text-xs tabular-nums surface-muted">{formatDate(event.created_at)}</span>
                  </label>
                  <span className={cls("shrink-0 rounded-md px-2 py-0.5 text-xs font-medium", decisionClass(event.decision))}>{formatDecisionRisk(event.decision, event.risk_level)}</span>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <span className="text-xs font-medium surface-muted">{t('admin.promptAudit.events.clientIp')}</span>
                  <div className="min-w-0 text-right">
                    {event.snapshot.client_ip ? <button className="break-all font-mono text-xs text-primary-600 hover:underline dark:text-primary-300 surface-control"
                      type="button"
                      title={t('admin.promptAudit.events.filterByIp', { ip: event.snapshot.client_ip })}
                      aria-label={t('admin.promptAudit.events.filterByIp', { ip: event.snapshot.client_ip })}
                      onClick={() => filterByIP(event.snapshot.client_ip)}>{event.snapshot.client_ip}</button> : <span>—</span>}
                  </div>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <span className="text-xs font-medium surface-muted">{t('admin.promptAudit.events.group')}</span>
                  <span className="break-words text-right text-sm surface-muted">{event.snapshot.group_name || '—'}</span>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <span className="text-xs font-medium surface-muted">{t('admin.promptAudit.events.route')}</span>
                  <div className="min-w-0 text-right">
                    <p className="break-all text-sm font-medium text-gray-900 dark:text-white">{event.snapshot.endpoint}</p>
                    <p className="mt-0.5 break-all text-xs surface-muted">
                      {event.snapshot.model}
                      {" · "}
                      {event.snapshot.protocol}
                      {" · "}
                      {event.snapshot.stage || 'http'}
                    </p>
                  </div>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <span className="text-xs font-medium surface-muted">{t('admin.promptAudit.events.result')}</span>
                  <p className="min-w-0 break-words text-right text-xs surface-muted">{formatCategories(event.categories)}</p>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <span className="text-xs font-medium surface-muted">{t('admin.promptAudit.events.durations')}</span>
                  <div className="min-w-0 text-right text-xs surface-muted">
                    <p>{t('admin.promptAudit.events.queueDelay')}{" · "}{formatDuration(event.queue_delay_ms)}</p>
                    <p className="mt-1">{t('admin.promptAudit.events.auditLatency')}{" · "}{formatDuration(event.latency_ms)}</p>
                    <p className="mt-1 surface-muted">{formatMode(event.execution_mode)}</p>
                  </div>
                </div>
                <div className="space-y-1 border-t border-[var(--surface-edge)] pt-3">
                  <CopyLine label={t('admin.promptAudit.events.user')} value={event.snapshot.username} />
                  <CopyLine label={t('admin.promptAudit.events.email')} value={event.snapshot.user_email} />
                  <CopyLine label={t('admin.promptAudit.events.apiKey')} value={event.snapshot.api_key_name} />
                </div>
                {event.snapshot.redacted_preview ? <div className="rounded-lg surface-inset p-2.5 text-xs leading-relaxed surface-muted">
                  <div className="mb-1 font-medium">{t('admin.promptAudit.events.preview')}</div>
                  <p className="line-clamp-3 break-words">{event.snapshot.redacted_preview}</p>
                </div> : null}
                <div className="record-card-actions flex flex-wrap items-center justify-end gap-1 border-t border-[var(--surface-edge)] pt-3">
                  <button className="btn btn-ghost btn-sm" type="button" onClick={() => emit('view', event.id)}>{t('common.view')}</button>
                  <button className="btn btn-ghost btn-sm text-red-600" type="button" onClick={() => emit('delete', event.id)}>{t('common.delete')}</button>
                </div>
              </div>
            </div>))}
        </div> : headerGeometry ? <div className="static-table-frame" style={headerGeometry.frame}>
          <div className="static-table-header-rail" ref={railRef} style={{ marginLeft: headerGeometry.left, width: headerGeometry.width }}>
            <table role="presentation" className="min-w-[1420px] w-full text-left text-sm static-table-header-table" style={{ width: headerGeometry.tableWidth }}>
              <colgroup>{headerGeometry.columns.map((width: number, index: number) => <col key={index} style={{ width }} />)}</colgroup>
              {eventTableHead(false)}
            </table>
          </div>
          <div ref={viewportRef} className="surface-subcard record-table-scroll workspace-table-viewport overflow-x-auto"
            data-test="event-table-scroll" data-static-table-body-viewport>
            <table ref={tableRef} className="record-table min-w-[1420px] w-full text-left text-sm static-table-source"
              style={sty({ '--static-table-head-height': `${headerGeometry.height}px` })}>
              {eventTableHead(true)}
              <tbody className="divide-y divide-[var(--surface-edge)]">
                {props.loading ? <tr>
                  <td className="px-4 py-12 text-center surface-muted" colSpan={10} aria-busy="true">{t('common.loading')}</td>
                </tr> : props.events.length === 0 ? <tr>
                  <td className="px-4 py-12 text-center surface-muted" colSpan={10}>{t('admin.promptAudit.events.empty')}</td>
                </tr> : props.events.map((event) => (<tr className="align-top hover:surface-hover" data-test={`event-${event.id}`} key={event.id}>
                  <td className="px-3 py-3">
                    <input type="checkbox"
                      checked={props.selectedIds.includes(event.id)}
                      aria-label={t('admin.promptAudit.events.selectEvent', { id: event.id })}
                      onChange={() => toggleOne(event.id)} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs surface-muted">{formatDate(event.created_at)}</td>
                  <td className="px-3 py-3">
                    {event.snapshot.client_ip ? <button className="font-mono text-xs text-primary-600 hover:underline dark:text-primary-300 surface-control"
                      type="button"
                      title={t('admin.promptAudit.events.filterByIp', { ip: event.snapshot.client_ip })}
                      aria-label={t('admin.promptAudit.events.filterByIp', { ip: event.snapshot.client_ip })}
                      onClick={() => filterByIP(event.snapshot.client_ip)}>{event.snapshot.client_ip}</button> : <span>—</span>}
                  </td>
                  <td className="px-3 py-3">
                    <CopyLine label={t('admin.promptAudit.events.user')} value={event.snapshot.username} />
                    <CopyLine label={t('admin.promptAudit.events.email')} value={event.snapshot.user_email} />
                    <CopyLine label={t('admin.promptAudit.events.apiKey')} value={event.snapshot.api_key_name} />
                  </td>
                  <td className="px-3 py-3 surface-muted">{event.snapshot.group_name || '—'}</td>
                  <td className="px-3 py-3">
                    <p className="font-medium text-gray-900 dark:text-white">{event.snapshot.endpoint}</p>
                    <p className="mt-1 text-xs surface-muted">
                      {event.snapshot.model}
                      {" · "}
                      {event.snapshot.protocol}
                      {" · "}
                      {event.snapshot.stage || 'http'}
                    </p>
                  </td>
                  <td className="px-3 py-3">
                    <span className={cls("rounded-md px-2 py-0.5 text-xs font-medium", decisionClass(event.decision))}>{formatDecisionRisk(event.decision, event.risk_level)}</span>
                    <p className="mt-2 max-w-48 truncate text-xs surface-muted" title={formatCategories(event.categories)}>{formatCategories(event.categories)}</p>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs surface-muted">
                    <p>{t('admin.promptAudit.events.queueDelay')}{" · "}{formatDuration(event.queue_delay_ms)}</p>
                    <p className="mt-1">{t('admin.promptAudit.events.auditLatency')}{" · "}{formatDuration(event.latency_ms)}</p>
                    <p className="mt-1 surface-muted">{formatMode(event.execution_mode)}</p>
                  </td>
                  <td className="max-w-xs px-3 py-3">
                    <p className="line-clamp-2 break-words surface-muted">{event.snapshot.redacted_preview || '—'}</p>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right">
                    <button className="btn btn-ghost btn-sm" type="button" onClick={() => emit('view', event.id)}>{t('common.view')}</button>
                    <button className="btn btn-ghost btn-sm text-red-600" type="button" onClick={() => emit('delete', event.id)}>{t('common.delete')}</button>
                  </td>
                </tr>))}
              </tbody>
            </table>
          </div>
        </div> : <div ref={viewportRef} className="surface-subcard record-table-scroll workspace-table-viewport overflow-x-auto"
          data-test="event-table-scroll">
          <table ref={tableRef} className="record-table min-w-[1420px] w-full text-left text-sm">
            {eventTableHead(false)}
            <tbody className="divide-y divide-[var(--surface-edge)]">
              {props.loading ? <tr>
                <td className="px-4 py-12 text-center surface-muted" colSpan={10} aria-busy="true">{t('common.loading')}</td>
              </tr> : props.events.length === 0 ? <tr>
                <td className="px-4 py-12 text-center surface-muted" colSpan={10}>{t('admin.promptAudit.events.empty')}</td>
              </tr> : props.events.map((event) => (<tr className="align-top hover:surface-hover" data-test={`event-${event.id}`} key={event.id}>
                <td className="px-3 py-3">
                  <input type="checkbox"
                    checked={props.selectedIds.includes(event.id)}
                    aria-label={t('admin.promptAudit.events.selectEvent', { id: event.id })}
                    onChange={() => toggleOne(event.id)} />
                </td>
                <td className="whitespace-nowrap px-3 py-3 text-xs surface-muted">{formatDate(event.created_at)}</td>
                <td className="px-3 py-3">
                  {event.snapshot.client_ip ? <button className="font-mono text-xs text-primary-600 hover:underline dark:text-primary-300 surface-control"
                    type="button"
                    title={t('admin.promptAudit.events.filterByIp', { ip: event.snapshot.client_ip })}
                    aria-label={t('admin.promptAudit.events.filterByIp', { ip: event.snapshot.client_ip })}
                    onClick={() => filterByIP(event.snapshot.client_ip)}>{event.snapshot.client_ip}</button> : <span>—</span>}
                </td>
                <td className="px-3 py-3">
                  <CopyLine label={t('admin.promptAudit.events.user')} value={event.snapshot.username} />
                  <CopyLine label={t('admin.promptAudit.events.email')} value={event.snapshot.user_email} />
                  <CopyLine label={t('admin.promptAudit.events.apiKey')} value={event.snapshot.api_key_name} />
                </td>
                <td className="px-3 py-3 surface-muted">{event.snapshot.group_name || '—'}</td>
                <td className="px-3 py-3">
                  <p className="font-medium text-gray-900 dark:text-white">{event.snapshot.endpoint}</p>
                  <p className="mt-1 text-xs surface-muted">
                    {event.snapshot.model}
                    {" · "}
                    {event.snapshot.protocol}
                    {" · "}
                    {event.snapshot.stage || 'http'}
                  </p>
                </td>
                <td className="px-3 py-3">
                  <span className={cls("rounded-md px-2 py-0.5 text-xs font-medium", decisionClass(event.decision))}>{formatDecisionRisk(event.decision, event.risk_level)}</span>
                  <p className="mt-2 max-w-48 truncate text-xs surface-muted" title={formatCategories(event.categories)}>{formatCategories(event.categories)}</p>
                </td>
                <td className="whitespace-nowrap px-3 py-3 text-xs surface-muted">
                  <p>{t('admin.promptAudit.events.queueDelay')}{" · "}{formatDuration(event.queue_delay_ms)}</p>
                  <p className="mt-1">{t('admin.promptAudit.events.auditLatency')}{" · "}{formatDuration(event.latency_ms)}</p>
                  <p className="mt-1 surface-muted">{formatMode(event.execution_mode)}</p>
                </td>
                <td className="max-w-xs px-3 py-3">
                  <p className="line-clamp-2 break-words surface-muted">{event.snapshot.redacted_preview || '—'}</p>
                </td>
                <td className="whitespace-nowrap px-3 py-3 text-right">
                  <button className="btn btn-ghost btn-sm" type="button" onClick={() => emit('view', event.id)}>{t('common.view')}</button>
                  <button className="btn btn-ghost btn-sm text-red-600" type="button" onClick={() => emit('delete', event.id)}>{t('common.delete')}</button>
                </td>
              </tr>))}
            </tbody>
          </table>
        </div>}
        <Pagination className="event-pagination workspace-fixed"
          total={props.total}
          page={props.page}
          pageSize={props.pageSize}
          onPageChange={($event: number) => emit('page', $event)}
          onPageSizeChange={($event: number) => emit('page-size', $event)} />
      </section>
    </>
  )
}

// Local legacy render-functions (FilterInput / CopyLine) ported as React components.
function FilterInput({ label, modelValue, type = 'text', onUpdateModelValue }: {
  label: string; modelValue?: string; type?: string
  onUpdateModelValue?: (value: string) => void
}) {
  return <label className="filter-field text-xs surface-muted">
    <span className="input-label">{label}</span>
    <input
      className="input"
      value={modelValue ?? ''}
      type={type}
      aria-label={label}
      onChange={event => { onUpdateModelValue?.(event.target.value) }}
    />
  </label>
}

function CopyLine({ label, value = '' }: { label: string; value?: string }) {
  const { t } = useTranslation()
  return <div className="flex max-w-60 items-center gap-1 text-xs">
    <span className="min-w-20 flex-none whitespace-nowrap surface-muted">{label}</span>
    <span className="min-w-0 flex-1 truncate text-gray-800 dark:text-dark-100">{value || '—'}</span>
    {value ? <button type="button" className="text-primary-600 hover:underline" aria-label={`${t('common.copy')} ${label}`} onClick={() => { void navigator.clipboard?.writeText(value) }}>{t('common.copy')}</button> : null}
  </div>
}
