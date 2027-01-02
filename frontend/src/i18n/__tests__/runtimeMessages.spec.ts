import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import i18next from 'i18next'
import { initI18n, loadLocaleMessages, pluralCompatible, setLocale, t } from '../index'

describe('runtime locale messages', () => {
  beforeAll(async () => { await initI18n(); await Promise.all([loadLocaleMessages('en'), loadLocaleMessages('zh')]) })
  afterEach(async () => { await setLocale('en'); vi.restoreAllMocks() })

  it('interpolates lazy-loaded English and Chinese messages after locale changes', async () => {
    await setLocale('en'); expect(t('batchImage.pagination.pageNumber', { page: 3 })).toBe('Page 3')
    await setLocale('zh'); expect(t('batchImage.pagination.pageNumber', { page: 3 })).toBe('第 3 页')
    await setLocale('en'); expect(t('batchImage.pagination.pageNumber', { page: 4 })).toBe('Page 4')
  })

  it('selects the real batch-job singular and plural messages', async () => {
    await setLocale('en'); expect(t('batchImage.list.selectedJobs', { count: 1 })).toBe('Selected 1 job'); expect(t('batchImage.list.selectedJobs', { count: 2 })).toBe('Selected 2 jobs')
    await setLocale('zh'); expect(t('batchImage.list.selectedJobs', { count: 2 })).toBe('已选择 2 个任务')
  })

  // Only singular/plural pairs may split on pipes. Literal separators, shell
  // examples, and escaped at signs must survive a language change verbatim.
  it('renders literal punctuation without dropping the second half of a label', async () => {
    await setLocale('en')
    expect(t('admin.accounts.capacity.rpm.tieredStickyOnly', { buffer: 4 })).toBe('RPM limit (Tiered) - Sticky only | Buffer: 4')
    expect(t('admin.accounts.headerOverride.invalidName')).toContain('|' + '~')
    expect(t('admin.settings.smtp.usernamePlaceholder')).toBe('your-email@gmail.com')
    await setLocale('zh')
    expect(t('admin.ipAccessControl.deployGuide.proxyVerify')).toContain('nginx -T | grep')
    expect(t('admin.settings.registration.emailSuffixWhitelistPlaceholder')).toBe('@example.com, *.edu.cn')
  })
  it('interpolates list values and named values when falling back to English', async () => {
    i18next.addResource('en', 'translation', 'example.page', 'Page {0} of {1}')
    i18next.addResource('en', 'translation', 'example.fallback', 'Hello {name}')
    i18next.addResource('zh', 'translation', 'example.page', '第 {0} 页，共 {1} 页')
    await setLocale('zh')
    expect(t('example.page', { 0: 2, 1: 8 })).toBe('第 2 页，共 8 页')
    expect(t('example.fallback', { name: 'Ada' })).toBe('Hello Ada')
    await setLocale('en')
    expect(t('example.page', { 0: 2, 1: 8 })).toBe('Page 2 of 8')
  })

  it('supports named interpolation and English fallback', async () => {
    await setLocale('zh'); expect(i18next.t('missing.key', { defaultValue: 'Hello {name}', name: 'Ada' })).toBe('Hello Ada')
  })

  it('compiles string messages without evaluating JavaScript source', async () => {
    await setLocale('en')
    const dynamicFunction = vi.spyOn(globalThis, 'Function').mockImplementation(() => { throw new Error('unsafe-eval is disabled') })
    expect(i18next.t('batchImage.pagination.pageNumber', { page: 2 })).toBe('Page 2')
    expect(dynamicFunction).not.toHaveBeenCalled()
  })

  it('preserves the trusted onboarding markup used by the tour', async () => {
    await setLocale('en')
    const content = document.createElement('template'); content.innerHTML = t('onboarding.admin.welcome.description')
    expect(content.content.querySelectorAll('ul > li')).toHaveLength(4)
    expect(content.content.querySelector('li b')?.textContent).toBe('Group Management')
    expect(content.content.textContent).toContain('Sub2API Plus is a powerful AI service gateway')
  })

  // Translated markup may retain formatting but cannot provide a nested
  // document, whether a translation contains it or a parameter supplies it.
  it('neutralizes srcdoc in translated HTML with escaped parameters', async () => {
    await setLocale('en')
    i18next.addResource('en', 'translation', 'example.literal', '<iframe srcdoc="<b>sample</b>"></iframe>')
    i18next.addResource('en', 'translation', 'example.parameter', '<iframe srcdoc="{content}"></iframe>')
    for (const html of [t('example.literal'), t('example.parameter', { content: '<b>sample</b>' })]) {
      const template = document.createElement('template')
      template.innerHTML = html
      const frame = template.content.querySelector('iframe')
      expect(frame).not.toBeNull()
      expect(frame!.hasAttribute('srcdoc')).toBe(false)
    }
  })

  it('normalizes legacy plural syntax without unsafe evaluation', () => {
    const normalized = pluralCompatible({ selected: 'One | Many' }) as Record<string, string>
    expect(normalized).toEqual({ selected_one: 'One', selected_other: 'Many' })
  })

  it('renders legacy literal brace escapes as plain text', async () => {
    await setLocale('en')
    const hint = t('admin.settings.gatewayForwarding.claudeOAuthSystemPromptBlocksHint')
    expect(hint).toContain('{billing_header}')
    expect(hint).not.toContain("{'{'}")
  })
})
