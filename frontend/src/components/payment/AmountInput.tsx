import { useEffect, useMemo, useState, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { RechargeBonusTier } from '@/types/payment'
import { cx } from '@/components/common/primitives'
import { formatRechargeBonusNumber, quoteRechargeBonus, type RechargeBonusMode } from '@/utils/rechargeBonus'
import { formatPaymentAmount } from '@/features/payment/paymentUtils'

const DEFAULT_AMOUNTS = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000]
const AMOUNT_PATTERN = /^\d*(\.\d{0,2})?$/

interface Props {
  amounts?: number[]
  value: number | null
  onChange: (value: number | null) => void
  min?: number
  max?: number
  /** Recharge bonus tiers (ascending by min_amount); empty hides badge and second line. */
  bonusTiers?: RechargeBonusTier[]
  bonusMode?: RechargeBonusMode
  /** 1 payment currency unit = multiplier USD. */
  multiplier?: number
  currency?: string
}

export function AmountInput({ amounts = DEFAULT_AMOUNTS, value, onChange, min = 0, max = 0, bonusTiers = [], bonusMode = 'bonus', multiplier = 1, currency }: Props) {
  const { t } = useTranslation()
  const [customText, setCustomText] = useState(value !== null ? String(value) : '')

  // Keep the text in sync with outside changes (quick amounts, wechat resume).
  useEffect(() => {
    if (value !== null && String(value) !== customText) setCustomText(String(value))
    // customText intentionally excluded: only external value changes resync it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  // 0 = no limit
  const filteredAmounts = useMemo(() => amounts.filter(a => (min <= 0 || a >= min) && (max <= 0 || a <= max)), [amounts, min, max])
  const showSecondLine = bonusTiers.length > 0

  const currencyDigits = (): number => {
    if (!currency) return 2
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
    } catch {
      return 2
    }
  }
  const quoteFor = (amt: number) => quoteRechargeBonus(bonusTiers, amt, { multiplier, mode: bonusMode, currencyDigits: currencyDigits() })
  // Promo badge: bonus "+20%", discount "20% OFF"
  const badgeText = (amt: number) => {
    const percent = formatRechargeBonusNumber(quoteFor(amt).percent)
    return bonusMode === 'discount' ? `${percent}% OFF` : `+${percent}%`
  }
  const secondLine = (amt: number) => {
    const quote = quoteFor(amt)
    if (bonusMode === 'discount') return t('payment.rechargeBonus.payShort', { amount: formatPaymentAmount(quote.payBase, currency) })
    return t('payment.rechargeBonus.creditedShort', { amount: '$' + quote.credited.toFixed(2) })
  }
  const placeholderText = min > 0 && max > 0 ? `${min} - ${max}` : min > 0 ? `≥ ${min}` : max > 0 ? `≤ ${max}` : t('payment.enterAmount')

  const selectAmount = (amt: number) => {
    setCustomText(String(amt))
    onChange(amt)
  }
  const handleInput = (event: ChangeEvent<HTMLInputElement>) => {
    const val = event.target.value
    if (!AMOUNT_PATTERN.test(val)) return
    setCustomText(val)
    if (val === '') { onChange(null); return }
    const num = parseFloat(val)
    onChange(!isNaN(num) && num > 0 ? num : null)
  }

  return <div className="space-y-4">
    {/* Quick Amount Buttons */}
    <div>
      <label className="mb-2 block text-sm font-medium surface-muted">{t('payment.quickAmounts')}</label>
      <div className="grid grid-cols-3 gap-x-4 gap-y-4 pt-2 lg:grid-cols-4">
        {filteredAmounts.map(amt => {
          const quote = quoteFor(amt)
          return <button key={amt} type="button" data-testid={`quick-amount-${amt}`} aria-pressed={value === amt} onClick={() => selectAmount(amt)}
            className={cx('relative rounded-lg border-2 px-3 py-3 text-center font-medium tabular-nums transition-all',
              value === amt
                ? 'border-primary-500 bg-linear-to-br from-primary-50 to-primary-100/50 text-primary-700 shadow-md shadow-primary-500/15 dark:border-primary-400 dark:from-primary-900/40 dark:to-primary-950/40 dark:text-primary-300'
                : quote.percent > 0
                  ? 'border-red-200 surface-inset text-gray-700 hover:border-red-300 dark:border-red-500/40 dark:text-gray-200 dark:hover:border-red-400/60'
                  : 'border-[var(--surface-edge)] surface-inset text-gray-700 hover:border-primary-400 dark:text-gray-200 dark:hover:border-dark-500')}>
            {quote.percent > 0 && <span className="pointer-events-none absolute -right-2 -top-3 z-10 rotate-12" data-testid="quick-amount-bonus-badge">
              <span className="relative flex items-center gap-1 whitespace-nowrap rounded-md bg-red-600 py-0.5 pl-1.5 pr-1 text-[11px] font-extrabold leading-tight tracking-tight text-white shadow-md ring-2 ring-white before:pointer-events-none before:absolute before:inset-[2px] before:rounded-sm before:border before:border-dotted before:border-white/70 dark:bg-red-500 dark:ring-dark-800">
                <span>{badgeText(amt)}</span>
                <span className="console-data-mark h-1 w-1 shrink-0 rounded-full bg-white" />
              </span>
            </span>}
            <span className="block">{amt}</span>
            {showSecondLine && <span className={cx('mt-0.5 block text-[11px] font-normal leading-tight', quote.percent > 0 ? 'text-red-600 dark:text-red-300' : 'surface-muted')}
              data-testid="quick-amount-credited">{secondLine(amt)}</span>}
          </button>
        })}
      </div>
    </div>

    {/* Custom Amount Input */}
    <div>
      <label className="mb-2 block text-sm font-medium surface-muted">{t('payment.customAmount')}</label>
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 surface-muted">$</span>
        <input type="text" inputMode="decimal" value={customText} placeholder={placeholderText} className="input w-full py-3 pl-8 pr-4" onChange={handleInput} />
      </div>
    </div>
  </div>
}
