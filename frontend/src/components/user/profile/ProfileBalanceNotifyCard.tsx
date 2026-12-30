/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { adminSupportContext } from '@/utils/adminSupportContext'
import { userAPI } from '@/api'
import { extractApiErrorMessage } from '@/utils/apiError'
import type { NotifyEmailEntry } from '@/types'
import { Toggle } from '@/components/common/Toggle'

interface PendingEmail {
  email: string
  codeSent: boolean
  code: string
  sending: boolean
  verifying: boolean
  countdown: number
}

interface Props {
  enabled: boolean
  threshold: number | null
  extraEmails: NotifyEmailEntry[]
  systemDefaultThreshold: number
  userEmail: string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function ProfileBalanceNotifyCard(props: Props) {
  const { t } = useTranslation()
  const maxTotalEmails = 3

  const [notifyEnabled, setNotifyEnabled] = useState(props.enabled)
  const [customThreshold, setCustomThreshold] = useState<number | null>(props.threshold)
  const [emailEntries, setEmailEntries] = useState<NotifyEmailEntry[]>(() => [...props.extraEmails])
  const [pendingEmails, setPendingEmails] = useState<PendingEmail[]>([])
  const [newEmail, setNewEmail] = useState(() => props.extraEmails.length === 0 && props.userEmail ? props.userEmail : '')
  const [savingThreshold, setSavingThreshold] = useState(false)

  // State for verifying saved unverified emails
  const [verifyingEmail, setVerifyingEmail] = useState('')
  const [verifyCode, setVerifyCode] = useState('')
  const [verifyingSaved, setVerifyingSaved] = useState(false)
  const [sendingSavedCode, setSendingSavedCode] = useState(false)
  const [verifyCountdown, setVerifyCountdown] = useState(0)
  const verifyCountdownRef = useRef(verifyCountdown)
  verifyCountdownRef.current = verifyCountdown
  const verifyTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const disposed = useRef(false)
  const pendingTimers = useRef(new Map<string, ReturnType<typeof setInterval>>())
  const pendingEmailsRef = useRef(pendingEmails)
  pendingEmailsRef.current = pendingEmails

  const canAddMore = emailEntries.length + pendingEmails.length < maxTotalEmails

  useEffect(() => { setNotifyEnabled(props.enabled) }, [props.enabled])
  useEffect(() => { setCustomThreshold(props.threshold) }, [props.threshold])
  useEffect(() => { setEmailEntries([...props.extraEmails]) }, [props.extraEmails])

  useEffect(() => () => {
    disposed.current = true
    for (const timer of pendingTimers.current.values()) clearInterval(timer)
    pendingTimers.current.clear()
    if (verifyTimer.current) clearInterval(verifyTimer.current)
  }, [])

  function applyUser(updated: any) {
    if (!adminSupportContext.value) useAuthStore.setState({ user: updated })
  }

  function updatePending(email: string, patch: Partial<PendingEmail>) {
    setPendingEmails(current => current.map(pe => pe.email === email ? { ...pe, ...patch } : pe))
  }

  function removePending(email: string) {
    const timer = pendingTimers.current.get(email)
    if (timer) {
      clearInterval(timer)
      pendingTimers.current.delete(email)
    }
    setPendingEmails(current => current.filter(pe => pe.email !== email))
  }

  const handleToggle = async (next: boolean) => {
    try {
      const updated = await userAPI.updateProfile({ balance_notify_enabled: next })
      applyUser(updated)
    } catch (err: unknown) {
      useAppStore.getState().showError(extractApiErrorMessage(err, t('common.error')))
      setNotifyEnabled(!next)
    }
  }

  const handleThresholdUpdate = async () => {
    setSavingThreshold(true)
    try {
      const threshold = customThreshold && customThreshold > 0 ? customThreshold : 0
      const updated = await userAPI.updateProfile({ balance_notify_threshold: threshold })
      applyUser(updated)
      useAppStore.getState().showSuccess(t('common.saved'))
    } catch (err: unknown) {
      useAppStore.getState().showError(extractApiErrorMessage(err, t('common.error')))
    } finally {
      setSavingThreshold(false)
    }
  }

  async function handleEmailToggle(entry: NotifyEmailEntry) {
    const newDisabled = !entry.disabled
    try {
      const updated = await userAPI.toggleNotifyEmail(entry.email, newDisabled)
      applyUser(updated)
      setEmailEntries([...updated.balance_notify_extra_emails])
    } catch (err: unknown) {
      useAppStore.getState().showError(extractApiErrorMessage(err, t('common.error')))
    }
  }

  function addPendingEmail() {
    const email = newEmail.trim()
    if (!email) return
    // Check duplicates
    const isDuplicate = emailEntries.some(e => e.email.toLowerCase() === email.toLowerCase())
      || pendingEmails.some(p => p.email.toLowerCase() === email.toLowerCase())
    if (isDuplicate) {
      useAppStore.getState().showError(t('profile.balanceNotify.emailDuplicate'))
      return
    }
    setPendingEmails(current => [...current, { email, codeSent: false, code: '', sending: false, verifying: false, countdown: 0 }])
    setNewEmail('')
  }

  async function sendCodeFor(email: string) {
    const pe = pendingEmailsRef.current.find(item => item.email === email)
    if (!pe) return
    updatePending(email, { sending: true })
    try {
      await userAPI.sendNotifyEmailCode(pe.email)
      if (disposed.current || !pendingEmailsRef.current.some(item => item.email === email)) return
      updatePending(email, { codeSent: true, countdown: 60 })
      const timer = setInterval(() => {
        const current = pendingEmailsRef.current.find(item => item.email === email)
        if (!current) return
        const next = current.countdown - 1
        updatePending(email, { countdown: next })
        if (next <= 0) {
          const active = pendingTimers.current.get(email)
          if (active) {
            clearInterval(active)
            pendingTimers.current.delete(email)
          }
        }
      }, 1000)
      pendingTimers.current.set(email, timer)
      useAppStore.getState().showSuccess(t('profile.balanceNotify.codeSent'))
    } catch (err: unknown) {
      useAppStore.getState().showError(extractApiErrorMessage(err, t('common.error')))
    } finally {
      updatePending(email, { sending: false })
    }
  }

  async function verifyPending(email: string) {
    const pe = pendingEmailsRef.current.find(item => item.email === email)
    if (!pe || !pe.code || pe.code.length !== 6) return
    updatePending(email, { verifying: true })
    try {
      await userAPI.verifyNotifyEmail(pe.email, pe.code)
      const timer = pendingTimers.current.get(email)
      if (timer) {
        clearInterval(timer)
        pendingTimers.current.delete(email)
      }
      setPendingEmails(current => current.filter(entry => entry.email !== email))
      useAppStore.getState().showSuccess(t('profile.balanceNotify.verifySuccess'))
      const updated = await userAPI.getProfile()
      applyUser(updated)
      setEmailEntries([...updated.balance_notify_extra_emails])
    } catch (err: unknown) {
      useAppStore.getState().showError(extractApiErrorMessage(err, t('common.error')))
    } finally {
      updatePending(email, { verifying: false })
    }
  }

  const handleRemoveEmail = async (email: string) => {
    try {
      await userAPI.removeNotifyEmail(email)
      useAppStore.getState().showSuccess(t('profile.balanceNotify.removeSuccess'))
      const updated = await userAPI.getProfile()
      applyUser(updated)
      setEmailEntries([...updated.balance_notify_extra_emails])
    } catch (err: unknown) {
      useAppStore.getState().showError(extractApiErrorMessage(err, t('common.error')))
    }
  }

  // Verify saved unverified emails
  async function sendCodeForSaved(email: string) {
    setSendingSavedCode(true)
    try {
      await userAPI.sendNotifyEmailCode(email)
      if (disposed.current) return
      setVerifyingEmail(email)
      setVerifyCode('')
      setVerifyCountdown(60)
      if (verifyTimer.current) clearInterval(verifyTimer.current)
      verifyTimer.current = setInterval(() => {
        const next = verifyCountdownRef.current - 1
        setVerifyCountdown(next)
        if (next <= 0 && verifyTimer.current) {
          clearInterval(verifyTimer.current)
          verifyTimer.current = null
        }
      }, 1000)
      useAppStore.getState().showSuccess(t('profile.balanceNotify.codeSent'))
    } catch (err: unknown) {
      useAppStore.getState().showError(extractApiErrorMessage(err, t('common.error')))
    } finally {
      setSendingSavedCode(false)
    }
  }

  async function verifySavedEmail(email: string) {
    if (!verifyCode || verifyCode.length !== 6) return
    setVerifyingSaved(true)
    try {
      await userAPI.verifyNotifyEmail(email, verifyCode)
      setVerifyingEmail('')
      setVerifyCode('')
      if (verifyTimer.current) {
        clearInterval(verifyTimer.current)
        verifyTimer.current = null
      }
      useAppStore.getState().showSuccess(t('profile.balanceNotify.verifySuccess'))
      const updated = await userAPI.getProfile()
      applyUser(updated)
      setEmailEntries([...updated.balance_notify_extra_emails])
    } catch (err: unknown) {
      useAppStore.getState().showError(extractApiErrorMessage(err, t('common.error')))
    } finally {
      setVerifyingSaved(false)
    }
  }

  return (
    <>
      <div data-support-readonly="" className={cls("card", props.className)}>
        <div className="border-b border-[var(--surface-edge)] px-6 py-4">
          <h2 className="text-lg font-medium text-gray-900 dark:text-white">{t('profile.balanceNotify.title')}</h2>
          <p className="mt-1 text-sm surface-muted">{t('profile.balanceNotify.description')}</p>
        </div>
        <div className="px-6 py-6 space-y-6">
          <div className="flex items-center justify-between">
            <label className="input-label mb-0">{t('profile.balanceNotify.enabled')}</label>
            <Toggle aria-label={t('profile.balanceNotify.enabled')}
              modelValue={notifyEnabled}
              onChange={value => { setNotifyEnabled(value); void handleToggle(value) }} />
          </div>
          {notifyEnabled ? <Fragment><div>
            <label className="input-label">
              {t('profile.balanceNotify.threshold')}
              {" "}
              <span className="text-xs ml-2 surface-muted">{t('profile.balanceNotify.thresholdHint')}</span>
            </label>
            <div className="flex items-center gap-2">
              <span className="surface-muted">$</span>
              <input className="input flex-1"
                type="number"
                min="0"
                step="0.01"
                placeholder={props.systemDefaultThreshold > 0 ? `${t('profile.balanceNotify.systemDefault')} $${props.systemDefaultThreshold}` : t('profile.balanceNotify.thresholdPlaceholder')}
                value={customThreshold ?? ''}
                onChange={($event: any) => setCustomThreshold(Number($event.target.value))} />
              <button className="btn btn-primary btn-sm whitespace-nowrap" onClick={handleThresholdUpdate} disabled={savingThreshold}>{savingThreshold ? t('common.saving') : t('common.save')}</button>
            </div>
          </div><div>
            <label className="input-label">{t('profile.balanceNotify.extraEmails')}</label>
            <p className="mb-2 text-xs text-yellow-600 dark:text-yellow-400">{t('profile.balanceNotify.extraEmailsHint')}</p>
            {emailEntries.length > 0 ? <div className="space-y-2 mb-3">
              {emailEntries.map((entry, idx) => (<div className="surface-subcard flex flex-col items-stretch justify-between gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center"
                key={idx}>
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <Toggle modelValue={!entry.disabled} aria-label={entry.email} onChange={() => handleEmailToggle(entry)} />
                  <span className="text-sm truncate surface-muted">{entry.email}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                  {!entry.verified ? <Fragment>{verifyingEmail === entry.email ? <Fragment><input className="w-20 rounded-lg border border-[var(--surface-edge)] surface-inset px-2 py-1 text-xs"
                    type="text"
                    maxLength={6}
                    placeholder={t('profile.balanceNotify.codePlaceholder')}
                    value={verifyCode ?? ''}
                    onChange={($event: any) => setVerifyCode($event.target.value)} /><button className="btn btn-ghost btn-xs text-primary-600 hover:text-primary-700"
                    onClick={() => verifySavedEmail(entry.email)}
                    disabled={!verifyCode || verifyCode.length !== 6 || verifyingSaved}>{t('profile.balanceNotify.verify')}</button>{verifyCountdown > 0 ? <span className="text-xs surface-muted">{verifyCountdown}s</span> : <button className="btn btn-ghost btn-xs surface-muted"
                      onClick={() => sendCodeForSaved(entry.email)}
                      disabled={sendingSavedCode}>{t('profile.balanceNotify.resend')}</button>}<button className="btn btn-ghost btn-xs surface-muted" onClick={() => setVerifyingEmail('')}>{t('common.cancel')}</button></Fragment> : <Fragment><button className="btn btn-ghost btn-xs text-primary-600 hover:text-primary-700"
                      onClick={() => sendCodeForSaved(entry.email)}
                      disabled={sendingSavedCode}>{t('profile.balanceNotify.verify')}</button><span className="text-xs text-yellow-500">{t('profile.balanceNotify.unverified')}</span></Fragment>}</Fragment> : <span className="text-xs text-green-500">{t('profile.balanceNotify.verified')}</span>}
                  <button className="btn btn-ghost btn-xs text-red-500 hover:text-red-700"
                    onClick={() => handleRemoveEmail(entry.email)}>{t('profile.balanceNotify.removeEmail')}</button>
                </div>
              </div>))}
            </div> : null}
            {pendingEmails.length > 0 ? <div className="space-y-2 mb-3">
              {pendingEmails.map((pe) => (<div className="flex flex-col items-stretch gap-2 rounded-lg border border-amber-500/30 bg-amber-50/[0.15] px-3.5 py-2.5 dark:bg-amber-900/15 sm:flex-row sm:items-center"
                data-testid="pending-notify-email"
                key={pe.email}>
                <span className="min-w-0 flex-1 break-all text-sm surface-muted">{pe.email}</span>
                {!pe.codeSent ? <div className="flex flex-wrap items-center gap-1">
                  <button className="btn btn-ghost btn-xs text-primary-600 hover:text-primary-700"
                    onClick={() => sendCodeFor(pe.email)}
                    disabled={pe.sending}>{t('profile.balanceNotify.sendCode')}</button>
                  <button className="btn btn-ghost btn-xs text-red-500 hover:text-red-700"
                    onClick={() => removePending(pe.email)}>{t('profile.balanceNotify.removeEmail')}</button>
                </div> : <div className="flex flex-wrap items-center gap-1">
                  <input className="w-20 rounded-lg border border-[var(--surface-edge)] surface-inset px-2 py-1 text-xs"
                    type="text"
                    maxLength={6}
                    placeholder={t('profile.balanceNotify.codePlaceholder')}
                    value={pe.code ?? ''}
                    onChange={($event: any) => updatePending(pe.email, { code: $event.target.value })} />
                  <button className="btn btn-ghost btn-xs text-primary-600 hover:text-primary-700"
                    onClick={() => verifyPending(pe.email)}
                    disabled={!pe.code || pe.code.length !== 6 || pe.verifying}>{t('profile.balanceNotify.verify')}</button>
                  {pe.countdown > 0 ? <span className="text-xs surface-muted">{pe.countdown}s</span> : <button className="btn btn-ghost btn-xs surface-muted" onClick={() => sendCodeFor(pe.email)} disabled={pe.sending}>{t('profile.balanceNotify.resend')}</button>}
                </div>}
              </div>))}
            </div> : null}
            {canAddMore ? <div className="flex gap-2">
              <input className="input flex-1"
                type="email"
                placeholder={t('profile.balanceNotify.emailPlaceholder')}
                onKeyUp={($event: any) => { if ($event.key !== "Enter") return; addPendingEmail() }}
                value={newEmail ?? ''}
                onChange={($event: any) => setNewEmail($event.target.value)} />
              <button className="btn btn-secondary whitespace-nowrap" onClick={addPendingEmail} disabled={!newEmail}>{t('common.add')}</button>
            </div> : <p className="text-xs surface-muted">{t('profile.balanceNotify.maxEmailsReached')}</p>}
          </div></Fragment> : null}
        </div>
      </div>
    </>
  )
}
