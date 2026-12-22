import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Portal, useFocusStack } from '@/components/common/overlay'
import { useAppStore } from '@/stores/app'

interface TotpLoginModalProps {
  userEmailMasked?: string
  onVerify: (code: string) => Promise<void>
  onCancel: () => void
}

export function TotpLoginModal({ userEmailMasked, onVerify, onCancel }: TotpLoginModalProps) {
  const { t } = useTranslation()
  const panel = useRef<HTMLDivElement>(null)
  const cells = useRef<(HTMLInputElement | null)[]>([])
  const pending = useRef(false)
  const [digits, setDigits] = useState<string[]>(Array(6).fill(''))
  const [verifying, setVerifying] = useState(false)
  useFocusStack({ open: true, panelRef: panel, onClose: onCancel, closeOnEscape: false })
  useEffect(() => { if (!verifying) cells.current[0]?.focus() }, [verifying])

  async function update(next: string[], focus: number) {
    if (pending.current) return
    setDigits(next)
    const code = next.join('')
    if (code.length !== 6) {
      cells.current[Math.min(focus, 5)]?.focus()
      return
    }
    pending.current = true
    setVerifying(true)
    try {
      await onVerify(code)
    } catch (error) {
      if (!panel.current) return
      useAppStore.getState().showError(error instanceof Error && error.message ? error.message : t('profile.totp.loginFailed'))
      setDigits(Array(6).fill(''))
      pending.current = false
      setVerifying(false)
    }
  }

  function fill(text: string) {
    const value = text.replace(/\D/g, '').slice(0, 6)
    void update(Array.from({ length: 6 }, (_, i) => value[i] ?? ''), value.length)
  }

  return <Portal stackId="totp-login" className="fixed inset-0 z-50 overflow-y-auto">
    <div className="flex min-h-full items-center justify-center p-4">
      <div className="fixed inset-0 transition-opacity surface-overlay" />
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="totp-title" tabIndex={-1}
        className="relative w-full max-w-md transform p-6 shadow-xl transition-all surface-panel">
        <div className="mb-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary-100/[0.15] dark:bg-primary-900/30">
            <svg aria-hidden="true" className="h-6 w-6 text-primary-600 dark:text-primary-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
            </svg>
          </div>
          <h3 id="totp-title" className="mt-4 text-xl font-semibold text-gray-900 dark:text-white">{t('profile.totp.loginTitle')}</h3>
          <p className="mt-2 text-sm surface-muted">{t('profile.totp.loginHint')}</p>
          {userEmailMasked && <p className="mt-1 text-sm font-medium surface-muted">{userEmailMasked}</p>}
        </div>
        <div className="mb-6">
          <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} aria-hidden="true" tabIndex={-1}
            className="pointer-events-none absolute left-0 top-0 h-px w-px opacity-0" disabled={verifying} value=""
            onChange={event => fill(event.target.value)} />
          <div className="flex justify-center gap-1.5 sm:gap-2">
            {digits.map((digit, index) => <input key={index} ref={node => { cells.current[index] = node }}
              aria-label={t('profile.totp.enterCode') + ' ' + (index + 1)} type="text" maxLength={1} inputMode="numeric" pattern="[0-9]" autoComplete="off"
              className="h-12 min-w-0 max-w-10 flex-1 rounded-lg border border-[var(--surface-edge)] text-center text-lg font-semibold focus:border-primary-500 focus:ring-primary-500"
              disabled={verifying} value={digit} onChange={event => {
                const next = event.target.value.replace(/\D/g, '').slice(0, 1)
                void update(digits.map((old, i) => index === i ? next : old), next ? index + 1 : index)
              }} onKeyDown={event => {
                if (event.key === 'Backspace' && !digit && index > 0) {
                  event.preventDefault()
                  cells.current[index - 1]?.focus()
                }
              }} onPaste={event => { event.preventDefault(); fill(event.clipboardData.getData('text')) }} />)}
          </div>
          {verifying && <div role="status" className="mt-3 flex items-center justify-center gap-2 text-sm surface-muted">
            <div className="h-4 w-4 animate-spin rounded-full border-b-2 border-primary-500" />{t('common.verifying')}
          </div>}
        </div>
        <button type="button" className="btn btn-secondary w-full" disabled={verifying} onClick={onCancel}>{t('common.cancel')}</button>
      </div>
    </div>
  </Portal>
}
