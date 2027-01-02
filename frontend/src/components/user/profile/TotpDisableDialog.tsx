import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useAppStore } from '@/stores/app'
import { totpAPI } from '@/api'
import { extractApiErrorMessage } from '@/utils/apiError'

export default function TotpDisableDialog(props: any) {
  const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  const { t } = useTranslation()

  const [methodLoading, setMethodLoading] = useState(true)
  const [verificationMethod, setVerificationMethod] = useState<'email' | 'password'>('password')
  const [loading, setLoading] = useState(false)
  const [sendingCode, setSendingCode] = useState(false)
  const [codeCooldown, setCodeCooldown] = useState(0)
  const cooldownTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const [form, setForm] = useState({
    emailCode: '',
    password: ''
  })

  const canSubmit = verificationMethod === 'email' ? form.emailCode.length === 6 : form.password.length > 0

  const loadVerificationMethod = async () => {
    setMethodLoading(true)
    try {
      const method = await totpAPI.getVerificationMethod()
      setVerificationMethod(method.method)
    } catch (err: any) {
      useAppStore.getState().showError(extractApiErrorMessage(err, t('common.error')))
      emit('close')
    } finally {
      setMethodLoading(false)
    }
  }

  const handleSendCode = async () => {
    setSendingCode(true)
    try {
      await totpAPI.sendVerifyCode()
      useAppStore.getState().showSuccess(t('profile.totp.codeSent'))
      // Start cooldown
      setCodeCooldown(60)
      if (cooldownTimer.current) {
        clearInterval(cooldownTimer.current)
        cooldownTimer.current = null
      }
      cooldownTimer.current = setInterval(() => {
        setCodeCooldown((value) => {
          const next = value - 1
          if (next <= 0 && cooldownTimer.current) {
            clearInterval(cooldownTimer.current)
            cooldownTimer.current = null
          }
          return next
        })
      }, 1000)
    } catch (err: any) {
      useAppStore.getState().showError(extractApiErrorMessage(err, t('profile.totp.sendCodeFailed')))
    } finally {
      setSendingCode(false)
    }
  }

  const handleDisable = async () => {
    if (!canSubmit) return

    setLoading(true)

    try {
      const request = verificationMethod === 'email'
        ? { email_code: form.emailCode }
        : { password: form.password }

      await totpAPI.disable(request)
      useAppStore.getState().showSuccess(t('profile.totp.disableSuccess'))
      emit('success')
    } catch (err: any) {
      useAppStore.getState().showError(extractApiErrorMessage(err, t('profile.totp.disableFailed')))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadVerificationMethod()
    return () => {
      if (cooldownTimer.current) {
        clearInterval(cooldownTimer.current)
        cooldownTimer.current = null
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className={cls("fixed inset-0 z-50 overflow-y-auto", props.className)}
      onClick={($event: any) => { if ($event.target !== $event.currentTarget) return; emit('close') }}>
      <div className="flex min-h-full items-center justify-center p-4">
        <div className="fixed inset-0 transition-opacity surface-overlay" onClick={() => emit('close')}></div>
        <div className="relative w-full max-w-md transform border border-[var(--surface-edge)] p-6 shadow-xl transition-all surface-panel">
          <div className="mb-6">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-100/[0.15] dark:bg-red-900/30">
              <svg className="h-6 w-6 text-red-600 dark:text-red-400"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="1.5">
                <path strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"></path>
              </svg>
            </div>
            <h3 className="mt-4 text-center text-xl font-semibold text-gray-900 dark:text-white">{t('profile.totp.disableTitle')}</h3>
            <p className="mt-2 text-center text-sm surface-muted">{t('profile.totp.disableWarning')}</p>
          </div>
          {methodLoading ? <div className="flex items-center justify-center py-8"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500"></div></div> : <form className="space-y-4" onSubmit={event => { event.preventDefault(); handleDisable() }}>
            {verificationMethod === 'email' ? <div>
              <label className="input-label">{t('profile.totp.emailCode')}</label>
              <div className="flex gap-2">
                <input className="input flex-1"
                  type="text"
                  maxLength={6}
                  inputMode="numeric"
                  placeholder={t('profile.totp.enterEmailCode')}
                  value={form.emailCode ?? ''}
                  onChange={($event: any) => { setForm(f => ({ ...f, emailCode: $event.target.value })) }} />
                <button className="btn btn-secondary whitespace-nowrap"
                  type="button"
                  disabled={sendingCode || codeCooldown > 0}
                  onClick={handleSendCode}>
                  {codeCooldown > 0 ? `${codeCooldown}s` : (sendingCode ? t('common.sending') : t('profile.totp.sendCode'))}
                </button>
              </div>
            </div> : <div>
              <label className="input-label" htmlFor="password">{t('profile.currentPassword')}</label>
              <input className="input"
                id="password"
                type="password"
                autoComplete="current-password"
                placeholder={t('profile.totp.enterPassword')}
                value={form.password ?? ''}
                onChange={($event: any) => { setForm(f => ({ ...f, password: $event.target.value })) }} />
            </div>}
            <div className="flex justify-end gap-3 pt-4">
              <button className="btn btn-secondary" type="button" onClick={() => emit('close')}>{t('common.cancel')}</button>
              <button className="btn btn-danger" type="submit" disabled={loading || !canSubmit}>{loading ? t('common.processing') : t('profile.totp.confirmDisable')}</button>
            </div>
          </form>}
        </div>
      </div>
    </div>
  )
}
