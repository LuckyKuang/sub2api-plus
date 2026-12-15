// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/user/profile/ProfileBalanceNotifyCard.vue
import { useSetup, ref, computed, watch, onMounted, onUnmounted, useI18n, cls, vFor, toNumber } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { supportReadonly as vSupportReadonly } from '@/lib/vueSupportDirectives'
import { useUserView as useAuthStore } from '@/lib/vueCompatServices'
import { useAppStore } from '@/lib/vueCompatServices'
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
  timer: ReturnType<typeof setInterval> | null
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
  const $s = useSetup((props: Props) => {


    const maxTotalEmails = 3

    const { t } = useI18n()
    const authStore = useAuthStore()
    const appStore = useAppStore()

    const notifyEnabled = ref(props.enabled)
    const customThreshold = ref<number | null>(props.threshold)
    const emailEntries = ref<NotifyEmailEntry[]>([...props.extraEmails])
    const pendingEmails = ref<PendingEmail[]>([])
    const newEmail = ref('')
    const savingThreshold = ref(false)

    // State for verifying saved unverified emails
    const verifyingEmail = ref('')
    const verifyCode = ref('')
    const verifyingSaved = ref(false)
    const sendingSavedCode = ref(false)
    const verifyCountdown = ref(0)
    let verifyTimer: ReturnType<typeof setInterval> | null = null
    let disposed = false

    const canAddMore = computed(() => {
      return emailEntries.value.length + pendingEmails.value.length < maxTotalEmails
    })

    watch(() => props.enabled, (val) => { notifyEnabled.value = val })
    watch(() => props.threshold, (val) => { customThreshold.value = val })
    watch(() => props.extraEmails, (val) => { emailEntries.value = [...val] })

    // When list is empty on mount, pre-fill the add input with user's email
    onMounted(() => {
      if (emailEntries.value.length === 0 && props.userEmail) {
        newEmail.value = props.userEmail
      }
    })

    onUnmounted(() => {
      disposed = true
      for (const pe of pendingEmails.value) {
        if (pe.timer) clearInterval(pe.timer)
      }
      if (verifyTimer) clearInterval(verifyTimer)
    })

    const handleToggle = async () => {
      try {
        const updated = await userAPI.updateProfile({ balance_notify_enabled: notifyEnabled.value })
        authStore.user = updated
      } catch (err: unknown) {
        appStore.showError(extractApiErrorMessage(err, t('common.error')))
        notifyEnabled.value = !notifyEnabled.value
      }
    }

    const handleThresholdUpdate = async () => {
      savingThreshold.value = true
      try {
        const threshold = customThreshold.value && customThreshold.value > 0 ? customThreshold.value : 0
        const updated = await userAPI.updateProfile({ balance_notify_threshold: threshold })
        authStore.user = updated
        appStore.showSuccess(t('common.saved'))
      } catch (err: unknown) {
        appStore.showError(extractApiErrorMessage(err, t('common.error')))
      } finally {
        savingThreshold.value = false
      }
    }

    async function handleEmailToggle(entry: NotifyEmailEntry) {
      const newDisabled = !entry.disabled
      try {
        const updated = await userAPI.toggleNotifyEmail(entry.email, newDisabled)
        authStore.user = updated
        emailEntries.value = [...updated.balance_notify_extra_emails]
      } catch (err: unknown) {
        appStore.showError(extractApiErrorMessage(err, t('common.error')))
      }
    }

    function addPendingEmail() {
      const email = newEmail.value.trim()
      if (!email) return
      // Check duplicates
      const isDuplicate = emailEntries.value.some(e => e.email.toLowerCase() === email.toLowerCase())
        || pendingEmails.value.some(p => p.email.toLowerCase() === email.toLowerCase())
      if (isDuplicate) {
        appStore.showError(t('profile.balanceNotify.emailDuplicate'))
        return
      }
      pendingEmails.value.push({ email, codeSent: false, code: '', sending: false, verifying: false, countdown: 0, timer: null })
      newEmail.value = ''
    }

    async function sendCodeFor(idx: number) {
      const pe = pendingEmails.value[idx]
      if (!pe) return
      pe.sending = true
      try {
        await userAPI.sendNotifyEmailCode(pe.email)
        if (disposed || !pendingEmails.value.includes(pe)) return
        pe.codeSent = true
        pe.countdown = 60
        pe.timer = setInterval(() => {
          pe.countdown--
          if (pe.countdown <= 0 && pe.timer) {
            clearInterval(pe.timer)
            pe.timer = null
          }
        }, 1000)
        appStore.showSuccess(t('profile.balanceNotify.codeSent'))
      } catch (err: unknown) {
        appStore.showError(extractApiErrorMessage(err, t('common.error')))
      } finally {
        pe.sending = false
      }
    }

    async function verifyPending(idx: number) {
      const pe = pendingEmails.value[idx]
      if (!pe || !pe.code || pe.code.length !== 6) return
      pe.verifying = true
      try {
        await userAPI.verifyNotifyEmail(pe.email, pe.code)
        if (pe.timer) clearInterval(pe.timer)
        pendingEmails.value = pendingEmails.value.filter(entry => entry !== pe)
        appStore.showSuccess(t('profile.balanceNotify.verifySuccess'))
        const updated = await userAPI.getProfile()
        authStore.user = updated
        emailEntries.value = [...updated.balance_notify_extra_emails]
      } catch (err: unknown) {
        appStore.showError(extractApiErrorMessage(err, t('common.error')))
      } finally {
        pe.verifying = false
      }
    }

    const handleRemoveEmail = async (email: string) => {
      try {
        await userAPI.removeNotifyEmail(email)
        appStore.showSuccess(t('profile.balanceNotify.removeSuccess'))
        const updated = await userAPI.getProfile()
        authStore.user = updated
        emailEntries.value = [...updated.balance_notify_extra_emails]
      } catch (err: unknown) {
        appStore.showError(extractApiErrorMessage(err, t('common.error')))
      }
    }

    // Verify saved unverified emails
    async function sendCodeForSaved(email: string) {
      sendingSavedCode.value = true
      try {
        await userAPI.sendNotifyEmailCode(email)
        if (disposed) return
        verifyingEmail.value = email
        verifyCode.value = ''
        verifyCountdown.value = 60
        if (verifyTimer) clearInterval(verifyTimer)
        verifyTimer = setInterval(() => {
          verifyCountdown.value--
          if (verifyCountdown.value <= 0 && verifyTimer) {
            clearInterval(verifyTimer)
            verifyTimer = null
          }
        }, 1000)
        appStore.showSuccess(t('profile.balanceNotify.codeSent'))
      } catch (err: unknown) {
        appStore.showError(extractApiErrorMessage(err, t('common.error')))
      } finally {
        sendingSavedCode.value = false
      }
    }

    async function verifySavedEmail(email: string) {
      if (!verifyCode.value || verifyCode.value.length !== 6) return
      verifyingSaved.value = true
      try {
        await userAPI.verifyNotifyEmail(email, verifyCode.value)
        verifyingEmail.value = ''
        verifyCode.value = ''
        if (verifyTimer) { clearInterval(verifyTimer); verifyTimer = null }
        appStore.showSuccess(t('profile.balanceNotify.verifySuccess'))
        const updated = await userAPI.getProfile()
        authStore.user = updated
        emailEntries.value = [...updated.balance_notify_extra_emails]
      } catch (err: unknown) {
        appStore.showError(extractApiErrorMessage(err, t('common.error')))
      } finally {
        verifyingSaved.value = false
      }
    }

    return { t, handleToggle, handleThresholdUpdate, handleEmailToggle, verifySavedEmail, sendCodeForSaved, handleRemoveEmail, sendCodeFor, verifyPending, addPendingEmail, notifyEnabled, customThreshold, savingThreshold, emailEntries, verifyCode, verifyingSaved, verifyCountdown, sendingSavedCode, verifyingEmail, pendingEmails, newEmail, canAddMore }
  }, props)
  const { t, handleToggle, handleThresholdUpdate, handleEmailToggle, verifySavedEmail, sendCodeForSaved, handleRemoveEmail, sendCodeFor, verifyPending, addPendingEmail, notifyEnabled, customThreshold, savingThreshold, emailEntries, verifyCode, verifyingSaved, verifyCountdown, sendingSavedCode, verifyingEmail, pendingEmails, newEmail, canAddMore } = $s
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
                    onUpdateModelValue={handleToggle}
                    modelValue={notifyEnabled.value}
                    onChange={(v: any) => { notifyEnabled.value = v }} />
                </div>
                {notifyEnabled.value ? <Fragment><div>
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
                          value={customThreshold.value ?? ''}
                          onChange={($event: any) => { customThreshold.value = toNumber($event.target.value) }} />
                        <button className="btn btn-primary btn-sm whitespace-nowrap" onClick={handleThresholdUpdate} disabled={savingThreshold.value}>{savingThreshold.value ? t('common.saving') : t('common.save')}</button>
                      </div>
                    </div><div>
                      <label className="input-label">{t('profile.balanceNotify.extraEmails')}</label>
                      <p className="mb-2 text-xs text-yellow-600 dark:text-yellow-400">{t('profile.balanceNotify.extraEmailsHint')}</p>
                      {emailEntries.value.length > 0 ? <div className="space-y-2 mb-3">
                          {vFor(emailEntries.value, (entry, idx) => (<div className="surface-subcard flex flex-col items-stretch justify-between gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center"
                              key={idx}>
                              <div className="flex items-center gap-2 min-w-0 flex-1">
                                <Toggle modelValue={!entry.disabled} aria-label={entry.email} onUpdateModelValue={($event: any) => handleEmailToggle(entry)} />
                                <span className="text-sm truncate surface-muted">{entry.email}</span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                                {!entry.verified ? <Fragment>{verifyingEmail.value === entry.email ? <Fragment><input className="w-20 rounded-lg border border-[var(--surface-edge)] surface-inset px-2 py-1 text-xs"
                                          type="text"
                                          maxLength="6"
                                          placeholder={t('profile.balanceNotify.codePlaceholder')}
                                          value={verifyCode.value ?? ''}
                                          onChange={($event: any) => { verifyCode.value = $event.target.value }} /><button className="btn btn-ghost btn-xs text-primary-600 hover:text-primary-700"
                                          onClick={($event: any) => verifySavedEmail(entry.email)}
                                          disabled={!verifyCode.value || verifyCode.value.length !== 6 || verifyingSaved.value}>{t('profile.balanceNotify.verify')}</button>{verifyCountdown.value > 0 ? <span className="text-xs surface-muted">{verifyCountdown.value}s</span> : <button className="btn btn-ghost btn-xs surface-muted"
                                            onClick={($event: any) => sendCodeForSaved(entry.email)}
                                            disabled={sendingSavedCode.value}>{t('profile.balanceNotify.resend')}</button>}<button className="btn btn-ghost btn-xs surface-muted" onClick={($event: any) => verifyingEmail.value = ''}>{t('common.cancel')}</button></Fragment> : <Fragment><button className="btn btn-ghost btn-xs text-primary-600 hover:text-primary-700"
                                          onClick={($event: any) => sendCodeForSaved(entry.email)}
                                          disabled={sendingSavedCode.value}>{t('profile.balanceNotify.verify')}</button><span className="text-xs text-yellow-500">{t('profile.balanceNotify.unverified')}</span></Fragment>}</Fragment> : <span className="text-xs text-green-500">{t('profile.balanceNotify.verified')}</span>}
                                <button className="btn btn-ghost btn-xs text-red-500 hover:text-red-700"
                                  onClick={($event: any) => handleRemoveEmail(entry.email)}>{t('profile.balanceNotify.removeEmail')}</button>
                              </div>
                            </div>))}
                        </div> : null}
                      {pendingEmails.value.length > 0 ? <div className="space-y-2 mb-3">
                          {vFor(pendingEmails.value, (pe, idx) => (<div className="flex flex-col items-stretch gap-2 rounded-lg border border-amber-500/30 bg-amber-50/[0.15] px-3.5 py-2.5 dark:bg-amber-900/15 sm:flex-row sm:items-center"
                              data-testid="pending-notify-email"
                              key={pe.email}>
                              <span className="min-w-0 flex-1 break-all text-sm surface-muted">{pe.email}</span>
                              {!pe.codeSent ? <div className="flex flex-wrap items-center gap-1">
                                  <button className="btn btn-ghost btn-xs text-primary-600 hover:text-primary-700"
                                    onClick={($event: any) => sendCodeFor(idx)}
                                    disabled={pe.sending}>{t('profile.balanceNotify.sendCode')}</button>
                                  <button className="btn btn-ghost btn-xs text-red-500 hover:text-red-700"
                                    onClick={($event: any) => pendingEmails.value.splice(idx, 1)}>{t('profile.balanceNotify.removeEmail')}</button>
                                </div> : <div className="flex flex-wrap items-center gap-1">
                                  <input className="w-20 rounded-lg border border-[var(--surface-edge)] surface-inset px-2 py-1 text-xs"
                                    type="text"
                                    maxLength="6"
                                    placeholder={t('profile.balanceNotify.codePlaceholder')}
                                    value={pe.code ?? ''}
                                    onChange={($event: any) => { pe.code = $event.target.value }} />
                                  <button className="btn btn-ghost btn-xs text-primary-600 hover:text-primary-700"
                                    onClick={($event: any) => verifyPending(idx)}
                                    disabled={!pe.code || pe.code.length !== 6 || pe.verifying}>{t('profile.balanceNotify.verify')}</button>
                                  {pe.countdown > 0 ? <span className="text-xs surface-muted">{pe.countdown}s</span> : <button className="btn btn-ghost btn-xs surface-muted" onClick={($event: any) => sendCodeFor(idx)} disabled={pe.sending}>{t('profile.balanceNotify.resend')}</button>}
                                </div>}
                            </div>))}
                        </div> : null}
                      {canAddMore.value ? <div className="flex gap-2">
                          <input className="input flex-1"
                            type="email"
                            placeholder={t('profile.balanceNotify.emailPlaceholder')}
                            onKeyUp={($event: any) => { if ($event.key !== "Enter") return; addPendingEmail($event) }}
                            value={newEmail.value ?? ''}
                            onChange={($event: any) => { newEmail.value = $event.target.value }} />
                          <button className="btn btn-secondary whitespace-nowrap" onClick={addPendingEmail} disabled={!newEmail.value}>{t('common.add')}</button>
                        </div> : <p className="text-xs surface-muted">{t('profile.balanceNotify.maxEmailsReached')}</p>}
                    </div></Fragment> : null}
              </div>
            </div>
    </>
  )
}
