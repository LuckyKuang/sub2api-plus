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

  it('selects Grok modes, validates media uploads, and sends mode-specific payloads', async () => {
    const successResponse = () => createStreamResponse([
      'data: {"type":"test_start","model":"grok-4.5"}\n',
      'data: {"type":"test_complete","success":true}\n'
    ])
    let readerMode: 'ok' | 'error' = 'ok'
    class MockFileReader {
      result: string | null = null
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      readAsDataURL() {
        if (readerMode === 'error') this.onerror?.()
        else {
          this.result = 'data:image/png;base64,QUJD'
          this.onload?.()
        }
      }
    }
    vi.stubGlobal('FileReader', MockFileReader)
    getAvailableModels.mockResolvedValue([
      { id: 'grok-4.5', display_name: 'Grok 4.5' },
      { id: 'grok-imagine', display_name: 'Grok Imagine' },
      { id: 'grok-imagine-video', display_name: 'Grok Video' },
    ])
    global.fetch = vi.fn().mockImplementation(() => Promise.resolve(successResponse())) as any
    try {
      const wrapper = mountModal({ id: 13, name: 'Grok', platform: 'grok', type: 'oauth', status: 'active' })
      await wrapper.setProps({ show: true })
      await flushPromises()
      const startButton = () => wrapper.findAll('button')
        .find(button => button.text().includes('admin.accounts.startTest') || button.text().includes('admin.accounts.retry'))!
      const selectMode = async (mode: string) => {
        await wrapper.findAll('button.model-option').find(button => button.text() === `admin.accounts.grok.testMode${mode}`)!.trigger('click')
        await flushPromises()
      }
      const setFile = async (selector: string, files: unknown[]) => {
        const input = wrapper.get(selector)
        Object.defineProperty(input.element, 'files', { configurable: true, value: files })
        await input.trigger('change')
        await flushPromises()
      }
      const file = (name: string, type: string, size: number) => ({ name, type, size } as unknown as File)

      await selectMode('Image')
      expect(wrapper.get('textarea.textarea-stub').element.value)
        .toBe('Generate a cute orange cat astronaut sticker on a clean pastel background.')
      expect(wrapper.find('input[type="file"]').exists()).toBe(true)
      await setFile('input[type="file"]', [])
      await wrapper.get('textarea.textarea-stub').setValue('draw a cat')
      await setFile('input[type="file"]', [file('cat.png', 'image/png', 100)])
      expect(wrapper.find('img[src^="data:image/png"]').exists()).toBe(true)
      await startButton().trigger('click')
      await flushPromises()
      expect(JSON.parse(vi.mocked(global.fetch).mock.calls.at(-1)![1]!.body as string)).toEqual({
        model_id: 'grok-imagine',
        prompt: 'draw a cat',
        mode: 'image',
        image_data_url: 'data:image/png;base64,QUJD'
      })

      await setFile('input[type="file"]', [file('big.png', 'image/png', 6 * 1024 * 1024 + 1)])
      expect(wrapper.text()).toContain('admin.accounts.grok.mediaTooLarge')
      expect((wrapper.vm as any).status).toBe('error')

      await selectMode('Video')
      expect(wrapper.get('textarea.textarea-stub').element.value).toBe('admin.accounts.videoPromptDefault')
      expect(wrapper.text()).toContain('admin.accounts.grok.videoFirstFrameLabel')
      await wrapper.get('textarea.textarea-stub').setValue('animate')
      await setFile('input[type="file"]', [file('frame.png', 'image/png', 100)])
      await startButton().trigger('click')
      await flushPromises()
      expect(JSON.parse(vi.mocked(global.fetch).mock.calls.at(-1)![1]!.body as string)).toEqual({
        model_id: 'grok-imagine-video',
        prompt: 'animate',
        mode: 'video',
        image_data_url: 'data:image/png;base64,QUJD'
      })

      await selectMode('Search')
      expect(wrapper.get('textarea.textarea-stub').element.value).toBe('admin.accounts.grok.searchQueryDefault')
      expect(wrapper.findAll('button.model-option').some(button => button.text() === 'grok-4.5')).toBe(false)
      await wrapper.get('textarea.textarea-stub').setValue('latest news')
      await startButton().trigger('click')
      await flushPromises()
      expect(JSON.parse(vi.mocked(global.fetch).mock.calls.at(-1)![1]!.body as string)).toEqual({
        model_id: '',
        prompt: 'latest news',
        mode: 'search'
      })

      await selectMode('STT')
      expect(wrapper.find('textarea.textarea-stub').exists()).toBe(false)
      expect(wrapper.text()).toContain('admin.accounts.grok.sttTestHint')
      readerMode = 'error'
      await setFile('input[type="file"][accept^="audio"]', [file('voice.wav', 'audio/wav', 100)])
      expect(wrapper.text()).toContain('admin.accounts.grok.fileReadFailed')
      readerMode = 'ok'
      await setFile('input[type="file"][accept^="audio"]', [file('voice.wav', 'audio/wav', 100)])
      expect((wrapper.vm as any).uploadAudioName).toBe('voice.wav')
      await startButton().trigger('click')
      await flushPromises()
      expect(JSON.parse(vi.mocked(global.fetch).mock.calls.at(-1)![1]!.body as string)).toEqual({
        model_id: '',
        prompt: '',
        mode: 'stt',
        audio_data_url: 'data:image/png;base64,QUJD'
      })

      await selectMode('Realtime')
      expect(wrapper.text()).toContain('admin.accounts.grok.realtimeTestHint')
      expect((wrapper.vm as any).canStartTest).toBe(true)
      await startButton().trigger('click')
      await flushPromises()
      expect(JSON.parse(vi.mocked(global.fetch).mock.calls.at(-1)![1]!.body as string)).toEqual({
        model_id: '',
        prompt: '',
        mode: 'realtime'
      })
      wrapper.unmount()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('handles media SSE events, failures, copy output, lightbox, and abort guards', async () => {
    const encoder = new TextEncoder()
    const chunks = [
      encoder.encode('data: {"type":"test_start","model":"gpt-5.4"}\n'),
      encoder.encode('data: {invalid json\n'),
      encoder.encode('data: {"type":"content","text":"streamed answer"}\n'),
      encoder.encode('data: {"type":"audio","audio_url":"https://media.example/a.mp3","mime_type":"audio/mpeg"}\n'),
      encoder.encode('data: {"type":"video","video_url":"https://media.example/v.mp4","mime_type":"video/mp4"}\n'),
      encoder.encode('data: {"type":"image","image_url":"data:image/png;base64,AA==","mime_type":"image/png"}\n'),
      encoder.encode('data: {"type":"status","text":"checking"}\n'),
      encoder.encode('data: {"type":"test_complete","success":false,"error":"provider failed"}\n'),
    ]
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      body: {
        getReader: () => ({
          read: vi.fn().mockImplementation(() => Promise.resolve(
            chunks.length > 0 ? { done: false, value: chunks.shift() } : { done: true, value: undefined }
          ))
        })
      }
    } as any)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const wrapper = mountModal({ id: 42, name: 'OpenAI OAuth', platform: 'openai', type: 'oauth', status: 'active' })
    await wrapper.setProps({ show: true })
    await flushPromises()
    await wrapper.findAll('button').find(button => button.text().includes('admin.accounts.startTest'))!.trigger('click')
    await flushPromises()

    expect(consoleError).toHaveBeenCalled()
    expect((wrapper.vm as any).generatedAudios).toEqual([{ url: 'https://media.example/a.mp3', mimeType: 'audio/mpeg' }])
    expect((wrapper.vm as any).generatedVideos).toEqual([{ url: 'https://media.example/v.mp4', mimeType: 'video/mp4' }])
    expect((wrapper.vm as any).generatedImages).toEqual([{ url: 'data:image/png;base64,AA==', mimeType: 'image/png' }])
    expect((wrapper.vm as any).streamingContent).toBe('')
    expect((wrapper.vm as any).status).toBe('error')
    expect(wrapper.text()).toContain('provider failed')
    expect(wrapper.text()).toContain('streamed answer')
    expect(wrapper.find('audio').attributes('src')).toBe('https://media.example/a.mp3')
    expect(wrapper.find('video').attributes('src')).toBe('https://media.example/v.mp4')

    await wrapper.get('button[title="admin.accounts.copyOutput"]').trigger('click')
    expect(copyToClipboard).toHaveBeenCalledWith(expect.stringContaining('streamed answer'), 'admin.accounts.outputCopied')

    const image = wrapper.get('img[alt="test-image-1"]')
    image.element.parentElement!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()
    const lightbox = document.body.querySelector('img[alt="admin.accounts.imageLightboxAlt"]')
    expect(lightbox).toBeTruthy()
    lightbox!.parentElement!.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()
    expect((wrapper.vm as any).previewImageUrl).toBe('')

    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 } as any)
    await (wrapper.vm as any).startTest()
    await flushPromises()
    expect(wrapper.text()).toContain('HTTP error! status: 500')

    global.fetch = vi.fn().mockResolvedValue({ ok: true, body: null } as any)
    await (wrapper.vm as any).startTest()
    await flushPromises()
    expect(wrapper.text()).toContain('admin.accounts.grok.noResponseBody')

    global.fetch = vi.fn().mockRejectedValue(new DOMException('Aborted', 'AbortError'))
    await (wrapper.vm as any).startTest()
    await flushPromises()
    expect((wrapper.vm as any).status).toBe('idle')

    global.fetch = vi.fn().mockResolvedValue(createStreamResponse([
      'data: {"type":"content","text":"partial"}\n',
      'data: {"type":"error"}\n'
    ])) as any
    await (wrapper.vm as any).startTest()
    await flushPromises()
    expect((wrapper.vm as any).status).toBe('error')
    expect((wrapper.vm as any).errorMessage).toBe('common.unknownError')

    const before = wrapper.emitted('close')?.length ?? 0
    await wrapper.findAll('button').find(button => button.text() === 'common.close')!.trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(before + 1)
    consoleError.mockRestore()
    wrapper.unmount()
  })
})
