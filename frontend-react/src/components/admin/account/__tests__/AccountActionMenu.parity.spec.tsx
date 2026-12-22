import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccountActionMenu } from '../AccountActionMenu'
import type { Account } from '@/types'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const click = async (element: Element) => { await act(async () => { fireEvent.click(element) }) }
const handlers = () => ({
  onClose: vi.fn(), onTest: vi.fn(), onStats: vi.fn(), onSchedule: vi.fn(), onUsageAlert: vi.fn(), onDuplicate: vi.fn(),
  onReauth: vi.fn(), onRefreshToken: vi.fn(), onRecoverState: vi.fn(), onResetQuota: vi.fn(), onSetPrivacy: vi.fn(), onCreateSparkShadow: vi.fn(),
})

const account = {
  id: 1, platform: 'openai', type: 'oauth', status: 'active', rate_limit_reset_at: '2099-01-01T00:00:00Z',
} as unknown as Account

let menuHeight = 305
let resizeMenu: ResizeObserverCallback
const getMenu = () => document.body.querySelector<HTMLElement>('.action-menu-content')!
const getTop = () => Number.parseFloat(getMenu().style.top)
const getLeft = () => Number.parseFloat(getMenu().style.left)
function setViewport(width: number, height: number) {
  vi.stubGlobal('innerWidth', width)
  vi.stubGlobal('innerHeight', height)
  window.dispatchEvent(new Event('resize'))
}
async function mountMenu(anchorRect = new DOMRect(950, 720, 32, 24), props: Record<string, unknown> = {}) {
  const spies = { ...handlers(), ...props }
  const view = render(<AccountActionMenu show account={account} anchorRect={anchorRect} {...(spies as never)} />)
  await act(async () => {})
  return { view, spies }
}

beforeEach(() => {
  menuHeight = 305
  setViewport(1024, 768)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (!this.classList.contains('action-menu-content')) return new DOMRect()
    return new DOMRect(0, 0, Math.min(208, window.innerWidth - 16), Math.min(menuHeight, window.innerHeight - 16))
  })
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: ResizeObserverCallback) { resizeMenu = callback }
    observe = vi.fn()
    disconnect = vi.fn()
    unobserve = vi.fn()
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('AccountActionMenu viewport positioning parity', () => {
  it('measures a long OAuth menu and opens above the last row', async () => {
    await mountMenu()
    expect(getTop()).toBe(720 - 305 - 4)
    expect(getLeft()).toBe(982 - 208)
    expect(getTop() + menuHeight).toBeLessThanOrEqual(window.innerHeight - 8)
    expect(getMenu().textContent).toContain('admin.accounts.recoverState')
  })

  it('opens below the trigger when the complete menu fits', async () => {
    await mountMenu(new DOMRect(500, 100, 32, 24))
    expect(getTop()).toBe(128)
    expect(getLeft()).toBe(324)
  })

  it('centers a mobile menu on its trigger and flips above the last row', async () => {
    setViewport(390, 600)
    await mountMenu(new DOMRect(179, 550, 32, 24))
    expect(getTop()).toBe(241)
    expect(getLeft()).toBe(91)
  })

  it.each([0, 370])('keeps mobile menus within the horizontal margins at x=%i', async x => {
    setViewport(390, 600)
    await mountMenu(new DOMRect(x, 100, 24, 24))
    expect(getLeft()).toBeGreaterThanOrEqual(8)
    expect(getLeft() + 208).toBeLessThanOrEqual(382)
  })

  it('constrains an oversized menu and preserves the recover-state action', async () => {
    setViewport(180, 220)
    const { spies } = await mountMenu(new DOMRect(150, 180, 24, 24))
    expect(getTop()).toBe(8)
    expect(getLeft()).toBe(8)
    expect(getMenu().style.maxHeight).toBe('204px')
    expect(getMenu().style.maxWidth).toBe('164px')
    expect(getMenu().classList.contains('overflow-y-auto')).toBe(true)
    expect(getMenu().classList.contains('overscroll-contain')).toBe(true)
    const recover = Array.from(getMenu().querySelectorAll('button')).find(button => button.textContent?.includes('admin.accounts.recoverState'))!
    await click(recover)
    expect(spies.onRecoverState).toHaveBeenCalledWith(account)
    expect(spies.onClose).toHaveBeenCalledTimes(1)
  })

  it('repositions when menu content grows', async () => {
    await mountMenu()
    menuHeight = 420
    await act(async () => { resizeMenu([], {} as ResizeObserver) })
    expect(getTop()).toBe(296)
  })

  it('repositions and updates size limits after a viewport resize', async () => {
    await mountMenu()
    await act(async () => { setViewport(320, 240) })
    expect(getTop()).toBe(8)
    expect(getLeft()).toBe(104)
    expect(getMenu().style.maxHeight).toBe('224px')
    expect(getMenu().style.maxWidth).toBe('304px')
  })

  it('remeasures after reopening on another row', async () => {
    const { view, spies } = await mountMenu()
    view.rerender(<AccountActionMenu show={false} account={account} anchorRect={new DOMRect(950, 720, 32, 24)} {...(spies as never)} />)
    expect(getMenu()).toBeNull()
    view.rerender(<AccountActionMenu show account={account} anchorRect={new DOMRect(400, 100, 32, 24)} {...(spies as never)} />)
    await act(async () => {})
    expect(getTop()).toBe(128)
    expect(getLeft()).toBe(224)
  })

  it('still closes on Escape and backdrop clicks', async () => {
    const { spies } = await mountMenu()
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    const backdrop = getMenu().previousElementSibling as HTMLElement
    await act(async () => { backdrop.click() })
    expect(spies.onClose).toHaveBeenCalledTimes(2)
  })
})

