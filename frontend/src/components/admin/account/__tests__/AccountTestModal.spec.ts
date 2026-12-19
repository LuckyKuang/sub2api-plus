import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import AccountTestModal from '../AccountTestModal.vue'

const { getAvailableModels, copyToClipboard } = vi.hoisted(() => ({
  getAvailableModels: vi.fn(),
  copyToClipboard: vi.fn()
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    accounts: {
      getAvailableModels
    }
  }
}))

vi.mock('@/composables/useClipboard', () => ({
  useClipboard: () => ({
    copyToClipboard
  })
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  const messages: Record<string, string> = {
    'admin.accounts.imagePromptDefault': 'Generate a cute orange cat astronaut sticker on a clean pastel background.'
  }
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string, params?: Record<string, string | number>) => {
        if (key === 'admin.accounts.imageReceived' && params?.count) {
          return `received-${params.count}`
        }
        if (key === 'admin.accounts.imagePreviewAlt' && params?.index) {
          return `test-image-${params.index}`
        }
        return messages[key] || key
      }
    })
  }
})

function createStreamResponse(lines: string[]) {
  const encoder = new TextEncoder()
  const chunks = lines.map((line) => encoder.encode(line))
  let index = 0

  return {
    ok: true,
    body: {
      getReader: () => ({
        read: vi.fn().mockImplementation(async () => {
          if (index < chunks.length) {
            return { done: false, value: chunks[index++] }
          }
          return { done: true, value: undefined }
        })
      })
    }
  } as Response
}

function mountModal(account: Record<string, unknown> = {
  id: 42,
  name: 'Gemini Image Test',
  platform: 'gemini',
  type: 'apikey',
  status: 'active'
}) {
  return mount(AccountTestModal, {
    props: {
      show: false,
      account
    } as any,
    global: {
      stubs: {
        BaseDialog: { template: '<div><slot /><slot name="footer" /></div>' },
        Select: {
          props: ['modelValue', 'options', 'valueKey', 'labelKey', 'disabled'],
          emits: ['update:modelValue'],
          template: '<div class="select-stub"><button v-for="option in options" :key="option[valueKey || \'value\']" class="model-option" :disabled="disabled" @click="$emit(\'update:modelValue\', option[valueKey || \'value\'])">{{ option[labelKey || \'label\'] }}</button></div>'
        },
        TextArea: {
          props: ['modelValue'],
          emits: ['update:modelValue'],
          template: '<textarea class="textarea-stub" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />'
        },
        Icon: true
      }
    }
  })
}

