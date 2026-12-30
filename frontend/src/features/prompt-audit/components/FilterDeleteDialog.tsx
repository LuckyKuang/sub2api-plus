/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PromptDeletePreview, PromptEventFilters } from '../types'
import {
  DELETE_RANGE_PRESETS,
  cloneData,
  emptyEventFilters,
  hasExplicitDeleteRange,
  resolveDeleteRangeFilters,
  type DeleteRangePreset,
} from '../viewModel'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { Select } from '@/components/common/Select'

interface Props {
  show: boolean
  initialFilters: PromptEventFilters
  preview: PromptDeletePreview | null
  previewing: boolean
  deleting: boolean

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function FilterDeleteDialog(props: Props) {
  const { t, i18n } = useTranslation()
  const locale = i18n?.resolvedLanguage || i18n?.language || 'en'
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const [preset, setPreset] = useState<DeleteRangePreset>('7d')
  const [local, setLocal] = useState<PromptEventFilters>(emptyEventFilters)

  useEffect(() => {
    if (!props.show) return
    const initial = cloneData(propsRef.current.initialFilters)
    // Only inherit an explicit list-filter range; otherwise default to the
    // seven-day preset so a careless click can never target everything.
    setPreset(hasExplicitDeleteRange(initial) ? 'custom' : '7d')
    setLocal(initial)
  }, [props.show])

  const canPreview = preset !== 'custom' || hasExplicitDeleteRange(local)

  // One-click flow: a valid criteria selection is enough to confirm — the parent
  // mints the server-side confirmation token on the fly. The button stays
  // disabled only when the range is invalid, work is in flight, or a fresh
  // preview already proved there is nothing to delete.
  const confirmDisabled = !canPreview || props.previewing || props.deleting || (props.preview !== null && props.preview.matched_count === 0)
  const confirmDisabledReason = (() => {
    if (props.previewing || props.deleting) return ''
    if (!canPreview) return 'admin.promptAudit.events.filterDeleteConfirmInvalidRange'
    if (props.preview && props.preview.matched_count === 0) return 'admin.promptAudit.events.filterDeleteConfirmNoMatches'
    return ''
  })()

  function updateLocal(patch: Partial<PromptEventFilters>) {
    setLocal(prev => ({ ...prev, ...patch }))
  }
  function criteriaChanged() {
    emit('criteria-change')
  }
  function requestPreview() {
    if (!canPreview) return
    emit('preview', resolveDeleteRangeFilters(local, preset))
  }
  function requestConfirm() {
    if (confirmDisabled) return
    emit('confirm', resolveDeleteRangeFilters(local, preset))
  }
  function formatDate(value: string): string {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(value))
  }

