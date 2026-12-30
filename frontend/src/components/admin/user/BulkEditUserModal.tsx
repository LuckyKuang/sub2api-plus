/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { adminAPI } from '@/api/admin'
import { extractApiErrorMessage } from '@/utils/apiError'
import type { BatchUpdateUserLimitsRequest } from '@/api/admin/users'
import { useAppStore } from '@/stores/app'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Toggle } from '@/components/common/Toggle'

interface Props {
  show: boolean
  selectedIds: number[]

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

const MAX_BATCH_USER_IDS = 500

const parseLimit = (value: string | number): number | null | undefined => {
  const trimmed = String(value).trim()
  if (!trimmed) return undefined
  const parsed = Number(trimmed)
  if (!Number.isInteger(parsed) || parsed < 0) return null
  return parsed
}

export default function BulkEditUserModal(props: Props) {
  const { t } = useTranslation()
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const [enableConcurrency, setEnableConcurrency] = useState(false)
  const [enableRPMLimit, setEnableRPMLimit] = useState(false)
  const [concurrencyValue, setConcurrencyValue] = useState<string | number>('')
  const [rpmLimitValue, setRpmLimitValue] = useState<string | number>('')
  const [submitting, setSubmitting] = useState(false)

  const parsedConcurrency = enableConcurrency ? parseLimit(concurrencyValue) : undefined
  const parsedRPMLimit = enableRPMLimit ? parseLimit(rpmLimitValue) : undefined
  const hasInvalidValue = parsedConcurrency === null || parsedRPMLimit === null
  const hasUpdate = (parsedConcurrency !== undefined && parsedConcurrency !== null)
    || (parsedRPMLimit !== undefined && parsedRPMLimit !== null)
  const selectionTooLarge = props.selectedIds.length > MAX_BATCH_USER_IDS
  const canSubmit = props.selectedIds.length > 0
    && !selectionTooLarge
    && hasUpdate
    && !hasInvalidValue
    && !submitting

  useEffect(() => {
    if (!props.show) return
    setEnableConcurrency(false)
    setEnableRPMLimit(false)
    setConcurrencyValue('')
    setRpmLimitValue('')
    setSubmitting(false)
  }, [props.show])

  const handleSubmit = async () => {
    if (!canSubmit) return

    const request: BatchUpdateUserLimitsRequest = {
      user_ids: [...props.selectedIds],
      all: false
    }
    const fields: string[] = []
    if (parsedConcurrency !== undefined && parsedConcurrency !== null) {
      request.concurrency = parsedConcurrency
      fields.push(
        t('admin.users.bulkLimits.concurrencyValue', { value: parsedConcurrency })
      )
    }
    if (parsedRPMLimit !== undefined && parsedRPMLimit !== null) {
      request.rpm_limit = parsedRPMLimit
      fields.push(
        parsedRPMLimit === 0
          ? t('admin.users.bulkLimits.rpmUnlimitedValue')
          : t('admin.users.bulkLimits.rpmValue', { value: parsedRPMLimit })
      )
    }

    const confirmed = window.confirm(
      t('admin.users.bulkLimits.confirm', {
        count: props.selectedIds.length,
        fields: fields.join(', ')
      })
    )
    if (!confirmed) return

    setSubmitting(true)
    try {
      const result = await adminAPI.users.batchUpdateLimits(request)
      useAppStore.getState().showSuccess(
        t('admin.users.bulkLimits.success', { count: result.affected })
      )
      emit('success', result.affected)
      emit('close')
    } catch (error: any) {
      useAppStore.getState().showError(
        extractApiErrorMessage(error, t('admin.users.bulkLimits.failed'))
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <BaseDialog open={props.show}
        title={t('admin.users.bulkLimits.title')}
        width="normal"
        onClose={() => emit('close')}
        footer={<Fragment><div className="flex justify-end gap-3">
          <button className="btn btn-secondary" type="button" onClick={() => emit('close')}>{t('common.cancel')}</button>
          <button className="btn btn-primary"
            type="submit"
            form="bulk-edit-user-limits-form"
            disabled={!canSubmit}
            data-test="submit">
            {submitting ? t('admin.users.bulkLimits.applying') : t('admin.users.bulkLimits.apply')}
          </button>
        </div></Fragment>}>
        <form className="space-y-5"
          id="bulk-edit-user-limits-form"
          onSubmit={($event: any) => { $event.preventDefault(); handleSubmit() }}>
          <p className="text-sm font-medium surface-muted">{t('admin.users.bulkLimits.selectedCount', { count: props.selectedIds.length })}</p>
          <div className="divide-y divide-[var(--surface-edge)] border-y border-[var(--surface-edge)]">
            <div className="space-y-3 py-4">
              <div className="flex items-center justify-between gap-4">
                <label className="input-label mb-0" htmlFor="bulk-concurrency">{t('admin.users.columns.concurrency')}</label>
                <Toggle aria-label={t('admin.users.bulkLimits.enableConcurrency')}
                  data-test="enable-concurrency"
                  modelValue={enableConcurrency}
                  onChange={(v: any) => setEnableConcurrency(v)} />
              </div>
              {enableConcurrency ? <input className="input"
                id="bulk-concurrency"
                type="number"
                min="0"
                step="1"
                data-test="concurrency-input"
                value={concurrencyValue ?? ''}
                onChange={($event: any) => setConcurrencyValue(Number($event.target.value))} /> : null}
            </div>
            <div className="space-y-3 py-4">
              <div className="flex items-center justify-between gap-4">
                <label className="input-label mb-0" htmlFor="bulk-rpm-limit">{t('admin.users.form.rpmLimit')}</label>
                <Toggle aria-label={t('admin.users.bulkLimits.enableRPMLimit')}
                  data-test="enable-rpm-limit"
                  modelValue={enableRPMLimit}
                  onChange={(v: any) => setEnableRPMLimit(v)} />
              </div>
              {enableRPMLimit ? <div>
                <input className="input"
                  id="bulk-rpm-limit"
                  type="number"
                  min="0"
                  step="1"
                  data-test="rpm-limit-input"
                  value={rpmLimitValue ?? ''}
                  onChange={($event: any) => setRpmLimitValue(Number($event.target.value))} />
                {parsedRPMLimit === 0 ? <p className="input-hint">{t('admin.users.bulkLimits.unlimited')}</p> : null}
              </div> : null}
            </div>
          </div>
          {hasInvalidValue ? <p className="text-sm text-red-600 dark:text-red-400">{t('admin.users.bulkLimits.nonNegativeInteger')}</p> : null}
          {selectionTooLarge ? <p className="text-sm text-red-600 dark:text-red-400">{t('admin.users.bulkLimits.selectionLimit', { max: MAX_BATCH_USER_IDS })}</p> : null}
        </form>
      </BaseDialog>
    </>
  )
}
