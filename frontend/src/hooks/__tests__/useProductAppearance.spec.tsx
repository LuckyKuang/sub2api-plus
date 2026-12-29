/* eslint-disable react-hooks/rules-of-hooks */
import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useSetup, ref } from '@/lib/compatRuntime'
import { useProductAppearance } from '@/lib/compatServices'

function ThemeOwner({ active }: { active?: { value: boolean } }) {
  useSetup(() => {
    useProductAppearance(active ? () => active.value : undefined)
    return {}
  })
  return null
}

afterEach(() => {
  document.documentElement.removeAttribute('data-product-ui')
})

describe('public and user presentation ownership', () => {
  it('keeps portals themed during overlapping layouts and restores admin appearance', async () => {
    const user = ref(true)
    const first = render(<ThemeOwner active={user} />)
    const second = render(<ThemeOwner />)
    const portal = document.createElement('div')
    document.body.append(portal)
    try {
      expect(portal.closest('html')?.hasAttribute('data-product-ui')).toBe(true)
      first.unmount()
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
      expect(document.documentElement.hasAttribute('data-product-ui')).toBe(true)
      second.unmount()
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
      expect(document.documentElement.hasAttribute('data-product-ui')).toBe(false)

      const layout = render(<ThemeOwner active={user} />)
      try {
        user.value = false
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
        expect(document.documentElement.hasAttribute('data-product-ui')).toBe(false)
        user.value = true
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
        expect(document.documentElement.hasAttribute('data-product-ui')).toBe(true)
      } finally {
        layout.unmount()
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
      }
      expect(document.documentElement.hasAttribute('data-product-ui')).toBe(false)
    } finally {
      first.unmount(); second.unmount(); portal.remove()
    }
  })
})
