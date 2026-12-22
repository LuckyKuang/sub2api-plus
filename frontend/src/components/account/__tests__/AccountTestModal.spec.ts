import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import AccountTestModal from '../AccountTestModal.vue'

const { getAvailableModelsMock, copyMock } = vi.hoisted(() => ({
  getAvailableModelsMock: vi.fn(),
  copyMock: vi.fn()
}))

vi.mock('@/api/admin', () => ({
  adminAPI: {
    accounts: {
      getAvailableModels: getAvailableModelsMock
    }
  }
}))

vi.mock('@/composables/useClipboard', () => ({
  useClipboard: () => ({
    copyToClipboard: copyMock
  })
}))

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string) => key
    })
  }
})

const BaseDialogStub = defineComponent({
  name: 'BaseDialog',
  props: { show: { type: Boolean, default: false } },
  template: '<div v-if="show"><slot /><slot name="footer" /></div>'
})

const SelectStub = defineComponent({
  name: 'SelectStub',
  props: {
    modelValue: { type: [String, Number, Boolean, null], default: '' },
    options: { type: Array, default: () => [] },
    valueKey: { type: String, default: 'value' },
    labelKey: { type: String, default: 'label' }
  },
  emits: ['update:modelValue'],
  template: `
    <select
      v-bind="$attrs"
      :value="modelValue"
      @change="$emit('update:modelValue', $event.target.value)"
    >
      <option
        v-for="option in options"
        :key="option[valueKey]"
        :value="option[valueKey]"
      >
        {{ option[labelKey] }}
      </option>
    </select>
  `
})

const TextAreaStub = defineComponent({
  name: 'TextArea',
  props: {
    modelValue: { type: String, default: '' }
  },
  emits: ['update:modelValue'],
  template: `
    <textarea
      v-bind="$attrs"
      :value="modelValue"
      @input="$emit('update:modelValue', $event.target.value)"
    />
  `
})

function buildAccount() {
  return {
    id: 1,
    name: 'OpenAI OAuth',
    platform: 'openai',
    type: 'oauth',
    status: 'active',
    credentials: {},
    extra: {},
    concurrency: 1,
    priority: 1,
    proxy_id: null,
    auto_pause_on_expired: false
  } as any
}