  return (
    <>
      <BaseDialog open={props.show}
        title={t('admin.promptAudit.events.filterDeleteDialogTitle')}
        width="wide"
        onClose={() => emit('close')}
        footer={<Fragment><div className="flex flex-wrap items-center justify-end gap-3">
          {confirmDisabledReason ? <p className="mr-auto text-xs surface-muted" data-test="confirm-disabled-reason">{t(confirmDisabledReason)}</p> : null}
          <button className="btn btn-secondary" type="button" onClick={() => emit('close')}>{t('common.cancel')}</button>
          <button className="btn btn-secondary"
            type="button"
            disabled={!canPreview || props.previewing || props.deleting}
            data-test="run-delete-preview"
            onClick={requestPreview}>
            {props.previewing ? t('admin.promptAudit.events.filterDeletePreviewing') : t('admin.promptAudit.events.filterDeletePreviewAction')}
          </button>
          <button className="btn btn-danger"
            type="button"
            disabled={confirmDisabled}
            title={confirmDisabledReason ? t(confirmDisabledReason) : undefined}
            data-test="confirm-filter-delete"
            onClick={requestConfirm}>
            {props.deleting ? t('common.submitting') : t('admin.promptAudit.events.confirmFilterDelete')}
          </button>
        </div></Fragment>}>
        <div className="space-y-5 text-sm">
          <p className="surface-muted">{t('admin.promptAudit.events.filterDeleteDialogDesc')}</p>
          <fieldset>
            <legend className="text-xs font-medium surface-muted">{t('admin.promptAudit.events.filterTimeRange')}</legend>
            <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label={t('admin.promptAudit.events.filterTimeRange')}>
              {[...DELETE_RANGE_PRESETS].map((option) => (<label className="cursor-pointer" key={option.id}>
                <input className="peer sr-only"
                  type="radio"
                  name="prompt-delete-range"
                  value={option.id}
                  data-test={`range-preset-${option.id}`}
                  checked={preset === option.id}
                  onChange={() => { setPreset(option.id); criteriaChanged() }} />
                <span className="inline-flex items-center rounded-lg border border-[var(--surface-edge)] px-3 py-1.5 text-xs font-medium transition-colors peer-checked:border-red-500 peer-checked:bg-red-50 peer-checked:text-red-700 peer-focus-visible:ring-2 peer-focus-visible:ring-red-500/30 dark:peer-checked:bg-red-950/40 dark:peer-checked:text-red-300 surface-muted">{t(`admin.promptAudit.events.timePresets.${option.id}`)}</span>
              </label>))}
            </div>
            <p className="mt-2 text-xs surface-muted">{t('admin.promptAudit.events.filterTimeRangeHint')}</p>
            {preset === 'custom' ? <div className="mt-3 grid gap-3 sm:grid-cols-2" data-test="custom-range">
              <label className="text-xs surface-muted">
                <span>{t('admin.promptAudit.events.startAt')}</span>
                <DateTimePicker className="input mt-1 w-full"
                  type="datetime-local"
                  aria-label={t('admin.promptAudit.events.startAt')}
                  value={local.start_at}
                  onChange={(v: any) => { updateLocal({ start_at: v }); criteriaChanged() }} />
              </label>
              <label className="text-xs surface-muted">
                <span>{t('admin.promptAudit.events.endAt')}</span>
                <DateTimePicker className="input mt-1 w-full"
                  type="datetime-local"
                  aria-label={t('admin.promptAudit.events.endAt')}
                  value={local.end_at}
                  onChange={(v: any) => { updateLocal({ end_at: v }); criteriaChanged() }} />
              </label>
              {!canPreview ? <p className="text-xs text-red-600 dark:text-red-400 sm:col-span-2">{t('admin.promptAudit.events.customRangeInvalid')}</p> : null}
            </div> : null}
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs surface-muted">
              <span>{t('admin.promptAudit.events.decision')}</span>
              <Select className="mt-1 w-full"
                options={[{ value: '', label: t('common.all') }, { value: 'pass', label: t('admin.promptAudit.decisions.pass') }, { value: 'flag', label: t('admin.promptAudit.decisions.flag') }, { value: 'critical', label: t('admin.promptAudit.decisions.critical') }]}
                searchable={false}
                aria-label={t('admin.promptAudit.events.decision')}
                data-test="delete-decision"
                value={local.decision}
                onChange={(v: any) => { updateLocal({ decision: v }); criteriaChanged() }} />
            </label>
            <label className="text-xs surface-muted">
              <span>{t('admin.promptAudit.events.risk')}</span>
              <Select className="mt-1 w-full"
                options={[{ value: '', label: t('common.all') }, { value: 'low', label: t('admin.promptAudit.riskLevels.low') }, { value: 'medium', label: t('admin.promptAudit.riskLevels.medium') }, { value: 'high', label: t('admin.promptAudit.riskLevels.high') }, { value: 'critical', label: t('admin.promptAudit.riskLevels.critical') }]}
                searchable={false}
                aria-label={t('admin.promptAudit.events.risk')}
                data-test="delete-risk"
                value={local.risk_level}
                onChange={(v: any) => { updateLocal({ risk_level: v }); criteriaChanged() }} />
            </label>
          </div>
          <details className="rounded-lg border border-[var(--surface-edge)] px-4 py-3" data-test="more-conditions">
            <summary className="cursor-pointer select-none text-xs font-medium surface-muted">{t('admin.promptAudit.events.moreConditions')}</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-xs surface-muted">
                <span>{t('admin.promptAudit.events.endpoint')}</span>
                <input className="input mt-1 w-full"
                  type="text"
                  aria-label={t('admin.promptAudit.events.endpoint')}
                  value={local.endpoint ?? ''}
                  onChange={($event: any) => { updateLocal({ endpoint: $event.target.value }); criteriaChanged() }} />
              </label>
              <label className="text-xs surface-muted">
                <span>{t('admin.promptAudit.events.keyword')}</span>
                <input className="input mt-1 w-full"
                  type="text"
                  aria-label={t('admin.promptAudit.events.keyword')}
                  value={local.keyword ?? ''}
                  onChange={($event: any) => { updateLocal({ keyword: $event.target.value }); criteriaChanged() }} />
              </label>
              <label className="text-xs surface-muted">
                <span>{t('admin.promptAudit.events.groupId')}</span>
                <input className="input mt-1 w-full"
                  type="number"
                  aria-label={t('admin.promptAudit.events.groupId')}
                  value={local.group_id ?? ''}
                  onChange={($event: any) => { updateLocal({ group_id: $event.target.value }); criteriaChanged() }} />
              </label>
              <label className="text-xs surface-muted">
                <span>{t('admin.promptAudit.events.userId')}</span>
                <input className="input mt-1 w-full"
                  type="number"
                  aria-label={t('admin.promptAudit.events.userId')}
                  value={local.user_id ?? ''}
                  onChange={($event: any) => { updateLocal({ user_id: $event.target.value }); criteriaChanged() }} />
              </label>
            </div>
          </details>
          {props.preview ? <div className="rounded-lg border border-red-200 bg-red-50/60 px-4 py-3 dark:border-red-900/60 dark:bg-red-950/20"
            data-test="delete-preview-result">
            <p className="text-sm font-semibold text-red-700 dark:text-red-300">{t('admin.promptAudit.events.filterDeleteCount', { count: props.preview.matched_count })}</p>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs surface-muted">
              <dt>{t('admin.promptAudit.events.snapshotMax')}</dt>
              <dd>{props.preview.snapshot_max_id}</dd>
              <dt>Filter SHA-256</dt>
              <dd className="break-all font-mono">{props.preview.filter_hash}</dd>
              <dt>{t('admin.promptAudit.events.expiresAt')}</dt>
              <dd>{formatDate(props.preview.expires_at)}</dd>
            </dl>
            <p className="mt-2 rounded-lg bg-amber-50/[0.15] px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{t('admin.promptAudit.events.filterDeleteWarning')}</p>
          </div> : <p className="rounded-lg border border-dashed border-[var(--surface-edge)] px-4 py-3 text-xs surface-muted"
            data-test="delete-preview-empty">{t('admin.promptAudit.events.filterDeleteNeedPreview')}</p>}
        </div>
      </BaseDialog>
    </>
  )
}
