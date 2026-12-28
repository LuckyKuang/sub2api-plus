import type { SubscriptionPlan } from '@/types/payment'

export type LocationQuery = Record<string, string | string[] | undefined>
export type LocationQueryRaw = Record<string, string | string[] | undefined>
import { normalizeVisibleMethod } from './paymentFlow'

export interface ParsedWechatResumeRoute {
  orderAmount: number
  orderType: 'balance' | 'subscription'
  paymentType: string
  planId?: number
  openid?: string
  wechatResumeToken?: string
}
function read(query: LocationQuery, key: string): string {
  const value = query[key]
  return typeof value === 'string' ? value : Array.isArray(value) && typeof value[0] === 'string' ? value[0] : ''
}
export function hasWechatResumeQuery(query: LocationQuery): boolean {
  return read(query, 'wechat_resume') === '1' || !!read(query, 'wechat_resume_token') || !!read(query, 'openid')
}
export function parseWechatResumeRoute(query: LocationQuery, plans: SubscriptionPlan[], fallbackBalanceAmount: number): ParsedWechatResumeRoute | null {
  if (!hasWechatResumeQuery(query)) return null
  const wechatResumeToken = read(query, 'wechat_resume_token')
  const paymentType = normalizeVisibleMethod(read(query, 'payment_type')) || 'wxpay'
  const planId = Number.parseInt(read(query, 'plan_id'), 10)
  const hasPlanId = Number.isFinite(planId) && planId > 0
  const orderType = read(query, 'order_type') === 'subscription' || hasPlanId ? 'subscription' : 'balance'
  if (wechatResumeToken) return { wechatResumeToken, paymentType, orderType, orderAmount: 0, planId: hasPlanId ? planId : undefined }
  const openid = read(query, 'openid')
  if (!openid) return null
  const raw = Number.parseFloat(read(query, 'amount'))
  const orderAmount = Number.isFinite(raw) && raw > 0 ? raw : orderType === 'subscription' ? plans.find(plan => plan.id === planId)?.price ?? 0 : fallbackBalanceAmount
  return { openid, paymentType, orderType, orderAmount, planId: hasPlanId ? planId : undefined }
}
export function stripWechatResumeQuery(query: LocationQuery): LocationQueryRaw {
  const next: LocationQueryRaw = { ...query }
  for (const key of ['wechat_resume', 'wechat_resume_token', 'openid', 'state', 'scope', 'payment_type', 'amount', 'order_type', 'plan_id']) delete next[key]
  return next
}
