import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import { apiClient } from '@/api/client'
import { setLocale } from '@/i18n'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import RedeemPage from '../RedeemPage'
import { renderUser, testUser } from './helpers'

function success(config: InternalAxiosRequestConfig, data: unknown) {
  return { status: 200, data: { code: 0, data }, headers: {}, config, statusText: 'OK' }
}

function installAdapter(failure: { status: number; reason: string }) {
  apiClient.defaults.adapter = (async (config: InternalAxiosRequestConfig) => {
    const url = String(config.url || '')
    if (url === '/redeem' && config.method === 'post') {
      return Promise.reject({
        code: 'ERR_BAD_REQUEST',
        message: `Request failed with status code ${failure.status}`,
        config,
        response: {
          status: failure.status,
          data: { code: failure.status, reason: failure.reason, message: 'backend redemption failure' },
          headers: {}, config, statusText: '',
        },
      })
    }
    if (url === '/redeem/history') return success(config, { items: [], total: 0, page: 1, page_size: 20, pages: 0 })
    if (url === '/redeem/group-balances') return success(config, [])
    if (url === '/settings/public') return success(config, {})
    return Promise.reject(new Error(`unexpected request ${config.method} ${url}`))
  }) as AxiosAdapter
}

const genericFailure = '兑换失败，请检查兑换码后重试'

describe('RedeemPage redemption failures through the API client', () => {
  let originalAdapter: typeof apiClient.defaults.adapter
  let languageChanged = false

  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    originalAdapter = apiClient.defaults.adapter
    languageChanged = false
    useAuthStore.setState({ user: testUser, refreshUser: vi.fn().mockResolvedValue(testUser) })
  })

  afterEach(async () => {
    apiClient.defaults.adapter = originalAdapter
    if (languageChanged) {
      await setLocale('en')
      languageChanged = false
    }
    vi.restoreAllMocks()
  })

  async function submitCode(code = ' REDEEM-CODE ') {
    const showToast = vi.spyOn(useAppStore.getState(), 'showToast')
    const view = await renderUser(<RedeemPage />)
    await setLocale('zh')
    languageChanged = true
    const input = document.querySelector<HTMLInputElement>('#code')!
    fireEvent.change(input, { target: { value: code } })
    fireEvent.submit(document.querySelector('form')!)
    return { showToast, input, view }
  }

  it.each([
    { status: 404, reason: 'REDEEM_CODE_NOT_FOUND', message: '兑换码不存在' },
    { status: 409, reason: 'REDEEM_CODE_USED', message: '兑换码已被使用' },
    { status: 409, reason: 'REDEEM_CODE_EXPIRED', message: '兑换码已过期' },
    { status: 409, reason: 'REDEEM_CODE_LOCKED', message: '兑换码正在处理中，请稍后重试' },
    { status: 429, reason: 'REDEEM_RATE_LIMITED', message: '尝试次数过多，请稍后再试' },
  ])('shows the localized $reason reason', async ({ status, reason, message }) => {
    installAdapter({ status, reason })
    const { showToast, input } = await submitCode()

    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(document.body.textContent).not.toContain(genericFailure)
    expect(showToast).toHaveBeenCalledWith('error', '兑换失败')
    expect(showToast).not.toHaveBeenCalledWith('success', expect.anything())
    expect(showToast).not.toHaveBeenCalledWith('warning', expect.anything())
    expect(input).toHaveValue(' REDEEM-CODE ')
    expect(input).toBeEnabled()
  })

  it('distinguishes processing and expired responses that share HTTP 409', async () => {
    installAdapter({ status: 409, reason: 'REDEEM_CODE_LOCKED' })
    const first = await submitCode()
    expect(await screen.findByText('兑换码正在处理中，请稍后重试')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('兑换码已过期')
    expect(first.input).toBeEnabled()
    first.showToast.mockClear()
    first.view.unmount()

    installAdapter({ status: 409, reason: 'REDEEM_CODE_EXPIRED' })
    const second = await submitCode()
    await waitFor(() => expect(document.body.textContent).toContain('兑换码已过期'))
    expect(document.body.textContent).not.toContain('兑换码正在处理中，请稍后重试')
    expect(second.showToast).toHaveBeenCalledWith('error', '兑换失败')
  })
})
