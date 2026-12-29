import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useClipboard } from '../useClipboard'
import { useAppStore } from '@/stores/app'

vi.mock('i18next', () => ({ default: { t: (key: string) => key } }))

// legacy useClipboard contract: only nonempty copies succeed; Clipboard API failure
// falls back to an ephemeral textarea; both failures toast and leave no DOM trace.
const writeText = vi.fn()
beforeEach(() => {
  vi.useFakeTimers()
  useAppStore.setState(useAppStore.getInitialState(), true)
  writeText.mockReset().mockResolvedValue(undefined)
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  Object.defineProperty(document, 'execCommand', { configurable: true, value: vi.fn(() => true) })
})
const messages = () => useAppStore.getState().toasts.map(toast => toast.message)

describe('clipboard feedback and fallback lifecycle', () => {
  it('copies exact multiline content, shows custom feedback, and clears copied after two seconds', async () => {
    const { result } = renderHook(() => useClipboard())
    expect(result.current.copied).toBe(false)
    await act(async () => { expect(await result.current.copyToClipboard('first\nsecond', 'Copied selection')).toBe(true) })
    expect(writeText).toHaveBeenCalledWith('first\nsecond')
    expect(result.current.copied).toBe(true)
    expect(messages()).toEqual(['Copied selection'])
    act(() => { vi.advanceTimersByTime(1999) })
    expect(result.current.copied).toBe(true)
    act(() => { vi.advanceTimersByTime(1) })
    expect(result.current.copied).toBe(false)
  })

  it('uses the default translated feedback when no custom message is supplied', async () => {
    const { result } = renderHook(() => useClipboard())
    await act(async () => { await result.current.copyToClipboard('value') })
    expect(messages()).toEqual(['common.copiedToClipboard'])
  })

  it('rejects empty text without copying, toasting, or changing copied state', async () => {
    const { result } = renderHook(() => useClipboard())
    await act(async () => { expect(await result.current.copyToClipboard('')).toBe(false) })
    expect(writeText).not.toHaveBeenCalled()
    expect(document.execCommand).not.toHaveBeenCalled()
    expect(messages()).toEqual([])
    expect(result.current.copied).toBe(false)
  })

  it('falls back after API rejection and removes the temporary textarea', async () => {
    writeText.mockRejectedValue(new Error('denied'))
    let selected = ''
    vi.mocked(document.execCommand).mockImplementation(() => {
      const textarea = document.querySelector('textarea')!
      selected = textarea.value
      expect(textarea.readOnly).toBe(true)
      return true
    })
    const { result } = renderHook(() => useClipboard())
    await act(async () => { expect(await result.current.copyToClipboard('fallback\ntext')).toBe(true) })
    expect(document.execCommand).toHaveBeenCalledWith('copy')
    expect(selected).toBe('fallback\ntext')
    expect(document.querySelector('textarea')).toBeNull()
    expect(result.current.copied).toBe(true)
  })

  it('uses fallback without touching the Clipboard API in insecure contexts', async () => {
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false })
    const { result } = renderHook(() => useClipboard())
    await act(async () => { expect(await result.current.copyToClipboard('insecure')).toBe(true) })
    expect(writeText).not.toHaveBeenCalled()
    expect(document.execCommand).toHaveBeenCalledWith('copy')
    expect(document.querySelector('textarea')).toBeNull()
  })

  it.each([false, true])('reports thrown fallback failure and cleans up (secure=%s)', async secure => {
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: secure })
    writeText.mockRejectedValue(new Error('Clipboard denied'))
    vi.mocked(document.execCommand).mockImplementation(() => { throw new DOMException('denied', 'NotAllowedError') })
    const { result } = renderHook(() => useClipboard())
    await act(async () => { expect(await result.current.copyToClipboard('text')).toBe(false) })
    expect(result.current.copied).toBe(false)
    expect(messages()).toEqual(['common.copyFailed'])
    expect(document.querySelector('textarea')).toBeNull()
  })
})
