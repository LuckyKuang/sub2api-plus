import { getLocale } from '@/i18n'
import { adminSupportContext } from '@/utils/adminSupportContext'
import { useAuthStore } from '@/stores/auth'

export type QueryScope = 'user' | 'admin'
export function queryKey(scope: QueryScope, resource: string, ...dimensions: unknown[]): unknown[] {
  const user = useAuthStore.getState().user
  const support = adminSupportContext.value
  return [scope, user?.id ?? null, support ? `support:${support.userId}` : 'self', getLocale(), resource, ...dimensions]
}

export function queryScope(scope: QueryScope): Record<string, string | number | null> {
  const user = useAuthStore.getState().user
  const support = adminSupportContext.value
  return { actor: String(user?.id ?? ''), target: support ? String(support.userId) : 'self', locale: getLocale(), scope }
}
