import type { ComponentType } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import GroupRPMOverridesModal from '../GroupRPMOverridesModal'
import GroupRateMultipliersModal from '../GroupRateMultipliersModal'

const api = vi.hoisted(() => ({
  getRates: vi.fn(), batchSetRates: vi.fn(), getRpm: vi.fn(), batchSetRpm: vi.fn(), clearRpm: vi.fn(),
  usersList: vi.fn(), showError: vi.fn(), showSuccess: vi.fn(),
}))
vi.mock('@/api/admin', () => ({ adminAPI: {
  groups: {
    getGroupRateMultipliers: api.getRates, batchSetGroupRateMultipliers: api.batchSetRates,
    getGroupRPMOverrides: api.getRpm, batchSetGroupRPMOverrides: api.batchSetRpm, clearGroupRPMOverrides: api.clearRpm,
  },
  users: { list: api.usersList },
} }))
vi.mock('@/api/admin/users', () => ({ default: { list: api.usersList } }))
vi.mock('@/api/admin/accounts', () => ({ default: { list: vi.fn() } }))
vi.mock('@/lib/compatServices', () => ({ useAppStore: () => ({ showError: api.showError, showSuccess: api.showSuccess }) }))
vi.mock('@/stores/app', () => {
  const state = { showError: api.showError, showSuccess: api.showSuccess }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return { ...actual, useI18n: () => ({ t: (key: string) => key, te: () => false, locale: { value: 'en' } }) }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const blur = async (element: Element, value: string) => { await act(async () => { fireEvent.blur(element, { target: { value } }) }) }
const change = async (element: Element, value: string) => { await act(async () => { fireEvent.change(element, { target: { value } }) }) }
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
const group = (id: number) => ({ id, name: `Group ${id}`, platform: 'openai', rate_multiplier: 1, rpm_limit: 100 } as never)
const entries = (id: number) => [{ user_id: id, user_name: '', user_email: `user${id}@example.com`, user_status: 'active', rate_multiplier: 2, rpm_override: 100 }] as never[]
const rpmEntries = (id: number) => [{ user_id: id, user_name: '', user_email: `user${id}@example.com`, user_status: 'active', rpm_override: 100 }] as never[]

type Cfg = {
  name: string
  Component: ComponentType<{ show: boolean; group: never }>
  getFn: ReturnType<typeof vi.fn>
  batchFn: ReturnType<typeof vi.fn>
  entries: (id: number) => never[]
  editedValue: string
  savedRateKey: 'rate_multiplier' | 'rpm_override'
}
const configs: Cfg[] = [
  { name: 'group rate multiplier', Component: GroupRateMultipliersModal as never, getFn: api.getRates, batchFn: api.batchSetRates, entries, editedValue: '3', savedRateKey: 'rate_multiplier' },
  { name: 'group RPM override', Component: GroupRPMOverridesModal as never, getFn: api.getRpm, batchFn: api.batchSetRpm, entries: rpmEntries, editedValue: '200', savedRateKey: 'rpm_override' },
]

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  api.batchSetRates.mockResolvedValue({ message: 'ok' })
  api.batchSetRpm.mockResolvedValue({ message: 'ok' })
  api.usersList.mockResolvedValue({ items: [] })
})
afterEach(() => { vi.restoreAllMocks() })

