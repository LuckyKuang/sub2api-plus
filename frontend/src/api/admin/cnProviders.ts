/**
 * Admin CN providers (Kimi / Zhipu / DeepSeek) API endpoints.
 * Coding-plan rolling-window quota probe + payg balance probe.
 */

import { apiClient } from '../client'

/** 滚动用量窗口档（5 小时 / 每周），对齐后端 service.CNQuotaTier。 */
export interface CNQuotaTier {
  window: '5h' | 'weekly' | 'monthly' | 'monthly_code'
  unlimited?: boolean
  used_percent: number
  reset_at?: string
}

export interface ZhipuStartPlanEntitlement {
  state: 'available' | 'unavailable' | 'pending' | 'unknown'
  reason?: string
  models_known: boolean
  models: string[]
  effective_at?: number
  expires_at?: number
  server_time: number
  observed_at: number
}

/** StepFun 个人套餐用量，积分额度独立于滚动窗口。 */
export interface StepFunPlanUsage {
  family: 'coding' | 'token' | 'none'
  quota_state: 'known' | 'partial'
  name?: string
  expires_at_ms?: number
  credits?: {
    type: 'subscription' | 'topup'
    total?: string
    remaining?: string
    remaining_percent?: number
    resets_at_ms?: number
    expires_at_ms?: number
  }[]
  unsupported_credits?: boolean
}

/** 对齐后端 CNProviderQuotaProbeResult。 */
export interface CNProviderQuotaProbeResult {
  provider: string
  source?: string
  success: boolean
  credential_valid: boolean
  tiers?: CNQuotaTier[]
  plan_level?: string
  status_code?: number
  fetched_at: number
  persisted: boolean
  error?: string
  /** 同一次探测得到的余额（Command Code 积分与窗口同源），其余供应商为空。 */
  balance?: CNProviderBalanceResult
  start_plan?: ZhipuStartPlanEntitlement
  stepfun_plan?: StepFunPlanUsage
}

/** 单币种余额明细（deepseek 双币种账号含 CNY + USD 两条）。 */
export interface CNProviderBalanceEntry {
  currency: string
  balance: number
}

/** payg 余额探测结果（kimi / deepseek），对齐后端 CNProviderBalanceResult。 */
export interface CNProviderBalanceResult {
  provider: string
  success: boolean
  /** 主币种余额（balances 首条，兼容单币种展示）。 */
  balance: number
  currency?: string
  /** 多币种明细；缺省时按主币种展示。 */
  balances?: CNProviderBalanceEntry[]
  /** Native DeepSeek bonus wallets, displayed separately from recharge wallets. */
  bonus_balances?: CNProviderBalanceEntry[]
  available: boolean
  status_code?: number
  fetched_at: number
  persisted: boolean
  error?: string
}

/** 查询 Coding Plan 滚动窗口用量（5h + weekly）。 */
export async function queryQuota(id: number): Promise<CNProviderQuotaProbeResult> {
  const { data } = await apiClient.get<CNProviderQuotaProbeResult>(
    `/admin/cn-providers/accounts/${id}/quota`
  )
  return data
}

/** 查询 payg 账号余额。 */
export async function queryBalance(id: number): Promise<CNProviderBalanceResult> {
  const { data } = await apiClient.get<CNProviderBalanceResult>(
    `/admin/cn-providers/accounts/${id}/balance`
  )
  return data
}

export default {
  queryQuota,
  queryBalance
}
