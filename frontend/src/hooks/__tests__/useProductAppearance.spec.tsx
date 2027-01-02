import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useProductAppearance } from '@/hooks/useProductAppearance'

function ThemeOwner({ active = true }: { active?: boolean }) {
  useProductAppearance(() => active)
  return null
}

afterEach(() => {
  document.documentElement.removeAttribute('data-product-ui')
})

describe('public and user presentation ownership', () => {
  it('keeps portals themed during overlapping layouts and restores admin appearance', async () => {
    const first = render(<ThemeOwner active />)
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

      const inactive = render(<ThemeOwner active={false} />)
      try {
        expect(document.documentElement.hasAttribute('data-product-ui')).toBe(false)
      } finally {
        inactive.unmount()
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
      }
      expect(document.documentElement.hasAttribute('data-product-ui')).toBe(false)
    } finally {
      first.unmount(); second.unmount(); portal.remove()
    }
  })
})