describe.each(configs)('$name request ownership', cfg => {
  const mount = (show: boolean, groupValue: never) => <cfg.Component show={show} group={groupValue} />
  async function openGroup(id = 1) {
    const view = render(mount(false, group(id) as never))
    view.rerender(mount(true, group(id) as never))
    await act(async () => {})
    return view
  }

  it('does not end the new load or report an error when an old request fails', async () => {
    const old = deferred<never[]>()
    const current = deferred<never[]>()
    cfg.getFn.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
    const view = await openGroup(1)
    await waitFor(() => expect(cfg.getFn).toHaveBeenCalledTimes(1))
    view.rerender(mount(false, group(1) as never))
    await act(async () => {})
    view.rerender(mount(true, group(2) as never))
    await waitFor(() => expect(cfg.getFn).toHaveBeenCalledTimes(2))
    await act(async () => { old.reject(new Error('old request failed')) })
    await act(async () => {})
    expect(api.showError).not.toHaveBeenCalled()
    expect(document.querySelector('svg.animate-spin')).not.toBeNull()
    await act(async () => { current.resolve(cfg.entries(2)) })
    expect(await screen.findByText('user2@example.com')).toBeInTheDocument()
  })

  it('loads a different group while the dialog remains open', async () => {
    cfg.getFn.mockResolvedValueOnce(cfg.entries(1)).mockResolvedValueOnce(cfg.entries(2))
    const view = await openGroup(1)
    expect(await screen.findByText('user1@example.com')).toBeInTheDocument()
    view.rerender(mount(true, group(2) as never))
    await waitFor(() => expect(cfg.getFn).toHaveBeenLastCalledWith(2))
    expect(await screen.findByText('user2@example.com')).toBeInTheDocument()
  })

  it('discards the previous group draft before loading the next group', async () => {
    cfg.getFn.mockResolvedValueOnce(cfg.entries(1)).mockReturnValueOnce(deferred<never[]>().promise)
    const view = await openGroup(1)
    expect(await screen.findByText('user1@example.com')).toBeInTheDocument()
    await blur(document.querySelector('table input[type="number"]')!, cfg.editedValue)
    expect(document.body.textContent).toContain('common.save')
    view.rerender(mount(false, group(1) as never))
    await act(async () => {})
    view.rerender(mount(true, group(2) as never))
    await waitFor(() => expect(cfg.getFn).toHaveBeenCalledTimes(2))
    expect(document.body.textContent).not.toContain('common.save')
  })

  it('ignores a request failure after unmounting', async () => {
    const request = deferred<never[]>()
    cfg.getFn.mockReturnValue(request.promise)
    const view = await openGroup(1)
    await waitFor(() => expect(cfg.getFn).toHaveBeenCalledTimes(1))
    await act(async () => {
      view.unmount()
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    await act(async () => { request.reject(new Error('offline')) })
    await act(async () => {})
    expect(api.showError).not.toHaveBeenCalled()
  })
})

describe('group override edit semantics', () => {
  it('saves an RPM override entered as 1e3 as 1000', async () => {
    api.getRpm.mockResolvedValue([{ user_id: 7, user_name: '', user_email: 'user@example.com', user_status: 'active', rpm_override: 100 }])
    const view = render(<GroupRPMOverridesModal show={false} group={group(1)} />)
    view.rerender(<GroupRPMOverridesModal show group={group(1)} />)
    expect(await screen.findByText('user@example.com')).toBeInTheDocument()
    await blur(document.querySelector('table input[type="number"]')!, '1e3')
    await click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.batchSetRpm).toHaveBeenCalledWith(1, [{ user_id: 7, rpm_override: 1000 }]))
  })

  it('does not stage invalid custom rate -1', async () => {
    api.getRates.mockResolvedValue([{ user_id: 7, user_name: '', user_email: 'user@example.com', user_status: 'active', rate_multiplier: 2, rpm_override: null }])
    const view = render(<GroupRateMultipliersModal show={false} group={group(1)} />)
    view.rerender(<GroupRateMultipliersModal show group={group(1)} />)
    expect(await screen.findByText('user@example.com')).toBeInTheDocument()
    await blur(document.querySelector('table input[type="number"]')!, '-1')
    expect(screen.queryByRole('button', { name: 'common.save' })).toBeNull()
    expect(api.batchSetRates).not.toHaveBeenCalled()
  })

  it('saves positive rate 1e-3', async () => {
    api.getRates.mockResolvedValue([{ user_id: 7, user_name: '', user_email: 'user@example.com', user_status: 'active', rate_multiplier: 2, rpm_override: null }])
    const view = render(<GroupRateMultipliersModal show={false} group={group(1)} />)
    view.rerender(<GroupRateMultipliersModal show group={group(1)} />)
    expect(await screen.findByText('user@example.com')).toBeInTheDocument()
    await blur(document.querySelector('table input[type="number"]')!, '1e-3')
    await click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.batchSetRates).toHaveBeenCalledWith(1, [{ user_id: 7, rate_multiplier: 0.001 }]))
  })

  it('still removes an override when its input is cleared', async () => {
    api.getRates.mockResolvedValue([{ user_id: 7, user_name: '', user_email: 'user@example.com', user_status: 'active', rate_multiplier: 2, rpm_override: null }])
    const view = render(<GroupRateMultipliersModal show={false} group={group(1)} />)
    view.rerender(<GroupRateMultipliersModal show group={group(1)} />)
    expect(await screen.findByText('user@example.com')).toBeInTheDocument()
    await blur(document.querySelector('table input[type="number"]')!, '')
    await click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(api.batchSetRates).toHaveBeenCalledWith(1, []))
  })
})

describe.each([
  ['group rate multiplier', GroupRateMultipliersModal as never],
  ['group RPM override', GroupRPMOverridesModal as never],
])('$name lifecycle', (_name, Component) => {
  const mount = () => render(<Component show group={group(1)} />)

  it('removes its document click listener on unmount', async () => {
    const add = vi.spyOn(document, 'addEventListener')
    const remove = vi.spyOn(document, 'removeEventListener')
    const view = mount()
    const handlers = add.mock.calls.filter(([event]) => event === 'click').map(([, handler]) => handler)
    expect(handlers.length).toBeGreaterThan(0)
    await act(async () => {
      view.unmount()
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    for (const handler of handlers) expect(remove).toHaveBeenCalledWith('click', handler)
  })

  it('cancels a queued search when navigating away', async () => {
    vi.useFakeTimers()
    try {
      const view = mount()
      await act(async () => {})
      const input = document.querySelector<HTMLInputElement>('input[type="text"]')!
      await change(input, 'alice')
      await act(async () => { fireEvent.input(input) })
      await act(async () => {
        view.unmount()
        await vi.advanceTimersByTimeAsync(0)
      })
      await vi.advanceTimersByTimeAsync(300)
      await act(async () => {})
      expect(api.usersList).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
})
