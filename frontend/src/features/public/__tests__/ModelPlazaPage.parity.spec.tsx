import { act, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModelPlazaResponse } from '@/api/modelPlaza'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import ModelPlazaPage from '../ModelPlazaPage'

const mocks = vi.hoisted(() => ({ getModelPlaza: vi.fn() }))
vi.mock('@/api/modelPlaza', () => ({ getModelPlaza: mocks.getModelPlaza }))
vi.mock('@/components/modelPlaza/PlazaNavBar', () => ({
  default: () => <nav data-testid="plaza-navbar">nav</nav>,
}))
vi.mock('@/components/modelPlaza/ModelPlazaContent', () => ({
  default: (props: { response: ModelPlazaResponse | null; loading: boolean; error: boolean; layout: string; embedded?: boolean }) => (
    <div data-testid="plaza-content"
      data-description={props.response?.description ?? ''}
      data-loading={String(props.loading)}
      data-error={String(props.error)}
      data-layout={props.layout}
      data-embedded={String(!!props.embedded)} />
  ),
}))

const fetchPublicSettings = vi.fn()
function response(description: string): ModelPlazaResponse {
  return { description, groups: [] }
}
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
function mountPlaza(route = '/model-plaza') {
  return render(<MemoryRouter initialEntries={[route]}><ModelPlazaPage /></MemoryRouter>)
}
function localeRefresh() {
  window.dispatchEvent(new Event('sub2api:locale-changed'))
}

beforeEach(() => {
  mocks.getModelPlaza.mockReset()
  fetchPublicSettings.mockReset().mockResolvedValue(undefined)
  useAuthStore.setState({ isAuthenticated: false })
  useAppStore.setState({ cachedPublicSettings: { model_plaza_layout: 'card' } as never, fetchPublicSettings })
})

describe('ModelPlazaView', () => {
  it('loads public settings and renders the anonymous standalone plaza', async () => {
    mocks.getModelPlaza.mockResolvedValue(response('public'))
    mountPlaza()
    await waitFor(() => expect(screen.getByTestId('plaza-content').getAttribute('data-loading')).toBe('false'))

    expect(fetchPublicSettings).toHaveBeenCalledOnce()
    expect(mocks.getModelPlaza).toHaveBeenCalledOnce()
    expect(screen.getByTestId('plaza-navbar')).toBeInTheDocument()
    const content = screen.getByTestId('plaza-content')
    expect(content).toHaveAttribute('data-description', 'public')
    expect(content).toHaveAttribute('data-error', 'false')
    expect(content).toHaveAttribute('data-layout', 'card')
    expect(content).toHaveAttribute('data-embedded', 'false')
  })

  it('does not trust embedded=1 for an anonymous forwarded link', async () => {
    mocks.getModelPlaza.mockResolvedValue(response('anonymous'))
    mountPlaza('/model-plaza?embedded=1')
    await waitFor(() => expect(screen.getByTestId('plaza-content').getAttribute('data-description')).toBe('anonymous'))

    expect(screen.getByTestId('plaza-navbar')).toBeInTheDocument()
    expect(screen.getByTestId('plaza-content')).toHaveAttribute('data-embedded', 'false')
  })

  it('shows failure and clears it when a locale refresh succeeds', async () => {
    mocks.getModelPlaza.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(response('recovered'))
    mountPlaza()
    await waitFor(() => expect(screen.getByTestId('plaza-content').getAttribute('data-error')).toBe('true'))

    act(() => localeRefresh())
    await waitFor(() => expect(screen.getByTestId('plaza-content').getAttribute('data-description')).toBe('recovered'))
    const content = screen.getByTestId('plaza-content')
    expect(content).toHaveAttribute('data-loading', 'false')
    expect(content).toHaveAttribute('data-error', 'false')
  })

  it('ignores a stale failure without replacing the newest data or loading state', async () => {
    const first = deferred<ModelPlazaResponse>()
    const second = deferred<ModelPlazaResponse>()
    mocks.getModelPlaza.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    mountPlaza()
    act(() => localeRefresh())

    await act(async () => { second.resolve(response('new')) })
    await waitFor(() => expect(screen.getByTestId('plaza-content').getAttribute('data-description')).toBe('new'))
    await act(async () => { first.reject(new Error('stale')) })
    const content = screen.getByTestId('plaza-content')
    expect(content).toHaveAttribute('data-description', 'new')
    expect(content).toHaveAttribute('data-loading', 'false')
    expect(content).toHaveAttribute('data-error', 'false')
  })
})
