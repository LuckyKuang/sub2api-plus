// Ported 1:1 from frontend/src/components/auth/TotpStepUpDialog.vue
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { totpAPI } from '@/api'
import { useAppStore } from '@/stores/app'
import type { StepUpController } from '@/lib/vueStepUp'

export default function TotpStepUpDialog({ controller }: { controller: StepUpController }) {
  const { t } = useTranslation()
  const showError = useAppStore(state => state.showError)
  const [visible, setVisible] = useState(controller.visible.value)
  const [verifying, setVerifying] = useState(false)
  const [code, setCode] = useState<string[]>(['', '', '', '', '', ''])
  const inputRefs = useRef<Array<HTMLInputElement | null>>([])
  const hiddenOtpInputRef = useRef<HTMLInputElement | null>(null)
  const verifyingRef = useRef(false)
  verifyingRef.current = verifying
  const codeRef = useRef(code)
  codeRef.current = code

  useEffect(() => controller.subscribe(() => setVisible(controller.visible.value)), [controller])

  // Focus the first cell whenever the dialog opens.
  useEffect(() => {
    if (!visible) return
    resetInputs()
    const frame = requestAnimationFrame(() => inputRefs.current[0]?.focus())
    return () => cancelAnimationFrame(frame)
  }, [visible])

  // Auto-submit once 6 digits are entered.
  const joined = code.join('')
  useEffect(() => {
    if (joined.length === 6 && !verifyingRef.current) void submit(joined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined])

  async function submit(otp: string) {
    setVerifying(true)
    try {
      await totpAPI.stepUp(otp)
      setVerifying(false)
      resetInputs()
      controller.onVerified()
    } catch (err: any) {
      setVerifying(false)
      showError(err?.message || t('stepUp.verifyFailed'))
      resetInputs()
      requestAnimationFrame(() => inputRefs.current[0]?.focus())
    }
  }

  function resetInputs() {
    setCode(['', '', '', '', '', ''])
    inputRefs.current.forEach(input => { if (input) input.value = '' })
    if (hiddenOtpInputRef.current) hiddenOtpInputRef.current.value = ''
  }

  function handleCancel() {
    if (verifying) return
    controller.onCancel()
  }

  const handleCodeInput = (event: React.FormEvent<HTMLInputElement>, index: number) => {
    const input = event.target as HTMLInputElement
    const value = input.value.replace(/[^0-9]/g, '')
    input.value = value
    setCode(previous => previous.map((item, i) => i === index ? value : item))
    if (value && index < 5) requestAnimationFrame(() => inputRefs.current[index + 1]?.focus())
  }

  const handleHiddenOtpInput = (event: React.FormEvent<HTMLInputElement>) => {
    const input = event.target as HTMLInputElement
    const digits = input.value.replace(/[^0-9]/g, '').slice(0, 6).split('')
    setCode(Array.from({ length: 6 }, (_, i) => digits[i] || ''))
    for (let i = 0; i < 6; i++) if (inputRefs.current[i]) inputRefs.current[i]!.value = digits[i] || ''
  }

  const handleKeydown = (event: React.KeyboardEvent<HTMLInputElement>, index: number) => {
    if (event.key === 'Backspace') {
      const input = event.target as HTMLInputElement
      if (!input.value && index > 0) {
        event.preventDefault()
        inputRefs.current[index - 1]?.focus()
      }
    }
  }

  const handlePaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault()
    const pastedData = event.clipboardData?.getData('text') || ''
    const digits = pastedData.replace(/[^0-9]/g, '').slice(0, 6).split('')
    setCode(Array.from({ length: 6 }, (_, i) => digits[i] || ''))
    for (let i = 0; i < 6; i++) if (inputRefs.current[i]) inputRefs.current[i]!.value = digits[i] || ''
    const focusIndex = Math.min(digits.length, 5)
    requestAnimationFrame(() => inputRefs.current[focusIndex]?.focus())
  }

  if (!visible) return null
  return <div className="fixed inset-0 z-[60] overflow-y-auto">
    <div className="flex min-h-full items-center justify-center p-4">
      <div className="fixed inset-0 transition-opacity surface-overlay" onClick={handleCancel}></div>
      <div className="relative w-full max-w-md transform p-6 shadow-xl transition-all surface-panel">
        <div className="mb-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary-100/[0.15] dark:bg-primary-900/30">
            <svg className="h-6 w-6 text-primary-600 dark:text-primary-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
            </svg>
          </div>
          <h3 className="mt-4 text-xl font-semibold text-gray-900 dark:text-white">{t('stepUp.title')}</h3>
          <p className="mt-2 text-sm surface-muted">{t('stepUp.hint')}</p>
        </div>
        <div className="mb-6">
          <input ref={hiddenOtpInputRef} type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
            className="pointer-events-none absolute left-0 top-0 h-px w-px opacity-0" aria-hidden="true" tabIndex={-1}
            onInput={handleHiddenOtpInput} />
          <div className="flex justify-center gap-1.5 sm:gap-2">
            {Array.from({ length: 6 }, (_, index) => <input key={index} ref={el => { inputRefs.current[index] = el }} type="text" maxLength={1}
              inputMode="numeric" pattern="[0-9]" autoComplete="off"
              className="h-12 min-w-0 max-w-10 flex-1 rounded-lg border border-[var(--surface-edge)] text-center text-lg font-semibold focus:border-primary-500 focus:ring-primary-500"
              disabled={verifying} value={code[index] ?? ''}
              onInput={event => handleCodeInput(event, index)} onKeyDown={event => handleKeydown(event, index)} onPaste={handlePaste} />)}
          </div>
          {verifying && <div className="mt-3 flex items-center justify-center gap-2 text-sm surface-muted">
            <div className="h-4 w-4 animate-spin rounded-full border-b-2 border-primary-500"></div>
            {t('common.verifying')}
          </div>}
        </div>
        <button type="button" className="btn btn-secondary w-full" disabled={verifying} onClick={handleCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </div>
  </div>
}
