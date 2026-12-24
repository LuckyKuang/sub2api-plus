import type { ApiKey } from '@/types'

export function canViewAsyncImage(isAdmin: boolean, hasEligibleKey: boolean): boolean {
  return isAdmin || hasEligibleKey
}

export function keyCanManageAsyncImage(key: ApiKey): boolean {
  return key.status === 'active' || key.status === 'quota_exhausted' || key.status === 'expired'
}

export function keyAllowsAsyncImage(key: ApiKey): boolean {
  return key.status === 'active'
    && (!key.expires_at || Date.parse(key.expires_at) > Date.now())
    && !(key.quota > 0 && key.quota_used >= key.quota)
    && (!key.group?.status || key.group.status === 'active')
    && (key.group?.platform === 'openai' || key.group?.platform === 'grok' || key.group?.platform === 'composite')
    && key.group?.allow_image_generation === true
}
