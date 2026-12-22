import type { ReactNode } from 'react'
import { render } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { initI18n } from '@/i18n'
import i18next from 'i18next'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { adminSupportContext } from '@/utils/adminSupportContext'
import type { ApiKey, PublicSettings, User } from '@/types'

export const testUser = { id: 7, username: 'tester', email: 'tester@example.com', role: 'user', balance: 10, concurrency: 2, status: 'active', created_at: '', updated_at: '' } as User
export const testKey = {
  id: 1, user_id: 7, key: 'sk-test-secret', name: 'Primary', group_id: 2, status: 'active', ip_whitelist: [], ip_blacklist: [],
  last_used_at: null, last_used_ip: null, quota: 20, quota_used: 5, expires_at: null, created_at: '2026-01-01T00:00:00Z', updated_at: '',
  current_concurrency: 0, group: { id: 2, name: 'Standard', platform: 'openai', rate_multiplier: 1 }, rate_limit_5h: 0, rate_limit_1d: 0, rate_limit_7d: 0,
  usage_5h: 0, usage_1d: 0, usage_7d: 0, reset_5h_at: null, reset_1d_at: null, reset_7d_at: null,
} as ApiKey
export const testSettings = { custom_menu_items: [], custom_endpoints: [], api_base_url: 'https://api.example.com', balance_low_notify_enabled: false, channel_monitor_enabled: true, channel_monitor_mode: 'v1' } as PublicSettings

export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

let i18nReady: Promise<void> | undefined

export async function renderUser(ui: ReactNode, route = '/', prepare?: (client: QueryClient) => void) {
  i18nReady ??= initI18n()
  await i18nReady
  const { default: messages } = await import('@/i18n/locales/en')
  i18next.addResourceBundle('en', 'translation', messages, true, true)
  useAuthStore.setState({ user: testUser, token: 'token', isAuthenticated: true })
  useAppStore.setState({ cachedPublicSettings: useAppStore.getState().cachedPublicSettings ?? testSettings, publicSettingsLoaded: true })
  adminSupportContext.value = null
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } })
  prepare?.(client)
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[route]}><Routes><Route path="/custom/:id" element={ui} /><Route path="*" element={ui} /></Routes></MemoryRouter></QueryClientProvider>)
}
