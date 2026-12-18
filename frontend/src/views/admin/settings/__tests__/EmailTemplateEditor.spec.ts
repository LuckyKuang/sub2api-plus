import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import EmailTemplateEditor from '../EmailTemplateEditor.vue'

const i18n = vi.hoisted(() => ({ locale: { value: 'en' } }))
const {
  getEmailTemplates,
  getEmailTemplate,
  updateEmailTemplate,
  previewEmailTemplate,
  restoreOfficialEmailTemplate,
  showError,
  showSuccess,
} = vi.hoisted(() => ({
  getEmailTemplates: vi.fn(),
  getEmailTemplate: vi.fn(),
  updateEmailTemplate: vi.fn(),
  previewEmailTemplate: vi.fn(),
  restoreOfficialEmailTemplate: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
}))

vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string) => key,
    locale: i18n.locale,
  }),
}))

vi.mock('@/api', () => ({
  adminAPI: {
    settings: {
      getEmailTemplates,
      getEmailTemplate,
      updateEmailTemplate,
      previewEmailTemplate,
      restoreOfficialEmailTemplate,
    },
  },
}))

vi.mock('@/stores', () => ({
  useAppStore: () => ({ showError, showSuccess }),
}))

vi.mock('@/utils/apiError', () => ({
  extractApiErrorMessage: (error: unknown, fallback: string) =>
    error instanceof Error ? error.message : fallback,
}))

const SelectStub = defineComponent({
  props: {
    modelValue: { type: String, default: '' },
    options: { type: Array, default: () => [] },
    disabled: { type: Boolean, default: false },
  },
  emits: ['update:modelValue'],
  template: `
    <select :value="modelValue" :disabled="disabled" @change="$emit('update:modelValue', $event.target.value)">
      <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option>
    </select>
  `,
})

const listResponse = () => ({
  events: [
    'auth.verify_code',
    { value: 'ops.alert', label: 'Custom ops label', description: 'Custom ops description', optional: true },
    { value: 'custom.plain', label: 'Custom plain', description: 'Custom description', category: 'Other' },
    { value: 'custom.nocat' },
  ],
  locales: ['en', 'zh'],
  placeholders: [' {{site_name}} ', 'site_name', 'recipient_name', ''],
})

const templateResponse = (overrides: Record<string, unknown> = {}) => ({
  subject: 'Hello {{recipient_name}}',
  html: '<p>Hello</p>',
  is_custom: false,
  placeholders: ['{{site_name}}', 'site_name', 'recipient_name', ''],
  ...overrides,
})

function mountEditor() {
  return mount(EmailTemplateEditor, {
    global: { stubs: { Select: SelectStub } },
  })
}

function buttonByKey(wrapper: ReturnType<typeof mountEditor>, key: string) {
  const button = wrapper.findAll('button').find((item) => item.text().includes(key))
  if (!button) throw new Error(`button ${key} not found`)
  return button
}

