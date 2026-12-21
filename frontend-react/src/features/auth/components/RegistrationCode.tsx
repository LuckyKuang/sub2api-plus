import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { validateInvitationCode, validatePromoCode } from '@/api/auth'
import { Icon } from '@/components/common/Icon'
import { cx } from '@/components/common/primitives'

type Kind = 'invitation' | 'promo' | 'affiliate'
type Result = { value: string; valid: boolean; message: string; bonus?: number }
const promoErrors: Record<string, string> = {
  PROMO_CODE_NOT_FOUND: 'auth.promoCodeNotFound',
  PROMO_CODE_EXPIRED: 'auth.promoCodeExpired',
  PROMO_CODE_DISABLED: 'auth.promoCodeDisabled',
  PROMO_CODE_MAX_USED: 'auth.promoCodeMaxUsed',
  PROMO_CODE_ALREADY_USED: 'auth.promoCodeAlreadyUsed',
}

// Each field owns its debounce and request lifetime. A changed code must never
// inherit the previous code's validity, even during the debounce interval.
export function useRegistrationCode(kind: 'invitation' | 'promo', raw: string, enabled: boolean) {
  const code = enabled ? raw.trim() : ''
  const [result, setResult] = useState<Result | null>(null)
  const [inflight, setInflight] = useState(false)
  const requestId = useRef(0)
  const timer = useRef<number | undefined>(undefined)
  const failure = kind === 'promo' ? 'auth.promoCodeInvalid' : 'auth.invitationCodeInvalid'
  const validate = useCallback(async (value: string): Promise<Result> => {
    if (timer.current !== undefined) { window.clearTimeout(timer.current); timer.current = undefined }
    const id = ++requestId.current
    setInflight(true)
    let next: Result
    try {
      if (kind === 'promo') {
        const reply = await validatePromoCode(value)
        next = { value, valid: reply.valid, bonus: reply.bonus_amount,
          message: reply.valid ? '' : promoErrors[reply.error_code || ''] || failure }
      } else {
        const reply = await validateInvitationCode(value)
        next = { value, valid: reply.valid, message: reply.valid ? '' : failure }
      }
    } catch {
      next = { value, valid: false, message: failure }
    }
    if (id === requestId.current) { setResult(next); setInflight(false) }
    return next
  }, [kind, failure])
  useEffect(() => {
    requestId.current++
    setResult(null)
    setInflight(false)
    if (!code) return
    timer.current = window.setTimeout(() => { timer.current = undefined; void validate(code) }, 500)
    return () => {
      requestId.current++
      if (timer.current !== undefined) { window.clearTimeout(timer.current); timer.current = undefined }
    }
  }, [code, validate])
  const current = result?.value === code ? result : null
  return {
    checking: !!code && !current,
    inflight,
    valid: !!current?.valid,
    error: current?.message || '',
    bonus: current?.bonus,
    validate: () => (code ? validate(code) : Promise.resolve(null)),
  }
}

export function RegistrationCode({ kind, value, onChange, disabled, state, requiredError }: {
  kind: Kind
  value: string
  onChange(value: string): void
  disabled: boolean
  state?: ReturnType<typeof useRegistrationCode>
  requiredError?: boolean
}) {
  const { t } = useTranslation()
  const promo = kind === 'promo'
  const invalid = !!state?.error || requiredError
  const id = kind + '_code'
  return <div data-testid={kind === 'affiliate' ? 'affiliate-invitation-field' : undefined}>
    <label className="input-label" htmlFor={id}>
      {t(promo ? 'auth.promoCodeLabel' : 'auth.invitationCodeLabel')}
      {kind !== 'invitation' && <>{' '}<span className="ml-1 text-xs font-normal surface-muted">({t('common.optional')})</span></>}
    </label>
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
        <Icon name={promo ? 'gift' : 'key'} className={state?.valid ? 'text-green-500' : 'surface-muted'} />
      </span>
      <input type="text" id={id} value={value} onChange={event => onChange(event.target.value)} disabled={disabled}
        aria-invalid={!!invalid} placeholder={t(promo ? 'auth.promoCodePlaceholder' : 'auth.invitationCodePlaceholder')}
        className={cx('input pl-9', state && 'pr-9', state?.valid && 'border-green-500 focus:border-green-500 focus:ring-green-500',
          invalid && 'border-red-500 focus:border-red-500 focus:ring-red-500')} />
      {(state?.checking || state?.valid || invalid) && <span className="absolute inset-y-0 right-0 flex items-center pr-3">
        {state?.checking ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-gray-400 border-t-transparent" /> :
          <Icon name={state?.valid ? 'checkCircle' : 'exclamationCircle'} className={state?.valid ? 'text-green-500' : 'text-red-500'} />}
      </span>}
    </div>
    {state?.valid && <div className="mt-1.5 flex items-center gap-1.5 rounded-lg bg-green-50/[0.15] px-2.5 py-1.5 dark:bg-green-900/20">
      <Icon name="checkCircle" className="text-green-600 dark:text-green-400" />
      <span className="text-xs text-green-700 dark:text-green-400">
        {promo ? t('auth.promoCodeValid', { amount: state.bonus?.toFixed(2) }) : t('auth.invitationCodeValid')}
      </span>
    </div>}
  </div>
}
