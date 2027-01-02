import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { CaptchaWidget, resetTurnstileLoaderForTest, type CaptchaHandle } from '../components/CaptchaWidget'
import { resetTencentCaptchaLoaderForTest } from '@/utils/tencentCaptcha'
import { initI18n } from '@/i18n'
import type { PublicSettings } from '@/types'

const base = {
  turnstile_enabled: false, turnstile_site_key: '', tencent_captcha_enabled: false, tencent_captcha_app_id: '',
  aliyun_captcha_enabled: false, aliyun_captcha_scene_id: '', aliyun_captcha_prefix: '', aliyun_captcha_region: 'cn',
}
function settings(overrides: Partial<PublicSettings> = {}): PublicSettings {
  return { ...base, ...overrides } as PublicSettings
}
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }

beforeAll(async () => { await initI18n() }, 30_000)
beforeEach(() => {
  delete window.turnstile
  delete window.TencentCaptcha
  delete window.TCaptchaGlobal
  delete window.initAliyunCaptcha
  delete window.AliyunCaptchaConfig
  document.querySelectorAll('script[src*="challenges.cloudflare.com/turnstile"], script[src*="TJCaptcha.js"], script[src*="TJNCaptcha-global.js"], script[src*="aliyunCaptcha/AliyunCaptcha"]').forEach(script => script.remove())
  resetTurnstileLoaderForTest()
  resetTencentCaptchaLoaderForTest()
})
afterEach(() => {
  delete window.turnstile
  delete window.TencentCaptcha
  delete window.TCaptchaGlobal
  delete window.initAliyunCaptcha
  delete window.AliyunCaptchaConfig
  document.querySelectorAll('script[src*="challenges.cloudflare.com/turnstile"], script[src*="TJCaptcha.js"], script[src*="TJNCaptcha-global.js"], script[src*="aliyunCaptcha/AliyunCaptcha"]').forEach(script => script.remove())
  resetTurnstileLoaderForTest()
  resetTencentCaptchaLoaderForTest()
  vi.restoreAllMocks()
})