beforeEach(() => {
  i18n.locale.value = 'en'
  vi.clearAllMocks()
  getEmailTemplates.mockResolvedValue(listResponse())
  getEmailTemplate.mockImplementation(async (event: string, locale: string) =>
    templateResponse({ subject: `${event}:${locale}`, html: `<p>${event}:${locale}</p>` }))
  previewEmailTemplate.mockResolvedValue({ subject: 'Preview subject', html: '<p>Preview</p>' })
  updateEmailTemplate.mockImplementation(async (event: string, locale: string, request: { subject: string; html: string }) =>
    templateResponse({ subject: request.subject, html: request.html, is_custom: true }))
  restoreOfficialEmailTemplate.mockResolvedValue(templateResponse({ subject: 'Official', html: '<p>Official</p>', is_custom: false }))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('email template editor', () => {
  it('loads the first event and locale, formats metadata and placeholders, and renders the preview', async () => {
    const wrapper = mountEditor()
    await flushPromises()

    expect(getEmailTemplates).toHaveBeenCalledOnce()
    expect(getEmailTemplate).toHaveBeenCalledWith('auth.verify_code', 'en')
    expect(previewEmailTemplate).toHaveBeenCalledWith({
      event: 'auth.verify_code',
      locale: 'en',
      subject: 'auth.verify_code:en',
      html: '<p>auth.verify_code:en</p>',
    })

    const eventOptions = wrapper.get('#email-template-event').findAll('option').map((option) => option.text())
    expect(eventOptions).toEqual([
      'Email Verification Code',
      'Ops Alert',
      'Custom plain',
      'custom.nocat',
    ])
    expect(wrapper.text()).toContain('Email Verification Code')
    expect(wrapper.text()).toContain('Auth')
    expect(wrapper.text()).toContain('Transactional')
    expect(wrapper.text()).toContain('Sent for registration')
    expect(wrapper.text()).toContain('Preview subject')
    expect(wrapper.get('iframe').attributes('srcdoc')).toBe('<p>Preview</p>')

    const placeholders = wrapper.findAll('button').map((button) => button.text())
    expect(placeholders.filter((text) => text.startsWith('{{'))).toEqual([
      '{{site_name}}',
      '{{recipient_name}}',
    ])
    expect((wrapper.get('#email-template-subject').element as HTMLInputElement).value).toBe('auth.verify_code:en')
    expect((wrapper.get('#email-template-html').element as HTMLTextAreaElement).value).toBe('<p>auth.verify_code:en</p>')
  })

  it('uses Chinese labels for zh locales and falls back through locale matching rules', async () => {
    i18n.locale.value = 'zh-Latn'
    getEmailTemplates.mockResolvedValueOnce({ ...listResponse(), locales: ['en', 'zh'] })
    const zh = mountEditor()
    await flushPromises()
    expect(getEmailTemplate).toHaveBeenLastCalledWith('auth.verify_code', 'zh')
    expect(zh.text()).toContain('邮箱验证码')
    expect(zh.text()).toContain('认证安全')
    expect(zh.text()).toContain('事务邮件')
    const localeLabels = zh.get('#email-template-locale').findAll('option').map((option) => option.text())
    expect(localeLabels).toEqual([
      'admin.settings.emailTemplates.localeEn',
      'admin.settings.emailTemplates.localeZh',
    ])
    zh.unmount()

    i18n.locale.value = 'en'
    getEmailTemplates.mockResolvedValueOnce({ ...listResponse(), locales: ['en-US', 'fr'] })
    const exact = mountEditor()
    await flushPromises()
    expect(getEmailTemplate).toHaveBeenLastCalledWith('auth.verify_code', 'en-US')
    exact.unmount()

    i18n.locale.value = 'en-GB'
    getEmailTemplates.mockResolvedValueOnce({ ...listResponse(), locales: ['de', 'en-US'] })
    const language = mountEditor()
    await flushPromises()
    expect(getEmailTemplate).toHaveBeenLastCalledWith('auth.verify_code', 'en-US')
    language.unmount()

    i18n.locale.value = 'ja'
    getEmailTemplates.mockResolvedValueOnce({ ...listResponse(), locales: ['de', 'fr'] })
    const fallback = mountEditor()
    await flushPromises()
    expect(getEmailTemplate).toHaveBeenLastCalledWith('auth.verify_code', 'de')
    expect(fallback.get('#email-template-locale').findAll('option').map((option) => option.text())).toEqual(['de', 'fr'])
    fallback.unmount()
  })

  it('shows fallback event metadata and custom category details', async () => {
    const wrapper = mountEditor()
    await flushPromises()
    await wrapper.get('#email-template-event').setValue('custom.plain')
    await flushPromises()

    expect(getEmailTemplate).toHaveBeenLastCalledWith('custom.plain', 'en')
    expect(wrapper.text()).toContain('Custom plain')
    expect(wrapper.text()).toContain('Custom description')
    expect(wrapper.text()).toContain('Other')
    expect(wrapper.text()).toContain('Transactional')
    wrapper.unmount()

    const noCategory = mountEditor()
    await flushPromises()
    await noCategory.get('#email-template-event').setValue('custom.nocat')
    await flushPromises()
    expect(noCategory.text()).toContain('Notification')
    expect(noCategory.text()).toContain('custom.nocat')
    noCategory.unmount()

    const optional = mountEditor()
    await flushPromises()
    await optional.get('#email-template-event').setValue('ops.alert')
    await flushPromises()
    expect(optional.text()).toContain('Optional')
    expect(optional.text()).toContain('Ops Alert')
    optional.unmount()
  })

  it('reloads on event or locale changes but ignores clearing a selection', async () => {
    const wrapper = mountEditor()
    await flushPromises()
    getEmailTemplate.mockClear()

    await wrapper.get('#email-template-locale').setValue('zh')
    await flushPromises()
    expect(getEmailTemplate).toHaveBeenLastCalledWith('auth.verify_code', 'zh')

    await wrapper.get('#email-template-event').setValue('')
    await flushPromises()
    expect(getEmailTemplate).not.toHaveBeenCalledWith('', 'zh')

    await wrapper.get('#email-template-event').setValue('ops.alert')
    await flushPromises()
    expect(getEmailTemplate).toHaveBeenLastCalledWith('ops.alert', 'zh')
  })

  it('applies template placeholders when provided and falls back when the template has none', async () => {
    getEmailTemplate.mockResolvedValueOnce(templateResponse({
      placeholders: ['{{custom}}', 'second'],
      is_custom: true,
    }))
    const wrapper = mountEditor()
    await flushPromises()
    const placeholders = wrapper.findAll('button').map((button) => button.text()).filter((text) => text.startsWith('{{'))
    expect(placeholders).toEqual(['{{custom}}', '{{second}}'])
    expect(wrapper.text()).toContain('admin.settings.emailTemplates.customized')
    wrapper.unmount()

    getEmailTemplate.mockResolvedValueOnce(templateResponse({ placeholders: [] }))
    const fallback = mountEditor()
    await flushPromises()
    expect(fallback.findAll('button').some((button) => button.text() === '{{verification_code}}')).toBe(true)
    fallback.unmount()
  })

  it('saves validated edits and refreshes the preview, or reports a validation error', async () => {
    const wrapper = mountEditor()
    await flushPromises()
    await wrapper.get('#email-template-subject').setValue('New subject')
    await wrapper.get('#email-template-html').setValue('<p>New</p>')
    previewEmailTemplate.mockResolvedValueOnce({ subject: 'New preview', html: '<p>New preview</p>' })
    await buttonByKey(wrapper, 'admin.settings.emailTemplates.save').trigger('click')
    await flushPromises()

    expect(updateEmailTemplate).toHaveBeenCalledWith('auth.verify_code', 'en', {
      subject: 'New subject',
      html: '<p>New</p>',
    })
    expect(showSuccess).toHaveBeenCalledWith('admin.settings.emailTemplates.saveSuccess')
    expect(wrapper.text()).toContain('New preview')
    expect(wrapper.text()).toContain('admin.settings.emailTemplates.customized')

    await wrapper.get('#email-template-subject').setValue('  ')
    expect(buttonByKey(wrapper, 'admin.settings.emailTemplates.save').attributes('disabled')).toBeDefined()
    await (wrapper.vm as unknown as { saveTemplate: () => Promise<void> }).saveTemplate()
    expect(showError).toHaveBeenLastCalledWith('admin.settings.emailTemplates.validationRequired')
    expect(updateEmailTemplate).toHaveBeenCalledTimes(1)
  })

  it('surfaces save, load, preview, and restore failures without corrupting the editor', async () => {
    const wrapper = mountEditor()
    await flushPromises()

    updateEmailTemplate.mockRejectedValueOnce(new Error('save failed'))
    await buttonByKey(wrapper, 'admin.settings.emailTemplates.save').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('save failed')

    previewEmailTemplate.mockRejectedValueOnce(new Error('preview failed'))
    await buttonByKey(wrapper, 'admin.settings.emailTemplates.preview').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('preview failed')

    getEmailTemplate.mockRejectedValueOnce(new Error('load failed'))
    await wrapper.get('#email-template-locale').setValue('zh')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('load failed')

    restoreOfficialEmailTemplate.mockRejectedValueOnce(new Error('restore failed'))
    await buttonByKey(wrapper, 'admin.settings.emailTemplates.restoreOfficial').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('restore failed')
  })

  it('reports list load failures and renders the empty state when no options are returned', async () => {
    getEmailTemplates.mockRejectedValueOnce(new Error('list failed'))
    const failed = mountEditor()
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('list failed')
    expect(failed.text()).toContain('admin.settings.emailTemplates.empty')
    failed.unmount()

    getEmailTemplates.mockResolvedValueOnce({ events: [], locales: [], placeholders: [] })
    const empty = mountEditor()
    await flushPromises()
    expect(empty.text()).toContain('admin.settings.emailTemplates.empty')
    expect(getEmailTemplate).not.toHaveBeenCalled()
    empty.unmount()
  })

  it('restores official templates only after confirmation and clears preview when not previewable', async () => {
    const wrapper = mountEditor()
    await flushPromises()

    vi.mocked(window.confirm).mockReturnValueOnce(false)
    await buttonByKey(wrapper, 'admin.settings.emailTemplates.restoreOfficial').trigger('click')
    await flushPromises()
    expect(restoreOfficialEmailTemplate).not.toHaveBeenCalled()

    previewEmailTemplate.mockClear()
    await buttonByKey(wrapper, 'admin.settings.emailTemplates.restoreOfficial').trigger('click')
    await flushPromises()
    expect(restoreOfficialEmailTemplate).toHaveBeenCalledWith('auth.verify_code', 'en')
    expect(showSuccess).toHaveBeenCalledWith('admin.settings.emailTemplates.restoreSuccess')
    expect(previewEmailTemplate).toHaveBeenCalled()
    expect((wrapper.get('#email-template-subject').element as HTMLInputElement).value).toBe('Official')

    await wrapper.get('#email-template-html').setValue('')
    previewEmailTemplate.mockClear()
    await (wrapper.vm as unknown as { refreshPreview: () => Promise<void> }).refreshPreview()
    expect(previewEmailTemplate).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('admin.settings.emailTemplates.noPreview')
  })

  it('copies placeholders and reports clipboard failures', async () => {
    const wrapper = mountEditor()
    await flushPromises()
    await buttonByKey(wrapper, '{{site_name}}').trigger('click')
    await flushPromises()
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('{{site_name}}')
    expect(showSuccess).toHaveBeenCalledWith('admin.settings.emailTemplates.placeholderCopied')

    vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(new Error('denied'))
    await buttonByKey(wrapper, '{{site_name}}').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenLastCalledWith('common.error')
  })
})
