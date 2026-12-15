// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/features/prompt-audit/components/FilterDeleteDialog.vue
import { useSetup, ref, reactive, computed, watch, useI18n, vFor, toNumber, looseEq } from '@/lib/vueCompat'
import { Fragment } from 'react'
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
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
    const { t, locale } = useI18n()

    const preset = ref<DeleteRangePreset>('7d')
    const local = reactive<PromptEventFilters>(emptyEventFilters())

    watch(
      () => props.show,
      (visible) => {
        if (!visible) return
        const initial = cloneData(props.initialFilters)
        // Only inherit an explicit list-filter range; otherwise default to the
        // seven-day preset so a careless click can never target everything.
        preset.value = hasExplicitDeleteRange(initial) ? 'custom' : '7d'
        Object.assign(local, initial)
      },
      { immediate: true },
    )

    const canPreview = computed(() => preset.value !== 'custom' || hasExplicitDeleteRange(local))

    // One-click flow: a valid criteria selection is enough to confirm — the parent
    // mints the server-side confirmation token on the fly. The button stays
    // disabled only when the range is invalid, work is in flight, or a fresh
    // preview already proved there is nothing to delete.
    const confirmDisabled = computed(
      () => !canPreview.value || props.previewing || props.deleting || (props.preview !== null && props.preview.matched_count === 0),
    )
    const confirmDisabledReason = computed(() => {
      if (props.previewing || props.deleting) return ''
      if (!canPreview.value) return 'admin.promptAudit.events.filterDeleteConfirmInvalidRange'
      if (props.preview && props.preview.matched_count === 0) return 'admin.promptAudit.events.filterDeleteConfirmNoMatches'
      return ''
    })

    function criteriaChanged() {
      emit('criteria-change')
    }
    function requestPreview() {
      if (!canPreview.value) return
      emit('preview', resolveDeleteRangeFilters(local, preset.value))
    }
    function requestConfirm() {
      if (confirmDisabled.value) return
      emit('confirm', resolveDeleteRangeFilters(local, preset.value))
    }
    function formatDate(value: string): string {
      return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(value))
    }

    return { t, requestPreview, requestConfirm, criteriaChanged, local, formatDate, confirmDisabledReason, canPreview, confirmDisabled, preset }
  }, props)
  const { t, requestPreview, requestConfirm, criteriaChanged, local, formatDate, confirmDisabledReason, canPreview, confirmDisabled, preset } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.promptAudit.events.filterDeleteDialogTitle')}
              width="wide"
              onClose={($event: any) => $emit('close')}
              footer={<Fragment><div className="flex flex-wrap items-center justify-end gap-3">
                  {confirmDisabledReason.value ? <p className="mr-auto text-xs surface-muted" data-test="confirm-disabled-reason">{t(confirmDisabledReason.value)}</p> : null}
                  <button className="btn btn-secondary" type="button" onClick={($event: any) => $emit('close')}>{t('common.cancel')}</button>
                  <button className="btn btn-secondary"
                    type="button"
                    disabled={!canPreview.value || props.previewing || props.deleting}
                    data-test="run-delete-preview"
                    onClick={requestPreview}>
                    {props.previewing ? t('admin.promptAudit.events.filterDeletePreviewing') : t('admin.promptAudit.events.filterDeletePreviewAction')}
                  </button>
                  <button className="btn btn-danger"
                    type="button"
                    disabled={confirmDisabled.value}
                    title={confirmDisabledReason.value ? t(confirmDisabledReason.value) : undefined}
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
                    {vFor(DELETE_RANGE_PRESETS, (option) => (<label className="cursor-pointer" key={option.id}>
                        <input className="peer sr-only"
                          type="radio"
                          name="prompt-delete-range"
                          value={option.id}
                          data-test={`range-preset-${option.id}`}
                          checked={looseEq(preset.value, option.id)}
                          onChange={() => { preset.value = option.id; criteriaChanged() }} />
                        <span className="inline-flex items-center rounded-lg border border-[var(--surface-edge)] px-3 py-1.5 text-xs font-medium transition-colors peer-checked:border-red-500 peer-checked:bg-red-50 peer-checked:text-red-700 peer-focus-visible:ring-2 peer-focus-visible:ring-red-500/30 dark:peer-checked:bg-red-950/40 dark:peer-checked:text-red-300 surface-muted">{t(`admin.promptAudit.events.timePresets.${option.id}`)}</span>
                      </label>))}
                  </div>
                  <p className="mt-2 text-xs surface-muted">{t('admin.promptAudit.events.filterTimeRangeHint')}</p>
                  {preset.value === 'custom' ? <div className="mt-3 grid gap-3 sm:grid-cols-2" data-test="custom-range">
                      <label className="text-xs surface-muted">
                        <span>{t('admin.promptAudit.events.startAt')}</span>
                        <DateTimePicker className="input mt-1 w-full"
                          type="datetime-local"
                          aria-label={t('admin.promptAudit.events.startAt')}
                          onChange={criteriaChanged}
                          value={local.start_at}
                          onChange={(v: any) => { local.start_at = v }} />
                      </label>
                      <label className="text-xs surface-muted">
                        <span>{t('admin.promptAudit.events.endAt')}</span>
                        <DateTimePicker className="input mt-1 w-full"
                          type="datetime-local"
                          aria-label={t('admin.promptAudit.events.endAt')}
                          onChange={criteriaChanged}
                          value={local.end_at}
                          onChange={(v: any) => { local.end_at = v }} />
                      </label>
                      {!canPreview.value ? <p className="text-xs text-red-600 dark:text-red-400 sm:col-span-2">{t('admin.promptAudit.events.customRangeInvalid')}</p> : null}
                    </div> : null}
                </fieldset>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs surface-muted">
                    <span>{t('admin.promptAudit.events.decision')}</span>
                    <Select className="mt-1 w-full"
                      aria-label={t('admin.promptAudit.events.decision')}
                      data-test="delete-decision"
                      onChange={criteriaChanged}
                      searchable={false}
                      options={[{ value: '', label: t('common.all') }, { value: 'pass', label: t('admin.promptAudit.decisions.pass') }, { value: 'flag', label: t('admin.promptAudit.decisions.flag') }, { value: 'critical', label: t('admin.promptAudit.decisions.critical') }]}
                      value={local.decision}
                      onChange={(v: any) => { local.decision = v }} />
                  </label>
                  <label className="text-xs surface-muted">
                    <span>{t('admin.promptAudit.events.risk')}</span>
                    <Select className="mt-1 w-full"
                      aria-label={t('admin.promptAudit.events.risk')}
                      data-test="delete-risk"
                      onChange={criteriaChanged}
                      searchable={false}
                      options={[{ value: '', label: t('common.all') }, { value: 'low', label: t('admin.promptAudit.riskLevels.low') }, { value: 'medium', label: t('admin.promptAudit.riskLevels.medium') }, { value: 'high', label: t('admin.promptAudit.riskLevels.high') }, { value: 'critical', label: t('admin.promptAudit.riskLevels.critical') }]}
                      value={local.risk_level}
                      onChange={(v: any) => { local.risk_level = v }} />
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
                        onInput={criteriaChanged}
                        value={local.endpoint ?? ''}
                        onChange={($event: any) => { local.endpoint = $event.target.value }} />
                    </label>
                    <label className="text-xs surface-muted">
                      <span>{t('admin.promptAudit.events.keyword')}</span>
                      <input className="input mt-1 w-full"
                        type="text"
                        aria-label={t('admin.promptAudit.events.keyword')}
                        onInput={criteriaChanged}
                        value={local.keyword ?? ''}
                        onChange={($event: any) => { local.keyword = $event.target.value }} />
                    </label>
                    <label className="text-xs surface-muted">
                      <span>{t('admin.promptAudit.events.groupId')}</span>
                      <input className="input mt-1 w-full"
                        type="number"
                        aria-label={t('admin.promptAudit.events.groupId')}
                        onInput={criteriaChanged}
                        value={local.group_id ?? ''}
                        onChange={($event: any) => { local.group_id = toNumber($event.target.value) }} />
                    </label>
                    <label className="text-xs surface-muted">
                      <span>{t('admin.promptAudit.events.userId')}</span>
                      <input className="input mt-1 w-full"
                        type="number"
                        aria-label={t('admin.promptAudit.events.userId')}
                        onInput={criteriaChanged}
                        value={local.user_id ?? ''}
                        onChange={($event: any) => { local.user_id = toNumber($event.target.value) }} />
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
