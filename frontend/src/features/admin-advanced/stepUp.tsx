import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Dialog } from '@/components/common/overlay'
import { Button, Input } from '@/components/common/primitives'
import { stepUp } from '@/api/totp'
import { useAppStore } from '@/stores/app'

export class StepUpCancelledError extends Error {
  readonly code = 'STEP_UP_CANCELLED'
  constructor() { super('step-up verification cancelled by user'); this.name = 'StepUpCancelledError' }
}
export function isStepUpCancelled(error: unknown): boolean { return error instanceof StepUpCancelledError }
export function stepUpMarker(error: unknown): string {
  if (!error || typeof error !== 'object') return ''
  const value = error as { code?: unknown; reason?: unknown }
  return [value.code, value.reason].find((item): item is string => typeof item === 'string' && item.startsWith('STEP_UP')) ?? ''
}
export function isStepUpBlocked(error: unknown): boolean { return ['STEP_UP_TOTP_NOT_ENABLED', 'STEP_UP_ADMIN_API_KEY_FORBIDDEN'].includes(stepUpMarker(error)) }
export function isStepUpRequired(error: unknown): boolean { return stepUpMarker(error) === 'STEP_UP_REQUIRED' }

/** Shared page-level controller. The original action is retried at most once. */
export function useStepUp() {
  const { t } = useTranslation()
  const showToast = useAppStore(state => state.showToast)
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [error, setError] = useState('')
  const resolver = useRef<((ok: boolean) => void) | null>(null)
  const prompt = useCallback(() => new Promise<boolean>(resolve => {
    resolver.current = resolve
    setCode(''); setError(''); setOpen(true)
  }), [])
  const finish = useCallback((ok: boolean) => {
    setOpen(false); resolver.current?.(ok); resolver.current = null
  }, [])
  useEffect(() => () => { resolver.current?.(false); resolver.current = null }, [])
  const run = useCallback(async <T,>(action: () => Promise<T>): Promise<T> => {
    try { return await action() } catch (cause) {
      if (!isStepUpRequired(cause)) throw cause
      const ok = await prompt()
      if (!ok) throw new StepUpCancelledError()
      return action()
    }
  }, [prompt])
  const submit = useCallback(async () => {
    if (!/^\d{6}$/.test(code) || verifying) return
    setVerifying(true); setError('')
    try { await stepUp(code); setVerifying(false); finish(true) } catch (cause) {
      setVerifying(false); setCode('')
      const message = cause && typeof cause === 'object' && 'message' in cause ? String(cause.message) : ''
      setError(message || t('stepUp.verifyFailed'))
      showToast('error', message || t('stepUp.verifyFailed'))
    }
  }, [code, verifying, finish, showToast, t])
  const dialog = <Dialog open={open} onClose={() => { if (!verifying) finish(false) }} title={t('stepUp.title')} width="narrow">
    <p className="mb-4 text-sm surface-muted">{t('stepUp.hint')}</p>
    <Input label={t('common.verifying')} value={code} onChange={value => setCode(value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" maxLength={6} disabled={verifying} error={error} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void submit() } }} />
    <div className="mt-4 flex justify-end gap-2"><Button variant="secondary" disabled={verifying} onClick={() => finish(false)}>{t('common.cancel')}</Button><Button loading={verifying} disabled={code.length !== 6} onClick={() => void submit()}>{t('common.verifying')}</Button></div>
  </Dialog>
  return { run, dialog }
}

export function reportStepUpError(error: unknown, t: (key: string) => string, showToast: (type: 'error', message: string) => void): boolean {
  if (isStepUpCancelled(error)) return true
  if (isStepUpBlocked(error)) {
    showToast('error', stepUpMarker(error) === 'STEP_UP_ADMIN_API_KEY_FORBIDDEN' ? t('stepUp.adminApiKeyForbidden') : t('stepUp.notEnabled'))
    return true
  }
  return false
}
export function errorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'message' in error && String((error as { message: unknown }).message)) return String((error as { message: unknown }).message)
  return fallback
}
