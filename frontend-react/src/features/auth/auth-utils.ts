import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { getCurrentUser, type OAuthTokenResponse } from '@/api/auth'
import { useAuthStore } from '@/stores/auth'
import { extractApiErrorCode } from '@/utils/apiError'

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function sanitizeRedirectPath(path?: string | null, fallback = '/dashboard'): string {
  if (!path || !path.startsWith('/') || path.startsWith('//') || path.includes('://') || /[\r\n]/.test(path)) return fallback
  return path
}

export function readFragment(): URLSearchParams {
  return new URLSearchParams(window.location.hash.replace(/^#/, ''))
}

export function fragmentTokens(params: URLSearchParams): OAuthTokenResponse | null {
  const access_token = params.get('access_token')?.trim() || ''
  if (!access_token) return null
  const result: OAuthTokenResponse = { access_token }
  const refresh_token = params.get('refresh_token')?.trim()
  const expires = Number.parseInt(params.get('expires_in') || '', 10)
  const token_type = params.get('token_type')?.trim()
  if (refresh_token) result.refresh_token = refresh_token
  if (Number.isFinite(expires) && expires > 0) result.expires_in = expires
  if (token_type) result.token_type = token_type
  return result
}

export function requestMessage(error: unknown, fallback: string): string {
  const value = error as { message?: unknown; response?: { data?: { message?: unknown; detail?: unknown } } } | null
  const detail = value?.response?.data?.detail || value?.response?.data?.message || value?.message
  return typeof detail === 'string' && detail ? detail : fallback
}

export function registrationErrorMessage(error: unknown, t: (key: string) => string): string {
  const code = extractApiErrorCode(error)
  if (code === 'EMAIL_DOMAIN_REGISTRATION_LIMIT') return t('auth.emailDomainRegistrationLimit')
  if (code === 'EMAIL_BLOCKED') return t('auth.errors.EMAIL_BLOCKED')
  return requestMessage(error, t('auth.registrationFailed'))
}

/** Work around the copied store computing flags from response.token instead of access_token. */
export function syncAuthenticatedFlags(): void {
  const { token, user } = useAuthStore.getState()
  useAuthStore.setState({ isAuthenticated: Boolean(token && user), isAdmin: user?.role === 'admin' })
}

/** The React store has no setToken; load the owning user before committing the session. */
export async function establishSession(tokens: OAuthTokenResponse, isActive: () => boolean = () => true): Promise<void> {
  const previousToken = useAuthStore.getState().token
  const { data: user } = await getCurrentUser()
  // A newer login or logout must not be replaced by this late response.
  if (!isActive() || useAuthStore.getState().token !== previousToken) return
  useAuthStore.getState().setAuthFromResponse({ ...tokens, token_type: tokens.token_type || 'Bearer', user })
  syncAuthenticatedFlags()
}

export function useAuthUtils() {
  const { t } = useTranslation()
  const message = useCallback((error: unknown, fallback: string) => requestMessage(error, fallback), [])
  return { t, message }
}
