import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'
import { defineComponent, h, nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import type { DriveStep, Driver } from 'driver.js'
import { useOnboardingTour } from '../useOnboardingTour'

const state = vi.hoisted(() => ({
  user: { id: 7, role: 'admin' } as { id: number; role: string } | null,
  simple: false,
  active: false,
  instance: null as Driver | null,
  config: null as any,
  steps: [] as DriveStep[],
}))

vi.mock('driver.js', () => ({
  driver: vi.fn((config: any) => {
    state.config = config
    const instance = {
      destroy: vi.fn(() => config.onDestroyed?.()),
      drive: vi.fn(),
      moveNext: vi.fn(),
      movePrevious: vi.fn(),
      getActiveIndex: vi.fn(() => 0),
      getActiveElement: vi.fn(() => document.querySelector('#tour-target')),
      isActive: vi.fn(() => state.active),
    }
    state.instance = instance as unknown as Driver
    return instance
  }),
}))

vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ get user() { return state.user }, get isSimpleMode() { return state.simple } }) }))
vi.mock('@/stores/onboarding', () => ({
  useOnboardingStore: () => ({
    getDriverInstance: () => state.instance,
    setDriverInstance: (instance: Driver | null) => { state.instance = instance; state.active = !!instance },
    isDriverActive: () => state.active,
    setControlMethods: vi.fn(),
    clearControlMethods: vi.fn(),
  }),
}))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock('@/components/Guide/steps', () => ({
  getAdminSteps: vi.fn(() => state.steps),
  getUserSteps: vi.fn(() => state.steps),
}))

function mountTour(options: Parameters<typeof useOnboardingTour>[0] = {}) {
  let tour!: ReturnType<typeof useOnboardingTour>
  const wrapper = mount(defineComponent({
    setup() {
      tour = useOnboardingTour(options)
      return () => h('div')
    },
  }))
  return { wrapper, tour }
}

const interactive = (element: string): DriveStep => ({ element, popover: { showButtons: ['close'] } })