describe('CaptchaChallenge', () => {
  it('renders only the highest-priority configured provider', async () => {
    window.turnstile = { render: vi.fn(() => 'widget-1'), reset: vi.fn(), remove: vi.fn() }
    const all = render(<CaptchaWidget settings={settings({ turnstile_enabled: true, turnstile_site_key: 'site', tencent_captcha_enabled: true, tencent_captcha_app_id: 'app', aliyun_captcha_enabled: true, aliyun_captcha_scene_id: 'scene', aliyun_captcha_prefix: 'prefix' })} />)
    expect(all.container.querySelectorAll('[data-provider]')).toHaveLength(1)
    expect(all.container.querySelector('[data-provider]')).toHaveAttribute('data-provider', 'turnstile')
    all.unmount()

    delete window.turnstile
    window.TencentCaptcha = class { show = vi.fn(); destroy = vi.fn() } as never
    const tencent = render(<CaptchaWidget settings={settings({ tencent_captcha_enabled: true, tencent_captcha_app_id: 'app', aliyun_captcha_enabled: true, aliyun_captcha_scene_id: 'scene', aliyun_captcha_prefix: 'prefix' })} />)
    await flush()
    expect(tencent.container.querySelectorAll('[data-provider]')).toHaveLength(1)
    expect(tencent.container.querySelector('[data-provider]')).toHaveAttribute('data-provider', 'tencent')
  })

  it('forwards Turnstile verification, expiry and errors without inventing a randstr', async () => {
    const renderSDK = vi.fn(() => 'widget-1')
    window.turnstile = { render: renderSDK, reset: vi.fn(), remove: vi.fn() }
    const onVerify = vi.fn(); const onExpire = vi.fn(); const onError = vi.fn()
    const ref = createRef<CaptchaHandle>()
    render(<CaptchaWidget ref={ref} settings={settings({ turnstile_enabled: true, turnstile_site_key: 'site' })} onVerify={onVerify} onExpire={onExpire} onError={onError} />)
    await flush()
    const options = renderSDK.mock.calls[0]![1] as Record<string, (...args: unknown[]) => void>
    act(() => options.callback!('turnstile-token'))
    act(() => options['expired-callback']!())
    act(() => options['error-callback']!())
    expect(onVerify).toHaveBeenCalledExactlyOnceWith({ token: 'turnstile-token', randstr: '' })
    expect(onExpire).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledTimes(1)
    expect(ref.current?.getProof()).toBeNull()
  })

  it('forwards Aliyun proofs and normalizes unsupported regions to cn', async () => {
    const init = vi.fn(); window.initAliyunCaptcha = init
    const onVerify = vi.fn(); const onExpire = vi.fn(); const onError = vi.fn()
    const ref = createRef<CaptchaHandle>()
    const view = render(<CaptchaWidget ref={ref} settings={settings({ aliyun_captcha_enabled: true, aliyun_captcha_scene_id: 'scene', aliyun_captcha_prefix: 'prefix', aliyun_captcha_region: 'unexpected' })} onVerify={onVerify} onExpire={onExpire} onError={onError} />)
    await waitFor(() => expect(init).toHaveBeenCalledTimes(1))
    expect(window.AliyunCaptchaConfig).toEqual({ region: 'cn', prefix: 'prefix' })
    const options = init.mock.calls[0]![0] as { captchaVerifyCallback: (value: string) => { captchaResult: boolean }; onBizResultCallback: (value: boolean) => void }
    const pending = ref.current!.verifyAction()
    await flush()
    act(() => options.captchaVerifyCallback('aliyun-param'))
    await expect(pending).resolves.toEqual({ token: 'aliyun-param', randstr: '' })
    expect(onVerify).toHaveBeenCalledWith({ token: 'aliyun-param', randstr: '' })
    act(() => options.onBizResultCallback(false))
    expect(onExpire).toHaveBeenCalledTimes(1)
    expect(onError).not.toHaveBeenCalled()
    view.unmount()

    const failingInit = vi.fn(() => { throw new Error('aliyun unavailable') })
    window.initAliyunCaptcha = failingInit
    const onSecondError = vi.fn()
    render(<CaptchaWidget settings={settings({ aliyun_captcha_enabled: true, aliyun_captcha_scene_id: 'scene', aliyun_captcha_prefix: 'prefix' })} onError={onSecondError} />)
    await waitFor(() => expect(onSecondError).toHaveBeenCalledTimes(1))
  })

  it('does not render or invoke a provider with incomplete credentials', async () => {
    const init = vi.fn(); window.initAliyunCaptcha = init
    const onError = vi.fn()
    for (const overrides of [
      { turnstile_enabled: true, turnstile_site_key: '' },
      { tencent_captcha_enabled: true, tencent_captcha_app_id: '' },
      { aliyun_captcha_enabled: true, aliyun_captcha_scene_id: 'scene', aliyun_captcha_prefix: '' },
      { aliyun_captcha_enabled: true, aliyun_captcha_scene_id: '', aliyun_captcha_prefix: 'prefix' },
    ]) {
      const ref = createRef<CaptchaHandle>()
      const view = render(<CaptchaWidget ref={ref} settings={settings(overrides)} onError={onError} />)
      await flush()
      expect(view.container.querySelectorAll('[data-provider]')).toHaveLength(0)
      await expect(ref.current!.verifyAction()).resolves.toBeNull()
      expect(onError).not.toHaveBeenCalled()
      view.unmount()
    }
    expect(init).not.toHaveBeenCalled()
    expect(document.querySelector('script[src*="challenges.cloudflare.com/turnstile"], script[src*="TJCaptcha.js"], script[src*="aliyunCaptcha/AliyunCaptcha"]')).toBeNull()
  })

  it('treats Tencent cancellation as null without emitting an error or falling back to Aliyun', async () => {
    let callback: ((result: { ret: number; ticket?: string | null; randstr?: string | null; errorCode?: number }) => void) | undefined
    const init = vi.fn(); window.initAliyunCaptcha = init
    window.TencentCaptcha = class { constructor(_appId: string, cb: typeof callback) { callback = cb } show = vi.fn(); destroy = vi.fn() } as never
    const onError = vi.fn()
    const ref = createRef<CaptchaHandle>()
    render(<CaptchaWidget ref={ref} settings={settings({ tencent_captcha_enabled: true, tencent_captcha_app_id: 'app', aliyun_captcha_enabled: true, aliyun_captcha_scene_id: 'scene', aliyun_captcha_prefix: 'prefix' })} onError={onError} />)
    await flush()
    const pending = ref.current!.verifyAction()
    callback!({ ret: 2, ticket: null })
    await expect(pending).resolves.toBeNull()
    expect(onError).not.toHaveBeenCalled()
    expect(init).not.toHaveBeenCalled()
  })

  it('emits one error and returns null when tencent verification rejects', async () => {
    let callback: ((result: { ret: number; ticket?: string | null; randstr?: string | null; errorCode?: number }) => void) | undefined
    window.TencentCaptcha = class { constructor(_appId: string, cb: typeof callback) { callback = cb } show = vi.fn(); destroy = vi.fn() } as never
    const onError = vi.fn()
    const ref = createRef<CaptchaHandle>()
    render(<CaptchaWidget ref={ref} settings={settings({ tencent_captcha_enabled: true, tencent_captcha_app_id: 'app' })} onError={onError} />)
    await flush()
    const pending = ref.current!.verifyAction()
    callback!({ ret: 0, ticket: 'trerror_1001_123', randstr: '@fallback', errorCode: 1001 })
    await expect(pending).resolves.toBeNull()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(ref.current!.getProof()).toBeNull()
  })

  it('emits one error and returns null when aliyun verification rejects', async () => {
    const init = vi.fn(); window.initAliyunCaptcha = init
    const onError = vi.fn()
    const ref = createRef<CaptchaHandle>()
    render(<CaptchaWidget ref={ref} settings={settings({ aliyun_captcha_enabled: true, aliyun_captcha_scene_id: 'scene', aliyun_captcha_prefix: 'prefix' })} onError={onError} />)
    await waitFor(() => expect(init).toHaveBeenCalledTimes(1))
    act(() => ref.current!.reset())
    delete window.initAliyunCaptcha
    const pending = ref.current!.verifyAction()
    const script = document.querySelector<HTMLScriptElement>('script[src*="aliyunCaptcha/AliyunCaptcha"]')!
    expect(script).not.toBeNull()
    script.dispatchEvent(new Event('error'))
    await expect(pending).resolves.toBeNull()
    expect(onError).toHaveBeenCalledTimes(1)
  })
})
