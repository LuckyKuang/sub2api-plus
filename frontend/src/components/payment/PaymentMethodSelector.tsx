import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { cx } from '@/components/common/primitives'
import { METHOD_ORDER, isBuiltInAlipayMethod, isBuiltInWxpayMethod } from '@/features/payment/providerConfig'
import alipayIcon from '@/assets/icons/alipay.svg'
import wxpayIcon from '@/assets/icons/wxpay.svg'
import stripeIcon from '@/assets/icons/stripe.svg'
import airwallexIcon from '@/assets/icons/airwallex.svg'
import paymentIcon from '@/assets/icons/payment.svg'

export interface PaymentMethodOption {
  type: string
  display_name?: string
  fee_rate: number
  available: boolean
}

const METHOD_ICONS: Record<string, string> = {
  alipay: alipayIcon,
  wxpay: wxpayIcon,
  stripe: stripeIcon,
  airwallex: airwallexIcon,
  credit_card: paymentIcon,
}

function methodIcon(type: string): string {
  if (isBuiltInAlipayMethod(type)) return METHOD_ICONS.alipay
  if (isBuiltInWxpayMethod(type)) return METHOD_ICONS.wxpay
  if (type === 'airwallex') return METHOD_ICONS.airwallex
  return METHOD_ICONS[type] || paymentIcon
}

function methodSelectedClass(type: string): string {
  if (isBuiltInAlipayMethod(type)) return 'border-[#02A9F1] bg-linear-to-br from-blue-50 to-cyan-50/[0.4] text-gray-900 shadow-md shadow-blue-500/15 dark:from-blue-950 dark:to-blue-900/40 dark:text-gray-100'
  if (isBuiltInWxpayMethod(type)) return 'border-[#09BB07] bg-linear-to-br from-green-50 to-emerald-50/[0.4] text-gray-900 shadow-md shadow-emerald-500/15 dark:from-green-950 dark:to-emerald-900/40 dark:text-gray-100'
  if (type === 'stripe') return 'border-[#676BE5] bg-linear-to-br from-indigo-50 to-violet-50/[0.4] text-gray-900 shadow-md shadow-indigo-500/15 dark:from-indigo-950 dark:to-violet-900/40 dark:text-gray-100'
  if (type === 'airwallex') return 'border-[#FF6B3D] bg-linear-to-br from-orange-50 to-amber-50/[0.4] text-gray-900 shadow-md shadow-orange-500/15 dark:border-[#FF8E3C] dark:from-orange-950 dark:to-amber-900/40 dark:text-gray-100'
  return 'border-primary-500 bg-linear-to-br from-primary-50 to-primary-100/40 text-gray-900 shadow-md shadow-primary-500/15 dark:from-primary-950 dark:to-primary-900/40 dark:text-gray-100'
}

export function PaymentMethodSelector({ methods, selected, onSelect }: { methods: PaymentMethodOption[]; selected: string; onSelect: (type: string) => void }) {
  const { t } = useTranslation()
  const sortedMethods = useMemo(() => {
    const order: readonly string[] = METHOD_ORDER
    return [...methods].sort((a, b) => {
      const ai = order.indexOf(a.type)
      const bi = order.indexOf(b.type)
      return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi)
    })
  }, [methods])
  const methodLabel = (method: PaymentMethodOption) => method.display_name || t(`payment.methods.${method.type}`, { defaultValue: method.type })
  return <div>
    <label className="mb-2 block text-sm font-medium surface-muted">{t('payment.paymentMethod')}</label>
    <div data-testid="payment-method-grid" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {sortedMethods.map(method => <button key={method.type} type="button" title={methodLabel(method)} disabled={!method.available} aria-pressed={selected === method.type}
        className={cx('relative flex h-[60px] min-w-0 flex-col items-center justify-center rounded-lg border px-3 transition-all',
          !method.available ? 'cursor-not-allowed border-[var(--surface-edge)] surface-inset opacity-50'
            : selected === method.type ? methodSelectedClass(method.type)
              : 'border-[var(--surface-edge)] surface-inset text-gray-700 hover:border-primary-400 hover:shadow-sm dark:text-gray-200 dark:hover:border-dark-500')}
        onClick={() => { if (method.available) onSelect(method.type) }}>
        <span className="flex w-full min-w-0 items-center justify-center gap-2">
          <img src={methodIcon(method.type)} alt={methodLabel(method)} className="h-7 w-7 shrink-0 object-contain" />
          <span className="flex min-w-0 flex-col items-start leading-none">
            <span data-testid="payment-method-label" className="block w-full truncate text-base font-semibold">{methodLabel(method)}</span>
            {method.fee_rate > 0 && <span className="rounded-md bg-amber-500/10 px-1.5 text-[10px] tracking-wide text-amber-700 dark:text-amber-300">{t('payment.fee')} {method.fee_rate}%</span>}
          </span>
        </span>
      </button>)}
    </div>
  </div>
}