describe('useOnboardingTour', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    state.user = { id: 7, role: 'admin' }
    state.simple = false
    state.active = false
    state.instance = null
    state.config = null
    state.steps = [interactive('#tour-target'), { element: '#missing', popover: { showButtons: ['next', 'previous'] } }]
    document.body.innerHTML = '<button id="tour-target" type="button">Continue</button><input id="tour-input"><div id="missing"></div><form><button id="tour-submit" type="submit">Save</button></form>'
    vi.spyOn(document.querySelector('#tour-target')!, 'getBoundingClientRect').mockReturnValue({ height: 20 } as DOMRect)
    vi.spyOn(document.querySelector('#missing')!, 'getBoundingClientRect').mockReturnValue({ height: 20 } as DOMRect)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('does not auto-start for guests, simple mode, or users who already completed the tour', async () => {
    let mounted = mountTour({ autoStart: true })
    await vi.advanceTimersByTimeAsync(1000)
    expect(state.config).not.toBeNull()
    mounted.wrapper.unmount()
    state.config = null
    state.user = { id: 7, role: 'user' }
    mounted = mountTour({ autoStart: true })
    await vi.advanceTimersByTimeAsync(1000)
    expect(state.config).toBeNull()
    mounted.wrapper.unmount()
    state.user = { id: 7, role: 'admin' }
    localStorage.setItem('onboarding_tour_7_admin_v4_interactive', 'true')
    mounted = mountTour({ autoStart: true })
    await vi.advanceTimersByTimeAsync(1000)
    expect(state.config).toBeNull()
    mounted.wrapper.unmount()
    state.simple = true
    mounted = mountTour({ autoStart: true })
    await vi.advanceTimersByTimeAsync(1000)
    expect(state.config).toBeNull()
    mounted.wrapper.unmount()
  })

  it('starts, replays, completes, and stores completion per resolved owner', async () => {
    const { wrapper, tour } = mountTour({ storageKey: () => 'custom', variant: () => 'admin' })
    await tour.startTour()
    expect(state.config.steps).toBe(state.steps)
    expect(state.instance?.drive).toHaveBeenCalledWith(0)
    const moveNext = state.instance!.moveNext
    expect(tour.hasSeen()).toBe(false)
    state.active = true
    await tour.nextStep(0)
    expect(state.instance?.moveNext).toHaveBeenCalledOnce()
    expect(tour.isCurrentStep('#tour-target')).toBe(true)
    await state.config.onNextClick(null, null, { config: state.config, state: { activeIndex: 1 } })
    expect(tour.hasSeen()).toBe(true)
    expect(localStorage.getItem('custom_7_admin_v4_interactive')).toBe('true')
    tour.replayTour()
    await flushPromises()
    expect(tour.hasSeen()).toBe(false)
    state.active = false
    await tour.nextStep()
    expect(moveNext).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('reorganizes popover controls once and adds an interactive hint once', async () => {
    expectConsoleDiagnostic('warn', 'Onboarding: Missing popover elements')
    const { wrapper, tour } = mountTour()
    await tour.startTour()
    const footer = document.createElement('div')
    footer.innerHTML = '<div class="driver-popover-progress-text">1/2</div><button class="driver-popover-prev-btn"></button><button class="driver-popover-next-btn"></button>'
    const description = document.createElement('div')
    const popover = { title: document.createElement('div'), footer, description, nextButton: footer.querySelector('.driver-popover-next-btn'), previousButton: footer.querySelector('.driver-popover-prev-btn') }
    const context = { config: state.config, state: { activeIndex: 0 } }
    state.config.onPopoverRender(popover, context)
    state.config.onPopoverRender(popover, context)
    expect(footer.querySelectorAll('.footer-left')).toHaveLength(1)
    expect(description.querySelectorAll('.driver-popover-description-hint')).toHaveLength(1)
    expect(popover.nextButton.classList.contains('driver-popover-done-btn')).toBe(false)
    state.config.onPopoverRender(popover, { config: state.config, state: { activeIndex: 1 } })
    expect(popover.nextButton.classList.contains('driver-popover-done-btn')).toBe(true)
    state.config.onPopoverRender({}, context)
    wrapper.unmount()
  })

  it('binds keyboard and input interactions without auto-advancing submit or select controls', async () => {
    const { wrapper, tour } = mountTour()
    await tour.startTour()
    const button = document.querySelector('#tour-target') as HTMLElement
    await state.config.onHighlightStarted(button, state.steps[0])
    button.click()
    button.click()
    await vi.advanceTimersByTimeAsync(8800)
    expect(state.instance?.moveNext).toHaveBeenCalledOnce()
    await state.config.onHighlightStarted(document.querySelector('#tour-submit')!, interactive('#tour-submit'))
    document.querySelector('#tour-submit')!.dispatchEvent(new MouseEvent('click'))
    await vi.advanceTimersByTimeAsync(8800)
    expect(state.instance?.moveNext).toHaveBeenCalledOnce()
    await state.config.onHighlightStarted(document.querySelector('#tour-input')!, interactive('#tour-input'))
    const input = document.querySelector('#tour-input')!
    input.dispatchEvent(new Event('input'))
    input.dispatchEvent(new Event('change'))
    await vi.advanceTimersByTimeAsync(8800)
    expect(state.instance?.moveNext).toHaveBeenCalledTimes(2)
    state.active = true
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(tour.hasSeen()).toBe(true)
    expect(state.active).toBe(false)
    wrapper.unmount()
  })

  it('keeps native editing keys local and moves between non-interactive steps', async () => {
    state.steps = [{ element: '#tour-target', popover: { showButtons: ['next', 'previous'] } }]
    const { wrapper, tour } = mountTour()
    await tour.startTour()
    state.active = true
    const input = document.querySelector('#tour-input')!
    for (const key of ['ArrowRight', 'ArrowLeft', 'Enter']) {
      input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    }
    expect(state.instance?.moveNext).not.toHaveBeenCalled()
    expect(state.instance?.movePrevious).not.toHaveBeenCalled()
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }))
    expect(state.instance?.moveNext).toHaveBeenCalledTimes(2)
    expect(state.instance?.movePrevious).toHaveBeenCalledOnce()
    await state.config.onPrevClick()
    expect(state.instance?.movePrevious).toHaveBeenCalledTimes(2)
    await nextTick()
    wrapper.unmount()
  })
})
