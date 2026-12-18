import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { CaptchaWidget, type CaptchaHandle } from '../components/CaptchaWidget'
import { initI18n } from '@/i18n'
import type { PublicSettings } from '@/types'

type InitOptions = { SceneId: string; prefix: string; mode: string; element: string; button: string; language: string; captchaVerifyCallback: (value: string) => { captchaResult: boolean } }
let init: ReturnType<typeof vi.fn>
function settings(): PublicSettings { return { turnstile_enabled: false, tencent_captcha_enabled: false, aliyun_captcha_enabled: true, aliyun_captcha_scene_id: 'scene-1', aliyun_captcha_prefix: 'prefix-1', aliyun_captcha_region: 'cn' } as PublicSettings }
async function widget() {
  await initI18n()
  const ref = createRef<CaptchaHandle>(); const onVerify = vi.fn()
  const view = render(<CaptchaWidget ref={ref} settings={settings()} onVerify={onVerify} />)
  await waitFor(() => expect(ref.current).not.toBeNull())
  return { ref, view, onVerify }
}
beforeEach(() => {
  init = vi.fn(); window.initAliyunCaptcha = init
  delete window.AliyunCaptchaConfig
})
afterEach(() => { delete window.initAliyunCaptcha; delete window.AliyunCaptchaConfig })

describe('Aliyun CAPTCHA proof contract', () => {
  it('configures the region and prefix and initializes popup mode for the scene', async () => {
    const { ref } = await widget()
    const pending = ref.current!.verifyAction()
    await waitFor(() => expect(init).toHaveBeenCalledTimes(1))
    expect(window.AliyunCaptchaConfig).toEqual({ region: 'cn', prefix: 'prefix-1' })
    expect(init.mock.calls[0][0]).toMatchObject({ SceneId: 'scene-1', prefix: 'prefix-1', mode: 'popup', language: 'en' })
    const options = init.mock.calls[0][0] as InitOptions
    expect(options.element).toBe(options.button)
    act(() => options.captchaVerifyCallback('captcha-param-1'))
    await expect(pending).resolves.toEqual({ token: 'captcha-param-1', randstr: '' })
  })

  it('reports proof and reuses the cached verified parameter', async () => {
    const { ref, onVerify } = await widget()
    const pending = ref.current!.verifyAction()
    await waitFor(() => expect(init).toHaveBeenCalledTimes(1))
    const options = init.mock.calls[0][0] as InitOptions
    expect(options.captchaVerifyCallback('captcha-param-2')).toEqual({ captchaResult: true })
    await expect(pending).resolves.toEqual({ token: 'captcha-param-2', randstr: '' })
    expect(onVerify).toHaveBeenCalledWith({ token: 'captcha-param-2', randstr: '' })
    await expect(ref.current!.verifyAction()).resolves.toEqual({ token: 'captcha-param-2', randstr: '' })
    expect(init).toHaveBeenCalledTimes(1)
  })

  it('shares a pending verification instead of opening concurrent popups', async () => {
    const { ref } = await widget()
    const first = ref.current!.verifyAction(); const second = ref.current!.verifyAction()
    await waitFor(() => expect(init).toHaveBeenCalledTimes(1))
    act(() => (init.mock.calls[0][0] as InitOptions).captchaVerifyCallback('captcha-param-3'))
    await expect(first).resolves.toEqual({ token: 'captcha-param-3', randstr: '' })
    await expect(second).resolves.toEqual({ token: 'captcha-param-3', randstr: '' })
    expect(init).toHaveBeenCalledTimes(1)
  })

  it('cancels pending verification on reset and requires a fresh proof', async () => {
    const { ref } = await widget()
    const pending = ref.current!.verifyAction()
    await waitFor(() => expect(init).toHaveBeenCalledTimes(1))
    act(() => ref.current!.reset())
    await expect(pending).resolves.toBeNull()
    expect(ref.current!.getProof()).toBeNull()
    const next = ref.current!.verifyAction()
    await waitFor(() => expect(init).toHaveBeenCalledTimes(2))
    act(() => (init.mock.calls[1][0] as InitOptions).captchaVerifyCallback('captcha-param-4'))
    await expect(next).resolves.toEqual({ token: 'captcha-param-4', randstr: '' })
  })

  it('clears a cached proof on reset', async () => {
    const { ref } = await widget()
    const pending = ref.current!.verifyAction()
    await waitFor(() => expect(init).toHaveBeenCalledTimes(1))
    act(() => (init.mock.calls[0][0] as InitOptions).captchaVerifyCallback('captcha-param-5'))
    await pending
    act(() => ref.current!.reset())
    expect(ref.current!.getProof()).toBeNull()
  })
})
