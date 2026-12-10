/**
 * Redeem code API endpoints
 * Handles redeem code redemption for users
 */

import { apiClient } from './client'
import type { PaginatedResponse, RedeemCodeRequest } from '@/types'

export interface RedeemHistoryItem {
  id: number
  code: string
  type: string
  value: number
  status: string
  used_at: string
  created_at: string
  // Notes from admin for admin_balance/admin_concurrency types
  notes?: string
  // Subscription / group-balance specific fields
  group_id?: number
  validity_days?: number
  // group_balance 发放批次的余额到期时间；永久批次为空
  balance_expires_at?: string | null
  group?: {
    id: number
    name: string
  }
}

/** 用户在某分组的可用分组余额与各批次期限 */
export interface GroupBalanceBatch {
  available_balance: number
  expires_at: string | null
}

export interface GroupBalanceSummary {
  group_id: number
  group_name: string
  available_balance: number
  grants: GroupBalanceBatch[]
}

/**
 * Redeem a code
 * @param code - Redeem code string
 * @returns Redemption result with updated balance or concurrency
 */
export async function redeem(code: string): Promise<{
  message: string
  type: string
  value: number
  new_balance?: number
  new_concurrency?: number
  group_id?: number | null
  validity_days?: number
  balance_expires_at?: string | null
  group?: {
    id: number
    name: string
  }
}> {
  const payload: RedeemCodeRequest = { code }

  const { data } = await apiClient.post<{
    message: string
    type: string
    value: number
    new_balance?: number
    new_concurrency?: number
    group_id?: number | null
    validity_days?: number
    balance_expires_at?: string | null
    group?: {
      id: number
      name: string
    }
  }>('/redeem', payload)

  return data
}

/**
 * 查询当前用户按分组汇总的可用分组余额。
 */
export async function getGroupBalances(): Promise<GroupBalanceSummary[]> {
  const { data } = await apiClient.get<GroupBalanceSummary[]>('/redeem/group-balances')
  return data
}

/**
 * Get user's redemption history
 * @returns The requested page of redeemed codes and the total count
 */
export async function getHistory(page = 1, pageSize = 20): Promise<PaginatedResponse<RedeemHistoryItem>> {
  const { data } = await apiClient.get<PaginatedResponse<RedeemHistoryItem>>('/redeem/history', {
    params: { page, page_size: pageSize }
  })
  return data
}

export const redeemAPI = {
  redeem,
  getHistory,
  getGroupBalances
}

export default redeemAPI
