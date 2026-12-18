import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import CaptchaChallenge from '../CaptchaChallenge.vue'

const turnstileVerify = vi.hoisted(() => vi.fn())
const tencentVerify = vi.hoisted(() => vi.fn())
const aliyunVerify = vi.hoisted(() => vi.fn())
const turnstileReset = vi.hoisted(() => vi.fn())
const tencentReset = vi.hoisted(() => vi.fn())
const aliyunReset = vi.hoisted(() => vi.fn())

const TurnstileStub = defineComponent({
  name: 'TurnstileWidget',
  props: ['siteKey'],
  setup(_, { expose }) {
    expose({ reset: turnstileReset })
    return {}
  },
  template: '<div data-provider="turnstile" />',
})
const TencentStub = defineComponent({
  name: 'TencentCaptchaGate',
  props: ['appId', 'region'],
  setup(_, { expose }) {
    expose({ reset: tencentReset, verify: tencentVerify })
    return {}
  },
  template: '<div data-provider="tencent" />',
})
const AliyunStub = defineComponent({
  name: 'AliyunCaptchaWidget',
  props: ['sceneId', 'prefix', 'region'],
  setup(_, { expose }) {
    expose({ reset: aliyunReset, verify: aliyunVerify })
    return {}
  },
  template: '<div data-provider="aliyun" />',
})

const baseProps = {
  turnstileEnabled: false,
  turnstileSiteKey: '',
  tencentEnabled: false,
  tencentAppId: '',
}

function mountCaptcha(overrides: Record<string, unknown> = {}) {
  return mount(CaptchaChallenge, {
    props: { ...baseProps, ...overrides },
    global: { stubs: { TurnstileWidget: TurnstileStub, TencentCaptchaGate: TencentStub, AliyunCaptchaWidget: AliyunStub } },
  })
}

function api(wrapper: ReturnType<typeof mountCaptcha>) {
  return wrapper.vm as unknown as {
    reset(): void
    verifyAction(): Promise<{ token: string; randstr: string } | null>
  }
}

