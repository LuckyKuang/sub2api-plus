/* eslint-disable @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// @ts-nocheck
// Ported 1:1 from frontend/src/components/user/profile/TotpSetupModal.vue
import { useSetup, ref, computed, watch, onMounted, onUnmounted, nextTick, useI18n, cls, vFor } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
import { totpAPI } from '@/api'
import { extractApiErrorMessage } from '@/utils/apiError'
import type { TotpSetupResponse } from '@/types'
import QRCode from 'qrcode'

const __inputRefCaches = new WeakMap<object, Map<number, (el: any) => void>>()
function __inputRefSetter(refObj: any, index: number) {
  let cache = __inputRefCaches.get(refObj)
  if (!cache) { cache = new Map(); __inputRefCaches.set(refObj, cache) }
  let fn = cache.get(index)
  if (!fn) { fn = (el: any) => { refObj.value[index] = el }; cache.set(index, fn) }
  return fn
}

export default function TotpSetupModal(props: any) {
  const $s = useSetup((props: any) => {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const appStore = useAppStore()

    // Step: 0 = verify identity, 1 = QR code, 2 = verify TOTP code
    const step = ref(0)
    const methodLoading = ref(true)
    const verificationMethod = ref<'email' | 'password'>('password')
    const verifyForm = ref({ emailCode: '', password: '' })
    const sendingCode = ref(false)
    const codeCooldown = ref(0)
    const cooldownTimer = ref<ReturnType<typeof setInterval> | null>(null)

    const setupLoading = ref(false)
    const setupData = ref<TotpSetupResponse | null>(null)
    const verifying = ref(false)
    const code = ref<string[]>(['', '', '', '', '', ''])
    const inputRefs = ref<(HTMLInputElement | null)[]>([])
    const qrCodeDataUrl = ref('')

    const stepDescription = computed(() => {
      switch (step.value) {
        case 0:
          return verificationMethod.value === 'email'
            ? t('profile.totp.verifyEmailFirst')
            : t('profile.totp.verifyPasswordFirst')
        case 1:
          return t('profile.totp.setupStep1')
        case 2:
          return t('profile.totp.setupStep2')
        default:
          return ''
      }
    })

    const canProceedFromVerify = computed(() => {
      if (verificationMethod.value === 'email') {
        return verifyForm.value.emailCode.length === 6
      }
      return verifyForm.value.password.length > 0
    })

    // Generate QR code as base64 when setupData changes
    watch(
      () => setupData.value?.qr_code_url,
      async (url) => {
        if (url) {
          try {
            qrCodeDataUrl.value = await QRCode.toDataURL(url, {
              width: 200,
              margin: 2,
              color: {
                dark: '#000000',
                light: '#ffffff'
              }
            })
          } catch (err) {
            console.error('Failed to generate QR code:', err)
          }
        }
      },
      { immediate: true }
    )

    const setInputRef = (el: any, index: number) => {
      inputRefs.value[index] = el as HTMLInputElement | null
    }

    const handleCodeInput = (event: Event, index: number) => {
      const input = event.target as HTMLInputElement
      const value = input.value.replace(/[^0-9]/g, '')
      code.value[index] = value

      if (value && index < 5) {
        nextTick(() => {
          inputRefs.value[index + 1]?.focus()
        })
      }
    }

    const handleKeydown = (event: KeyboardEvent, index: number) => {
      if (event.key === 'Backspace') {
        const input = event.target as HTMLInputElement
        // If current cell is empty and not the first, move to previous cell
        if (!input.value && index > 0) {
          event.preventDefault()
          inputRefs.value[index - 1]?.focus()
        }
        // Otherwise, let the browser handle the backspace naturally
        // The input event will sync code.value via handleCodeInput
      }
    }

    const handlePaste = (event: ClipboardEvent) => {
      event.preventDefault()
      const pastedData = event.clipboardData?.getData('text') || ''
      const digits = pastedData.replace(/[^0-9]/g, '').slice(0, 6).split('')

      // Update both the ref and the input elements
      digits.forEach((digit, index) => {
        code.value[index] = digit
        if (inputRefs.value[index]) {
          inputRefs.value[index]!.value = digit
        }
      })

      // Clear remaining inputs if pasted less than 6 digits
      for (let i = digits.length; i < 6; i++) {
        code.value[i] = ''
        if (inputRefs.value[i]) {
          inputRefs.value[i]!.value = ''
        }
      }

      const focusIndex = Math.min(digits.length, 5)
      nextTick(() => {
        inputRefs.value[focusIndex]?.focus()
      })
    }

    const copySecret = async () => {
      if (setupData.value) {
        try {
          await navigator.clipboard.writeText(setupData.value.secret)
          appStore.showSuccess(t('common.copied'))
        } catch {
          appStore.showError(t('common.copyFailed'))
        }
      }
    }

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

    const handleVerifyAndSetup = async () => {
      setupLoading.value = true

      try {
        const request = verificationMethod.value === 'email'
          ? { email_code: verifyForm.value.emailCode }
          : { password: verifyForm.value.password }

        setupData.value = await totpAPI.initiateSetup(request)
        step.value = 1
      } catch (err: any) {
        appStore.showError(extractApiErrorMessage(err, t('profile.totp.setupFailed')))
      } finally {
        setupLoading.value = false
      }
    }

    const handleVerify = async () => {
      const totpCode = code.value.join('')
      if (totpCode.length !== 6 || !setupData.value) return

      verifying.value = true

      try {
        await totpAPI.enable({
          totp_code: totpCode,
          setup_token: setupData.value.setup_token
        })
        appStore.showSuccess(t('profile.totp.enableSuccess'))
        emit('success')
      } catch (err: any) {
        appStore.showError(extractApiErrorMessage(err, t('profile.totp.verifyFailed')))
        code.value = ['', '', '', '', '', '']
        nextTick(() => {
          inputRefs.value[0]?.focus()
        })
      } finally {
        verifying.value = false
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

    return { t, handleSendCode, handleVerifyAndSetup, copySecret, handleVerify, setInputRef, inputRefs, handleCodeInput, handleKeydown, handlePaste, stepDescription, methodLoading, verifyForm, sendingCode, codeCooldown, verificationMethod, canProceedFromVerify, setupLoading, step, qrCodeDataUrl, setupData, code, verifying }
  }, props)
  const { t, handleSendCode, handleVerifyAndSetup, copySecret, handleVerify, setInputRef, inputRefs, handleCodeInput, handleKeydown, handlePaste, stepDescription, methodLoading, verifyForm, sendingCode, codeCooldown, verificationMethod, canProceedFromVerify, setupLoading, step, qrCodeDataUrl, setupData, code, verifying } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <div className={cls("fixed inset-0 z-50 overflow-y-auto", props.className)}
              onClick={($event: any) => { if ($event.target !== $event.currentTarget) return; $emit('close') }}>
              <div className="flex min-h-full items-center justify-center p-4">
                <div className="fixed inset-0 transition-opacity surface-overlay" onClick={($event: any) => $emit('close')}></div>
                <div className="relative w-full max-w-md transform border border-[var(--surface-edge)] p-6 shadow-xl transition-all surface-panel">
                  <div className="mb-6 text-center">
                    <h3 className="text-xl font-semibold text-gray-900 dark:text-white">{t('profile.totp.setupTitle')}</h3>
                    <p className="mt-2 text-sm surface-muted">{stepDescription.value}</p>
                  </div>
                  {step.value === 0 ? <div className="space-y-6">
                      {methodLoading.value ? <div className="flex items-center justify-center py-8"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500"></div></div> : <Fragment>{verificationMethod.value === 'email' ? <div className="space-y-4">
                              <div>
                                <label className="input-label">{t('profile.totp.emailCode')}</label>
                                <div className="flex gap-2">
                                  <input className="input flex-1"
                                    type="text"
                                    maxLength="6"
                                    inputMode="numeric"
                                    placeholder={t('profile.totp.enterEmailCode')}
                                    value={verifyForm.value.emailCode ?? ''}
                                    onChange={($event: any) => { verifyForm.value.emailCode = $event.target.value }} />
                                  <button className="btn btn-secondary whitespace-nowrap"
                                    type="button"
                                    disabled={sendingCode.value || codeCooldown.value > 0}
                                    onClick={handleSendCode}>
                                    {codeCooldown.value > 0 ? `${codeCooldown.value}s` : (sendingCode.value ? t('common.sending') : t('profile.totp.sendCode'))}
                                  </button>
                                </div>
                              </div>
                            </div> : <div className="space-y-4">
                              <div>
                                <label className="input-label">{t('profile.currentPassword')}</label>
                                <input className="input"
                                  type="password"
                                  autoComplete="current-password"
                                  placeholder={t('profile.totp.enterPassword')}
                                  value={verifyForm.value.password ?? ''}
                                  onChange={($event: any) => { verifyForm.value.password = $event.target.value }} />
                              </div>
                            </div>}<div className="flex justify-end gap-3 pt-4">
                            <button className="btn btn-secondary" type="button" onClick={($event: any) => $emit('close')}>{t('common.cancel')}</button>
                            <button className="btn btn-primary"
                              type="button"
                              disabled={!canProceedFromVerify.value || setupLoading.value}
                              onClick={handleVerifyAndSetup}>{setupLoading.value ? t('common.loading') : t('common.next')}</button>
                          </div></Fragment>}
                    </div> : null}
                  {step.value === 1 ? <div className="space-y-6">
                      {setupData.value ? <Fragment><div className="flex justify-center">
                            <div className="max-w-full rounded-lg border border-[var(--surface-edge)] p-4 surface-opaque">
                              <img className="aspect-square h-auto w-48 max-w-full" src={qrCodeDataUrl.value} alt="QR Code" />
                            </div>
                          </div><div className="text-center">
                            <p className="text-sm mb-2 surface-muted">{t('profile.totp.manualEntry')}</p>
                            <div className="flex min-w-0 items-center justify-center gap-2">
                              <code className="min-w-0 break-all rounded surface-inset px-3 py-2 font-mono text-sm">{setupData.value.secret}</code>
                              <button className="shrink-0 rounded p-1.5 hover:surface-hover surface-control surface-muted" type="button" onClick={copySecret}>
                                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                                  <path strokeLinecap="round"
                                    strokeLinejoin="round"
                                    d="M15.666 3.888A2.25 2.25 0 0013.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 01-.75.75H9a.75.75 0 01-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 01-2.25 2.25H6.75A2.25 2.25 0 014.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 011.927-.184"></path>
                                </svg>
                              </button>
                            </div>
                          </div></Fragment> : null}
                      <div className="flex justify-end gap-3 pt-4">
                        <button className="btn btn-secondary" type="button" onClick={($event: any) => $emit('close')}>{t('common.cancel')}</button>
                        <button className="btn btn-primary" type="button" disabled={!setupData.value} onClick={($event: any) => step.value = 2}>{t('common.next')}</button>
                      </div>
                    </div> : null}
                  {step.value === 2 ? <div className="space-y-6">
                      <form onSubmit={($event: any) => { $event.preventDefault(); handleVerify($event) }}>
                        <div className="mb-6">
                          <label className="input-label text-center block mb-3">{t('profile.totp.enterCode')}</label>
                          <div className="flex justify-center gap-1.5 sm:gap-2">
                            {vFor(6, (_, index) => (<input className="h-12 min-w-0 max-w-10 flex-1 rounded-lg border border-[var(--surface-edge)] surface-inset text-center text-lg font-semibold focus:border-primary-500 focus:ring-primary-500"
                                value={code.value[index]}
                                type="text"
                                maxLength="1"
                                inputMode="numeric"
                                pattern="[0-9]"
                                onInput={($event: any) => handleCodeInput($event, index)}
                                onKeyDown={($event: any) => handleKeydown($event, index)}
                                onPaste={handlePaste}
                                ref={__inputRefSetter(inputRefs, index)}
                                key={index} />))}
                          </div>
                        </div>
                        <div className="flex justify-end gap-3">
                          <button className="btn btn-secondary" type="button" onClick={($event: any) => step.value = 1}>{t('common.back')}</button>
                          <button className="btn btn-primary" type="submit" disabled={verifying.value || code.value.join('').length !== 6}>{verifying.value ? t('common.verifying') : t('profile.totp.verify')}</button>
                        </div>
                      </form>
                    </div> : null}
                </div>
              </div>
            </div>
    </>
  )
}
