import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AppearanceSettingsCard from '../AppearanceSettingsCard'
import { defaultConsoleAppearance } from '@/types/appearance'

const mocks = vi.hoisted(() => ({
  get: vi.fn(), save: vi.fn(), prepare: vi.fn(),
  store: { consoleAppearancePreview: null as unknown, setAppearance: vi.fn(), showToast: vi.fn(),
    setAppearancePreview: (value:unknown) => { mocks.store.consoleAppearancePreview = value } }
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/api/admin/appearance', () => ({ getConsoleAppearance: mocks.get, saveConsoleAppearance: mocks.save }))
vi.mock('@/stores/app', () => ({ useAppStore: (selector: (store:typeof mocks.store) => unknown) => selector(mocks.store) }))
vi.mock('@/utils/consoleBackground', () => ({ prepareConsoleBackground: mocks.prepare, BackgroundImageError: class extends Error {} }))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.store.consoleAppearancePreview = null
  mocks.get.mockResolvedValue(defaultConsoleAppearance())
  mocks.prepare.mockResolvedValue({ blob: new Blob(['compressed'], { type: 'image/jpeg' }), dataURL: 'data:image/jpeg;base64,Y29tcHJlc3NlZA==' })
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn(() => 'blob:' + location.origin + '/preview-image')
    static revokeObjectURL = vi.fn()
  })
})
afterEach(() => vi.unstubAllGlobals())
const button = (suffix: string) => screen.getByRole('button',{ name:'admin.settings.appearance.'+suffix }) as HTMLButtonElement
const input = (selector:string) => document.querySelector<HTMLInputElement>(selector)!
const change = (selector:string, value:string) => fireEvent.change(input(selector),{ target:{value} })
const settle = async () => { await act(async () => {}) }
const published = { ...defaultConsoleAppearance(), background_url: '/api/v1/settings/console-background/' + 'a'.repeat(64), card_transparency: 45 }

