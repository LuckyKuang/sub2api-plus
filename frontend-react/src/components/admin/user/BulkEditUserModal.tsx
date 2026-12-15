/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars , react-hooks/rules-of-hooks, @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/admin/user/BulkEditUserModal.vue
import { useSetup, ref, computed, watch, useI18n, toNumber } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { adminAPI } from '@/api/admin'
import { extractApiErrorMessage } from '@/utils/apiError'
import type { BatchUpdateUserLimitsRequest } from '@/api/admin/users'
import { useAppStore } from '@/lib/vueCompatServices'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Toggle } from '@/components/common/Toggle'

interface Props {
  show: boolean
  selectedIds: number[]

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function BulkEditUserModal(props: Props) {
  const $s = useSetup((props: Props) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const appStore = useAppStore()
    const enableConcurrency = ref(false)
    const enableRPMLimit = ref(false)
    const concurrencyValue = ref<string | number>('')
    const rpmLimitValue = ref<string | number>('')
    const submitting = ref(false)
    const MAX_BATCH_USER_IDS = 500

    const parseLimit = (value: string | number): number | null | undefined => {
      const trimmed = String(value).trim()
      if (!trimmed) return undefined
      const parsed = Number(trimmed)
      if (!Number.isInteger(parsed) || parsed < 0) return null
      return parsed
    }

    const parsedConcurrency = computed(() =>
      enableConcurrency.value ? parseLimit(concurrencyValue.value) : undefined
    )
    const parsedRPMLimit = computed(() =>
      enableRPMLimit.value ? parseLimit(rpmLimitValue.value) : undefined
    )
    const hasInvalidValue = computed(() =>
      parsedConcurrency.value === null || parsedRPMLimit.value === null
    )
    const hasUpdate = computed(() =>
      (parsedConcurrency.value !== undefined && parsedConcurrency.value !== null)
      || (parsedRPMLimit.value !== undefined && parsedRPMLimit.value !== null)
    )
    const selectionTooLarge = computed(() => props.selectedIds.length > MAX_BATCH_USER_IDS)
    const canSubmit = computed(() =>
      props.selectedIds.length > 0
      && !selectionTooLarge.value
      && hasUpdate.value
      && !hasInvalidValue.value
      && !submitting.value
    )

    const reset = () => {
      enableConcurrency.value = false
      enableRPMLimit.value = false
      concurrencyValue.value = ''
      rpmLimitValue.value = ''
      submitting.value = false
    }

    watch(
      () => props.show,
      (show) => {
        if (show) reset()
      }
    )

    const handleSubmit = async () => {
      if (!canSubmit.value) return

      const request: BatchUpdateUserLimitsRequest = {
        user_ids: [...props.selectedIds],
        all: false
      }
      const fields: string[] = []
      if (parsedConcurrency.value !== undefined && parsedConcurrency.value !== null) {
        request.concurrency = parsedConcurrency.value
        fields.push(
          t('admin.users.bulkLimits.concurrencyValue', { value: parsedConcurrency.value })
        )
      }
      if (parsedRPMLimit.value !== undefined && parsedRPMLimit.value !== null) {
        request.rpm_limit = parsedRPMLimit.value
        fields.push(
          parsedRPMLimit.value === 0
            ? t('admin.users.bulkLimits.rpmUnlimitedValue')
            : t('admin.users.bulkLimits.rpmValue', { value: parsedRPMLimit.value })
        )
      }

      const confirmed = window.confirm(
        t('admin.users.bulkLimits.confirm', {
          count: props.selectedIds.length,
          fields: fields.join(', ')
        })
      )
      if (!confirmed) return

      submitting.value = true
      try {
        const result = await adminAPI.users.batchUpdateLimits(request)
        appStore.showSuccess(
          t('admin.users.bulkLimits.success', { count: result.affected })
        )
        emit('success', result.affected)
        emit('close')
      } catch (error: any) {
        appStore.showError(
          extractApiErrorMessage(error, t('admin.users.bulkLimits.failed'))
        )
      } finally {
        submitting.value = false
      }
    }

    return { t, emit, handleSubmit, MAX_BATCH_USER_IDS, canSubmit, submitting, enableConcurrency, concurrencyValue, enableRPMLimit, rpmLimitValue, parsedRPMLimit, hasInvalidValue, selectionTooLarge }
  }, props)
  const { t, emit, handleSubmit, MAX_BATCH_USER_IDS, canSubmit, submitting, enableConcurrency, concurrencyValue, enableRPMLimit, rpmLimitValue, parsedRPMLimit, hasInvalidValue, selectionTooLarge } = $s
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.users.bulkLimits.title')}
              width="normal"
              onClose={($event: any) => emit('close')}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" type="button" onClick={($event: any) => emit('close')}>{t('common.cancel')}</button>
                  <button className="btn btn-primary"
                    type="submit"
                    form="bulk-edit-user-limits-form"
                    disabled={!canSubmit.value}
                    data-test="submit">
                    {submitting.value ? t('admin.users.bulkLimits.applying') : t('admin.users.bulkLimits.apply')}
                  </button>
                </div></Fragment>}>
              <form className="space-y-5"
                id="bulk-edit-user-limits-form"
                onSubmit={($event: any) => { $event.preventDefault(); handleSubmit($event) }}>
                <p className="text-sm font-medium surface-muted">{t('admin.users.bulkLimits.selectedCount', { count: props.selectedIds.length })}</p>
                <div className="divide-y divide-[var(--surface-edge)] border-y border-[var(--surface-edge)]">
                  <div className="space-y-3 py-4">
                    <div className="flex items-center justify-between gap-4">
                      <label className="input-label mb-0" htmlFor="bulk-concurrency">{t('admin.users.columns.concurrency')}</label>
                      <Toggle aria-label={t('admin.users.bulkLimits.enableConcurrency')}
                        data-test="enable-concurrency"
                        modelValue={enableConcurrency.value}
                        onChange={(v: any) => { enableConcurrency.value = v }} />
                    </div>
                    {enableConcurrency.value ? <input className="input"
                        id="bulk-concurrency"
                        type="number"
                        min="0"
                        step="1"
                        data-test="concurrency-input"
                        value={concurrencyValue.value ?? ''}
                        onChange={($event: any) => { concurrencyValue.value = toNumber($event.target.value) }} /> : null}
                  </div>
                  <div className="space-y-3 py-4">
                    <div className="flex items-center justify-between gap-4">
                      <label className="input-label mb-0" htmlFor="bulk-rpm-limit">{t('admin.users.form.rpmLimit')}</label>
                      <Toggle aria-label={t('admin.users.bulkLimits.enableRPMLimit')}
                        data-test="enable-rpm-limit"
                        modelValue={enableRPMLimit.value}
                        onChange={(v: any) => { enableRPMLimit.value = v }} />
                    </div>
                    {enableRPMLimit.value ? <div>
                        <input className="input"
                          id="bulk-rpm-limit"
                          type="number"
                          min="0"
                          step="1"
                          data-test="rpm-limit-input"
                          value={rpmLimitValue.value ?? ''}
                          onChange={($event: any) => { rpmLimitValue.value = toNumber($event.target.value) }} />
                        {parsedRPMLimit.value === 0 ? <p className="input-hint">{t('admin.users.bulkLimits.unlimited')}</p> : null}
                      </div> : null}
                  </div>
                </div>
                {hasInvalidValue.value ? <p className="text-sm text-red-600 dark:text-red-400">{t('admin.users.bulkLimits.nonNegativeInteger')}</p> : null}
                {selectionTooLarge.value ? <p className="text-sm text-red-600 dark:text-red-400">{t('admin.users.bulkLimits.selectionLimit', { max: MAX_BATCH_USER_IDS })}</p> : null}
              </form>
            </BaseDialog>
    </>
  )
}
