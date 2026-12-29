import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EmailTemplateEditor from '../settings/EmailTemplateEditor'

const i18n = vi.hoisted(() => ({ locale: 'en' }))
const api = vi.hoisted(() => ({
  getEmailTemplates: vi.fn(),
  getEmailTemplate: vi.fn(),
  updateEmailTemplate: vi.fn(),
  previewEmailTemplate: vi.fn(),
  restoreOfficialEmailTemplate: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
}))
const clipboard = vi.hoisted(() => ({ writeText: vi.fn() }))

vi.mock('@/api', async importOriginal => {
  const actual = await importOriginal<typeof import('@/api')>()
  return {
    ...actual,
    adminAPI: {
      ...actual.adminAPI,
      settings: {
        ...actual.adminAPI.settings,
        getEmailTemplates: api.getEmailTemplates,
        getEmailTemplate: api.getEmailTemplate,
        updateEmailTemplate: api.updateEmailTemplate,
        previewEmailTemplate: api.previewEmailTemplate,
        restoreOfficialEmailTemplate: api.restoreOfficialEmailTemplate,
      },
    },
  }
})
vi.mock('@/lib/compatServices', () => ({
  useAppStore: () => ({ showError: api.showError, showSuccess: api.showSuccess }),
}))
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string) => key,
      te: () => false,
      locale: {
        get value() {
          return i18n.locale
        },
      },
    }),
  }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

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

async function waitInitialLoad(container: HTMLElement, locale = 'en') {
  await waitFor(() => {
    const subject = container.querySelector<HTMLInputElement>('#email-template-subject')
    expect(subject?.value).toBe(`auth.verify_code:${locale}`)
  })
}

async function openSelectLabels(id: string): Promise<string[]> {
  const trigger = document.getElementById(id)
  if (!trigger) throw new Error(`select ${id} not found`)
  fireEvent.click(trigger)
  await screen.findByRole('listbox')
  const labels = Array.from(document.querySelectorAll('.select-option-label')).map(
    (node) => node.textContent ?? ''
  )
  fireEvent.click(trigger)
  return labels
}

async function selectOption(id: string, optionName: string) {
  const trigger = document.getElementById(id)
  if (!trigger) throw new Error(`select ${id} not found`)
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('option', { name: optionName }))
}

