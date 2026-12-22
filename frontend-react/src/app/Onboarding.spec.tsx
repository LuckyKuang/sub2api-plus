import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DriveStep } from 'driver.js'

const state = vi.hoisted(() => ({
  config: null as null | { onPopoverRender?: (popover: unknown, context: unknown) => void; onDestroyed?: () => void },
  steps: [] as DriveStep[],
  moveNext: vi.fn(), movePrevious: vi.fn(), destroy: vi.fn(), drive: vi.fn(),
  active: true, index: 0, element: null as HTMLElement | null,
}))
vi.mock('driver.js', () => ({ driver: vi.fn((config) => {
  state.config = config
  return {
    destroy: vi.fn(() => { state.active = false; config.onDestroyed?.() }),
    drive: state.drive, moveNext: state.moveNext, movePrevious: state.movePrevious, setSteps: vi.fn(),
    isActive: () => state.active, getActiveIndex: () => state.index,
    getActiveStep: () => state.steps[state.index], getActiveElement: () => state.element,
  }
}) }))
vi.mock('react-router-dom', () => ({ useLocation: () => ({ pathname: '/admin/dashboard' }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/composables/usePortalArea', () => ({ usePortalArea: () => 'admin' }))
vi.mock('@/stores/adminSettings', () => ({ useAdminSettingsStore: (selector: (state: { loaded: boolean }) => unknown) => selector({ loaded: true }) }))
vi.mock('@/stores/app', () => ({ useAppStore: (selector: (state: { publicSettingsLoaded: boolean }) => unknown) => selector({ publicSettingsLoaded: true }) }))
vi.mock('@/stores/auth', () => ({ useAuthStore: (selector: (state: { user: { id: number; role: string }; isSimpleMode: boolean }) => unknown) => selector({ user: { id: 7, role: 'admin' }, isSimpleMode: false }) }))
vi.mock('@/app/onboardingSteps', () => ({ getAdminSteps: () => state.steps, getUserSteps: () => state.steps }))
vi.mock('@/lib/useSignal', () => ({ useSignal: () => null }))
import { Onboarding } from '@/app/Onboarding'
import { useOnboardingStore } from '@/stores/onboarding'

const interactive = (element: string): DriveStep => ({ element, popover: { showButtons: ['close'] } })
beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  state.config = null
  state.steps = [interactive('#tour-target'), { element: '#other', popover: { showButtons: ['next', 'previous'] } }]
  state.moveNext.mockClear(); state.movePrevious.mockClear(); state.drive.mockClear(); state.destroy.mockClear()
  state.active = true; state.index = 0
  document.body.innerHTML = '<button id="tour-target">Continue</button><input id="tour-input"><button id="tour-submit">Save</button>'
  state.element = document.querySelector('#tour-target')
})
afterEach(() => { document.body.innerHTML = ''; useOnboardingStore.setState({ tour: null, replay: null }); vi.useRealTimers() })
const start = async () => {
  render(<Onboarding />)
  await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
  expect(state.config).not.toBeNull()
}
const key = (target: EventTarget, value: string) => target.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }))

describe('onboarding control ownership', () => {
  it('reorganizes controls and adds an interactive hint exactly once', async () => {
    await start()
    const footer = document.createElement('div')
    footer.innerHTML = '<div class="driver-popover-progress-text">1/2</div><button class="driver-popover-prev-btn"></button><button class="driver-popover-next-btn"></button>'
    const description = document.createElement('div')
    const popover = { title: document.createElement('div'), footer, description, nextButton: footer.querySelector('.driver-popover-next-btn')!, previousButton: footer.querySelector('.driver-popover-prev-btn')! }
    const context = { config: state.config, state: { activeIndex: 0 } }
    act(() => { state.config!.onPopoverRender!(popover, context); state.config!.onPopoverRender!(popover, context) })
    expect(footer.querySelectorAll('.footer-left')).toHaveLength(1)
    expect(description.querySelectorAll('.driver-popover-description-hint')).toHaveLength(1)
    expect(popover.nextButton.classList.contains('driver-popover-done-btn')).toBe(false)
    act(() => state.config!.onPopoverRender!(popover, { config: state.config, state: { activeIndex: 1 } }))
    expect(popover.nextButton.classList.contains('driver-popover-done-btn')).toBe(true)
  })

  it('does not auto-advance submit controls and only clicks a non-submit interactive target', async () => {
    await start()
    const target = document.querySelector<HTMLElement>('#tour-target')!
    const click = vi.spyOn(target, 'click')
    key(target, 'ArrowRight')
    expect(click).toHaveBeenCalledTimes(1)
    expect(state.moveNext).not.toHaveBeenCalled()
    state.element = document.querySelector('#tour-submit')
    key(state.element, 'ArrowRight')
    expect(state.moveNext).not.toHaveBeenCalled()
  })

  it('keeps editing keys local while routing arrows and Enter on non-interactive steps', async () => {
    state.steps = [{ element: '#tour-target', popover: { showButtons: ['next', 'previous'] } }]
    await start()
    const input = document.querySelector('#tour-input')!
    for (const value of ['ArrowRight', 'ArrowLeft', 'Enter']) key(input, value)
    expect(state.moveNext).not.toHaveBeenCalled()
    expect(state.movePrevious).not.toHaveBeenCalled()
    key(document.body, 'ArrowRight')
    key(document.body, 'Enter')
    key(document.body, 'ArrowLeft')
    expect(state.moveNext).toHaveBeenCalledTimes(2)
    expect(state.movePrevious).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(localStorage.getItem('admin_guide_7_admin_v4_interactive')).toBe('true')
  })
})
