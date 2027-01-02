import type { Format } from '@number-flow/react'
import type { SubscriptionPlan } from '@/types/payment'
import { METHOD_ORDER, getPaymentPopupFeatures } from './providerConfig'
export { getPaymentPopupFeatures, isBuiltInAlipayMethod, isBuiltInWxpayMethod } from './providerConfig'

export const DEFAULT_PAYMENT_CURRENCY = 'CNY'
const SYMBOLS: Record<string, string> = { USD: '$', CNY: '¥', RMB: '¥', EUR: '€', GBP: '£', JPY: '¥', HKD: 'HK$', TWD: 'NT$', KRW: '₩', AUD: 'A$', CAD: 'C$', SGD: 'S$', NZD: 'NZ$', MOP: 'MOP$', MYR: 'RM', THB: '฿', PHP: '₱', INR: '₹' }
export function normalizePaymentCurrency(currency?: string | null): string {
  const value = String(currency || '').trim().toUpperCase()
  return /^[A-Z]{3}$/.test(value) ? value : DEFAULT_PAYMENT_CURRENCY
}
export function currencySymbol(currency?: string | null): string {
  const normalized = normalizePaymentCurrency(currency)
  return SYMBOLS[normalized] || normalized
}
export function currencyFractionDigits(currency: string): number {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2 } catch { return 2 }
}
export function roundPaymentAmount(value: number, currency: string): number {
  if (!Number.isFinite(value)) return 0
  const factor = 10 ** currencyFractionDigits(currency)
  return Math.round(value * factor) / factor
}
export function ceilPaymentAmount(value: number, currency: string): number {
  if (!Number.isFinite(value)) return 0
  const factor = 10 ** currencyFractionDigits(currency)
  return Math.ceil(value * factor) / factor
}
export function formatPaymentAmount(amount: number, currency?: string | null, locale?: string): string {
  const normalized = normalizePaymentCurrency(currency)
  const digits = currencyFractionDigits(normalized)
  try { return new Intl.NumberFormat(locale || undefined, { style: 'currency', currency: normalized, currencyDisplay: 'narrowSymbol', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Number.isFinite(amount) ? amount : 0) }
  catch { return `${normalized} ${(Number.isFinite(amount) ? amount : 0).toFixed(digits)}` }
}
/** NumberFlow format matching formatPaymentAmount so animated and fallback text agree. */
const amountFormats = new Map<string, Format>()
export function paymentAmountFormat(currency?: string | null): Format {
  const normalized = normalizePaymentCurrency(currency)
  const cached = amountFormats.get(normalized)
  if (cached) return cached
  const digits = currencyFractionDigits(normalized)
  const format: Format = { style: 'currency', currency: normalized, currencyDisplay: 'narrowSymbol', minimumFractionDigits: digits, maximumFractionDigits: digits }
  amountFormats.set(normalized, format)
  return format
}
export function planValiditySuffix(plan: Pick<SubscriptionPlan, 'validity_days' | 'validity_unit'>, t: (key: string) => string): string {
  const unit = String(plan.validity_unit || 'day').trim().toLowerCase()
  if ((unit === 'month' || unit === 'months') && plan.validity_days === 1) return t('payment.perMonth')
  if (unit === 'week' || unit === 'weeks') return `${plan.validity_days}${t('payment.weeks')}`
  if (unit === 'month' || unit === 'months') return `${plan.validity_days}${t('payment.months')}`
  return `${plan.validity_days}${t('payment.days')}`
}

const methodOrder: readonly string[] = METHOD_ORDER
export function sortMethods<T extends { type: string }>(methods: T[]): T[] {
  return [...methods].sort((a, b) => (methodOrder.indexOf(a.type) < 0 ? 999 : methodOrder.indexOf(a.type)) - (methodOrder.indexOf(b.type) < 0 ? 999 : methodOrder.indexOf(b.type)))
}
export function openPaymentPopup(url: string): void {
  const win = window.open(url, 'paymentPopup', getPaymentPopupFeatures())
  if (!win || win.closed) window.location.href = url
}
