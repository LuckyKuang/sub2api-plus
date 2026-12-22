/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */
// Ported 1:1 from frontend/src/components/account/TempUnschedStatusModal.vue
import { useSetup, ref, computed, watch, useI18n } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
import { adminAPI } from '@/api/admin'
import type { Account, TempUnschedulableStatus } from '@/types'
import { formatDateTime } from '@/utils/format'
import { Dialog as BaseDialog } from '@/components/common/overlay'

interface Props {
  show: boolean
  account: Account | null

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function TempUnschedStatusModalVue(props: Props) {
  const $s = useSetup(function useSetupState(props: Props) {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const appStore = useAppStore()

    const loading = ref(false)
    const resetting = ref(false)
    const status = ref<TempUnschedulableStatus | null>(null)
    let statusRequestId = 0

    const state = computed(() => status.value?.state || null)

    const isActive = computed(() => {
      if (!status.value?.active || !state.value) return false
      return state.value.until_unix * 1000 > Date.now()
    })

    const ruleIndexDisplay = computed(() => {
      if (!state.value || !state.value.matched_keyword || state.value.rule_index < 0) return '-'
      return state.value.rule_index + 1
    })

    const hasThresholdEvidence = computed(() => (state.value?.trigger_count || 0) > 1)

    const triggerEvidenceText = computed(() => {
      const count = state.value?.trigger_count || 0
      const threshold = state.value?.trigger_threshold || 0
      const minutes = state.value?.trigger_window_minutes || 0
      if (threshold > 0 && minutes > 0) {
        return t('admin.accounts.tempUnschedulable.multipleErrorTrigger', { count, threshold, minutes })
      }
      if (threshold > 0) {
        return t('admin.accounts.tempUnschedulable.multipleErrorTriggerNoWindow', { count, threshold })
      }
      if (minutes > 0) {
        return t('admin.accounts.tempUnschedulable.multipleErrorCountInWindow', { count, minutes })
      }
      return t('admin.accounts.tempUnschedulable.multipleErrorCount', { count })
    })

    const triggeredAtText = computed(() => {
      if (!state.value?.triggered_at_unix) return '-'
      return formatDateTime(new Date(state.value.triggered_at_unix * 1000))
    })

    const untilText = computed(() => {
      if (!state.value?.until_unix) return '-'
      return formatDateTime(new Date(state.value.until_unix * 1000))
    })

    const remainingText = computed(() => {
      if (!state.value) return '-'
      const remainingMs = state.value.until_unix * 1000 - Date.now()
      if (remainingMs <= 0) {
        return t('admin.accounts.tempUnschedulable.expired')
      }
      const minutes = Math.ceil(remainingMs / 60000)
      if (minutes < 60) {
        return t('admin.accounts.tempUnschedulable.remainingMinutes', { minutes })
      }
      const hours = Math.floor(minutes / 60)
      const rest = minutes % 60
      if (rest === 0) {
        return t('admin.accounts.tempUnschedulable.remainingHours', { hours })
      }
      return t('admin.accounts.tempUnschedulable.remainingHoursMinutes', { hours, minutes: rest })
    })

    const loadStatus = async () => {
      const accountId = props.account?.id
      if (!accountId) return
      const request = ++statusRequestId
      status.value = null
      loading.value = true
      try {
        const result = await adminAPI.accounts.getTempUnschedulableStatus(accountId)
        if (request === statusRequestId && props.show && props.account?.id === accountId) status.value = result
      } catch (error: any) {
        if (request !== statusRequestId || !props.show || props.account?.id !== accountId) return
        appStore.showError(error?.message || t('admin.accounts.tempUnschedulable.failedToLoad'))
        status.value = null
      } finally {
        if (request === statusRequestId) loading.value = false
      }
    }

    const handleClose = () => {
      emit('close')
    }

    const handleReset = async () => {
      const accountId = props.account?.id
      if (!accountId) return
      const request = ++statusRequestId
      resetting.value = true
      try {
        const updated = await adminAPI.accounts.recoverState(accountId)
        if (request !== statusRequestId || !props.show || props.account?.id !== accountId) return
        appStore.showSuccess(t('admin.accounts.recoverStateSuccess'))
        emit('reset', updated)
        handleClose()
      } catch (error: any) {
        if (request !== statusRequestId || !props.show || props.account?.id !== accountId) return
        appStore.showError(error?.message || t('admin.accounts.recoverStateFailed'))
      } finally {
        if (request === statusRequestId) resetting.value = false
      }
    }

    watch(
      () => [props.show, props.account?.id],
      ([visible]) => {
        statusRequestId++
        loading.value = false
        resetting.value = false
        if (visible && props.account) {
          loadStatus()
          return
        }
        status.value = null
      }
    )

    return { t, handleClose, handleReset, isActive, resetting, loading, triggeredAtText, untilText, remainingText, state, ruleIndexDisplay, triggerEvidenceText, hasThresholdEvidence }
  }, props)
  const { t, handleClose, handleReset, isActive, resetting, loading, triggeredAtText, untilText, remainingText, state, ruleIndexDisplay, triggerEvidenceText, hasThresholdEvidence } = $s
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.accounts.tempUnschedulable.statusTitle')}
              width="normal"
              onClose={handleClose}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" type="button" onClick={handleClose}>{t('common.close')}</button>
                  <button className="btn btn-primary" type="button" disabled={!isActive.value || resetting.value} onClick={handleReset}>
                    {resetting.value ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg> : null}
                    {t('admin.accounts.recoverState')}
                  </button>
                </div></Fragment>}>
              <div className="space-y-4">
                {loading.value ? <div className="flex items-center justify-center py-8">
                    <svg className="h-6 w-6 animate-spin text-gray-400" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75"
                        fill="currentColor"
                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                  </div> : !isActive.value ? <div className="rounded-lg border border-[var(--surface-edge)] p-4 text-sm surface-muted">{t('admin.accounts.tempUnschedulable.notActive')}</div> : <div className="space-y-4">
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/[0.15] p-3 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">{t('admin.accounts.recoverStateHint')}</div>
                    <div className="rounded-lg border border-[var(--surface-edge)] p-4">
                      <p className="text-xs surface-muted">{t('admin.accounts.tempUnschedulable.accountName')}</p>
                      <p className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">{props.account?.name || '-'}</p>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-lg border border-[var(--surface-edge)] p-3">
                        <p className="text-xs surface-muted">{t('admin.accounts.tempUnschedulable.triggeredAt')}</p>
                        <p className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">{triggeredAtText.value}</p>
                      </div>
                      <div className="rounded-lg border border-[var(--surface-edge)] p-3">
                        <p className="text-xs surface-muted">{t('admin.accounts.tempUnschedulable.until')}</p>
                        <p className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">{untilText.value}</p>
                      </div>
                      <div className="rounded-lg border border-[var(--surface-edge)] p-3">
                        <p className="text-xs surface-muted">{t('admin.accounts.tempUnschedulable.remaining')}</p>
                        <p className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">{remainingText.value}</p>
                      </div>
                      <div className="rounded-lg border border-[var(--surface-edge)] p-3">
                        <p className="text-xs surface-muted">{t('admin.accounts.tempUnschedulable.errorCode')}</p>
                        <p className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">{state.value?.status_code || '-'}</p>
                      </div>
                      <div className="rounded-lg border border-[var(--surface-edge)] p-3">
                        <p className="text-xs surface-muted">{t('admin.accounts.tempUnschedulable.matchedKeyword')}</p>
                        <p className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">{state.value?.matched_keyword || '-'}</p>
                      </div>
                      <div className="rounded-lg border border-[var(--surface-edge)] p-3">
                        <p className="text-xs surface-muted">{t('admin.accounts.tempUnschedulable.ruleOrder')}</p>
                        <p className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">{ruleIndexDisplay.value}</p>
                      </div>
                    </div>
                    <div className="rounded-lg border border-[var(--surface-edge)] p-3">
                      <p className="text-xs surface-muted">{t('admin.accounts.tempUnschedulable.errorMessage')}</p>
                      <div className="mt-2 rounded surface-inset p-2 text-xs surface-muted">{state.value?.error_message || '-'}</div>
                    </div>
                    {hasThresholdEvidence.value ? <div className="rounded-lg border border-blue-200 bg-blue-50/[0.15] p-3 text-sm text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300"
                        data-testid="temp-unsched-trigger-evidence">{triggerEvidenceText.value}</div> : null}
                  </div>}
              </div>
            </BaseDialog>
    </>
  )
}
