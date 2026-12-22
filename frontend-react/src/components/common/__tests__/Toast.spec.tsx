import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/stores/app'
import { ToastProvider } from '../Toast'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: () => 'Close' }) }))

// All severity cards share layout. Long failures must wrap on mobile. Manual
// dismissal must not cancel siblings, zero duration means no timer, and omitted duration uses the severity default.
describe('toast cards', () => {
  const cards = () => Array.from(document.querySelectorAll<HTMLElement>('.toast-card'))
  const show = useAppStore.getState().showToast
  const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../toast.css'), 'utf8')
  const rule = (selector: string) => css.split(selector + ' {')[1].split('}')[0]
  beforeEach(() => {
    vi.useFakeTimers()
    render(<ToastProvider><span /></ToastProvider>)
  })
  afterEach(() => { vi.useRealTimers() })

  it('renders all severities with the same card structure and preserves polite announcements', () => {
    const types = ['success', 'error', 'warning', 'info'] as const
    act(() => { for (const type of types) show(type, type + ' message', 4000) })
    expect(cards().map(card => card.dataset.toastType)).toEqual(types)
    expect(new Set(cards().map(card => card.className)).size).toBe(1)
    expect(cards().every(card => card.querySelector('.toast-icon') && card.querySelector('.toast-progress-track'))).toBe(true)
    expect(cards().some(card => card.className.includes('border-l-'))).toBe(false)
    expect(document.querySelector('[aria-live="polite"]')).toHaveAttribute('aria-atomic', 'true')
    expect(rule('.toast-card')).toContain('border-radius: var(--surface-radius)')
    expect(rule('.toast-card')).toContain('background-color: var(--surface-panel)')
    expect(rule('.toast-card')).toContain('color: var(--surface-text)')
    for (const selector of ['.toast-icon', '.toast-close']) expect(rule(selector)).toContain('border-radius: var(--surface-radius-control)')
    for (const prop of ['height', 'width']) expect(rule('.toast-icon')).toContain(prop + ': 36px')
    for (const decl of ['left: 16px', 'right: 16px', 'height: 3px', 'border-radius: 9999px']) expect(rule('.toast-progress-track')).toContain(decl)
  })
  it('keeps long business messages and titles complete and wraps them inside a phone-sized card', () => {
    const long = 'Request failed\n' + 'unbroken'.repeat(60)
    act(() => { show('error', long, 0, { title: 'Connection details' }) })
    expect(screen.getByText('Connection details')).toHaveClass('toast-title')
    expect(cards()[0].querySelector('.toast-message')?.textContent).toBe(long)
    for (const decl of ['top: var(--shell-inset-top', 'width: min(376px, calc(100vw - 24px))', 'right: max(var(--shell-gutter, 12px)', 'safe-area-inset-left']) expect(rule('.toast-stack')).toContain(decl)
    for (const decl of ['overflow-wrap: anywhere', 'white-space: pre-line', 'color: inherit']) expect(rule('.toast-title, .toast-message')).toContain(decl)
    expect(cards()[0].querySelector('.toast-progress-track')).toBeNull()
  })
  it('closes only the selected notification and preserves the other notifications and their timers', () => {
    act(() => { show('info', 'Persistent', 0); show('warning', 'Timed', 2000) })
    expect(cards()[1].querySelector('.toast-progress')).toHaveStyle({ animationDuration: '2000ms' })
    const close = within(cards()[0]).getByRole('button', { name: 'Close' })
    expect(close).toHaveAttribute('type', 'button')
    fireEvent.click(close)
    expect(cards().map(card => card.textContent)).toEqual(['Timed'])
    act(() => { vi.advanceTimersByTime(1999) })
    expect(screen.getByText('Timed')).toBeVisible()
    act(() => { vi.advanceTimersByTime(1) })
    expect(cards()).toHaveLength(0)
    expect(useAppStore.getState().toasts).toHaveLength(0)
  })
  it('uses the severity default when duration is omitted', () => {
    act(() => { show('success', 'Default success'); show('warning', 'Default warning') })
    expect(cards()[0].querySelector('.toast-progress')).toHaveStyle({ animationDuration: '3000ms' })
    expect(cards()[1].querySelector('.toast-progress')).toHaveStyle({ animationDuration: '4000ms' })
    act(() => { vi.advanceTimersByTime(3000) })
    expect(cards()).toHaveLength(1)
    act(() => { vi.advanceTimersByTime(1000) })
    expect(cards()).toHaveLength(0)
  })
  it('retains notifications with zero duration until explicitly dismissed', () => {
    act(() => { show('error', 'Persistent', 0); vi.advanceTimersByTime(60000) })
    expect(cards()).toHaveLength(1)
    expect(cards()[0].querySelector('.toast-progress-track')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(cards()).toHaveLength(0)
  })
})
