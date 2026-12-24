import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import StatusSettingsPanel from '../StatusSettingsPanel'
import { CONCRETE_PLATFORM_OPTIONS } from '@/constants/platforms'
import { renderUser } from '@/features/user/__tests__/helpers'

const mocks = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn() }))
vi.mock('@/api/channelMonitorV3', () => ({ getStatusConfig: mocks.get, updateStatusConfig: mocks.update }))
const config = { version: 3, disabled_platforms: [] as string[], minimum_samples: 5, warning_error_rate: .05, outage_error_rate: .9, warning_ttft_ms: 5000, abnormal_windows: 2, recovery_windows: 3 }
beforeEach(() => {
  vi.clearAllMocks()
  mocks.get.mockImplementation(async () => ({ ...config, disabled_platforms: [...config.disabled_platforms] }))
  mocks.update.mockResolvedValue({ ...config, version: 4 })
})

describe('V3 status configuration', () => {
  it('sends the loaded version and uses the returned version for subsequent edits', async () => {
    const u = userEvent.setup(); await renderUser(<StatusSettingsPanel />)
    const input = await screen.findByRole('spinbutton', { name: 'Minimum request samples' })
    fireEvent.change(input, { target: { value: '8' } })
    await u.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith({ ...config, minimum_samples: 8 }))
    await u.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(mocks.update).toHaveBeenLastCalledWith({ ...config, version: 4 }))
  })

  it('preserves an edited draft after conflict and reloads only on explicit refresh', async () => {
    const u = userEvent.setup(); await renderUser(<StatusSettingsPanel />)
    const input = await screen.findByRole('spinbutton', { name: 'Minimum request samples' })
    mocks.update.mockRejectedValueOnce({ status: 409, message: 'configuration changed' })
    fireEvent.change(input, { target: { value: '9' } })
    await u.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1))
    expect(input).toHaveValue(9); expect(mocks.get).toHaveBeenCalledTimes(1)
    await u.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(input).toHaveValue(5))
  })

  it('persists platform switches and restores them from configuration', async () => {
    const u = userEvent.setup()
    let stored = { ...config, disabled_platforms: ['typesafe'] }
    mocks.get.mockImplementation(async () => ({ ...stored, disabled_platforms: [...stored.disabled_platforms] }))
    mocks.update.mockImplementation(async value => { stored = { ...value, version: value.version + 1 }; return stored })
    await renderUser(<StatusSettingsPanel />)
    await screen.findByTestId('v3-platform-typesafe')
    expect(screen.getAllByRole('switch')).toHaveLength(CONCRETE_PLATFORM_OPTIONS.length)
    expect(screen.getByTestId('v3-platform-typesafe')).toHaveAttribute('aria-checked', 'false')
    await u.click(screen.getByTestId('v3-platform-openai'))
    await u.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ disabled_platforms: ['typesafe', 'openai'], version: 3 })))
    await u.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(screen.getByTestId('v3-platform-openai')).toHaveAttribute('aria-checked', 'false'))
    expect(document.querySelectorAll('input[type="number"]')).toHaveLength(6)
  })

  it('allows every platform to be disabled', async () => {
    const u = userEvent.setup(); await renderUser(<StatusSettingsPanel />)
    await screen.findByTestId('v3-platform-typesafe')
    for (const toggle of screen.getAllByRole('switch')) await u.click(toggle)
    await u.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ disabled_platforms: CONCRETE_PLATFORM_OPTIONS.map(item => item.value) })))
  })
})
