import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OpsAlertRulesCard from '../OpsAlertRulesCard'

const api = vi.hoisted(() => ({ listAlertRules: vi.fn(), createAlertRule: vi.fn(), getAll: vi.fn() }))
const notices = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn() }))
vi.mock('@/api/admin/ops', () => ({ opsAPI: api }))
vi.mock('@/api', () => ({ adminAPI: { groups: { getAll: api.getAll } } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: object) => unknown) => selector(notices), { getState: () => notices }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

async function openRule() {
  render(<OpsAlertRulesCard />)
  await waitFor(() => expect(api.listAlertRules).toHaveBeenCalledOnce())
  fireEvent.click(screen.getByRole('button', { name: /admin.ops.alertRules.create/ }))
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getAllByRole('textbox')[0], { target: { value: 'Error rate' } })
}
beforeEach(() => { vi.clearAllMocks(); api.listAlertRules.mockResolvedValue([]); api.getAll.mockResolvedValue([]) })
describe('alert rule integer durations', () => {
  it.each([['1.5', 'sustainedRange'], ['0.5', 'cooldownRange']])('rejects fractional duration %s', async (value, error) => {
    await openRule()
    const input = document.querySelector<HTMLInputElement>(value === '1.5' ? 'input[min="1"][max="1440"]' : 'input[min="0"][max="1440"]')!
    fireEvent.change(input, { target: { value } })
    expect(screen.getByText(`admin.ops.alertRules.validation.${error}`)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    expect(api.createAlertRule).not.toHaveBeenCalled()
  })
  it('accepts whole-minute boundaries and a fractional metric threshold', async () => {
    await openRule()
    fireEvent.change(document.querySelector<HTMLInputElement>('input[min="1"][max="1440"]')!, { target: { value: '1440' } })
    fireEvent.change(document.querySelector<HTMLInputElement>('input[min="0"][max="1440"]')!, { target: { value: '0' } })
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="number"]:not([min])')!, { target: { value: '1.25' } })
    const save = screen.getByRole('button', { name: 'common.save' })
    expect(save).toBeEnabled()
    api.createAlertRule.mockResolvedValueOnce({ id: 4 })
    fireEvent.click(save)
    await waitFor(() => expect(api.createAlertRule).toHaveBeenCalledWith(expect.objectContaining({ sustained_minutes: 1440, cooldown_minutes: 0, threshold: 1.25 })))
  })
})