// Requirements: docs/UI_INTERACTION.md. Draft changes and reset are local;
// explicit save alone publishes, failures retain the draft, navigation discards
// preview. Accent color and 0–100% background transparency are independently
// editable and resettable; text/outline transparency is owned by shared styles.
describe('appearance settings draft and publication', () => {
  it('starts with the current green accent and 0% transparency, without publishing a draft', async () => {
    render(<AppearanceSettingsCard active />)
    await settle()
    expect(!!document.querySelector('input[type=checkbox]')).toBe(false)
    expect(input('#console-appearance-accent').value).toBe('#14b8a6')
    expect(input('#console-appearance-accent-hex').value).toBe('#14B8A6')
    expect(input('#console-appearance-transparency').value).toBe('0')
    expect(input('#console-appearance-transparency-number').value).toBe('0')
    expect(document.querySelectorAll('input[type=range]')).toHaveLength(3)
    expect(Array.from(document.querySelectorAll<HTMLElement>('.appearance-sample-card')).map(item => item.style.backgroundColor))
      .toEqual(['rgb(255, 255, 255)', 'rgb(41, 38, 36)'])
    expect(button('save')).toBeDisabled()
    expect(mocks.store.consoleAppearancePreview).toBeNull()
  })

  it('previews uploads and masks locally, then publishes the current appearance values', async () => {
    render(<AppearanceSettingsCard active />)
    await settle()
    const file = new File(['local'], 'wallpaper.png', { type: 'image/png' })
    const upload = input('input[type=file]')
    Object.defineProperty(upload, 'files', { value: [file] })
    fireEvent.change(upload)
    await settle()
    expect(mocks.prepare).toHaveBeenCalledWith(file)
    expect(mocks.store.consoleAppearancePreview).toMatchObject({ accent_color: '#14b8a6', card_transparency: 0, background_url: 'blob:' + location.origin + '/preview-image' })
    expect(mocks.save).not.toHaveBeenCalled()
    change('#console-appearance-light_mask', '20')
    expect(mocks.store.consoleAppearancePreview).toMatchObject({ card_transparency: 0, light_mask: 20 })
    mocks.save.mockResolvedValue({ ...published, card_transparency: 0, light_mask: 20 })
    fireEvent.click(button('save')); await settle()
    expect(mocks.save).toHaveBeenCalledWith({ background_image: 'data:image/jpeg;base64,Y29tcHJlc3NlZA==', light_mask: 20, dark_mask: 48, accent_color: '#14b8a6', card_transparency: 0 })
    expect(mocks.store.setAppearance).toHaveBeenCalledWith({ ...published, card_transparency: 0, light_mask: 20 })
    expect(mocks.store.consoleAppearancePreview).toBeNull()
    expect(URL.revokeObjectURL).toHaveBeenCalled()
  })

  it.each([0, 45, 100])('shows and publishes stored transparency %s without changing its value', async cardTransparency => {
    mocks.get.mockResolvedValue({ ...published, card_transparency: cardTransparency })
    render(<AppearanceSettingsCard active />)
    await settle()
    expect(input('#console-appearance-transparency').value).toBe(String(cardTransparency))
    expect(input('#console-appearance-transparency-number').value).toBe(String(cardTransparency))
    change('#console-appearance-light_mask', '20')
    mocks.save.mockResolvedValue({ ...published, card_transparency: cardTransparency, light_mask: 20 })
    fireEvent.click(button('save')); await settle()
    expect(mocks.save).toHaveBeenCalledWith({ light_mask: 20, dark_mask: 48, accent_color: '#14b8a6', card_transparency: cardTransparency })
  })

  it('keeps a legacy null transparency and missing accent at the default controls until edited', async () => {
    mocks.get.mockResolvedValue({ background_url: '', light_mask: 30, dark_mask: 48, card_transparency: null })
    render(<AppearanceSettingsCard active />)
    await settle()
    expect(input('#console-appearance-accent').value).toBe('#14b8a6')
    expect(input('#console-appearance-transparency').value).toBe('0')
    expect(button('save')).toBeDisabled()
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it('previews color and transparency together, then saves them through the appearance endpoint', async () => {
    render(<AppearanceSettingsCard active />)
    await settle()
    change('#console-appearance-accent-hex', '#A855F7')
    change('#console-appearance-transparency', '100')
    expect(input('#console-appearance-accent').value).toBe('#a855f7')
    expect(input('#console-appearance-transparency-number').value).toBe('100')
    expect(mocks.store.consoleAppearancePreview).toMatchObject({ accent_color: '#a855f7', card_transparency: 100 })
    expect(mocks.save).not.toHaveBeenCalled()
    const result = { ...defaultConsoleAppearance(), accent_color: '#a855f7', card_transparency: 100 }
    mocks.save.mockResolvedValue(result)
    fireEvent.click(button('save')); await settle()
    expect(mocks.save).toHaveBeenCalledWith({ light_mask: 30, dark_mask: 48, accent_color: '#a855f7', card_transparency: 100 })
    expect(mocks.store.setAppearance).toHaveBeenCalledWith(result)
    expect(button('save')).toBeDisabled()
    expect(mocks.store.consoleAppearancePreview).toBeNull()
  })

  it('resets color and transparency independently while retaining the background and masks', async () => {
    mocks.get.mockResolvedValue({ ...published, accent_color: '#f59e0b' })
    render(<AppearanceSettingsCard active />)
    await settle()
    fireEvent.click(input('[data-testid="appearance-reset-accent"]'))
    expect(mocks.store.consoleAppearancePreview).toEqual({ ...published, accent_color: '#14b8a6' })
    fireEvent.click(input('[data-testid="appearance-reset-transparency"]'))
    expect(mocks.store.consoleAppearancePreview).toEqual({ ...published, accent_color: '#14b8a6', card_transparency: 0 })
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it('retains both new draft values after a failed save and discards them without publishing', async () => {
    mocks.get.mockResolvedValue(published)
    render(<AppearanceSettingsCard active />)
    await settle()
    change('#console-appearance-accent-hex', '#F59E0B')
    change('#console-appearance-transparency-number', '100')
    mocks.save.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(button('save')); await settle()
    expect(mocks.store.setAppearance).not.toHaveBeenCalled()
    expect(mocks.store.consoleAppearancePreview).toEqual({ ...published, accent_color: '#f59e0b', card_transparency: 100 })
    expect(screen.getByRole('alert').textContent).toContain('saveFailed')
    fireEvent.click(button('discard'))
    expect(input('#console-appearance-accent-hex').value).toBe('#14B8A6')
    expect(input('#console-appearance-transparency-number').value).toBe('45')
    expect(mocks.store.consoleAppearancePreview).toBeNull()
    expect(mocks.save).toHaveBeenCalledTimes(1)
  })

  it('prevents invalid HEX values from being previewed or saved and allows correction with a preset', async () => {
    render(<AppearanceSettingsCard active />)
    await settle()
    change('#console-appearance-accent-hex', '#XYZ123')
    expect(input('#console-appearance-accent-hex').getAttribute('aria-invalid')).toBe('true')
    expect(button('save')).toBeDisabled()
    expect(mocks.store.consoleAppearancePreview).toBeNull()
    fireEvent.click(button('save'))
    expect(mocks.save).not.toHaveBeenCalled()
    fireEvent.click(document.querySelectorAll('.appearance-accent-swatch')[1]!)
    expect(input('#console-appearance-accent-hex').getAttribute('aria-invalid')).toBe('false')
    expect(input('#console-appearance-accent-hex').value).toBe('#3B82F6')
    expect(mocks.store.consoleAppearancePreview).toMatchObject({ accent_color: '#3b82f6' })
  })

  it('bounds numeric transparency and blocks Enter from submitting the surrounding settings form', async () => {
    render(<AppearanceSettingsCard active />)
    await settle()
    const field = '#console-appearance-transparency-number'
    change(field, '125')
    expect(input('#console-appearance-transparency').value).toBe('100')
    expect(mocks.store.consoleAppearancePreview).toMatchObject({ card_transparency: 100 })
    change(field, '-10')
    expect(mocks.store.consoleAppearancePreview).toMatchObject({ card_transparency: 0 })
    for (const field of ['#console-appearance-accent-hex', '#console-appearance-transparency-number']) {
      const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
      input(field).dispatchEvent(event)
      expect(event.defaultPrevented).toBe(true)
    }
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it('keeps restore-defaults as a draft until Save and retains it after a failed save', async () => {
    mocks.get.mockResolvedValue(published)
    render(<AppearanceSettingsCard active />)
    await settle()
    const restored = { ...defaultConsoleAppearance(), card_transparency: 45 }
    await vi.waitFor(() => {
      expect(input('[data-testid="appearance-reset-background"]').disabled).toBe(false)
    }, { timeout: 5000 })
    fireEvent.click(input('[data-testid="appearance-reset-background"]'))
    expect(mocks.store.consoleAppearancePreview).toEqual(restored)
    expect(mocks.save).not.toHaveBeenCalled()
    mocks.save.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(button('save')); await settle()
    expect(screen.getByRole('alert').textContent).toContain('saveFailed')
    expect(mocks.store.setAppearance).not.toHaveBeenCalled()
    expect(mocks.store.consoleAppearancePreview).toEqual(restored)
    mocks.save.mockResolvedValue(restored)
    fireEvent.click(button('save')); await settle()
    expect(mocks.save).toHaveBeenLastCalledWith({ background_image: '', light_mask: 30, dark_mask: 48, accent_color: '#14b8a6', card_transparency: 45 })
    expect(mocks.store.setAppearance).toHaveBeenCalledWith(restored)
  })

  it('ends preview on tab navigation and discards edits without publishing', async () => {
    mocks.get.mockResolvedValue(published)
    const wrapper = render(<AppearanceSettingsCard active />)
    await settle()
    change('#console-appearance-light_mask', '70')
    change('#console-appearance-accent-hex', '#F59E0B')
    change('#console-appearance-transparency', '100')
    expect(mocks.store.consoleAppearancePreview).toMatchObject({ light_mask: 70 })
    wrapper.rerender(<AppearanceSettingsCard active={false} />)
    expect(mocks.store.consoleAppearancePreview).toBeNull()
    wrapper.rerender(<AppearanceSettingsCard active={true} />)
    fireEvent.click(button('discard'))
    expect(input('#console-appearance-light_mask').value).toBe('30')
    expect(input('#console-appearance-accent-hex').value).toBe('#14B8A6')
    expect(input('#console-appearance-transparency').value).toBe('45')
    expect(mocks.save).not.toHaveBeenCalled()
    fireEvent.click(button('preview'))
    wrapper.unmount()
    expect(mocks.store.consoleAppearancePreview).toBeNull()
  })

  it.each([false, true])('does not restart an upload preview after navigation (return before completion: %s)', async returnBeforeCompletion => {
    let finishUpload!: (result: { blob: Blob; dataURL: string }) => void
    mocks.prepare.mockImplementationOnce(() => new Promise(resolve => { finishUpload = resolve }))
    const wrapper = render(<AppearanceSettingsCard active />)
    await settle()
    const upload = input('input[type=file]')
    Object.defineProperty(upload, 'files', { value: [new File(['local'], 'wallpaper.png', { type: 'image/png' })] })
    fireEvent.change(upload)
    wrapper.rerender(<AppearanceSettingsCard active={false} />)
    if (returnBeforeCompletion) wrapper.rerender(<AppearanceSettingsCard active={true} />)
    finishUpload({ blob: new Blob(['compressed'], { type: 'image/jpeg' }), dataURL: 'data:image/jpeg;base64,Y29tcHJlc3NlZA==' })
    await settle()
    expect(mocks.store.consoleAppearancePreview).toBeNull()
    wrapper.rerender(<AppearanceSettingsCard active={true} />)
    expect(mocks.store.consoleAppearancePreview).toBeNull()
    expect(mocks.save).not.toHaveBeenCalled()
    expect(button('save')).toBeEnabled()
    fireEvent.click(button('preview'))
    expect(mocks.store.consoleAppearancePreview).toMatchObject({ background_url: 'blob:' + location.origin + '/preview-image' })
  })

  it('makes a failed load retryable without enabling saves', async () => {
    mocks.get.mockRejectedValueOnce(new Error('offline'))
    render(<AppearanceSettingsCard active />)
    await settle()
    expect(screen.getByRole('alert').textContent).toContain('loadFailed')
    expect(!!document.querySelector('input[type=range]')).toBe(false)
    fireEvent.click(button('retry')); await settle()
    expect(button('save')).toBeDisabled()
  })
})
