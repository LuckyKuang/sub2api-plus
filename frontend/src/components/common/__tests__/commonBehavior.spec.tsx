import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '@/stores/auth'
import { ActionMenu, ConfirmDialog } from '..'
import { GroupOptionItem } from '../GroupOptionItem'
import { GroupSelector } from '../GroupSelector'
import { HelpTooltip } from '../HelpTooltip'
import { IpGeoBatchToolbar } from '../IpGeoBatchToolbar'
import { IpGeoCell } from '../IpGeoCell'
import MonitorQuotaView from '../MonitorQuotaView'
import { NavigationProgress } from '../NavigationProgress'
import { TitleTooltip } from '../TitleTooltip'
import { Toggle } from '../Toggle'
import { WorkspaceTabs } from '../WorkspaceTabs'
import QuotaNotifyToggle from '@/components/account/QuotaNotifyToggle'

const geo = vi.hoisted(() => ({ getEntry: vi.fn(), fetchOne: vi.fn(), fetchBatch: vi.fn() }))
vi.mock('@/utils/ipGeoLookup', () => geo)
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: { count?: number }) => values?.count === undefined ? key : `${key}: ${values.count}`,
    te: () => true,
  }),
}))
vi.mock('i18next', () => ({ default: {
  t: (key: string) => key,
  exists: () => true,
  getResource: () => undefined,
  resolvedLanguage: 'en',
  language: 'en',
  on: vi.fn(),
  off: vi.fn(),
} }))

beforeEach(() => {
  geo.getEntry.mockReset().mockReturnValue({ status: 'idle' })
  geo.fetchOne.mockReset().mockResolvedValue(undefined)
  geo.fetchBatch.mockReset().mockResolvedValue(true)
  useAuthStore.setState({ isSimpleMode: false })
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.querySelectorAll('[data-manual-title]').forEach(element => element.remove()) })

const tabs = [
  { value: 'charts', label: 'Charts', panelId: 'charts-panel' },
  { value: 'unavailable', label: 'Unavailable', disabled: true },
  { value: 'records', label: 'Usage records', panelId: 'records-panel' },
]

describe('workspace navigation', () => {
  it('drops its own card surface when embedded', () => {
    const view = render(<WorkspaceTabs value="charts" tabs={tabs} label="Usage" />)
    expect(screen.getByRole('tablist')).toHaveClass('card', 'workspace-tabs')
    view.rerender(<WorkspaceTabs value="charts" tabs={tabs} label="Usage" embedded />)
    expect(screen.getByRole('tablist')).not.toHaveClass('card')
    expect(screen.getByRole('tablist')).toHaveClass('workspace-tabs--embedded', 'workspace-fixed')
  })

  it('requests changes without submitting a form or changing controlled state', async () => {
    const user = userEvent.setup(); const change = vi.fn(); const submit = vi.fn()
    function Harness() {
      const [value, setValue] = useState('charts')
      return <form onSubmit={submit}><WorkspaceTabs value={value} tabs={tabs} label="Usage" onChange={next => { change(next); setValue(next) }} /></form>
    }
    const { container } = render(<Harness />)
    const records = screen.getByRole('tab', { name: 'Usage records' })
    expect(records).toHaveAttribute('type', 'button')
    await user.click(records)
    expect(submit).not.toHaveBeenCalled()
    expect(change).toHaveBeenCalledExactlyOnceWith('records')
    expect(records).toHaveAttribute('aria-selected', 'true')
    expect(records).toHaveAttribute('tabindex', '0')
    expect(records).toHaveAttribute('aria-controls', 'records-panel')
    expect(screen.getByRole('tab', { name: 'Charts' })).toHaveAttribute('tabindex', '-1')
    expect(container.querySelectorAll('[role="tab"]')).toHaveLength(3)
  })

  it('supports arrows, Home and End, skips disabled tabs, and leaves Tab alone', async () => {
    const user = userEvent.setup(); const change = vi.fn()
    render(<><button>Before</button><WorkspaceTabs value="charts" tabs={tabs} label="Usage" onChange={change} /><button>After</button></>)
    const charts = screen.getByRole('tab', { name: 'Charts' }); const records = screen.getByRole('tab', { name: 'Usage records' })
    charts.focus(); await user.keyboard('{ArrowRight}')
    expect(change).toHaveBeenLastCalledWith('records')
    await waitFor(() => expect(records).toHaveFocus())
    fireEvent.keyDown(records, { key: 'ArrowRight' }); expect(change).toHaveBeenLastCalledWith('charts')
    fireEvent.keyDown(charts, { key: 'End' }); expect(change).toHaveBeenLastCalledWith('records')
    fireEvent.keyDown(records, { key: 'Home' }); expect(change).toHaveBeenLastCalledWith('charts')
    await waitFor(() => expect(charts).toHaveFocus())
    const count = change.mock.calls.length
    await user.keyboard('{Tab}')
    expect(change).toHaveBeenCalledTimes(count)
    expect(screen.getByRole('button', { name: 'After' })).toHaveFocus()
  })
})

