import type { ReactNode } from 'react'
import { vi } from 'vitest'
import { initI18n } from '@/i18n'
import { useAppStore } from '@/stores/app'

let initialized: Promise<void> | undefined
export async function renderWithLocale(ui: ReactNode, route = '/') {
  initialized ||= initI18n()
  await initialized
  const { act, render } = await import('@testing-library/react')
  const { MemoryRouter } = await import('react-router-dom')
  const view = render(<MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>)
  await act(async () => { await Promise.resolve() })
  return view
}

export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

export function toastSpy() { return vi.spyOn(useAppStore.getState(), 'showToast') }