function makeAccount(overrides: Partial<Record<string, unknown>>): Account {
  return {
    id: 1, name: 'test-account', platform: 'openai', type: 'oauth', proxy_id: null, concurrency: 3, priority: 50,
    status: 'active', error_message: null, last_used_at: null, expires_at: null, auto_pause_on_expired: false,
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', schedulable: true,
    rate_limited_at: null, rate_limit_reset_at: null, overload_until: null, temp_unschedulable_until: null,
    temp_unschedulable_reason: null, session_window_start: null, session_window_end: null, session_window_status: null,
    ...overrides,
  } as unknown as Account
}
const anchorRect = new DOMRect(100, 100, 24, 24)
const getBodyText = () => document.body.textContent ?? ''
function mountSpark(accountValue: Account, spies = handlers()) {
  const view = render(<AccountActionMenu show account={accountValue} anchorRect={anchorRect} {...(spies as never)} />)
  return { view, spies }
}

describe('AccountActionMenu spark shadow visibility parity', () => {
  it('shows duplicate account for an ordinary account', () => {
    const { view } = mountSpark(makeAccount({ platform: 'anthropic', type: 'apikey', parent_account_id: null }))
    expect(getBodyText()).toContain('admin.accounts.duplicateAccount')
    view.unmount()
  })

  it('hides duplicate account for a shadow account', () => {
    const { view } = mountSpark(makeAccount({ platform: 'openai', type: 'oauth', parent_account_id: 42 }))
    expect(getBodyText()).not.toContain('admin.accounts.duplicateAccount')
    view.unmount()
  })

  it.each(['oauth', 'setup-token'] as const)('hides duplicate account for %s accounts to avoid sharing rotatable tokens', type => {
    const { view } = mountSpark(makeAccount({ platform: 'openai', type, parent_account_id: null }))
    expect(getBodyText()).not.toContain('admin.accounts.duplicateAccount')
    view.unmount()
  })

  it('hides create spark shadow for shadow accounts with a parent_account_id', () => {
    const { view } = mountSpark(makeAccount({ platform: 'openai', type: 'oauth', parent_account_id: 42 }))
    expect(getBodyText()).not.toContain('admin.accounts.createSparkShadow')
    view.unmount()
  })

  it('hides create spark shadow for non-OpenAI accounts', () => {
    const { view } = mountSpark(makeAccount({ platform: 'antigravity', type: 'oauth', parent_account_id: null }))
    expect(getBodyText()).not.toContain('admin.accounts.createSparkShadow')
    view.unmount()
  })

  it('hides credential and privacy actions for shadow accounts', () => {
    const { view } = mountSpark(makeAccount({ platform: 'openai', type: 'oauth', parent_account_id: 42 }))
    const body = getBodyText()
    expect(body).not.toContain('admin.accounts.reAuthorize')
    expect(body).not.toContain('admin.accounts.refreshToken')
    expect(body).not.toContain('admin.accounts.setPrivacy')
    view.unmount()
  })

  it('still shows credential and privacy actions for a normal OpenAI OAuth parent account', () => {
    const { view } = mountSpark(makeAccount({ platform: 'openai', type: 'oauth', parent_account_id: null }))
    const body = getBodyText()
    expect(body).toContain('admin.accounts.reAuthorize')
    expect(body).toContain('admin.accounts.setPrivacy')
    view.unmount()
  })
})