describe('group selection policy', () => {
  const groups = [
    { id: 1, name: 'Basic', platform: 'anthropic' as const, subscription_type: 'standard' as const },
    { id: 2, name: 'Composite', platform: 'composite' as const, subscription_type: 'standard' as const },
  ]
  it('hides composite groups in simple mode and retains them in advanced mode', () => {
    useAuthStore.setState({ isSimpleMode: true })
    const view = render(<GroupSelector value={[]} groups={groups} />)
    expect(screen.getByText('Basic')).toBeInTheDocument()
    expect(screen.queryByText('Composite')).not.toBeInTheDocument()
    useAuthStore.setState({ isSimpleMode: false })
    view.rerender(<GroupSelector value={[]} groups={groups} />)
    expect(screen.getByText('Composite')).toBeInTheDocument()
  })

  it('cleans hidden historical composite IDs while preserving visible selections', () => {
    useAuthStore.setState({ isSimpleMode: true })
    const change = vi.fn()
    render(<GroupSelector value={[1, 2]} groups={groups} onChange={change} />)
    expect(change).toHaveBeenCalledExactlyOnceWith([1])
    expect(screen.getByRole('checkbox', { name: /Basic/ })).toBeChecked()
  })
})

describe('help tooltip accessibility', () => {
  it('keeps hover as the default and remains open between trigger and panel', async () => {
    const user = userEvent.setup()
    render(<HelpTooltip content="copyable details" />)
    const trigger = screen.getByRole('button', { name: 'common.info' })
    await user.hover(trigger)
    const tooltip = screen.getByRole('tooltip')
    expect(tooltip).toHaveTextContent('copyable details')
    fireEvent.mouseLeave(trigger, { relatedTarget: tooltip })
    expect(tooltip).toBeVisible()
    fireEvent.mouseLeave(tooltip, { relatedTarget: trigger })
    expect(tooltip).toBeVisible()
    fireEvent.mouseLeave(tooltip, { relatedTarget: null })
    expect(tooltip).not.toBeVisible()
  })

  it('names a rich default trigger and toggles click details from the keyboard', async () => {
    const user = userEvent.setup()
    render(<HelpTooltip trigger="click"><p>Rich details</p></HelpTooltip>)
    const trigger = screen.getByRole('button', { name: 'common.info' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    trigger.focus(); await user.keyboard('{Enter}')
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('tooltip')).toHaveTextContent('Rich details')
    await user.keyboard(' ')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await user.click(trigger)
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.getByRole('tooltip', { hidden: true })).not.toBeVisible()
    await user.click(trigger)
    fireEvent.click(document.body)
    expect(screen.getByRole('tooltip', { hidden: true })).not.toBeVisible()
  })

  it('closes when keyboard focus leaves both trigger and panel', async () => {
    const user = userEvent.setup()
    render(<><HelpTooltip content="focus details" /><button>Outside</button></>)
    const trigger = screen.getByRole('button', { name: 'common.info' })
    act(() => { trigger.focus() })
    expect(screen.getByRole('tooltip')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Outside' }))
    expect(screen.getByRole('tooltip', { hidden: true })).not.toBeVisible()
  })

  it('preserves a slotted link and its original description without a second tab stop', () => {
    render(<HelpTooltip content="link details" triggerContent={<a href="https://example.test/" aria-describedby="original-description">Account home</a>} />)
    const link = screen.getByRole('link', { name: 'Account home' })
    expect(link.parentElement).not.toHaveAttribute('tabindex')
    act(() => { link.focus() })
    const tooltip = screen.getByRole('tooltip')
    expect(link).toHaveAttribute('href', 'https://example.test/')
    expect(link.getAttribute('aria-describedby')?.split(/\s+/)).toEqual(['original-description', tooltip.id])
    act(() => { link.blur() })
    expect(link).toHaveAttribute('aria-describedby', 'original-description')
  })

  it('keeps a fixed card inside narrow viewport edges and repositions on scroll', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 })
    render(<HelpTooltip content="edge details" />)
    const trigger = screen.getByRole('button', { name: 'common.info' })
    const tooltip = screen.getByRole('tooltip', { hidden: true })
    const rect = vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(new DOMRect(350, 100, 20, 20))
    vi.spyOn(tooltip, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 260, 120))
    fireEvent.mouseEnter(trigger)
    expect(tooltip.style.left).toBe('118px')
    expect(tooltip.style.top).toBe('128px')
    expect(tooltip).toHaveAttribute('data-placement', 'below')
    rect.mockReturnValue(new DOMRect(0, 760, 20, 20))
    fireEvent(window, new Event('scroll'))
    expect(tooltip.style.left).toBe('12px')
    expect(tooltip.style.top).toBe('632px')
    expect(tooltip).toHaveAttribute('data-placement', 'above')
  })
})