describe('AccountTestModal', () => {
  beforeEach(() => {
    getAvailableModels.mockReset()
    getAvailableModels.mockResolvedValue([
      { id: 'gemini-2.0-flash', display_name: 'Gemini 2.0 Flash' },
      { id: 'gemini-2.5-flash-image', display_name: 'Gemini 2.5 Flash Image' },
      { id: 'gemini-3.1-flash-image', display_name: 'Gemini 3.1 Flash Image' }
    ])
    copyToClipboard.mockReset()
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: vi.fn((key: string) => (key === 'auth_token' ? 'test-token' : null)),
        setItem: vi.fn(),
        removeItem: vi.fn(),
        clear: vi.fn()
      },
      configurable: true
    })
    global.fetch = vi.fn().mockResolvedValue(
      createStreamResponse([
        'data: {"type":"test_start","model":"gemini-2.5-flash-image"}\n',
        'data: {"type":"image","image_url":"data:image/png;base64,QUJD","mime_type":"image/png"}\n',
        'data: {"type":"test_complete","success":true}\n'
      ])
    ) as any
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('gemini 图片模型测试会携带提示词并渲染图片预览', async () => {
    const wrapper = mountModal()
    await wrapper.setProps({ show: true })
    await flushPromises()

    const promptInput = wrapper.find('textarea.textarea-stub')
    expect(promptInput.exists()).toBe(true)
    await promptInput.setValue('draw a tiny orange cat astronaut')

    const buttons = wrapper.findAll('button')
    const startButton = buttons.find((button) => button.text().includes('admin.accounts.startTest'))
    expect(startButton).toBeTruthy()

    await startButton!.trigger('click')
    await flushPromises()
    await flushPromises()

    expect(global.fetch).toHaveBeenCalledTimes(1)
    const [, request] = (global.fetch as any).mock.calls[0]
    expect(JSON.parse(request.body)).toEqual({
      model_id: 'gemini-3.1-flash-image',
      prompt: 'draw a tiny orange cat astronaut'
    })

    const preview = wrapper.find('img[alt="test-image-1"]')
    expect(preview.exists()).toBe(true)
    expect(preview.attributes('src')).toBe('data:image/png;base64,QUJD')
  })

  it('grok 账号测试默认选择 Grok 模型', async () => {
    getAvailableModels.mockResolvedValue([
      { id: 'grok-4.3', display_name: 'Grok 4.3' },
      { id: 'grok-build-0.1', display_name: 'Grok Build 0.1' }
    ])
    global.fetch = vi.fn().mockResolvedValue(
      createStreamResponse([
        'data: {"type":"test_start","model":"grok-4.3"}\n',
        'data: {"type":"content","text":"ok"}\n',
        'data: {"type":"test_complete","success":true}\n'
      ])
    ) as any

    const wrapper = mountModal({
      id: 13,
      name: 'Grok Account',
      platform: 'grok',
      type: 'oauth',
      status: 'active'
    })
    await wrapper.setProps({ show: true })
    await flushPromises()

    const buttons = wrapper.findAll('button')
    const startButton = buttons.find((button) => button.text().includes('admin.accounts.startTest'))
    expect(startButton).toBeTruthy()

    await startButton!.trigger('click')
    await flushPromises()

    expect(global.fetch).toHaveBeenCalledTimes(1)
    const [, request] = (global.fetch as any).mock.calls[0]
    expect(JSON.parse(request.body)).toEqual({
      model_id: 'grok-4.3',
      prompt: '',
      mode: 'text'
    })
  })

  it('OpenAI Compact 探测会携带 compact 测试模式', async () => {
    getAvailableModels.mockResolvedValue([
      { id: 'gpt-5.4', display_name: 'GPT-5.4' }
    ])
    global.fetch = vi.fn().mockResolvedValue(
      createStreamResponse([
        'data: {"type":"test_complete","success":true}\n'
      ])
    ) as any

    const wrapper = mountModal({
      id: 42,
      name: 'OpenAI OAuth',
      platform: 'openai',
      type: 'oauth',
      status: 'active'
    })
    await wrapper.setProps({ show: true })
    await flushPromises()

    ;(wrapper.vm as any).selectedModelId = 'gpt-5.4'
    ;(wrapper.vm as any).testMode = 'compact'
    await (wrapper.vm as any).startTest()
    await flushPromises()

    expect(global.fetch).toHaveBeenCalledTimes(1)
    const [, request] = (global.fetch as any).mock.calls[0]
    expect(JSON.parse(request.body)).toMatchObject({
      model_id: 'gpt-5.4',
      prompt: '',
      mode: 'compact'
    })
  })

  it('OpenAI 账号测试在 Astra 置顶时仍默认选择 GPT-5.6 Sol', async () => {
    getAvailableModels.mockResolvedValue([
      { id: 'gpt-6-astra', display_name: 'GPT-6 Astra' },
      { id: 'gpt-5.6-sol', display_name: 'GPT-5.6 Sol' }
    ])

    const wrapper = mountModal({
      id: 42,
      name: 'OpenAI OAuth',
      platform: 'openai',
      type: 'oauth',
      status: 'active'
    })
    await wrapper.setProps({ show: true })
    await flushPromises()

    expect((wrapper.vm as any).selectedModelId).toBe('gpt-5.6-sol')
  })

  const nativeProviders = [
    ['deepseek', 'deepseek-v4-pro'],
    ['kimi', 'kimi-for-coding'],
    ['minimax', 'MiniMax-M3'],
    ['stepfun', 'step-5'],
    ['zhipu', 'glm-5.3']
  ] as const

  for (const [platform, model] of nativeProviders) {
    for (const type of ['oauth', 'apikey']) {
      it(`${platform} ${type} renders the account catalog and submits the selected model`, async () => {
        getAvailableModels.mockResolvedValue([
          { id: model, display_name: model },
          { id: 'custom-request-alias', display_name: 'Account custom model' }
        ])
        const wrapper = mountModal({ id: 73, name: 'Native account', platform, type, status: 'active' })
        await wrapper.setProps({ show: true })
        await flushPromises()

        expect(getAvailableModels).toHaveBeenCalledExactlyOnceWith(73)
        const choices = wrapper.findAll('button.model-option')
        expect(choices.map(choice => choice.text())).toEqual([model, 'Account custom model'])
        expect(wrapper.text()).not.toContain('Claude')
        await choices[1].trigger('click')
        const startButton = wrapper.findAll('button').find(button => button.text().includes('admin.accounts.startTest'))!
        await startButton.trigger('click')
        await flushPromises()

        expect(global.fetch).toHaveBeenCalledTimes(1)
        const [url, request] = vi.mocked(global.fetch).mock.calls[0]
        expect(url).toMatch(/\/admin\/accounts\/73\/test$/)
        expect(JSON.parse(request!.body as string)).toEqual({ model_id: 'custom-request-alias', prompt: '' })
        wrapper.unmount()
      })
    }
  }

  it.each(['empty', 'error'])('does not offer or submit stale models after a native catalog %s', async (scenario) => {
    getAvailableModels.mockResolvedValueOnce([{ id: 'claude-sonnet-custom', display_name: 'Previous account model' }])
    const wrapper = mountModal({ id: 74, name: 'Prior account', platform: 'anthropic', type: 'oauth', status: 'active' })
    await wrapper.setProps({ show: true })
    await flushPromises()
    await wrapper.setProps({ show: false })
    if (scenario === 'empty') getAvailableModels.mockResolvedValueOnce([])
    else {
      expectConsoleDiagnostic('error', 'Failed to load available models:')
      getAvailableModels.mockRejectedValueOnce(new Error('Catalog unavailable'))
    }
    await wrapper.setProps({ account: { id: 75, name: 'Native account', platform: 'deepseek', type: 'oauth', status: 'active' } as any, show: true })
    await flushPromises()

    expect(getAvailableModels).toHaveBeenLastCalledWith(75)
    expect(wrapper.findAll('button.model-option')).toHaveLength(0)
    const startButton = wrapper.findAll('button').find(button => button.text().includes('admin.accounts.startTest'))!
    expect(startButton.attributes('disabled')).toBeDefined()
    await startButton.trigger('click')
    expect(global.fetch).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})