beforeEach(() => {
  i18n.locale = 'en'
  vi.clearAllMocks()
  api.getEmailTemplates.mockResolvedValue(listResponse())
  api.getEmailTemplate.mockImplementation(async (event: string, locale: string) =>
    templateResponse({ subject: `${event}:${locale}`, html: `<p>${event}:${locale}</p>` })
  )
  api.previewEmailTemplate.mockResolvedValue({ subject: 'Preview subject', html: '<p>Preview</p>' })
  api.updateEmailTemplate.mockImplementation(
    async (event: string, locale: string, request: { subject: string; html: string }) =>
      templateResponse({ subject: request.subject, html: request.html, is_custom: true })
  )
  api.restoreOfficialEmailTemplate.mockResolvedValue(
    templateResponse({ subject: 'Official', html: '<p>Official</p>', is_custom: false })
  )
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  clipboard.writeText.mockReset().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: clipboard.writeText },
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('email template editor', () => {
  it('uses Chinese labels for zh locales and falls back through locale matching rules', async () => {
    i18n.locale = 'zh-Latn'
    api.getEmailTemplates.mockResolvedValueOnce({ ...listResponse(), locales: ['en', 'zh'] })
    const zh = render(<EmailTemplateEditor />)
    await waitInitialLoad(zh.container, 'zh')
    expect(api.getEmailTemplate).toHaveBeenLastCalledWith('auth.verify_code', 'zh')
    await waitFor(() => {
      expect(zh.container.textContent).toContain('邮箱验证码')
      expect(zh.container.textContent).toContain('认证安全')
      expect(zh.container.textContent).toContain('事务邮件')
    })
    expect(await openSelectLabels('email-template-locale')).toEqual([
      'admin.settings.emailTemplates.localeEn',
      'admin.settings.emailTemplates.localeZh',
    ])
    zh.unmount()

    i18n.locale = 'en'
    api.getEmailTemplates.mockResolvedValueOnce({ ...listResponse(), locales: ['en-US', 'fr'] })
    const exact = render(<EmailTemplateEditor />)
    await waitFor(() => expect(api.getEmailTemplate).toHaveBeenLastCalledWith('auth.verify_code', 'en-US'))
    exact.unmount()

    i18n.locale = 'en-GB'
    api.getEmailTemplates.mockResolvedValueOnce({ ...listResponse(), locales: ['de', 'en-US'] })
    const language = render(<EmailTemplateEditor />)
    await waitFor(() => expect(api.getEmailTemplate).toHaveBeenLastCalledWith('auth.verify_code', 'en-US'))
    language.unmount()

    i18n.locale = 'ja'
    api.getEmailTemplates.mockResolvedValueOnce({ ...listResponse(), locales: ['de', 'fr'] })
    const fallback = render(<EmailTemplateEditor />)
    await waitFor(() => expect(api.getEmailTemplate).toHaveBeenLastCalledWith('auth.verify_code', 'de'))
    expect(await openSelectLabels('email-template-locale')).toEqual(['de', 'fr'])
    fallback.unmount()
  })

  it('shows fallback event metadata and custom category details', async () => {
    const wrapper = render(<EmailTemplateEditor />)
    await waitInitialLoad(wrapper.container)
    await selectOption('email-template-event', 'Custom plain')
    await waitFor(() =>
      expect(wrapper.container.querySelector<HTMLInputElement>('#email-template-subject')?.value).toBe(
        'custom.plain:en'
      )
    )
    expect(api.getEmailTemplate).toHaveBeenLastCalledWith('custom.plain', 'en')
    expect(wrapper.container.textContent).toContain('Custom plain')
    expect(wrapper.container.textContent).toContain('Custom description')
    expect(wrapper.container.textContent).toContain('Other')
    expect(wrapper.container.textContent).toContain('Transactional')
    wrapper.unmount()

    const noCategory = render(<EmailTemplateEditor />)
    await waitInitialLoad(noCategory.container)
    await selectOption('email-template-event', 'custom.nocat')
    await waitFor(() =>
      expect(noCategory.container.querySelector<HTMLInputElement>('#email-template-subject')?.value).toBe(
        'custom.nocat:en'
      )
    )
    expect(noCategory.container.textContent).toContain('Notification')
    expect(noCategory.container.textContent).toContain('custom.nocat')
    noCategory.unmount()

    const optional = render(<EmailTemplateEditor />)
    await waitInitialLoad(optional.container)
    await selectOption('email-template-event', 'Ops Alert')
    await waitFor(() =>
      expect(optional.container.querySelector<HTMLInputElement>('#email-template-subject')?.value).toBe(
        'ops.alert:en'
      )
    )
    expect(optional.container.textContent).toContain('Optional')
    expect(optional.container.textContent).toContain('Ops Alert')
    optional.unmount()
  })

  it('applies template placeholders when provided and falls back when the template has none', async () => {
    api.getEmailTemplate.mockResolvedValueOnce(
      templateResponse({ placeholders: ['{{custom}}', 'second'], is_custom: true })
    )
    const wrapper = render(<EmailTemplateEditor />)
    await waitFor(() => expect(screen.getAllByRole('button').some((button) => button.textContent === '{{custom}}')).toBe(true))
    const placeholders = screen
      .getAllByRole('button')
      .map((button) => button.textContent ?? '')
      .filter((text) => text.startsWith('{{'))
    expect(placeholders).toEqual(['{{custom}}', '{{second}}'])
    expect(wrapper.container.textContent).toContain('admin.settings.emailTemplates.customized')
    wrapper.unmount()

    api.getEmailTemplate.mockResolvedValueOnce(templateResponse({ placeholders: [] }))
    const fallback = render(<EmailTemplateEditor />)
    await waitFor(() =>
      expect(
        screen.getAllByRole('button').some((button) => button.textContent === '{{verification_code}}')
      ).toBe(true)
    )
    fallback.unmount()
  })

  it('copies placeholders and reports clipboard failures', async () => {
    const wrapper = render(<EmailTemplateEditor />)
    await waitInitialLoad(wrapper.container)
    const placeholder = await screen.findByRole('button', { name: '{{site_name}}' })
    fireEvent.click(placeholder)
    await waitFor(() => expect(clipboard.writeText).toHaveBeenCalledWith('{{site_name}}'))
    await waitFor(() =>
      expect(api.showSuccess).toHaveBeenCalledWith('admin.settings.emailTemplates.placeholderCopied')
    )

    clipboard.writeText.mockRejectedValueOnce(new Error('denied'))
    fireEvent.click(placeholder)
    await waitFor(() =>
      expect(api.showError).toHaveBeenLastCalledWith('common.error')
    )
  })
})
