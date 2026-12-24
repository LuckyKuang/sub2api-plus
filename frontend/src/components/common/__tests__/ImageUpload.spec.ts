import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import ImageUpload from '../ImageUpload.vue'

vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key,
  }),
}))
vi.mock('@/components/icons/Icon.vue', () => ({ default: { template: '<span />' } }))
enableAutoUnmount(afterEach)

function mountUpload(props: Record<string, unknown> = {}) {
  return mount(ImageUpload, {
    props: { modelValue: '', ...props },
    global: { stubs: { Icon: { template: '<span />' } } },
  })
}

async function choose(wrapper: ReturnType<typeof mountUpload>, file: File | null) {
  const input = wrapper.get('input[type="file"]')
  Object.defineProperty(input.element, 'files', { configurable: true, value: file ? [file] : [] })
  await input.trigger('change')
}

async function waitForEmission(wrapper: ReturnType<typeof mountUpload>) {
  await vi.waitFor(() => expect(wrapper.emitted('update:modelValue')).toBeDefined())
}

// Requirement: uploads enforce the configured size/MIME boundary and SVG previews
// must pass the shared sanitizeSvg trust boundary before entering the DOM.
describe('ImageUpload trust boundaries', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('accepts an image exactly at the size limit and emits its data URL', async () => {
    const wrapper = mountUpload({ maxSize: 4 })
    const file = new File(['abcd'], 'pixel.png', { type: 'image/png' })
    await choose(wrapper, file)
    await waitForEmission(wrapper)
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['data:image/png;base64,YWJjZA=='])
    expect(wrapper.text()).not.toContain('common.fileTooLargeKb')
    expect((wrapper.get('input[type="file"]').element as HTMLInputElement).value).toBe('')
  })

  it('rejects an image one byte over the limit without emitting a replacement', async () => {
    const wrapper = mountUpload({ modelValue: 'data:image/png;base64,b2xk', maxSize: 4 })
    await choose(wrapper, new File(['abcde'], 'large.png', { type: 'image/png' }))
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(wrapper.text()).toContain('common.fileTooLargeKb')
    expect(wrapper.get('img').attributes('src')).toBe('data:image/png;base64,b2xk')
    expect((wrapper.get('input[type="file"]').element as HTMLInputElement).value).toBe('')
  })

  it('rejects non-image files in image mode and ignores an empty file selection', async () => {
    const wrapper = mountUpload()
    await choose(wrapper, new File(['plain'], 'notes.txt', { type: 'text/plain' }))
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(wrapper.text()).toContain('common.selectImageFile')

    await choose(wrapper, null)
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(wrapper.text()).not.toContain('common.fileReadFailed')
  })

  it('trims uploaded SVG text and sanitizes executable markup before previewing it', async () => {
    const wrapper = mountUpload({ mode: 'svg' })
    const svg = '  <svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><circle cx="1" cy="1" r="1"/></svg>  '
    await choose(wrapper, new File([svg], 'logo.svg', { type: 'image/svg+xml' }))
    await waitForEmission(wrapper)
    const uploaded = wrapper.emitted('update:modelValue')?.[0][0] as string
    expect(uploaded).toBe(svg.trim())
    expect(wrapper.get('input[type="file"]').attributes('accept')).toBe('.svg')

    await wrapper.setProps({ modelValue: uploaded })
    const preview = wrapper.findAll('span').find(span => span.find('svg').exists())!
    expect(preview.find('svg').exists()).toBe(true)
    expect(preview.find('script').exists()).toBe(false)
    expect(preview.attributes('onload')).toBeUndefined()
  })

  it('reports reader failures without emitting a value and emits an empty value on removal', async () => {
    class FailedReader {
      onerror: (() => void) | null = null
      readAsDataURL() { queueMicrotask(() => this.onerror?.()) }
    }
    vi.stubGlobal('FileReader', FailedReader)
    const wrapper = mountUpload({ modelValue: 'data:image/png;base64,b2xk' })
    await choose(wrapper, new File(['x'], 'pixel.png', { type: 'image/png' }))
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(wrapper.text()).toContain('common.fileReadFailed')

    await wrapper.findAll('button').find(button => button.text() === 'common.remove')!.trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([['']])
  })
})