function titledButton(title = 'Show details') {
  const button = document.createElement('button')
  button.title = title
  button.setAttribute('data-manual-title', '')
  button.setAttribute('aria-describedby', 'existing-description')
  button.innerHTML = '<span>Details</span>'
  button.getBoundingClientRect = () => new DOMRect(350, 2, 30, 32)
  if (button.firstElementChild) button.firstElementChild.getBoundingClientRect = () => new DOMRect(350, 2, 30, 32)
  document.body.append(button)
  return button
}
const pointer = (element: Element, type: string, relatedTarget: EventTarget | null = null) => fireEvent(element, new MouseEvent(type, { bubbles: true, relatedTarget }))
const titleCard = () => document.querySelector('[role="tooltip"]')

describe('title card tooltips', () => {
  it('uses the nearest nested title and restores native metadata on leave', async () => {
    render(<TitleTooltip />)
    const button = titledButton('Group details'); const child = button.firstElementChild!
    child.setAttribute('title', 'Peak rate details')
    pointer(button, 'pointerover')
    expect(titleCard()).toHaveTextContent('Group details')
    pointer(button, 'pointerout', child); pointer(child, 'pointerover')
    expect(titleCard()).toHaveTextContent('Peak rate details')
    expect(child.getAttribute('title')).toBe('')
    expect(button.title).toBe('Group details')
    pointer(child, 'pointerout')
    expect(titleCard()).toBeNull()
    expect(child.title).toBe('Peak rate details')
    expect(button).toHaveAttribute('aria-describedby', 'existing-description')
  })

  it('hands over to nested shared help without duplicate cards', () => {
    render(<TitleTooltip />)
    const button = titledButton('Parent details'); const help = button.firstElementChild!
    help.className = 'help-tooltip-trigger'; help.setAttribute('title', '')
    pointer(button, 'pointerover'); expect(titleCard()).toHaveTextContent('Parent details')
    pointer(help, 'pointerover')
    expect(titleCard()).toBeNull()
    expect(button.title).toBe('Parent details')
  })

  it('keeps child transitions open and closes on Escape without consuming it', () => {
    render(<TitleTooltip />)
    const button = titledButton()
    pointer(button, 'pointerover'); pointer(button, 'pointerout', button.firstElementChild)
    expect(titleCard()).not.toBeNull()
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    fireEvent(button, escape)
    expect(titleCard()).toBeNull()
    expect(escape.defaultPrevented).toBe(false)
    expect(button.title).toBe('')
    pointer(button.firstElementChild!, 'pointerover'); expect(titleCard()).toBeNull()
    pointer(button, 'pointerout'); pointer(button, 'pointerover'); expect(titleCard()).not.toBeNull()
  })

  it('supports focus without hover and preserves icon-button names', () => {
    render(<TitleTooltip />)
    const button = titledButton(); button.textContent = ''
    fireEvent.focusIn(button)
    expect(titleCard()).toHaveTextContent('Show details')
    expect(button).toHaveAttribute('aria-label', 'Show details')
    fireEvent.focusOut(button)
    expect(titleCard()).toBeNull()
    expect(button).not.toHaveAttribute('aria-label')
  })

  it('uses text for untrusted titles and does not consume button clicks', () => {
    render(<TitleTooltip />)
    const button = titledButton('<img src=x onerror=alert(1)>'); const click = vi.fn()
    button.addEventListener('click', click)
    pointer(button, 'pointerover')
    expect(titleCard()?.querySelector('img')).toBeNull()
    expect(titleCard()).toHaveTextContent('<img src=x onerror=alert(1)>')
    fireEvent.click(button)
    expect(click).toHaveBeenCalledTimes(1)
    expect(titleCard()).toBeNull()
  })

  it('stays inside a phone viewport using viewport coordinates', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 })
    render(<TitleTooltip />)
    const button = titledButton()
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'tooltip' ? new DOMRect(0, 0, 200, 60) : new DOMRect(350, 2, 30, 32)
    })
    pointer(button, 'pointerover')
    expect(titleCard()).toHaveStyle({ left: '178px', top: '42px' })
  })

  it('reflects title updates and restores metadata on unmount', async () => {
    const view = render(<TitleTooltip />)
    const button = titledButton(); pointer(button, 'pointerover')
    button.title = 'Updated details'
    await waitFor(() => expect(titleCard()).toHaveTextContent('Updated details'))
    expect(button.title).toBe('')
    view.unmount()
    expect(button.title).toBe('Updated details')
    expect(button).toHaveAttribute('aria-describedby', 'existing-description')
  })

  it('keeps collapsed navigation named and closes when a reactive title is removed', async () => {
    render(<TitleTooltip />)
    const button = titledButton('Accounts'); button.innerHTML = '<span aria-hidden="true">Accounts</span>'
    pointer(button, 'pointerover')
    expect(button).toHaveAttribute('aria-label', 'Accounts')
    button.removeAttribute('title')
    await waitFor(() => expect(titleCard()).toBeNull())
    pointer(button, 'pointerout')
    expect(button).not.toHaveAttribute('title')
    expect(button).not.toHaveAttribute('aria-label')
  })

  it('closes and restores metadata when a virtual row is removed', async () => {
    render(<TitleTooltip />)
    const button = titledButton(); pointer(button, 'pointerover')
    button.remove()
    await waitFor(() => expect(titleCard()).toBeNull())
    expect(button.title).toBe('Show details')
  })
})

