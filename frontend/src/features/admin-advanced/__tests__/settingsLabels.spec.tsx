import { act, fireEvent, screen } from '@testing-library/react'
import { beforeAll, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { initI18n, setLocale } from '@/i18n'
import { renderWithQuery } from '../testUtils'
import SettingsPage from '../SettingsPage'

const update = vi.hoisted(() => vi.fn())
vi.mock('@/api', async original => {
  const actual = await original<typeof import('@/api')>()
  return { ...actual, adminAPI: { ...actual.adminAPI,
    settings: { ...actual.adminAPI.settings,
      getSettings: async () => ({ site_name: 'Example', site_subtitle: 'Caption', table_default_page_size: 100, model_plaza_enabled: true }),
      updateSettings: update,
    },
    groups: { ...actual.adminAPI.groups, getAll: async () => [] },
    proxies: { ...actual.adminAPI.proxies, list: async () => ({ items: [] }) },
    payment: { ...actual.adminAPI.payment, getProviders: async () => ({ items: [] }) },
  } }
})
vi.mock('@/api/client', async original => ({ ...await original<typeof import('@/api/client')>(),
  apiClient: { get: async () => ({ data: { accent_color: '#14B8A6', background_url: '', light_mask: 10, dark_mask: 45, card_transparency: 0 } }) } }))
beforeAll(initI18n)

// Real locales: field names must not leak, even after switching between tabs.
// A language change must preserve unsaved text and send no settings update.
it('shows localized setting labels and preserves drafts across language changes', async () => {
  await setLocale('zh')
  renderWithQuery(<MemoryRouter><SettingsPage /></MemoryRouter>)
  const name = await screen.findByLabelText('站点名称')
  expect(screen.queryByText('site_name')).not.toBeInTheDocument()
  expect(screen.getByLabelText('站点副标题')).toHaveValue('Caption')
  expect(screen.getByLabelText('默认每页条数')).toHaveValue(100)
  fireEvent.change(name, { target: { value: 'New site' } })
  fireEvent.click(screen.getByRole('tab', { name: '功能开关' }))
  expect(screen.getByLabelText('启用模型广场')).toBeChecked()
  fireEvent.click(screen.getByRole('tab', { name: '通用设置' }))
  await act(() => setLocale('en'))
  expect(screen.getByLabelText('Site Name')).toHaveValue('New site')
  expect(update).not.toHaveBeenCalled()
}, 30_000)
