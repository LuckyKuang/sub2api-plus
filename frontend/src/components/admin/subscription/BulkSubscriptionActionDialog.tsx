import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import subscriptionsAPI, {
  type SubscriptionBulkAction,
  type SubscriptionBulkActionRequest,
  type SubscriptionBulkActionResult,
} from '@/api/admin/subscriptions'
import type { UserSubscription } from '@/types'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import {
  completeBulkSubscriptionOperation,
  prepareBulkSubscriptionOperation,
  type BulkSubscriptionOperation,
} from './bulkSubscriptionOperation'

const QUOTA_WINDOWS = ['fiveHour', 'daily', 'weekly', 'monthly'] as const
type QuotaWindow = typeof QUOTA_WINDOWS[number]

interface Target {
  id: number
  email?: string
  group?: string
  groupId: number
}

export interface BulkSubscriptionActionDialogProps {
  show: boolean
  action: SubscriptionBulkAction
  subscriptions: UserSubscription[]
  onClose: () => void
  onCompleted: (result: SubscriptionBulkActionResult) => void
}

function mapTargets(subscriptions: UserSubscription[]): Target[] {
  return subscriptions.map(subscription => ({
    id: subscription.id,
    email: subscription.user?.email,
    group: subscription.group?.name,
    groupId: subscription.group_id,
  }))
}