describe('CaptchaChallenge', () => {
  beforeEach(() => {
    for (const mock of [turnstileVerify, tencentVerify, aliyunVerify, turnstileReset, tencentReset, aliyunReset]) {
      mock.mockReset()
    }
  })

  it('renders only the highest-priority configured provider', () => {
    const turnstile = mountCaptcha({ turnstileEnabled: true, turnstileSiteKey: 'site', tencentEnabled: true, tencentAppId: 'app', aliyunEnabled: true, aliyunSceneId: 'scene', aliyunPrefix: 'prefix' })
    expect(turnstile.findAll('[data-provider]')).toHaveLength(1)
    expect(turnstile.get('[data-provider]').attributes('data-provider')).toBe('turnstile')

    const tencent = mountCaptcha({ tencentEnabled: true, tencentAppId: 'app', aliyunEnabled: true, aliyunSceneId: 'scene', aliyunPrefix: 'prefix' })
    expect(tencent.findAll('[data-provider]')).toHaveLength(1)
    expect(tencent.get('[data-provider]').attributes('data-provider')).toBe('tencent')
  })

  it('forwards Turnstile verification, expiry and errors without inventing a randstr', () => {
    const wrapper = mountCaptcha({ turnstileEnabled: true, turnstileSiteKey: 'site' })
    const widget = wrapper.getComponent(TurnstileStub)
    widget.vm.$emit('verify', 'turnstile-token')
    widget.vm.$emit('expire')
    widget.vm.$emit('error')

    expect(wrapper.emitted('verify')).toEqual([['turnstile-token', '']])
    expect(wrapper.emitted('expire')).toEqual([[]])
    expect(wrapper.emitted('error')).toEqual([[]])
  })

  it('forwards Aliyun proofs and normalizes unsupported regions to cn', () => {
    const wrapper = mountCaptcha({ aliyunEnabled: true, aliyunSceneId: 'scene', aliyunPrefix: 'prefix', aliyunRegion: 'unexpected' })
    const widget = wrapper.getComponent(AliyunStub)
    expect(widget.props('region')).toBe('cn')
    widget.vm.$emit('verify', 'aliyun-param')
    widget.vm.$emit('expire')
    widget.vm.$emit('error')

    expect(wrapper.emitted('verify')).toEqual([['aliyun-param', '']])
    expect(wrapper.emitted('expire')).toEqual([[]])
    expect(wrapper.emitted('error')).toEqual([[]])
  })

  it('does not render or invoke a provider with incomplete credentials', async () => {
    for (const props of [
      { turnstileEnabled: true, turnstileSiteKey: '' },
      { tencentEnabled: true, tencentAppId: '' },
      { aliyunEnabled: true, aliyunSceneId: 'scene', aliyunPrefix: '' },
      { aliyunEnabled: true, aliyunSceneId: '', aliyunPrefix: 'prefix' },
    ]) {
      const wrapper = mountCaptcha(props)
      expect(wrapper.findAll('[data-provider]')).toHaveLength(0)
      await expect(api(wrapper).verifyAction()).resolves.toBeNull()
      expect(wrapper.emitted('error')).toBeUndefined()
      wrapper.unmount()
    }
    expect(turnstileVerify).not.toHaveBeenCalled()
    expect(tencentVerify).not.toHaveBeenCalled()
    expect(aliyunVerify).not.toHaveBeenCalled()
  })

  it('maps Tencent ticket proofs and resets the active widget', async () => {
    tencentVerify.mockResolvedValue({ ticket: 'ticket', randstr: 'rand' })
    const wrapper = mountCaptcha({ tencentEnabled: true, tencentAppId: 'app', tencentRegion: 'intl' })
    expect(wrapper.getComponent(TencentStub).props()).toMatchObject({ appId: 'app', region: 'intl' })

    await expect(api(wrapper).verifyAction()).resolves.toEqual({ token: 'ticket', randstr: 'rand' })
    api(wrapper).reset()
    expect(tencentReset).toHaveBeenCalledOnce()
    expect(wrapper.emitted('verify')).toBeUndefined()
  })

  it('treats Tencent cancellation as null without emitting an error or falling back to Aliyun', async () => {
    tencentVerify.mockResolvedValue(null)
    const wrapper = mountCaptcha({ tencentEnabled: true, tencentAppId: 'app', aliyunEnabled: true, aliyunSceneId: 'scene', aliyunPrefix: 'prefix' })

    await expect(api(wrapper).verifyAction()).resolves.toBeNull()
    expect(tencentVerify).toHaveBeenCalledOnce()
    expect(aliyunVerify).not.toHaveBeenCalled()
    expect(wrapper.emitted('error')).toBeUndefined()
  })

  it('maps Aliyun action proofs with an empty randstr', async () => {
    aliyunVerify.mockResolvedValue('captcha-param')
    const wrapper = mountCaptcha({ aliyunEnabled: true, aliyunSceneId: 'scene', aliyunPrefix: 'prefix', aliyunRegion: 'sgp' })

    await expect(api(wrapper).verifyAction()).resolves.toEqual({ token: 'captcha-param', randstr: '' })
    expect(wrapper.getComponent(AliyunStub).props('region')).toBe('sgp')
    expect(wrapper.emitted('verify')).toBeUndefined()
  })

  it.each([
    ['tencent', { tencentEnabled: true, tencentAppId: 'app' }, tencentVerify],
    ['aliyun', { aliyunEnabled: true, aliyunSceneId: 'scene', aliyunPrefix: 'prefix' }, aliyunVerify],
  ] as const)('emits one error and returns null when %s verification rejects', async (_provider, props, verify) => {
    verify.mockRejectedValue(new Error('captcha unavailable'))
    const wrapper = mountCaptcha(props)

    await expect(api(wrapper).verifyAction()).resolves.toBeNull()
    expect(wrapper.emitted('error')).toEqual([[]])
  })
})
