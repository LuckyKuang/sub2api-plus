import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import GeneralSettings from '../settings/GeneralSettings'
import { renderWithLocale } from '@/features/auth/__tests__/helpers'

vi.mock('@/components/common/ImageUpload', () => ({ default: ({ onChange, uploadLabel }: { onChange: (value: string) => void; uploadLabel: string }) => <button onClick={() => onChange('<svg>icon</svg>')}>{uploadLabel}</button> }))

const baseDraft = {
  site_name: 'Site', site_subtitle: 'Subtitle', api_base_url: 'https://api.example.test',
  table_default_page_size: 20, table_page_size_options: [10, 20, 50], backend_mode_enabled: false,
  custom_endpoints: [{ name: 'Primary', endpoint: 'https://api.example.test', description: 'Main' }],
  custom_menu_items: [
    { id: 'one', label: 'Help', icon_svg: '', url: 'https://example.test/help', visibility: 'user', sort_order: 0, hide_open_button: false },
    { id: 'two', label: 'Admin', icon_svg: '', url: 'https://example.test/admin', visibility: 'admin', sort_order: 1, hide_open_button: true },
  ],
  contact_info: '', doc_url: '', site_logo: '', home_content: '', compact_home_enabled: false, hide_ccs_import_button: false,
}

beforeEach(() => vi.clearAllMocks())

async function renderSettings(draft = baseDraft) {
  const edit = vi.fn()
  const view = await renderWithLocale(<GeneralSettings draft={draft as never} edit={edit} />)
  return { ...view, edit }
}

describe('GeneralSettings requirements', () => {
  it('edits scalar, numeric, array, textarea and toggle fields without mutating the draft', async () => {
    const { edit } = await renderSettings()
    fireEvent.change(screen.getByLabelText('Site Name'), { target: { value: 'New Site' } })
    fireEvent.change(screen.getByLabelText('Default Rows Per Page'), { target: { value: '50' } })
    fireEvent.change(screen.getByLabelText('Rows Per Page Options'), { target: { value: '5, 10, 100' } })
    fireEvent.change(screen.getByLabelText('Home Page Content'), { target: { value: '<p>Home</p>' } })
    fireEvent.click(screen.getByRole('switch', { name: 'Backend Mode' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Compact Home Page' }))
    expect(edit.mock.calls.map(([patch]) => patch)).toEqual([
      { site_name: 'New Site' }, { table_default_page_size: '50' }, { table_page_size_options: '5, 10, 100' },
      { home_content: '<p>Home</p>' }, { backend_mode_enabled: true }, { compact_home_enabled: true },
    ])
    expect(baseDraft.site_name).toBe('Site')
    expect(screen.getByLabelText('Rows Per Page Options')).toHaveValue('10, 20, 50')
    expect(screen.getByText(/iframe mode note/)).toBeInTheDocument()
  })

  it('adds, edits and removes custom endpoints as immutable array replacements', async () => {
    const { edit } = await renderSettings()
    const section = screen.getByRole('heading', { name: 'Custom Endpoints' }).closest('section')!
    fireEvent.change(within(section).getByLabelText('Name'), { target: { value: 'Renamed' } })
    expect(edit).toHaveBeenLastCalledWith({ custom_endpoints: [{ ...baseDraft.custom_endpoints[0], name: 'Renamed' }] })
    fireEvent.click(within(section).getByRole('button', { name: 'Add Endpoint' }))
    expect(edit).toHaveBeenLastCalledWith({ custom_endpoints: [...baseDraft.custom_endpoints, { name: '', endpoint: '', description: '' }] })
    fireEvent.click(within(section).getByRole('button', { name: 'Remove Primary' }))
    expect(edit).toHaveBeenLastCalledWith({ custom_endpoints: [] })
  })

  it('reorders menu items and normalizes sort_order after removal', async () => {
    const { edit } = await renderSettings()
    const section = screen.getByRole('heading', { name: 'Custom Menu Pages' }).closest('section')!
    fireEvent.click(within(section).getByTitle('Move Up'))
    expect(edit).toHaveBeenLastCalledWith({ custom_menu_items: [
      { ...baseDraft.custom_menu_items[1], sort_order: 0 }, { ...baseDraft.custom_menu_items[0], sort_order: 1 },
    ] })
    fireEvent.click(within(section).getAllByTitle('Remove')[1])
    expect(edit).toHaveBeenLastCalledWith({ custom_menu_items: [{ ...baseDraft.custom_menu_items[0], sort_order: 0 }] })
  })

  it('edits menu visibility, URL, hidden action and SVG icon', async () => {
    const { edit } = await renderSettings()
    const section = screen.getByRole('heading', { name: 'Custom Menu Pages' }).closest('section')!
    const first = within(section).getByText('Menu Item #1').closest('.surface-subcard') as HTMLElement
    fireEvent.change(within(first).getByLabelText('Menu Name'), { target: { value: 'Docs' } })
    fireEvent.change(within(first).getByLabelText('Page URL'), { target: { value: 'https://example.test/docs' } })
    fireEvent.click(within(first).getByTestId('custom-menu-hide-open-button'))
    expect(edit).toHaveBeenCalledWith({ custom_menu_items: [{ ...baseDraft.custom_menu_items[0], label: 'Docs' }, baseDraft.custom_menu_items[1]] })
    expect(edit).toHaveBeenCalledWith({ custom_menu_items: [{ ...baseDraft.custom_menu_items[0], url: 'https://example.test/docs' }, baseDraft.custom_menu_items[1]] })
    expect(edit).toHaveBeenCalledWith({ custom_menu_items: [{ ...baseDraft.custom_menu_items[0], hide_open_button: true }, baseDraft.custom_menu_items[1]] })
    fireEvent.click(within(first).getByRole('button', { name: 'Upload SVG' }))
    expect(edit).toHaveBeenCalledWith({ custom_menu_items: [{ ...baseDraft.custom_menu_items[0], icon_svg: '<svg>icon</svg>' }, baseDraft.custom_menu_items[1]] })
    const u = userEvent.setup()
    await u.click(within(first).getByRole('combobox', { name: 'Visible To' }))
    await u.click(screen.getByRole('option', { name: 'Administrators' }))
    expect(edit).toHaveBeenCalledWith({ custom_menu_items: [{ ...baseDraft.custom_menu_items[0], visibility: 'admin' }, baseDraft.custom_menu_items[1]] })
  })

  it('uses empty collections when optional endpoint and menu arrays are absent', async () => {
    const { edit } = await renderSettings({ ...baseDraft, custom_endpoints: undefined, custom_menu_items: undefined } as never)
    fireEvent.click(screen.getByRole('button', { name: 'Add Endpoint' }))
    expect(edit).toHaveBeenCalledWith({ custom_endpoints: [{ name: '', endpoint: '', description: '' }] })
    fireEvent.click(screen.getByRole('button', { name: 'Add Menu Item' }))
    expect(edit).toHaveBeenCalledWith({ custom_menu_items: [{ id: '', label: '', icon_svg: '', url: '', visibility: 'user', sort_order: 0 }] })
  })
})
