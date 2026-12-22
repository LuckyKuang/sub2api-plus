import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { CaptchaWidget, type CaptchaHandle } from '../components/CaptchaWidget'
import { loadTencentCaptcha, resetTencentCaptchaLoaderForTest } from '@/utils/tencentCaptcha'
import { initI18n } from '@/i18n'
import type { PublicSettings } from '@/types'

type Result = { ret: number; ticket?: string | null; randstr?: string | null; errorCode?: number }
let callback: ((result: Result) => void) | undefined
const show = vi.fn(); const destroy = vi.fn()
function settings(overrides: Partial<PublicSettings> = {}): PublicSettings {
  return { turnstile_enabled: false, tencent_captcha_enabled: true, tencent_captcha_app_id: '123456789', tencent_captcha_region: 'cn', aliyun_captcha_enabled: false, ...overrides } as PublicSettings
}
async function gate(overrides: Partial<PublicSettings> = {}) {
  await initI18n()
  const ref = createRef<CaptchaHandle>()
  const view = render(<CaptchaWidget ref={ref} settings={settings(overrides)} />)
  await act(async () => { await Promise.resolve() })
  await waitFor(() => expect(ref.current).not.toBeNull())
  return { ref, view }
}
beforeEach(() => {
  callback = undefined; show.mockClear(); destroy.mockClear()
  delete window.TencentCaptcha; delete window.TCaptchaGlobal
  document.head.querySelectorAll('script[src*="TJCaptcha.js"], script[src*="TJNCaptcha-global.js"]').forEach(node => node.remove())
  resetTencentCaptchaLoaderForTest()
  window.TencentCaptcha = class { constructor(_appId: string, cb: (result: Result) => void) { callback = cb } show = show; destroy = destroy } as never
})
afterEach(() => {
  delete window.TencentCaptcha; delete window.TCaptchaGlobal
  document.head.querySelectorAll('script[src*="TJCaptcha.js"], script[src*="TJNCaptcha-global.js"]').forEach(node => node.remove())
  resetTencentCaptchaLoaderForTest(); vi.useRealTimers()
})

