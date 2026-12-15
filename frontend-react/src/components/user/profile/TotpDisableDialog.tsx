// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/user/profile/TotpDisableDialog.vue
import { useSetup, ref, computed, onMounted, onUnmounted, useI18n, cls } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
import { totpAPI } from '@/api'
import { extractApiErrorMessage } from '@/utils/apiError'

export default function TotpDisableDialog(props: any) {
  const $s = useSetup((props: any) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const appStore = useAppStore()

    const methodLoading = ref(true)
    const verificationMethod = ref<'email' | 'password'>('password')
    const loading = ref(false)
    const sendingCode = ref(false)
    const codeCooldown = ref(0)
    const cooldownTimer = ref<ReturnType<typeof setInterval> | null>(null)
    const form = ref({
      emailCode: '',
      password: ''
    })

    const canSubmit = computed(() => {
      if (verificationMethod.value === 'email') {
        return form.value.emailCode.length === 6
      }
      return form.value.password.length > 0
    })

    const loadVerificationMethod = async () => {
      methodLoading.value = true
      try {
        const method = await totpAPI.getVerificationMethod()
        verificationMethod.value = method.method
      } catch (err: any) {
        appStore.showError(extractApiErrorMessage(err, t('common.error')))
        emit('close')
      } finally {
        methodLoading.value = false
      }
    }

    const handleSendCode = async () => {
      sendingCode.value = true
      try {
        await totpAPI.sendVerifyCode()
        appStore.showSuccess(t('profile.totp.codeSent'))
        // Start cooldown
        codeCooldown.value = 60
        if (cooldownTimer.value) {
          clearInterval(cooldownTimer.value)
          cooldownTimer.value = null
        }
        cooldownTimer.value = setInterval(() => {
          codeCooldown.value--
          if (codeCooldown.value <= 0) {
            if (cooldownTimer.value) {
              clearInterval(cooldownTimer.value)
              cooldownTimer.value = null
            }
          }
        }, 1000)
      } catch (err: any) {
        appStore.showError(extractApiErrorMessage(err, t('profile.totp.sendCodeFailed')))
      } finally {
        sendingCode.value = false
      }
    }

    const handleDisable = async () => {
      if (!canSubmit.value) return

      loading.value = true

      try {
        const request = verificationMethod.value === 'email'
          ? { email_code: form.value.emailCode }
          : { password: form.value.password }

        await totpAPI.disable(request)
        appStore.showSuccess(t('profile.totp.disableSuccess'))
        emit('success')
      } catch (err: any) {
        appStore.showError(extractApiErrorMessage(err, t('profile.totp.disableFailed')))
      } finally {
        loading.value = false
      }
    }

    onMounted(() => {
      loadVerificationMethod()
    })

    onUnmounted(() => {
      if (cooldownTimer.value) {
        clearInterval(cooldownTimer.value)
        cooldownTimer.value = null
      }
    })

    return { t, handleDisable, handleSendCode, methodLoading, form, sendingCode, codeCooldown, verificationMethod, loading, canSubmit }
  }, props)
  const { t, handleDisable, handleSendCode, methodLoading, form, sendingCode, codeCooldown, verificationMethod, loading, canSubmit } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <div className={cls("fixed inset-0 z-50 overflow-y-auto", props.className)}
              onClick={($event: any) => { if ($event.target !== $event.currentTarget) return; $emit('close') }}>
              <div className="flex min-h-full items-center justify-center p-4">
                <div className="fixed inset-0 transition-opacity surface-overlay" onClick={($event: any) => $emit('close')}></div>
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
                  {methodLoading.value ? <div className="flex items-center justify-center py-8"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500"></div></div> : <form className="space-y-4" onSubmit={($event: any) => { $event.preventDefault(); handleDisable($event) }}>
                      {verificationMethod.value === 'email' ? <div>
                          <label className="input-label">{t('profile.totp.emailCode')}</label>
                          <div className="flex gap-2">
                            <input className="input flex-1"
                              type="text"
                              maxLength="6"
                              inputMode="numeric"
                              placeholder={t('profile.totp.enterEmailCode')}
                              value={form.value.emailCode ?? ''}
                              onChange={($event: any) => { form.value.emailCode = $event.target.value }} />
                            <button className="btn btn-secondary whitespace-nowrap"
                              type="button"
                              disabled={sendingCode.value || codeCooldown.value > 0}
                              onClick={handleSendCode}>
                              {codeCooldown.value > 0 ? `${codeCooldown.value}s` : (sendingCode.value ? t('common.sending') : t('profile.totp.sendCode'))}
                            </button>
                          </div>
                        </div> : <div>
                          <label className="input-label" htmlFor="password">{t('profile.currentPassword')}</label>
                          <input className="input"
                            id="password"
                            type="password"
                            autoComplete="current-password"
                            placeholder={t('profile.totp.enterPassword')}
                            value={form.value.password ?? ''}
                            onChange={($event: any) => { form.value.password = $event.target.value }} />
                        </div>}
                      <div className="flex justify-end gap-3 pt-4">
                        <button className="btn btn-secondary" type="button" onClick={($event: any) => $emit('close')}>{t('common.cancel')}</button>
                        <button className="btn btn-danger" type="submit" disabled={loading.value || !canSubmit.value}>{loading.value ? t('common.processing') : t('profile.totp.confirmDisable')}</button>
                      </div>
                    </form>}
                </div>
              </div>
            </div>
    </>
  )
}
