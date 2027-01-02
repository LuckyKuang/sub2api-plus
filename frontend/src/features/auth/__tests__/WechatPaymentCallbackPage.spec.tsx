import { screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes, useLocation } from 'react-router-dom'
import { useAppStore } from '@/stores/app'
import { renderWithLocale } from './helpers'
import WechatPaymentCallbackPage from '../WechatPaymentCallbackPage'

function PurchaseProbe() {
  const location = useLocation()
  return <div data-testid="purchase">{location.pathname + location.search}</div>
}
async function renderAt(hash: string) {
  window.location.hash = hash
  return renderWithLocale(<Routes>
    <Route path="/auth/wechat/payment/callback" element={<WechatPaymentCallbackPage />} />
    <Route path="/purchase" element={<PurchaseProbe />} />
  </Routes>, '/auth/wechat/payment/callback')
}

beforeEach(() => { window.location.hash = ''; useAppStore.getState().clearAllToasts() })
afterEach(() => { window.location.hash = ''; useAppStore.getState().clearAllToasts() })

describe('WechatPaymentCallbackPage', () => {
  it('redirects back to purchase with an opaque resume token from hash fragment', async () => {
    await renderAt('#wechat_resume_token=resume-token-123&redirect=%2Fpurchase%3Ffrom%3Dwechat')
    const target = new URL((await screen.findByTestId('purchase')).textContent!, 'http://localhost')
    expect(target.pathname).toBe('/purchase')
    expect(Object.fromEntries(target.searchParams.entries())).toEqual({
      from: 'wechat', wechat_resume: '1', wechat_resume_token: 'resume-token-123',
    })
  })
  it('redirects legacy openid callback payloads back to purchase while preserving resume context', async () => {
    await renderAt('#openid=openid-123&state=oauth-state&scope=snsapi_base&payment_type=wxpay_direct&amount=128&order_type=subscription&plan_id=7&redirect=%2Fpayment%3Ffrom%3Dwechat')
    const target = new URL((await screen.findByTestId('purchase')).textContent!, 'http://localhost')
    expect(target.pathname).toBe('/purchase')
    expect(Object.fromEntries(target.searchParams.entries())).toEqual({
      from: 'wechat', wechat_resume: '1', openid: 'openid-123', state: 'oauth-state', scope: 'snsapi_base',
      payment_type: 'wxpay_direct', amount: '128', order_type: 'subscription', plan_id: '7',
    })
  })
  it('shows an error when the callback payload is missing the resume token', async () => {
    await renderAt('#payment_type=wxpay')
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('The WeChat payment callback is missing the resume token.'))
    expect(screen.queryByTestId('purchase')).not.toBeInTheDocument()
    expect(useAppStore.getState().toasts).toMatchObject([{ type: 'error', message: 'The WeChat payment callback is missing the resume token.' }])
  })
})
