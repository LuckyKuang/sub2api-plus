import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import PlazaFilterBar from '../PlazaFilterBar'

vi.mock('i18next', () => ({
  default: {
    t: (key: string, params?: { filter?: string }) => params?.filter ?? key,
    resolvedLanguage: 'en', language: 'en', on: vi.fn(), off: vi.fn(),
  },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, params?: { filter?: string }) => params?.filter ?? key, i18n: { language: 'en' } }) }))

const defaults = {
  platforms: ['openai', 'anthropic'],
  groups: [
    { id: 4, name: 'Codex Plus', platform: 'openai', rate: 0.3 },
    { id: 7, name: 'Codex Pro', platform: 'openai', rate: 0.5 },
    { id: 9, name: 'Claude', platform: 'anthropic', rate: 1 },
  ],
  rates: [0.3, 0.5, 1],
  platform: 'all',
  rate: 'all' as const,
  groupId: 'all' as const,
  search: '',
  view: 'cards' as const,
  showViewSwitch: true,
}

function handlers() {
  return {
    onUpdateSearch: vi.fn(),
    onUpdateGroupId: vi.fn(),
    onUpdatePlatform: vi.fn(),
    onUpdateRate: vi.fn(),
    onUpdateView: vi.fn(),
  }
}

function choose(label: string, optionName: string) {
  const trigger = screen.getByRole('combobox', { name: label })
  if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger)
  fireEvent.click(screen.getByRole('option', { name: optionName }))
}

describe('model plaza browsing controls', () => {
  it('keeps search and group selection available with advanced filters closed', async () => {
    const events = handlers()
    render(<PlazaFilterBar {...defaults} {...events} />)
    await act(async () => { await Promise.resolve() })
    expect(document.querySelector('[aria-label="modelPlaza.filters.platformLabel"]')).not.toBeVisible()
    expect(document.querySelector('[aria-label="modelPlaza.filters.rateLabel"]')).not.toBeVisible()
    fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'gpt-6' } })
    expect(events.onUpdateSearch).toHaveBeenCalledWith('gpt-6')
    choose('modelPlaza.filters.groupLabel', 'Codex Pro')
    expect(events.onUpdateGroupId).toHaveBeenCalledWith(7)
    fireEvent.click(screen.getByRole('button', { name: 'modelPlaza.filters.table' }))
    expect(events.onUpdateView).toHaveBeenCalledWith('table')
    expect(events.onUpdateSearch).toHaveBeenCalledTimes(1)
    expect(events.onUpdateGroupId).toHaveBeenCalledTimes(1)
  })

  it('hides the layout switch in a fixed layout while leaving search and filters available', async () => {
    render(<PlazaFilterBar {...defaults} showViewSwitch={false} />)
    await act(async () => { await Promise.resolve() })
    expect(screen.queryByRole('group', { name: 'modelPlaza.filters.view' })).toBeNull()
    expect(screen.getByRole('searchbox')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'modelPlaza.filters.groupLabel' })).toBeInTheDocument()
  })

  it('prevents incompatible choices and lets users remove a hidden filter', async () => {
    const events = handlers()
    render(<PlazaFilterBar {...defaults} platform="openai" rate={0.3} {...events} />)
    await act(async () => { await Promise.resolve() })
    const toggle = document.querySelector('button[aria-controls][aria-expanded]')!
    fireEvent.click(toggle)
    choose('modelPlaza.filters.groupLabel', 'Codex Pro')
    choose('modelPlaza.filters.groupLabel', 'Claude')
    expect(events.onUpdateGroupId).not.toHaveBeenCalled()
    choose('modelPlaza.filters.groupLabel', 'Codex Plus')
    expect(events.onUpdateGroupId).toHaveBeenCalledWith(4)

    choose('modelPlaza.filters.rateLabel', '1×')
    expect(events.onUpdateRate).not.toHaveBeenCalled()
    choose('modelPlaza.filters.rateLabel', '0.5×')
    expect(events.onUpdateRate).toHaveBeenCalledWith(0.5)

    fireEvent.click(toggle)
    expect(document.querySelector('[aria-label="modelPlaza.filters.rateLabel"]')).not.toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '0.3×' }))
    fireEvent.click(screen.getByRole('button', { name: 'OpenAI' }))
    expect(events.onUpdateRate).toHaveBeenLastCalledWith('all')
    expect(events.onUpdatePlatform).toHaveBeenCalledWith('all')
  })
})