describe('Tencent CAPTCHA proof contract', () => {
  it('renders no visible verification button and resolves a successful proof', async () => {
    const { ref } = await gate()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    const pending = ref.current!.verifyAction()
    callback!({ ret: 0, ticket: 'ticket-value', randstr: 'rand-value' })
    await expect(pending).resolves.toEqual({ token: 'ticket-value', randstr: 'rand-value' })
    expect(show).toHaveBeenCalledTimes(1)
  })

  it('resolves null when the user closes the popup', async () => {
    const { ref } = await gate()
    const pending = ref.current!.verifyAction()
    callback!({ ret: 2, ticket: null })
    await expect(pending).resolves.toBeNull()
  })

  it('rejects SDK load failure and disaster-recovery tickets', async () => {
    delete window.TencentCaptcha
    const { ref } = await gate()
    const pending = ref.current!.verifyAction()
    document.querySelector<HTMLScriptElement>('script[src*="TJCaptcha.js"]')!.dispatchEvent(new Event('error'))
    await expect(pending).rejects.toThrow('Failed to load Tencent Captcha SDK')
  })

  it('rejects disaster-recovery tickets instead of forwarding them as proof', async () => {
    const { ref } = await gate()
    const pending = ref.current!.verifyAction()
    callback!({ ret: 0, ticket: 'trerror_1001_123456789', randstr: '@fallback', errorCode: 1001 })
    await expect(pending).rejects.toThrow('Tencent Captcha verification failed')
    expect(ref.current!.getProof()).toBeNull()
  })

  it('shares one pending challenge between concurrent verify calls', async () => {
    const { ref } = await gate()
    const first = ref.current!.verifyAction(); const second = ref.current!.verifyAction()
    callback!({ ret: 0, ticket: 'ticket-value', randstr: 'rand-value' })
    await expect(first).resolves.toEqual({ token: 'ticket-value', randstr: 'rand-value' })
    await expect(second).resolves.toEqual({ token: 'ticket-value', randstr: 'rand-value' })
    expect(show).toHaveBeenCalledTimes(1)
  })

  it('uses an in-form container and four arguments for the international SDK', async () => {
    window.TCaptchaGlobal = true
    const args: unknown[][] = []
    window.TencentCaptcha = class { constructor(...received: unknown[]) { args.push(received); callback = received[2] as (result: Result) => void } show = show; destroy = destroy } as never
    const { ref } = await gate({ tencent_captcha_region: 'intl' })
    const pending = ref.current!.verifyAction()
    expect(args).toHaveLength(1)
    expect(args[0][0]).toBe(screen.getByTestId('captcha'))
    expect(args[0][0]).not.toBe(document.body)
    expect(args[0][1]).toBe('123456789')
    expect(args[0][3]).toMatchObject({ enableAutoCheck: false, type: 'popup' })
    callback!({ ret: 0, ticket: 'intl-ticket', randstr: 'intl-rand' })
    await expect(pending).resolves.toEqual({ token: 'intl-ticket', randstr: 'intl-rand' })
  })

  it('preloads the international checkbox and reuses its proof without another popup', async () => {
    window.TCaptchaGlobal = true
    window.TencentCaptcha = class { constructor(_element: HTMLElement, _appId: string, cb: (result: Result) => void) { callback = cb } show = show; destroy = destroy } as never
    const { ref } = await gate({ tencent_captcha_region: 'intl' })
    callback!({ ret: 0, ticket: 'preloaded-ticket', randstr: 'preloaded-rand' })
    await expect(ref.current!.verifyAction()).resolves.toEqual({ token: 'preloaded-ticket', randstr: 'preloaded-rand' })
    expect(show).not.toHaveBeenCalled()
  })

  it('keeps the three-argument mainland constructor', async () => {
    const args: unknown[][] = []
    window.TencentCaptcha = class { constructor(...received: unknown[]) { args.push(received) } show = show; destroy = destroy } as never
    const { ref } = await gate(); void ref.current!.verifyAction()
    expect(args[0][0]).toBe('123456789')
    expect(typeof args[0][1]).toBe('function')
  })

  it('settles a pending challenge and destroys the SDK on reset', async () => {
    const { ref, view } = await gate()
    const pending = ref.current!.verifyAction()
    act(() => ref.current!.reset())
    await expect(pending).resolves.toBeNull()
    expect(destroy).toHaveBeenCalledTimes(1)
    view.unmount()
  })

  it('reinitializes the international checkbox after reset', async () => {
    window.TCaptchaGlobal = true
    let count = 0
    window.TencentCaptcha = class { constructor() { count++ } show = show; destroy = destroy } as never
    const { ref } = await gate({ tencent_captcha_region: 'intl' })
    expect(count).toBe(1)
    act(() => ref.current!.reset())
    await waitFor(() => expect(count).toBe(2))
    expect(destroy).toHaveBeenCalledTimes(1)
  })

  it('refreshes a preloaded proof before the provider ticket expires', async () => {
    let constructorCount = 0
    window.TCaptchaGlobal = true
    window.TencentCaptcha = class {
      constructor(...received: unknown[]) {
        constructorCount += 1
        callback = received[2] as (result: Result) => void
      }
      show = show; destroy = destroy
    } as never
    const { ref } = await gate({ tencent_captcha_region: 'intl' })
    act(() => callback!({ ret: 0, ticket: 'expired-ticket', randstr: 'expired-rand' }))
    await act(async () => { await Promise.resolve() })
    vi.useFakeTimers({ now: Date.now() })
    try {
      vi.advanceTimersByTime(4 * 60 * 1000)

      const verification = ref.current!.verifyAction()
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
      expect(constructorCount).toBe(2)
      act(() => callback!({ ret: 0, ticket: 'fresh-ticket', randstr: 'fresh-rand' }))
      await expect(verification).resolves.toEqual({ token: 'fresh-ticket', randstr: 'fresh-rand' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('loads the international script and rejects region changes without a second injection', async () => {
    delete window.TencentCaptcha
    const first = loadTencentCaptcha('cn')
    const script = document.querySelector<HTMLScriptElement>('script[src*="TJCaptcha.js"]')!
    const Ctor = class {} as never
    window.TencentCaptcha = Ctor
    script.dispatchEvent(new Event('load'))
    await expect(first).resolves.toBe(Ctor)
    await expect(loadTencentCaptcha('intl')).rejects.toThrow('region changed')
    expect(document.querySelector('script[src*="TJNCaptcha-global.js"]')).toBeNull()
  })

  it('does not reuse a mainland global for the international site', async () => {
    const { ref } = await gate({ tencent_captcha_region: 'intl' }); void ref.current!.verifyAction()
    expect(document.querySelector('script[src*="TJNCaptcha-global.js"]')).not.toBeNull()
  })
})
