import { useEffect } from 'react'
import { driver, type DriveStep, type Driver, type PopoverDOM } from 'driver.js'
import { useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { usePortalArea } from '@/composables/usePortalArea'
import { useAdminSettingsStore } from '@/stores/adminSettings'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { useOnboardingStore } from '@/stores/onboarding'
import { adminSupportContext } from '@/utils/adminSupportContext'
import { useSignal } from '@/lib/useSignal'
import { getAdminSteps, getUserSteps } from './onboardingSteps'
import 'driver.js/dist/driver.css'
import '@/styles/onboarding.css'

const interactive = (step?: DriveStep) => step?.popover?.showButtons?.length === 1 && step.popover.showButtons[0] === 'close'

function renderFooter(popover: PopoverDOM, step: DriveStep, last: boolean, t: (key: string) => string) {
  if (interactive(step)) {
    if (popover.description.querySelector('.driver-popover-description-hint')) return
    const hint = document.createElement('div')
    hint.className = 'driver-popover-description-hint mt-2 text-xs text-gray-500 flex items-center gap-1'
    const icon = document.createElement('span')
    icon.className = 'i-mdi-keyboard-return mr-1'
    hint.append(icon, t('onboarding.interactiveHint'))
    popover.description.append(hint)
  }
  const left = document.createElement('div')
  const right = document.createElement('div')
  left.className = 'footer-left'
  right.className = 'footer-right'
  const shortcuts = document.createElement('div')
  shortcuts.className = 'footer-shortcuts'
  const shortcut = (keys: string[], label: string) => {
    const item = document.createElement('span')
    item.className = 'shortcut-item'
    for (const key of keys) {
      const kbd = document.createElement('kbd')
      kbd.textContent = key
      item.append(kbd)
    }
    item.append(' ' + label)
    shortcuts.append(item)
  }
  shortcut(['←', '→'], t('onboarding.navigation.flipPage'))
  shortcut(['ESC'], t('onboarding.navigation.exit'))
  popover.nextButton.classList.toggle('driver-popover-done-btn', last)
  left.append(popover.progress, shortcuts)
  right.append(popover.previousButton, popover.nextButton)
  popover.footer.classList.add('reorganized')
  popover.footer.replaceChildren(left, right)
}

export function Onboarding(): null {
  const { pathname } = useLocation()
  const { t } = useTranslation()
  const id = useAuthStore(state => state.user?.id)
  const role = useAuthStore(state => state.user?.role)
  const simple = useAuthStore(state => state.isSimpleMode)
  const adminReady = useAdminSettingsStore(state => state.loaded)
  const publicReady = useAppStore(state => state.publicSettingsLoaded)
  const area = usePortalArea()
  const support = useSignal(adminSupportContext)
  const blocked = !!support || pathname.startsWith('/admin/support/') ||
    (pathname.startsWith('/custom/') && !(adminReady && publicReady))

  useEffect(() => {
    if (!id || role !== 'admin' || simple || blocked) return
    const key = `${area}_guide_${id}_${role}_v4_interactive`
    let tour: Driver | null = null
    let timer: number | undefined
    const teardown = () => {
      const old = tour
      tour = null
      document.removeEventListener('keydown', keyDown, true)
      useOnboardingStore.setState({ tour: null })
      old?.destroy()
    }
    const keyDown = (event: KeyboardEvent) => {
      if (!tour?.isActive()) return
      if (event.key !== 'Escape' && (event.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable=true]')) return
      if (!['Escape', 'ArrowRight', 'ArrowLeft', 'Enter'].includes(event.key)) return
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') tour.destroy()
      else if (event.key === 'ArrowLeft') tour.movePrevious()
      else if (!interactive(tour.getActiveStep())) tour.moveNext()
      else {
        const target = tour.getActiveElement()
        if (target instanceof HTMLElement && !target.matches('[data-tour$="-submit"]')) target.click()
      }
    }
    const start = () => {
      if (adminSupportContext.value || localStorage.getItem(key) === 'true') return
      const steps = area === 'admin' ? getAdminSteps(t, simple) : getUserSteps(t)
      // Later targets belong to routes and forms that have not mounted yet.
      // Wait for them at the step boundary instead of truncating the guide.
      tour = driver({
        animate: true, showProgress: true, stagePadding: 4, popoverClass: 'theme-tour-popover',
        allowClose: false, allowKeyboardControl: false, overlayClickBehavior: 'none',
        waitForElement: 8000, onElementMissing: 'stay',
        nextBtnText: t('common.next'), prevBtnText: t('common.back'), doneBtnText: t('common.confirm'),
        onPopoverRender: (popover, { state }) => {
          const index = state.activeIndex ?? 0
          renderFooter(popover, steps[index], index === steps.length - 1, t)
        },
        onCloseClick: () => tour?.destroy(),
        onDestroyed: () => {
          if (!tour) return
          localStorage.setItem(key, 'true')
          document.removeEventListener('keydown', keyDown, true)
          useOnboardingStore.setState({ tour: null })
          tour = null
        },
      })
      tour.setSteps(steps.map(step => typeof step.element === 'string' && step.element.endsWith('-create-btn"]')
        ? { ...step, advanceOn: 'click', advanceDelay: 800 } : step))
      useOnboardingStore.setState({ tour })
      document.addEventListener('keydown', keyDown, true)
      tour.drive()
    }
    const replay = () => {
      window.clearTimeout(timer)
      teardown()
      localStorage.removeItem(key)
      timer = window.setTimeout(start, 0)
    }
    useOnboardingStore.setState({ replay })
    if (localStorage.getItem(key) !== 'true') timer = window.setTimeout(start, 1000)
    return () => {
      window.clearTimeout(timer)
      teardown()
      useOnboardingStore.setState({ replay: null })
    }
  }, [id, role, area, simple, blocked, t])
  return null
}

export function replayOnboarding() {
  useOnboardingStore.getState().replay?.()
}
