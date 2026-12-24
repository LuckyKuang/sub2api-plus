import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { initI18n, setLocale } from '@/i18n'
import enKeys from '@/i18n/locales/en/adminAccessKeys'
import zhKeys from '@/i18n/locales/zh/adminAccessKeys'
import en from '@/i18n/locales/en'
import zh from '@/i18n/locales/zh'
import AdminAccessKeysSettings from '@/components/admin/settings/AdminAccessKeysSettings'
import { renderWithQuery } from '../testUtils'

const catalogSource = readFileSync(resolve(process.cwd(), '../backend/internal/pkg/adminaccess/catalog.go'), 'utf8')
const catalog = [...catalogSource.matchAll(/Permission\{"([^"]+)", "([^"]+)", "([^"]+)", "([^"]+)"\}/g)]
  .map(([, id, label, category, scope]) => ({ id, label, category, scope }))

const mocks = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn(), rotate: vi.fn(), revoke: vi.fn(), deleteRecord: vi.fn() }))
vi.mock('@/api/admin/adminAccessKeys', () => mocks)
vi.mock('@/api/admin/groups', () => ({ getAllIncludingInactive: vi.fn().mockResolvedValue([{ id: 7, name: 'Example group' }]) }))
vi.mock('@/lib/vueStepUp', () => ({ useStepUp: () => ({ run: (fn: () => unknown) => fn(), dialog: null }), isStepUpBlocked: () => false, isStepUpCancelled: () => false, stepUpBlockReason: () => '' }))
vi.mock('@/components/auth/TotpStepUpDialog', () => ({ default: () => null }))

beforeAll(initI18n)
beforeEach(() => {
  vi.clearAllMocks()
  mocks.list.mockResolvedValue({
    items: [],
    permissions: [...catalog,
      { id: 'future.feature', label: '后端新增权限', category: '后端新增分类', scope: 'global' },
      { id: 'payment.mark.paid', label: '不可误认成人工确认到账', category: '未知分类', scope: 'global' }],
  })
  mocks.create.mockResolvedValue({ key: 'secret', item: { id: 'created', name: 'Example key' } })
})

const fullAccess = () => document.querySelector<HTMLInputElement>('[data-test="full-access"]')!
const phrase = () => document.querySelector<HTMLInputElement>('[data-test="full-access-phrase"]')!
const confirmButton = () => document.querySelector<HTMLButtonElement>('[data-test="full-access-confirm"]')!

async function renderLocale(locale: 'en' | 'zh') {
  await act(async () => { await setLocale(locale) })
  renderWithQuery(<AdminAccessKeysSettings />)
  await waitFor(() => expect(screen.getByRole('button', { name: locale === 'en' ? 'Create administrator key' : '创建管理密钥' })).toBeEnabled())
}

