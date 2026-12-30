/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/stores/app'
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

export default function TempUnschedStatusModal(props: Props) {
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  const [loading, setLoading] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [status, setStatus] = useState<TempUnschedulableStatus | null>(null)
  const statusRequestId = useRef(0)

  const state = status?.state || null

  const isActive = !!(status?.active && state && state.until_unix * 1000 > Date.now())

  const ruleIndexDisplay = (() => {
    if (!state || !state.matched_keyword || state.rule_index < 0) return '-'
    return state.rule_index + 1
  })()

  const hasThresholdEvidence = (state?.trigger_count || 0) > 1

  const triggerEvidenceText = (() => {
    const count = state?.trigger_count || 0
    const threshold = state?.trigger_threshold || 0
    const minutes = state?.trigger_window_minutes || 0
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
  })()

  const triggeredAtText = state?.triggered_at_unix
    ? formatDateTime(new Date(state.triggered_at_unix * 1000))
    : '-'

  const untilText = state?.until_unix
    ? formatDateTime(new Date(state.until_unix * 1000))
    : '-'

  const remainingText = (() => {
    if (!state) return '-'
    const remainingMs = state.until_unix * 1000 - Date.now()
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
  })()

  const loadStatus = useCallback(async () => {
    const accountId = propsRef.current.account?.id
    if (!accountId) return
    const request = ++statusRequestId.current
    setStatus(null)
    setLoading(true)
    try {
      const result = await adminAPI.accounts.getTempUnschedulableStatus(accountId)
      if (request === statusRequestId.current && propsRef.current.show && propsRef.current.account?.id === accountId) setStatus(result)
    } catch (error: any) {
      if (request !== statusRequestId.current || !propsRef.current.show || propsRef.current.account?.id !== accountId) return
      useAppStore.getState().showError(error?.message || tRef.current('admin.accounts.tempUnschedulable.failedToLoad'))
      setStatus(null)
    } finally {
      if (request === statusRequestId.current) setLoading(false)
    }
  }, [])

  const handleClose = () => {
    emit('close')
  }

  const handleReset = async () => {
    const accountId = props.account?.id
    if (!accountId) return
    const request = ++statusRequestId.current
    setResetting(true)
    try {
      const updated = await adminAPI.accounts.recoverState(accountId)
      if (request !== statusRequestId.current || !propsRef.current.show || propsRef.current.account?.id !== accountId) return
      useAppStore.getState().showSuccess(t('admin.accounts.recoverStateSuccess'))
      emit('reset', updated)
      handleClose()
    } catch (error: any) {
      if (request !== statusRequestId.current || !propsRef.current.show || propsRef.current.account?.id !== accountId) return
      useAppStore.getState().showError(error?.message || t('admin.accounts.recoverStateFailed'))
    } finally {
      if (request === statusRequestId.current) setResetting(false)
    }
  }

  const accountId = props.account?.id
  const hasAccount = !!props.account
  useEffect(() => {
    statusRequestId.current++
    setLoading(false)
    setResetting(false)
    if (props.show && hasAccount) {
      void loadStatus()
      return
    }
    setStatus(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.show, accountId, hasAccount, loadStatus])

  return (
    <>
      <BaseDialog open={props.show}
        title={t('admin.accounts.tempUnschedulable.statusTitle')}
        width="normal"
        onClose={handleClose}
        footer={<Fragment><div className="flex justify-end gap-3">
          <button className="btn btn-secondary" type="button" onClick={handleClose}>{t('common.close')}</button>
          <button className="btn btn-primary" type="button" disabled={!isActive || resetting} onClick={handleReset}>
            {resetting ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
              <path className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
            </svg> : null}
            {t('admin.accounts.recoverState')}
          </button>
        </div></Fragment>}>
        <div className="space-y-4">
          {loading ? <div className="flex items-center justify-center py-8">
            <svg className="h-6 w-6 animate-spin text-gray-400" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
              <path className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
            </svg>
          </div> : !isActive ? <div className="rounded-lg border border-[var(--surface-edge)] p-4 text-sm surface-muted">{t('admin.accounts.tempUnschedulable.notActive')}</div> : <div className="space-y-4">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/[0.15] p-3 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">{t('admin.accounts.recoverStateHint')}</div>
            <div className="rounded-lg border border-[var(--surface-edge)] p-4">
              <p className="text-xs surface-muted">{t('admin.accounts.tempUnschedulable.accountName')}</p>
              <p className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">{props.account?.name || '-'}</p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-[var(--surface-edge)] p-3">
                <p className="text-xs surface-muted">{t('admin.accounts.tempUnschedulable.triggeredAt')}</p>
                <p className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">{triggeredAtText}</p>
              </div>
              <div className="rounded-lg border border-[var(--surface-edge)] p-3">
                <p className="text-xs surface-muted">{t('admin.accounts.tempUnschedulable.until')}</p>
                <p className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">{untilText}</p>
              </div>
              <div className="rounded-lg border border-[var(--surface-edge)] p-3">
                <p className="text-xs surface-muted">{t('admin.accounts.tempUnschedulable.remaining')}</p>
                <p className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">{remainingText}</p>
              </div>
              <div className="rounded-lg border border-[var(--surface-edge)] p-3">
                <p className="text-xs surface-muted">{t('admin.accounts.tempUnschedulable.errorCode')}</p>
                <p className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">{state?.status_code || '-'}</p>
              </div>
              <div className="rounded-lg border border-[var(--surface-edge)] p-3">
                <p className="text-xs surface-muted">{t('admin.accounts.tempUnschedulable.matchedKeyword')}</p>
                <p className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">{state?.matched_keyword || '-'}</p>
              </div>
              <div className="rounded-lg border border-[var(--surface-edge)] p-3">
                <p className="text-xs surface-muted">{t('admin.accounts.tempUnschedulable.ruleOrder')}</p>
                <p className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">{ruleIndexDisplay}</p>
              </div>
            </div>
            <div className="rounded-lg border border-[var(--surface-edge)] p-3">
              <p className="text-xs surface-muted">{t('admin.accounts.tempUnschedulable.errorMessage')}</p>
              <div className="mt-2 rounded surface-inset p-2 text-xs surface-muted">{state?.error_message || '-'}</div>
            </div>
            {hasThresholdEvidence ? <div className="rounded-lg border border-blue-200 bg-blue-50/[0.15] p-3 text-sm text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300"
              data-testid="temp-unsched-trigger-evidence">{triggerEvidenceText}</div> : null}
          </div>}
        </div>
      </BaseDialog>
    </>
  )
}
