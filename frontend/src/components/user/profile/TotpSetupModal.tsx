/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useCallback, useEffect, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { useAppStore } from '@/stores/app'
import { totpAPI } from '@/api'
import { extractApiErrorMessage } from '@/utils/apiError'
import type { TotpSetupResponse } from '@/types'
import QRCode from 'qrcode'

export default function TotpSetupModal(props: any) {
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t
  const propsRef = useRef(props)
  propsRef.current = props
  const emit = useCallback((event: string, ...args: any[]) => {
    const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }, [])

  // Step: 0 = verify identity, 1 = QR code, 2 = verify TOTP code
  const [step, setStep] = useState(0)
  const [methodLoading, setMethodLoading] = useState(true)
  const [verificationMethod, setVerificationMethod] = useState<'email' | 'password'>('password')
  const [verifyForm, setVerifyForm] = useState({ emailCode: '', password: '' })
  const [sendingCode, setSendingCode] = useState(false)
  const [codeCooldown, setCodeCooldown] = useState(0)
  const cooldownRef = useRef(codeCooldown)
  cooldownRef.current = codeCooldown
  const cooldownTimer = useRef<ReturnType<typeof setInterval> | null>(null)

  const [setupLoading, setSetupLoading] = useState(false)
  const [setupData, setSetupData] = useState<TotpSetupResponse | null>(null)
  const [verifying, setVerifying] = useState(false)
  const [code, setCode] = useState<string[]>(['', '', '', '', '', ''])
  const codeRef = useRef(code)
  codeRef.current = code
  const inputRefs = useRef<(HTMLInputElement | null)[]>([])
  const inputRefSetters = useRef(new Map<number, (el: any) => void>())
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState('')

  const getInputRef = (index: number) => {
    let fn = inputRefSetters.current.get(index)
    if (!fn) {
      fn = (el: any) => { inputRefs.current[index] = el }
      inputRefSetters.current.set(index, fn)
    }
    return fn
  }

  const stepDescription = (() => {
    switch (step) {
      case 0:
        return verificationMethod === 'email'
          ? t('profile.totp.verifyEmailFirst')
          : t('profile.totp.verifyPasswordFirst')
      case 1:
        return t('profile.totp.setupStep1')
      case 2:
        return t('profile.totp.setupStep2')
      default:
        return ''
    }
  })()

  const canProceedFromVerify = verificationMethod === 'email'
    ? verifyForm.emailCode.length === 6
    : verifyForm.password.length > 0

  // Generate QR code as base64 when setupData changes
  useEffect(() => {
    const url = setupData?.qr_code_url
    if (!url) return
    void (async () => {
      try {
        const dataUrl = await QRCode.toDataURL(url, {
          width: 200,
          margin: 2,
          color: {
            dark: '#000000',
            light: '#ffffff'
          }
        })
        setQrCodeDataUrl(dataUrl)
      } catch (err) {
        console.error('Failed to generate QR code:', err)
      }
    })()
  }, [setupData?.qr_code_url])

  const handleCodeInput = (event: FormEvent<HTMLInputElement>, index: number) => {
    const input = event.target as HTMLInputElement
    const value = input.value.replace(/[^0-9]/g, '')
    setCode(prev => {
      const next = [...prev]
      next[index] = value
      return next
    })

    if (value && index < 5) {
      queueMicrotask(() => {
        inputRefs.current[index + 1]?.focus()
      })
    }
  }

  const handleKeydown = (event: ReactKeyboardEvent<HTMLInputElement>, index: number) => {
    if (event.key === 'Backspace') {
      const input = event.target as HTMLInputElement
      // If current cell is empty and not the first, move to previous cell
      if (!input.value && index > 0) {
        event.preventDefault()
        inputRefs.current[index - 1]?.focus()
      }
      // Otherwise, let the browser handle the backspace naturally
      // The input event will sync code via handleCodeInput
    }
  }

  const handlePaste = (event: ReactClipboardEvent<HTMLInputElement>) => {
    event.preventDefault()
    const pastedData = event.clipboardData?.getData('text') || ''
    const digits = pastedData.replace(/[^0-9]/g, '').slice(0, 6).split('')

    // Update both the state and the input elements
    setCode(prev => {
      const next = [...prev]
      digits.forEach((digit, index) => {
        next[index] = digit
        if (inputRefs.current[index]) {
          inputRefs.current[index]!.value = digit
        }
      })

      // Clear remaining inputs if pasted less than 6 digits
      for (let i = digits.length; i < 6; i++) {
        next[i] = ''
        if (inputRefs.current[i]) {
          inputRefs.current[i]!.value = ''
        }
      }
      return next
    })

    const focusIndex = Math.min(digits.length, 5)
    queueMicrotask(() => {
      inputRefs.current[focusIndex]?.focus()
    })
  }

  const copySecret = async () => {
    if (setupData) {
      try {
        await navigator.clipboard.writeText(setupData.secret)
        useAppStore.getState().showSuccess(t('common.copied'))
      } catch {
        useAppStore.getState().showError(t('common.copyFailed'))
      }
    }
  }

  const loadVerificationMethod = async () => {
    setMethodLoading(true)
    try {
      const method = await totpAPI.getVerificationMethod()
      setVerificationMethod(method.method)
    } catch (err: any) {
      useAppStore.getState().showError(extractApiErrorMessage(err, tRef.current('common.error')))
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
        const next = cooldownRef.current - 1
        setCodeCooldown(next)
        if (next <= 0) {
          if (cooldownTimer.current) {
            clearInterval(cooldownTimer.current)
            cooldownTimer.current = null
          }
        }
      }, 1000)
    } catch (err: any) {
      useAppStore.getState().showError(extractApiErrorMessage(err, t('profile.totp.sendCodeFailed')))
    } finally {
      setSendingCode(false)
    }
  }

  const handleVerifyAndSetup = async () => {
    setSetupLoading(true)

    try {
      const request = verificationMethod === 'email'
        ? { email_code: verifyForm.emailCode }
        : { password: verifyForm.password }

      const data = await totpAPI.initiateSetup(request)
      setSetupData(data)
      setStep(1)
    } catch (err: any) {
      useAppStore.getState().showError(extractApiErrorMessage(err, t('profile.totp.setupFailed')))
    } finally {
      setSetupLoading(false)
    }
  }

  const handleVerify = async () => {
    const totpCode = codeRef.current.join('')
    if (totpCode.length !== 6 || !setupData) return

    setVerifying(true)

    try {
      await totpAPI.enable({
        totp_code: totpCode,
        setup_token: setupData.setup_token
      })
      useAppStore.getState().showSuccess(t('profile.totp.enableSuccess'))
      emit('success')
    } catch (err: any) {
      useAppStore.getState().showError(extractApiErrorMessage(err, t('profile.totp.verifyFailed')))
      setCode(['', '', '', '', '', ''])
      queueMicrotask(() => {
        inputRefs.current[0]?.focus()
      })
    } finally {
      setVerifying(false)
    }
  }

  useEffect(() => {
    void loadVerificationMethod()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => () => {
    if (cooldownTimer.current) {
      clearInterval(cooldownTimer.current)
      cooldownTimer.current = null
    }
  }, [])

  return (
    <>
      <div className={cls("fixed inset-0 z-50 overflow-y-auto", props.className)}
        onClick={($event: any) => { if ($event.target !== $event.currentTarget) return; emit('close') }}>
        <div className="flex min-h-full items-center justify-center p-4">
          <div className="fixed inset-0 transition-opacity surface-overlay" onClick={() => emit('close')}></div>
          <div className="relative w-full max-w-md transform border border-[var(--surface-edge)] p-6 shadow-xl transition-all surface-panel">
            <div className="mb-6 text-center">
              <h3 className="text-xl font-semibold text-gray-900 dark:text-white">{t('profile.totp.setupTitle')}</h3>
              <p className="mt-2 text-sm surface-muted">{stepDescription}</p>
            </div>
            {step === 0 ? <div className="space-y-6">
              {methodLoading ? <div className="flex items-center justify-center py-8"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500"></div></div> : <Fragment>{verificationMethod === 'email' ? <div className="space-y-4">
                <div>
                  <label className="input-label">{t('profile.totp.emailCode')}</label>
                  <div className="flex gap-2">
                    <input className="input flex-1"
                      type="text"
                      maxLength={6}
                      inputMode="numeric"
                      placeholder={t('profile.totp.enterEmailCode')}
                      value={verifyForm.emailCode ?? ''}
                      onChange={($event: any) => { const emailCode = $event.target.value; setVerifyForm(prev => ({ ...prev, emailCode })) }} />
                    <button className="btn btn-secondary whitespace-nowrap"
                      type="button"
                      disabled={sendingCode || codeCooldown > 0}
                      onClick={handleSendCode}>
                      {codeCooldown > 0 ? `${codeCooldown}s` : (sendingCode ? t('common.sending') : t('profile.totp.sendCode'))}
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
                    value={verifyForm.password ?? ''}
                    onChange={($event: any) => { const password = $event.target.value; setVerifyForm(prev => ({ ...prev, password })) }} />
                </div>
              </div>}<div className="flex justify-end gap-3 pt-4">
                <button className="btn btn-secondary" type="button" onClick={() => emit('close')}>{t('common.cancel')}</button>
                <button className="btn btn-primary"
                  type="button"
                  disabled={!canProceedFromVerify || setupLoading}
                  onClick={handleVerifyAndSetup}>{setupLoading ? t('common.loading') : t('common.next')}</button>
              </div></Fragment>}
            </div> : null}
            {step === 1 ? <div className="space-y-6">
              {setupData ? <Fragment><div className="flex justify-center">
                <div className="max-w-full rounded-lg border border-[var(--surface-edge)] p-4 surface-opaque">
                  <img className="aspect-square h-auto w-48 max-w-full" src={qrCodeDataUrl} alt="QR Code" />
                </div>
              </div><div className="text-center">
                <p className="text-sm mb-2 surface-muted">{t('profile.totp.manualEntry')}</p>
                <div className="flex min-w-0 items-center justify-center gap-2">
                  <code className="min-w-0 break-all rounded surface-inset px-3 py-2 font-mono text-sm">{setupData.secret}</code>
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
                <button className="btn btn-secondary" type="button" onClick={() => emit('close')}>{t('common.cancel')}</button>
                <button className="btn btn-primary" type="button" disabled={!setupData} onClick={() => setStep(2)}>{t('common.next')}</button>
              </div>
            </div> : null}
            {step === 2 ? <div className="space-y-6">
              <form onSubmit={event => { event.preventDefault(); handleVerify() }}>
                <div className="mb-6">
                  <label className="input-label text-center block mb-3">{t('profile.totp.enterCode')}</label>
                  <div className="flex justify-center gap-1.5 sm:gap-2">
                    {Array.from({ length: 6 }, (_, index) => (<input className="h-12 min-w-0 max-w-10 flex-1 rounded-lg border border-[var(--surface-edge)] surface-inset text-center text-lg font-semibold focus:border-primary-500 focus:ring-primary-500"
                      value={code[index]}
                      type="text"
                      maxLength={1}
                      inputMode="numeric"
                      pattern="[0-9]"
                      onInput={($event: any) => handleCodeInput($event, index)}
                      onKeyDown={($event: any) => handleKeydown($event, index)}
                      onPaste={handlePaste}
                      ref={getInputRef(index)}
                      key={index} />))}
                  </div>
                </div>
                <div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" type="button" onClick={() => setStep(1)}>{t('common.back')}</button>
                  <button className="btn btn-primary" type="submit" disabled={verifying || code.join('').length !== 6}>{verifying ? t('common.verifying') : t('profile.totp.verify')}</button>
                </div>
              </form>
            </div> : null}
          </div>
        </div>
      </div>
    </>
  )
}