describe('admin access key English experience', () => {
  it('keeps matching Chinese and English catalog labels plus the upstream allowlist hint semantics', () => {
    expect(Object.keys(enKeys).sort()).toEqual(Object.keys(zhKeys).sort())
    expect(enKeys.modelAllowlistHint).toContain('restricts')
    expect(zhKeys.modelAllowlistHint).toContain('白名单')
  })

  it('labels and categorizes every backend catalog permission accurately in both languages', () => {
    expect(catalog.length).toBeGreaterThan(50)
    expect(new Set(catalog.map(permission => permission.id)).size).toBe(catalog.length)
    const expectedKeys = catalog.map(permission => permission.id.replaceAll('_', '_u').replaceAll('.', '_d')).sort()
    for (const messages of [enKeys, zhKeys]) {
      expect(Object.keys(messages.permissions).sort()).toEqual(expectedKeys)
      for (const { label, category } of Object.values(messages.permissions)) {
        expect(label.trim()).not.toBe('')
        expect(category.trim()).not.toBe('')
      }
    }
    expect(en.adminAccessKeys).toEqual(enKeys)
    expect(zh.adminAccessKeys).toEqual(zhKeys)
    for (const permission of catalog) {
      const key = permission.id.replaceAll('_', '_u').replaceAll('.', '_d') as keyof typeof zhKeys.permissions
      expect(zhKeys.permissions[key]).toEqual({ label: permission.label, category: permission.category })
      expect(enKeys.permissions[key].label).not.toMatch(/[\u3400-\u9fff]/u)
      expect(enKeys.permissions[key].category).not.toMatch(/[\u3400-\u9fff]/u)
    }
  })

  it('clears the pending phrase and current expansion on language switch, requiring confirmation in the current language', async () => {
    await renderLocale('zh')
    fireEvent.click(document.querySelector('[data-test="create"]')!)
    fireEvent.change(document.querySelector('[data-test="name"]')!, { target: { value: 'Example key' } })
    fireEvent.click(fullAccess())
    fireEvent.change(phrase(), { target: { value: '开启全权访问' } })
    await act(async () => { await setLocale('en') })
    expect(document.querySelector('[data-test="full-access-phrase"]')).not.toBeInTheDocument()
    expect(fullAccess().checked).toBe(false)
    expect(screen.getByRole('region', { name: 'Admin access keys' }).textContent).not.toMatch(/[\u3400-\u9fff]/u)
    fireEvent.click(fullAccess())
    expect(phrase().value).toBe('')
    fireEvent.change(phrase(), { target: { value: 'ENABLE FULL ACCESS' } })
    fireEvent.click(confirmButton())
    expect(fullAccess().checked).toBe(true)
    await act(async () => { await setLocale('zh') })
    expect(fullAccess().checked).toBe(false)
    fireEvent.click(fullAccess())
    fireEvent.change(phrase(), { target: { value: 'ENABLE FULL ACCESS' } })
    expect(confirmButton()).toBeDisabled()
    fireEvent.change(phrase(), { target: { value: '开启全权访问' } })
    fireEvent.click(confirmButton())
    fireEvent.click(document.querySelector('[data-test="save"]')!)
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
      policy: expect.objectContaining({ full_access: true }), confirm_full_access: true,
    })))
  })

  it('preserves existing full access across language changes and translates the list summary', async () => {
    mocks.list.mockResolvedValueOnce({
      items: [{
        id: 'existing', name: 'Existing key', enabled: true, allowed_ips: [],
        policy: { full_access: true, rules: [{ permissions: ['accounts.read'], group_ids: [7], account_types: ['oauth'], platforms: ['openai'] }], global_permissions: [] },
      }],
      permissions: catalog,
    })
    await renderLocale('zh')
    fireEvent.click(screen.getByRole('button', { name: '编辑权限' }))
    await act(async () => { await setLocale('en') })
    expect(fullAccess().checked).toBe(true)
    const text = document.body.textContent ?? ''
    expect(text).toContain('Full access')
    expect(text).toContain('Example group')
    expect(text).not.toMatch(/[\u3400-\u9fff]/u)
  })

  it('translates the page and backend permission catalog in English without leaking Chinese labels or categories', async () => {
    await renderLocale('en')
    fireEvent.click(document.querySelector('[data-test="create"]')!)
    const text = document.body.textContent ?? ''
    expect(text).toContain('Admin access keys')
    expect(text).not.toMatch(/[\u3400-\u9fff]/u)
    expect(text).toContain('Read accounts (redacted)')
    expect(text).toContain('Finance')
    expect(text).toContain('future.feature')
    const unknown = document.querySelector('input[value="payment.mark.paid"]')!.closest('label')!
    expect(unknown.textContent).toContain('Unknown permission (payment.mark.paid)')
    for (const permission of catalog) {
      const key = permission.id.replaceAll('_', '_u').replaceAll('.', '_d') as keyof typeof enKeys.permissions
      expect(document.querySelector(`input[value="${permission.id}"]`)!.closest('label')!.textContent).toContain(enKeys.permissions[key].label)
    }
    const creation = document.querySelector<HTMLInputElement>('input[value="accounts.create"]')!
    fireEvent.click(creation)
    expect(document.body.textContent).not.toMatch(/[\u3400-\u9fff]/u)
    fireEvent.click(fullAccess())
    expect(document.body.textContent).toContain('ENABLE FULL ACCESS')
    expect(document.body.textContent).not.toMatch(/[\u3400-\u9fff]/u)
    fireEvent.change(phrase(), { target: { value: '开启全权访问' } })
    expect(confirmButton()).toBeDisabled()
    fireEvent.change(phrase(), { target: { value: 'ENABLE FULL ACCESS' } })
    fireEvent.click(confirmButton())
    fireEvent.change(document.querySelector('[data-test="name"]')!, { target: { value: 'Example key' } })
    fireEvent.click(document.querySelector('[data-test="save"]')!)
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
      confirm_full_access: true, policy: expect.objectContaining({ full_access: true }),
    })))
    expect(screen.getByRole('status').textContent).toBe('Key saved')
  })
})