describe('IP geolocation controls', () => {
  it('fetches idle IPs and renders loading without another action', async () => {
    const user = userEvent.setup()
    const view = render(<IpGeoCell ip="8.8.8.8" />)
    await user.click(screen.getByRole('button', { name: 'usage.ipGeo.fetch' }))
    expect(geo.fetchOne).toHaveBeenCalledExactlyOnceWith('8.8.8.8')
    geo.getEntry.mockReturnValue({ status: 'loading' })
    view.rerender(<IpGeoCell ip="8.8.8.8" />)
    expect(screen.getByText('usage.ipGeo.fetching')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('shows success details, force-refreshes, and opens an encoded external lookup', async () => {
    const user = userEvent.setup(); const open = vi.spyOn(window, 'open').mockReturnValue(null)
    geo.getEntry.mockReturnValue({ status: 'success', label: 'CN · Guangdong · Shenzhen', detail: { organization: 'AS4134 Chinanet', timezone: 'Asia/Shanghai', accuracy: 10, latitude: '22.5', longitude: '114.0' } })
    render(<IpGeoCell ip="121.35.47.43" />)
    const label = screen.getByRole('button', { name: 'CN · Guangdong · Shenzhen' })
    expect(label.title).toContain('AS4134 Chinanet')
    expect(label.title).toContain('Asia/Shanghai')
    expect(label.title).toContain('10km')
    await user.click(label)
    expect(open).toHaveBeenCalledWith('https://www.iplocation.net/ip-lookup?query=121.35.47.43', '_blank', 'noopener,noreferrer')
    await user.click(screen.getByTitle('usage.ipGeo.refreshTitle'))
    expect(geo.fetchOne).toHaveBeenCalledExactlyOnceWith('121.35.47.43', true)
  })

  it('retries failures and renders private addresses without actions', async () => {
    const user = userEvent.setup()
    geo.getEntry.mockReturnValue({ status: 'error' })
    const view = render(<IpGeoCell ip="8.8.8.8" />)
    await user.click(screen.getByRole('button', { name: 'usage.ipGeo.failed' }))
    expect(geo.fetchOne).toHaveBeenCalledWith('8.8.8.8')
    geo.getEntry.mockReturnValue({ status: 'private' })
    view.rerender(<IpGeoCell ip="192.168.1.1" />)
    expect(screen.getByText('usage.ipGeo.private')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('counts unique pending IPs and submits deduplicated page addresses', async () => {
    const user = userEvent.setup()
    geo.getEntry.mockImplementation(ip => ({ status: ip === '192.0.2.3' ? 'success' : 'idle' }))
    const failed = vi.fn()
    render(<IpGeoBatchToolbar ips={['192.0.2.1', '', '192.0.2.1', null, '192.0.2.2', '192.0.2.3']} onFailed={failed} />)
    expect(screen.getByText('usage.ipGeo.pending: 2')).toBeInTheDocument()
    expect(geo.fetchBatch).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'usage.ipGeo.batchFetch' }))
    expect(geo.fetchBatch).toHaveBeenCalledExactlyOnceWith(['192.0.2.1', '192.0.2.2', '192.0.2.3'])
    expect(failed).not.toHaveBeenCalled()
  })

  it('disables duplicate requests while pending and reports failure after completion', async () => {
    const user = userEvent.setup(); let complete!: (ok: boolean) => void
    geo.fetchBatch.mockReturnValue(new Promise(resolve => { complete = resolve }))
    const failed = vi.fn()
    render(<IpGeoBatchToolbar ips={['192.0.2.1']} onFailed={failed} />)
    const button = screen.getByRole('button', { name: 'usage.ipGeo.batchFetch' })
    await user.click(button)
    expect(button).toBeDisabled()
    expect(screen.getByRole('button', { name: 'usage.ipGeo.batchFetching' })).toBeDisabled()
    expect(geo.fetchBatch).toHaveBeenCalledTimes(1)
    complete(false)
    await waitFor(() => expect(failed).toHaveBeenCalledTimes(1))
    expect(button).toBeEnabled()
  })

  it('supports a disabled empty-page action only when requested', () => {
    const view = render(<IpGeoBatchToolbar ips={[]} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    view.rerender(<IpGeoBatchToolbar ips={[]} showWhenEmpty />)
    expect(screen.getByRole('button', { name: 'usage.ipGeo.batchFetch' })).toBeDisabled()
    expect(screen.queryByText(/pending/)).not.toBeInTheDocument()
  })
})

describe('monitor quota view', () => {
  const snapshot = (overrides: Record<string, unknown> = {}) => ({ source: 'usage', success: true, fetched_at: '2026-08-18T00:00:00Z', ...overrides }) as never
  it('renders nothing without a snapshot', () => {
    render(<MonitorQuotaView snapshot={null} />)
    expect(screen.queryByTestId('monitor-quota-view')).not.toBeInTheDocument()
  })

  it('maps known tokens, passes unknown tokens through, and colors thresholds', () => {
    render(<MonitorQuotaView snapshot={snapshot({ tiers: [{ window: '5h', used_percent: 42.4 }, { window: '7d', label: 'pro', used_percent: 80 }, { window: 'weekly', label: 'unknown-token', used_percent: 95 }] })} />)
    const rows = screen.getAllByTestId('monitor-quota-tier')
    expect(rows).toHaveLength(3)
    expect(rows[0]).toHaveTextContent('monitorCommon.quota.windows.5h')
    expect(rows[1]).toHaveTextContent('monitorCommon.quota.labels.pro/monitorCommon.quota.windows.7d')
    expect(rows[2]).toHaveTextContent('unknown-token/monitorCommon.quota.windows.weekly')
    expect(rows[0]?.querySelector('.bg-green-500')).toBeInTheDocument()
    expect(rows[1]?.querySelector('.bg-amber-500')).toBeInTheDocument()
    expect(rows[2]?.querySelector('.bg-red-500')).toBeInTheDocument()
  })

  it('clamps utilization bars to 0-100', () => {
    render(<MonitorQuotaView snapshot={snapshot({ tiers: [{ window: '5h', used_percent: 240 }] })} />)
    expect(screen.getByTestId('monitor-quota-tier').querySelector('.console-data-mark')).toHaveStyle({ width: '100%' })
  })

  it('shows plan and multi-currency balances and falls back to the single pair', () => {
    const view = render(<MonitorQuotaView snapshot={snapshot({ plan_level: 'Max20', balances: [{ currency: 'CNY', balance: 12.5 }, { currency: 'USD', balance: 0 }] })} />)
    expect(screen.getByText('Max20')).toBeInTheDocument()
    expect(screen.getByText('12.50 CNY')).toBeInTheDocument()
    expect(screen.getByText('0.00 USD')).toHaveClass('text-red-600')
    view.rerender(<MonitorQuotaView snapshot={snapshot({ balance: 3.2, currency: 'CNY' })} />)
    expect(screen.getByText('3.20 CNY')).toBeInTheDocument()
  })

  it('truncates errors, preserves the full title, and forbids stale tier rows', () => {
    const error = 'x'.repeat(60)
    render(<MonitorQuotaView snapshot={snapshot({ success: false, error, tiers: [{ window: '5h', used_percent: 10 }] })} />)
    expect(screen.getByTestId('monitor-quota-error')).toHaveTextContent(`${'x'.repeat(48)}…`)
    expect(screen.getByTestId('monitor-quota-error')).toHaveAttribute('title', error)
    expect(screen.queryByTestId('monitor-quota-tier')).not.toBeInTheDocument()
    expect(screen.queryByText('10%')).not.toBeInTheDocument()
  })

  it('renders unlimited windows without a zero utilization bar', () => {
    render(<MonitorQuotaView snapshot={snapshot({ tiers: [{ window: '5h', unlimited: true, used_percent: 0 }, { window: 'weekly', used_percent: 20 }] })} />)
    expect(screen.getByTestId('monitor-quota-unlimited')).toHaveTextContent('admin.accounts.cnProviders.unlimited')
    expect(screen.getAllByTestId('monitor-quota-tier')).toHaveLength(1)
    expect(screen.getByText('20%')).toBeInTheDocument()
    expect(screen.queryByText('0%')).not.toBeInTheDocument()
  })
})

describe('small shared controls', () => {
  it('moves through action menu items with arrows and closes on Escape without selection', async () => {
    const user = userEvent.setup(); const select = vi.fn()
    render(<ActionMenu label="Operations" onSelect={select} items={[{ key: 'view', label: 'View' }, { key: 'delete', label: 'Delete' }, { key: 'retry', label: 'Retry', disabled: true }]} />)
    const trigger = screen.getByRole('button', { name: 'Operations' })
    trigger.focus(); await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('menuitem', { name: 'View' })).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(screen.getByRole('menuitem', { name: 'View' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    expect(select).not.toHaveBeenCalled()
  })

  it('keeps a controlled toggle inert until its owner accepts and treats unset quota as off', async () => {
    const user = userEvent.setup(); const change = vi.fn(); const quota = vi.fn()
    const view = render(<Toggle modelValue={false} aria-label="Enable" onChange={change} />)
    const toggle = screen.getByRole('switch', { name: 'Enable' })
    await user.click(toggle)
    expect(change).toHaveBeenCalledExactlyOnceWith(true)
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    expect(toggle).toHaveAttribute('type', 'button')
    view.rerender(<Toggle modelValue onChange={change} aria-label="Enable" />)
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    render(<QuotaNotifyToggle enabled={null} threshold={null} thresholdType={null} onUpdateEnabled={quota} />)
    await user.click(screen.getAllByRole('switch')[1]!)
    expect(quota).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('applies multiline overflow-safe group descriptions', () => {
    const description = 'First section\nvery-long-unbroken-description-value-that-must-not-overflow'
    render(<GroupOptionItem name="Example group" platform="openai" description={description} />)
    const descriptionElement = screen.getByText(/First section/)
    expect(descriptionElement.textContent).toBe(description)
    expect(descriptionElement).toHaveClass('whitespace-pre-line', '[overflow-wrap:anywhere]', 'line-clamp-3')
    expect(descriptionElement.closest('[title]')).toHaveAttribute('title', description)
  })

  it('emits confirm and cancel after loading finishes', async () => {
    const user = userEvent.setup(); const confirm = vi.fn(); const close = vi.fn()
    const view = render(<ConfirmDialog open onClose={close} onConfirm={confirm} title="Delete" message="Cannot be undone" loading />)
    view.rerender(<ConfirmDialog open onClose={close} onConfirm={confirm} title="Delete" message="Cannot be undone" />)
    await user.click(screen.getByRole('button', { name: 'common.confirm' }))
    await user.click(screen.getByRole('button', { name: 'common.cancel' }))
    await user.click(screen.getByRole('button', { name: 'Close modal' }))
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledTimes(2)
  })

  it('exposes navigation progress semantics and its animated bar', () => {
    render(<NavigationProgress />)
    const progress = document.querySelector('.navigation-progress')!
    expect(progress).toHaveAttribute('role', 'progressbar')
    expect(progress).toHaveAttribute('aria-label', 'Loading')
    expect(progress).toHaveAttribute('aria-valuenow', '0')
    expect(progress).toHaveAttribute('aria-valuemin', '0')
    expect(progress).toHaveAttribute('aria-valuemax', '100')
    expect(document.querySelector('.navigation-progress-bar')).toBeInTheDocument()
  })
})
