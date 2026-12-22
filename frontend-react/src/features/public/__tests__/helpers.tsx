import type { ReactNode } from 'react'
import { initI18n } from '@/i18n'
import { render } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

let initialized: Promise<void> | undefined
export async function renderPage(ui: ReactNode, route = '/') {
  initialized ||= initI18n()
  await initialized
  return render(<MemoryRouter initialEntries={[route]}><Routes><Route path="/legal/:documentId" element={ui} /><Route path="*" element={ui} /></Routes></MemoryRouter>)
}

export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
