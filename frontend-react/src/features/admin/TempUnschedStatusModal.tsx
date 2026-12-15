import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import accountsAPI from '@/api/admin/accounts'
import { Dialog } from '@/components/common/overlay'
import { Button } from '@/components/common/primitives'
import { useAppStore } from '@/stores/app'
import type { Account, TempUnschedulableStatus } from '@/types'
import { supportRequestGeneration } from '@/utils/adminSupportContext'
import { formatDateTime } from '@/utils/format'
import { useAdminMutation } from './hooks'

const prefix = 'admin.accounts.tempUnschedulable.'
const asTime = (seconds: number) => seconds ? formatDateTime(new Date(seconds * 1000)) : '-'

export function TempUnschedStatusModal({ account, onClose, onRecovered }: {
  account: Account
  onClose: () => void
  onRecovered: () => void
}) {
  const { t } = useTranslation()
  const [status, setStatus] = useState<TempUnschedulableStatus | null>()
  const [now, setNow] = useState(Date.now)
  const generation = supportRequestGeneration()
  const loadFailed = t(prefix + 'failedToLoad')
  const recover = useAdminMutation({
    mutate: () => accountsAPI.recoverState(account.id),
    successMessage: t('admin.accounts.recoverStateSuccess'),
    onSuccess: onRecovered,
  })
  useEffect(() => {
    let live = true
    setStatus(undefined)
    accountsAPI.getTempUnschedulableStatus(account.id).then(result => {
      if (live && generation === supportRequestGeneration()) {
        setNow(Date.now())
        setStatus(result)
      }
    }, error => {
      if (!live || generation !== supportRequestGeneration()) return
      setStatus(null)
      useAppStore.getState().showToast('error', error?.message || loadFailed)
    })
    return () => { live = false }
  }, [account.id, generation, loadFailed])

  const state = status?.active && status.state && status.state.until_unix * 1000 > now ? status.state : null
  const left = state ? state.until_unix * 1000 - now : 0
  useEffect(() => {
    if (!left) return
    const timer = setTimeout(() => setNow(Date.now()), Math.min(left, 60_000))
    return () => clearTimeout(timer)
  }, [left])
  const totalMinutes = Math.ceil(left / 60_000)
  const hours = Math.floor(totalMinutes / 60)
  const rest = totalMinutes % 60
  const remaining = !hours ? t(prefix + 'remainingMinutes', { minutes: rest })
    : rest ? t(prefix + 'remainingHoursMinutes', { hours, minutes: rest }) : t(prefix + 'remainingHours', { hours })
  const count = state?.trigger_count ?? 0
  const threshold = state?.trigger_threshold ?? 0
  const minutes = state?.trigger_window_minutes ?? 0
  const evidence = threshold > 0 ? (minutes > 0 ? 'multipleErrorTrigger' : 'multipleErrorTriggerNoWindow')
    : (minutes > 0 ? 'multipleErrorCountInWindow' : 'multipleErrorCount')
  const field = (name: string, value: string | number) => <div className="rounded-lg border border-[var(--surface-edge)] p-3">
    <p className="text-xs surface-muted">{t(prefix + name)}</p>
    <p className="mt-1 break-words text-sm font-medium text-gray-900 dark:text-gray-100">{value}</p>
  </div>

  return <Dialog open title={t(prefix + 'statusTitle')} onClose={onClose} footer={<div className="flex justify-end gap-3">
    <Button variant="secondary" onClick={onClose}>{t('common.close')}</Button>
    <Button disabled={!state || recover.readOnly} loading={recover.isPending} onClick={() => {
      if (state && state.until_unix * 1000 > Date.now()) recover.mutate()
      else setNow(Date.now())
    }}>{t('admin.accounts.recoverState')}</Button>
  </div>}>
    {status === undefined ? <div role="status" className="py-8 text-center">{t('common.loading')}</div>
      : !state ? <div className="rounded-lg border border-[var(--surface-edge)] p-4 text-sm surface-muted">{t(prefix + 'notActive')}</div>
      : <div className="space-y-4">
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/[0.15] p-3 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">{t('admin.accounts.recoverStateHint')}</div>
        {field('accountName', account.name || '-')}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {field('triggeredAt', asTime(state.triggered_at_unix))}
          {field('until', asTime(state.until_unix))}
          {field('remaining', remaining)}
          {field('errorCode', state.status_code || '-')}
          {field('matchedKeyword', state.matched_keyword || '-')}
          {field('ruleOrder', state.matched_keyword && state.rule_index >= 0 ? state.rule_index + 1 : '-')}
        </div>
        {field('errorMessage', state.error_message || '-')}
        {count > 1 && <div className="rounded-lg border border-blue-200 bg-blue-50/[0.15] p-3 text-sm text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300" data-testid="temp-unsched-trigger-evidence">
          {t(prefix + evidence, { count, threshold, minutes })}
        </div>}
      </div>}
  </Dialog>
}
