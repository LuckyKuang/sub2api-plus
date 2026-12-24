import type { ReactNode } from 'react'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { beginSupportTransition, endSupportTransition, setAdminSupportContext } from '@/utils/adminSupportContext'
import { useAdminMutation, useAdminQuery } from '../hooks'

vi.mock('@/i18n', () => ({ getLocale: () => 'en' }))
vi.mock('@/stores/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 99 } }) } }))
vi.mock('@/stores/app', () => ({ useAppStore: Object.assign((selector: (state: { showToast: ReturnType<typeof vi.fn> }) => unknown) => selector({ showToast: vi.fn() }), { getState: () => ({ showToast: vi.fn() }) }) }))

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

beforeEach(() => { setAdminSupportContext(null); endSupportTransition() })
afterEach(() => { cleanup(); setAdminSupportContext(null); endSupportTransition() })

describe('admin mutation safety', () => {
  it('writes normally outside assistance mode and reports success', async () => {
    const write = vi.fn().mockResolvedValue({ ok: true })
    const onSuccess = vi.fn()
    const { result } = renderHook(() => useAdminMutation({ mutate: write, onSuccess, successMessage: 'Saved' }), { wrapper })
    await act(async () => { await result.current.mutateAsync() })
    expect(write).toHaveBeenCalledTimes(1)
    expect(onSuccess).toHaveBeenCalledWith({ ok: true }, undefined)
  })

  it('blocks all writes while a support target is selected', async () => {
    setAdminSupportContext({ userId: 2, actorId: 99 })
    const write = vi.fn()
    const { result } = renderHook(() => useAdminMutation({ mutate: write }), { wrapper })
    await expect(result.current.mutateAsync()).rejects.toThrow(/read-only/i)
    expect(write).not.toHaveBeenCalled()
    expect(result.current.readOnly).toBe(true)
  })

  it('blocks writes during a target transition even before the new context is installed', async () => {
    beginSupportTransition()
    const write = vi.fn()
    const { result } = renderHook(() => useAdminMutation({ mutate: write }), { wrapper })
    await expect(result.current.mutateAsync()).rejects.toThrow(/read-only/i)
    expect(write).not.toHaveBeenCalled()
  })
})

describe('admin late-response safety', () => {
  it('rejects a response after the assistance target changes', async () => {
    setAdminSupportContext({ userId: 2, actorId: 99 })
    const resolvers: Array<(value: string) => void> = []
    const read = vi.fn(() => new Promise<string>(done => { resolvers.push(done) }))
    const { result } = renderHook(() => useAdminQuery(['target-profile'], read), { wrapper })
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1))
    act(() => setAdminSupportContext({ userId: 3, actorId: 99 }))
    await act(async () => { resolvers[0]('user 2 profile') })
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    expect(result.current.data).toBeUndefined()
    expect(result.current.error).toBeNull()
  })

  it('renders a response only for the current target', async () => {
    setAdminSupportContext({ userId: 2, actorId: 99 })
    const { result } = renderHook(() => useAdminQuery(['target-profile'], async () => 'user 2 profile'), { wrapper })
    await waitFor(() => expect(result.current.data).toBe('user 2 profile'))
    act(() => setAdminSupportContext({ userId: 3, actorId: 99 }))
    expect(result.current.data).toBeUndefined()
  })
})