describe('AccountTestModal', () => {
  const originalFetch = global.fetch

  beforeEach(() => {
    getAvailableModelsMock.mockReset()
    copyMock.mockReset()
    getAvailableModelsMock.mockResolvedValue([
      { id: 'gpt-5.4', display_name: 'GPT-5.4' }
    ])
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      body: {
        getReader: () => ({
          read: vi.fn().mockResolvedValue({ done: true, value: undefined })
        })
      }
    } as any)
    localStorage.setItem('auth_token', 'test-token')
  })

  afterEach(() => {
    global.fetch = originalFetch
    localStorage.clear()
  })

  it('posts compact mode for OpenAI compact probe', async () => {
    const wrapper = mount(AccountTestModal, {
      props: {
        show: true,
        account: buildAccount()
      },
      global: {
        stubs: {
          BaseDialog: BaseDialogStub,
          Select: SelectStub,
          TextArea: TextAreaStub,
          Icon: true
        }
      }
    })

    await flushPromises()
    ;(wrapper.vm as any).selectedModelId = 'gpt-5.4'
    ;(wrapper.vm as any).testMode = 'compact'
    await (wrapper.vm as any).startTest()
    await flushPromises()

    expect(global.fetch).toHaveBeenCalledTimes(1)
    const [, options] = (global.fetch as any).mock.calls[0]
    expect(JSON.parse(options.body)).toMatchObject({
      model_id: 'gpt-5.4',
      mode: 'compact'
    })
    expect(options.signal).toBeInstanceOf(AbortSignal)
    await wrapper.setProps({ show: false })
    expect(options.signal.aborted).toBe(true)
    await wrapper.setProps({ show: true })
    await flushPromises()
    expect((wrapper.vm as any).selectedModelId).toBe('gpt-5.4')
    expect((wrapper.vm as any).testMode).toBe('default')
    expect(getAvailableModelsMock).toHaveBeenCalledTimes(1)
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 503 } as any)
    await (wrapper.vm as any).startTest()
    await flushPromises()
    expect(wrapper.text()).toContain('Error: HTTP error! status: 503')
    expect((wrapper.vm as any).status).toBe('error')
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    await flushPromises()
    expect((wrapper.vm as any).selectedModelId).toBe('gpt-5.4')
    expect((wrapper.vm as any).testMode).toBe('default')
    expect((wrapper.vm as any).outputLines).toEqual([])
    expect(getAvailableModelsMock).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })

  it('renders Chat Completions path status from test SSE', async () => {
    const encoder = new TextEncoder()
    const chunks = [
      encoder.encode('data: {"type":"test_start","model":"gpt-5.4"}\n\n'),
      encoder.encode('data: {"type":"content","text":"streamed answer"}\n\n'),
      encoder.encode('data: {"type":"image","image_url":"data:image/png;base64,AA==","mime_type":"image/png"}\n\n'),
      encoder.encode('data: {"type":"status","text":"已通过 /v1/chat/completions 验证"}\n\n'),
      encoder.encode('data: {"type":"test_complete","success":true}\n\n')
    ]
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      body: {
        getReader: () => ({
          read: vi.fn().mockImplementation(() => Promise.resolve(
            chunks.length > 0
              ? { done: false, value: chunks.shift() }
              : { done: true, value: undefined }
          ))
        })
      }
    } as any)

    const wrapper = mount(AccountTestModal, {
      props: {
        show: true,
        account: buildAccount()
      },
      global: {
        stubs: {
          BaseDialog: BaseDialogStub,
          Select: SelectStub,
          TextArea: TextAreaStub,
          Icon: true
        }
      }
    })

    await flushPromises()
    ;(wrapper.vm as any).selectedModelId = 'gpt-5.4'
    await (wrapper.vm as any).startTest()
    await flushPromises()

    expect(wrapper.text()).toContain('已通过 /v1/chat/completions 验证')
    expect(wrapper.text()).toContain('streamed answer')
    expect(wrapper.text()).toContain('admin.accounts.usingModel')
    expect(wrapper.text()).toContain('admin.accounts.imageReceived')
    expect((wrapper.vm as any).generatedImages).toEqual([{ url: 'data:image/png;base64,AA==', mimeType: 'image/png' }])
    expect((wrapper.vm as any).status).toBe('success')
    expect((wrapper.vm as any).streamingContent).toBe('')
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    await flushPromises()
    expect((wrapper.vm as any).outputLines).toEqual([])
    expect((wrapper.vm as any).generatedImages).toEqual([])
    wrapper.unmount()
  })

  it('sorts Gemini image models, defaults prompts for image tests, and falls back when model loading fails', async () => {
    getAvailableModelsMock.mockResolvedValue([
      { id: 'gemini-2.5-flash', display_name: 'Flash' },
      { id: 'gemini-3.1-flash-image', display_name: 'Image' },
      { id: 'other-model', display_name: 'Other' }
    ])
    const gemini = mount(AccountTestModal, {
      props: { show: false, account: { ...buildAccount(), platform: 'gemini', id: 12 } },
      global: { stubs: { BaseDialog: BaseDialogStub, Select: SelectStub, TextArea: TextAreaStub, Icon: true } }
    })
    await gemini.setProps({ show: true })
    await flushPromises()
    expect(getAvailableModelsMock).toHaveBeenCalledWith(12)
    expect((gemini.vm as any).selectedModelId).toBe('gemini-3.1-flash-image')
    expect((gemini.vm as any).supportsImageTest).toBe(true)
    expect((gemini.vm as any).testPrompt).toBe('admin.accounts.imagePromptDefault')
    expect((gemini.vm as any).availableModels.map((model: { id: string }) => model.id))
      .toEqual(['gemini-3.1-flash-image', 'gemini-2.5-flash', 'other-model'])
    gemini.unmount()

    getAvailableModelsMock.mockResolvedValue([{ id: 'gpt-image-1', display_name: 'GPT Image' }])
    const openai = mount(AccountTestModal, {
      props: { show: false, account: buildAccount() },
      global: { stubs: { BaseDialog: BaseDialogStub, Select: SelectStub, TextArea: TextAreaStub, Icon: true } }
    })
    await openai.setProps({ show: true })
    await flushPromises()
    expect((openai.vm as any).selectedModelId).toBe('gpt-image-1')
    expect((openai.vm as any).supportsImageTest).toBe(true)
    expect((openai.vm as any).testPrompt).toBe('admin.accounts.imagePromptDefault')
    openai.unmount()

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    getAvailableModelsMock.mockRejectedValue(new Error('models unavailable'))
    const failed = mount(AccountTestModal, {
      props: { show: false, account: buildAccount() },
      global: { stubs: { BaseDialog: BaseDialogStub, Select: SelectStub, TextArea: TextAreaStub, Icon: true } }
    })
    await failed.setProps({ show: true })
    await flushPromises()
    expect(consoleError).toHaveBeenCalled()
    expect((failed.vm as any).availableModels).toEqual([])
    expect((failed.vm as any).selectedModelId).toBe('')
    const start = failed.findAll('button').find(button => button.text().includes('admin.accounts.startTest'))!
    expect(start.attributes('disabled')).toBeDefined()
    await (failed.vm as any).startTest()
    expect(global.fetch).not.toHaveBeenCalled()
    consoleError.mockRestore()
    failed.unmount()
  })

  it('handles SSE errors, aborts, missing bodies, copy output, and image lightbox controls', async () => {
    const encoder = new TextEncoder()
    const chunks = [
      encoder.encode('data: {"type":"content","text":"partial stream"}\n'),
      encoder.encode('data: {broken json\n'),
      encoder.encode('data: {"type":"image","image_url":"data:image/png;base64,AA==","mime_type":"image/png"}\n'),
      encoder.encode('data: {"type":"error","error":"provider rejected"}\n')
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
    const wrapper = mount(AccountTestModal, {
      props: { show: false, account: buildAccount() },
      global: { stubs: { BaseDialog: BaseDialogStub, Select: SelectStub, TextArea: TextAreaStub, Icon: true } }
    })
    await wrapper.setProps({ show: true })
    await flushPromises()
    ;(wrapper.vm as any).selectedModelId = 'gpt-5.4'
    await (wrapper.vm as any).startTest()
    await flushPromises()
    expect(consoleError).toHaveBeenCalled()
    expect((wrapper.vm as any).status).toBe('error')
    expect((wrapper.vm as any).errorMessage).toBe('provider rejected')
    expect((wrapper.vm as any).streamingContent).toBe('')

    await wrapper.get('button[title="admin.accounts.copyOutput"]').trigger('click')
    expect(copyMock).toHaveBeenCalledWith(expect.stringContaining('partial stream'), 'admin.accounts.outputCopied')

    const image = wrapper.get('img[alt="test-image-1"]')
    image.element.parentElement!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()
    const preview = document.body.querySelector('img[alt="preview"]')
    expect(preview).toBeTruthy()
    preview!.parentElement!.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()
    expect((wrapper.vm as any).previewImageUrl).toBe('')

    global.fetch = vi.fn().mockResolvedValue({ ok: true, body: null } as any)
    await (wrapper.vm as any).startTest()
    await flushPromises()
    expect((wrapper.vm as any).status).toBe('error')
    expect(wrapper.text()).toContain('Error: No response body')

    global.fetch = vi.fn().mockRejectedValue(new DOMException('Aborted', 'AbortError'))
    await (wrapper.vm as any).startTest()
    await flushPromises()
    expect((wrapper.vm as any).status).toBe('idle')

    const before = wrapper.emitted('close')?.length ?? 0
    await wrapper.findAll('button').find(button => button.text() === 'common.close')!.trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(before + 1)
    consoleError.mockRestore()
    wrapper.unmount()
  })
})
