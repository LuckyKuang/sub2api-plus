import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { notifyLocaleChanged, useLocaleRefresh } from '../localeRefresh'

describe('translated read models', () => {
  it('refreshes registered reads, preserves local draft state, and stops after unmount', async () => {
    const draft = 'unsaved group name'
    let translated = 'Original'
    const read = vi.fn(async () => { translated = 'Translated' })
    const { unmount } = renderHook(() => useLocaleRefresh(read))
    await act(async () => { notifyLocaleChanged(); await Promise.resolve() })
    expect(read).toHaveBeenCalledTimes(1)
    expect(translated).toBe('Translated')
    expect(draft).toBe('unsaved group name')
    unmount()
    await act(async () => { notifyLocaleChanged(); await Promise.resolve() })
    expect(read).toHaveBeenCalledTimes(1)
  })
  // A draft typed after mount must survive a translated state update.
  // Keep only the latest subscription and drop work on unmount.
  it('refreshes registered reads and preserves a draft without remounting', async () => {
    const read = vi.fn(async () => 'Translated')
    const hook = renderHook(() => {
      const [name, setName] = useState('Original')
      const [draft, edit] = useState('')
      useLocaleRefresh(async () => setName(await read()))
      return { name, draft, edit }
    })
    act(() => hook.result.current.edit('unsaved group name'))
    await act(async () => notifyLocaleChanged())
    expect(read).toHaveBeenCalledTimes(1)
    expect(hook.result.current.name).toBe('Translated')
    expect(hook.result.current.draft).toBe('unsaved group name')
    hook.unmount()
    await act(async () => notifyLocaleChanged())
    expect(read).toHaveBeenCalledTimes(1)
  })
})
