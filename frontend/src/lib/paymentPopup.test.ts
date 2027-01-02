import { describe, expect, it } from 'vitest'
import { trustedPopupMessage } from './paymentPopup'

describe('payment popup message validation', () => {
  it('accepts only object messages from the exact trusted origin', () => {
    expect(trustedPopupMessage({ origin: 'https://pay.example', data: { type: 'payment.success', orderId: 7 } } as MessageEvent, 'https://pay.example')).toEqual({ type: 'payment.success', orderId: 7, status: undefined })
    expect(trustedPopupMessage({ origin: 'https://evil.example', data: { type: 'payment.success' } } as MessageEvent, 'https://pay.example')).toBeNull()
  })
  it('rejects null, primitive and typeless payloads', () => {
    for (const data of [null, 'success', 1, {}]) expect(trustedPopupMessage({ origin: 'https://pay.example', data } as MessageEvent, 'https://pay.example')).toBeNull()
  })
})
