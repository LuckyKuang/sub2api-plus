import { initI18n } from '@/i18n'
import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { router } from '../index'
import { pageMeta } from '../pageMeta'
import { useAuthStore } from '@/stores/auth'

beforeAll(initI18n)
vi.mock('@/features/auth/WechatCallbackPage', () => ({ default: () => <div>WeChat OAuth Callback</div> }))
vi.mock('@/features/auth/WechatPaymentCallbackPage', () => ({ default: () => <div>WeChat Payment Callback</div> }))

// Login and payment callbacks must stay distinct and reachable while signed
// out. Routing must not discard the query or redirect to sign-in.
describe('router WeChat OAuth route', () => {
  it.each([
    ['WeChat', '/auth/wechat/callback', 'WeChat OAuth Callback'],
    ['WeChat payment', '/auth/wechat/payment/callback', 'WeChat Payment Callback'],
  ])('registers the %s callback route as a public route', async (_, path, title) => {
    useAuthStore.setState({ isAuthenticated: false, isAdmin: false })
    const memory = createMemoryRouter(router.routes, { initialEntries: [path + '?state=test'] })
    render(<RouterProvider router={memory} />)
    expect(await screen.findByText(title)).toBeVisible()
    expect(memory.state.location).toMatchObject({ pathname: path, search: '?state=test' })
    expect(pageMeta(path).title).toBe(title)
  })
})