export default function BulkSubscriptionActionDialog({ show, action, subscriptions, onClose, onCompleted }: BulkSubscriptionActionDialogProps) {
  const { t } = useTranslation()
  const [days, setDays] = useState<number | string>(30)
  const [windows, setWindows] = useState<Record<QuotaWindow, boolean>>({ fiveHour: true, daily: true, weekly: true, monthly: true })
  const [submitting, setSubmitting] = useState(false)
  const [requestError, setRequestError] = useState('')
  const [result, setResult] = useState<SubscriptionBulkActionResult | null>(null)
  const [pendingOperation, setPendingOperation] = useState<BulkSubscriptionOperation | null>(null)
  const [submittedAction, setSubmittedAction] = useState<SubscriptionBulkAction | null>(null)
  const [targets, setTargets] = useState<Target[]>(() => mapTargets(subscriptions))
  const pendingRef = useRef<BulkSubscriptionOperation | null>(null)
  const submittingRef = useRef(false)

  const currentAction = submittedAction ?? action
  const parametersLocked = submitting || !!pendingOperation || !!result
  const canClose = !submitting
  const failedResults = result?.results.filter(item => !item.success) ?? []

  const validationError = useMemo(() => {
    if (targets.length === 0) return t('admin.subscriptions.bulk.selectionRequired')
    if (targets.length > 100) return t('admin.subscriptions.bulk.selectionLimit')
    if (currentAction === 'extend') {
      const value = Number(days)
      if (!Number.isInteger(value) || value === 0 || Math.abs(value) > 36500) {
        return t('admin.subscriptions.bulk.invalidDays')
      }
    }
    if (currentAction === 'reset_quota' && !QUOTA_WINDOWS.some(window => windows[window])) {
      return t('admin.subscriptions.bulk.selectWindow')
    }
    return ''
  }, [targets.length, currentAction, days, windows, t])

  useEffect(() => {
    if (parametersLocked) return
    setTargets(mapTargets(subscriptions))
    // Snapshot the target list until the current operation completes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscriptions])

  const handleClose = () => {
    if (canClose) onClose()
  }

  const failedTargetLabel = (id: number) => {
    const target = targets.find(item => item.id === id)
    return target?.email ? `${target.email} · #${id}` : `#${id}`
  }

  const submit = async () => {
    if (submittingRef.current || result) return
    let operation = pendingRef.current
    if (!operation) {
      if (validationError) return
      const request: SubscriptionBulkActionRequest = {
        subscription_ids: targets.map(subscription => subscription.id),
        action,
      }
      if (request.action === 'extend') request.days = Number(days)
      if (request.action === 'reset_quota') {
        request.five_hour = windows.fiveHour
        request.daily = windows.daily
        request.weekly = windows.weekly
        request.monthly = windows.monthly
      }
      operation = prepareBulkSubscriptionOperation(request)
      pendingRef.current = operation
      setPendingOperation(operation)
      setSubmittedAction(request.action)
    }

    submittingRef.current = true
    setSubmitting(true)
    setRequestError('')
    try {
      const actionResult = await subscriptionsAPI.bulkAction(operation.request, operation.key)
      completeBulkSubscriptionOperation(operation)
      pendingRef.current = null
      setPendingOperation(null)
      setResult(actionResult)
      onCompleted(actionResult)
    } catch (error: unknown) {
      const failure = error as { status?: number; message?: string; response?: { status?: number; data?: { message?: string } } } | null | undefined
      setRequestError(failure?.message || failure?.response?.data?.message || t('admin.subscriptions.bulk.requestFailed'))
      const status = failure?.status ?? failure?.response?.status
      // A timeout, server error or in-progress conflict may arrive after writes.
      // Retry the frozen payload and key until a definitive result is available.
      if (!operation.outcomeUncertain && status && status >= 400 && status < 500 && status !== 408 && status !== 409) {
        completeBulkSubscriptionOperation(operation)
        pendingRef.current = null
        setPendingOperation(null)
        setSubmittedAction(null)
      } else {
        operation.outcomeUncertain = true
      }
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  return <BaseDialog
    open={show}
    onClose={handleClose}
    title={t(`admin.subscriptions.bulk.${currentAction}`)}
    width="normal"
    closeOnEscape={canClose}
    showCloseButton={canClose}
    footer={<div className="flex justify-end gap-3">
      <button type="button" className="btn btn-secondary" disabled={!canClose} onClick={handleClose}>
        {result ? t('common.close') : t('common.cancel')}
      </button>
      {!result ? <button
        type="submit"
        form="bulk-subscription-action-form"
        className={`btn ${currentAction === 'revoke' ? 'btn-danger' : 'btn-primary'}`}
        disabled={submitting || (!pendingOperation && !!validationError)}
        onClick={event => { event.preventDefault(); void submit() }}
      >
        {submitting ? t('common.processing') : pendingOperation ? t('admin.subscriptions.bulk.retry') : t('admin.subscriptions.bulk.confirm')}
      </button> : null}
    </div>}
  >
    <form id="bulk-subscription-action-form" className="space-y-4" noValidate onSubmit={event => { event.preventDefault(); void submit() }}>
      <div>
        <p className="mb-2 text-sm font-medium text-gray-900 dark:text-gray-100">
          {t('admin.subscriptions.bulk.confirmTargets', { count: targets.length })}
        </p>
        <ul className="max-h-48 divide-y divide-[var(--surface-edge)] overflow-y-auto rounded-lg border border-[var(--surface-edge)]">
          {targets.map(subscription => <li key={subscription.id} className="px-3 py-2 text-sm">
            <div className="break-all text-gray-900 dark:text-gray-100">
              {subscription.email || `#${subscription.id}`}
            </div>
            <div className="break-words text-xs surface-muted">
              {subscription.group || t('admin.subscriptions.bulk.groupFallback', { id: subscription.groupId })}
              {subscription.email ? <span className="ml-2">#{subscription.id}</span> : null}
            </div>
          </li>)}
        </ul>
      </div>

      <fieldset disabled={parametersLocked} className="space-y-3 disabled:opacity-70">
        {currentAction === 'extend' ? <div>
          <label htmlFor="bulk-subscription-days" className="input-label">
            {t('admin.subscriptions.form.adjustDays')}
          </label>
          <input
            id="bulk-subscription-days"
            value={days}
            onChange={event => setDays(event.target.value)}
            type="number"
            min="-36500"
            max="36500"
            step="1"
            className="input"
            disabled={parametersLocked}
            placeholder={t('admin.subscriptions.adjustDaysPlaceholder')}
            aria-describedby="bulk-subscription-days-hint"
          />
          <p id="bulk-subscription-days-hint" className="mt-1 text-xs surface-muted">
            {t('admin.subscriptions.bulk.extendHint')}
          </p>
        </div> : currentAction === 'reset_quota' ? <>
          <legend className="text-sm font-medium surface-muted">
            {t('admin.subscriptions.bulk.resetWindows')}
          </legend>
          <div className="flex flex-wrap gap-5">
            {QUOTA_WINDOWS.map(window => <label key={window} className="flex items-center gap-2 text-sm surface-muted">
              <input
                name={window}
                type="checkbox"
                className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                checked={windows[window]}
                disabled={parametersLocked}
                onChange={event => setWindows(current => ({ ...current, [window]: event.target.checked }))}
              />
              {t(`admin.subscriptions.${window}`)}
            </label>)}
          </div>
          <p className="text-xs surface-muted">
            {t('admin.subscriptions.bulk.resetHint')}
          </p>
        </> : <p className="rounded-lg bg-amber-50/[0.15] p-3 text-sm text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">
          {t(`admin.subscriptions.bulk.${currentAction}Hint`)}
        </p>}
      </fieldset>

      {validationError && !parametersLocked ? <p role="alert" className="text-sm text-red-600 dark:text-red-400">
        {validationError}
      </p> : null}

      {requestError ? <div role="alert" className="space-y-2 rounded-lg bg-red-50/[0.15] p-3 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-300">
        <p>{requestError}</p>
        {pendingOperation ? <p>{t('admin.subscriptions.bulk.retryHint')}</p> : null}
      </div> : null}

      {result ? <div aria-live="polite" className="space-y-3">
        <p className="rounded-lg surface-inset p-3 text-sm font-medium text-gray-900 dark:text-gray-100">
          {t('admin.subscriptions.bulk.result', { success: result.success_count, failed: result.failed_count })}
        </p>
        {failedResults.length ? <ul className="max-h-48 space-y-2 overflow-y-auto">
          {failedResults.map(item => <li key={item.subscription_id} className="rounded-lg bg-red-50/[0.15] p-3 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-300">
            <p className="break-all font-medium">{failedTargetLabel(item.subscription_id)}</p>
            <p className="mt-1 break-words">{item.error || t('admin.subscriptions.bulk.itemFailed')}</p>
          </li>)}
        </ul> : null}
      </div> : null}
    </form>
  </BaseDialog>
}
