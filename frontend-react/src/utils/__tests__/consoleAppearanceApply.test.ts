import { afterEach, expect, it, vi } from 'vitest'
import { defaultConsoleAppearance } from '@/types/appearance'
import { applyConsoleAppearance } from '../consoleAppearanceApply'
import { consoleCardAlpha } from '../consoleAppearanceState'

// OpenSpec 3.10 and Vue useConsoleAppearance.spec.ts. Check both primary gradients,
// out-of-range masks, invalid settings and asynchronous failure/replacement.
// A failed or superseded image must never paint over the current canvas.
const root = document.documentElement
const css = (property: string) => root.style.getPropertyValue('--console-' + property)
afterEach(() => {
  applyConsoleAppearance(defaultConsoleAppearance())
  vi.unstubAllGlobals()
})

it('keeps foregrounds opaque and chooses opposite text on fully transparent cards', () => {
  applyConsoleAppearance({ ...defaultConsoleAppearance(), card_transparency: 100, accent_color: '#000000' })
  expect(css('primary-foreground')).toBe('#000000')
  expect(css('primary-dark-foreground')).toBe('#ffffff')
  expect(css('primary-end')).toBe('82 82 82')
  expect(css('primary-dark-end')).toBe('0 0 0')
  expect(root.hasAttribute('data-console-transparent-cards')).toBe(true)
  expect(consoleCardAlpha.value).toBe(0)
})

it('clamps masks independently and restores defaults for invalid inputs', () => {
  applyConsoleAppearance({ ...defaultConsoleAppearance(), light_mask: -1, dark_mask: 123, card_transparency: 45 })
  expect(css('light-mask-alpha')).toBe('0')
  expect(css('dark-mask-alpha')).toBe('1')
  expect(css('card-alpha')).toBe('0.55')
  applyConsoleAppearance({ ...defaultConsoleAppearance(), light_mask: NaN, dark_mask: Infinity, card_transparency: NaN, accent_color: 'bad' })
  expect(css('light-mask-alpha')).toBe('0.3')
  expect(css('dark-mask-alpha')).toBe('0.48')
  expect(css('card-alpha')).toBe('1')
  expect(css('accent-500')).toBe('20 184 166')
  expect(root.hasAttribute('data-console-transparent-cards')).toBe(false)
})

it('only activates loaded backgrounds, rejects stale completions and clears on error', () => {
  const images: HTMLImageElement[] = []
  vi.stubGlobal('Image', class {
    constructor() {
      const img = document.createElement('img')
      images.push(img)
      return img
    }
  })
  const apply = (key: string) => applyConsoleAppearance({ ...defaultConsoleAppearance(), background_url: '/api/v1/settings/console-background/' + key.repeat(64) })
  apply('a')
  expect(root.hasAttribute('data-console-background')).toBe(false)
  apply('b')
  images[1]!.dispatchEvent(new Event('load'))
  images[0]!.dispatchEvent(new Event('load'))
  expect(css('custom-background-image')).toContain('b'.repeat(64))
  expect(root.hasAttribute('data-console-background')).toBe(true)
  apply('c')
  images[2]!.dispatchEvent(new Event('error'))
  expect(root.hasAttribute('data-console-background')).toBe(false)
  expect(css('custom-background-image')).toBe('')
  applyConsoleAppearance({ ...defaultConsoleAppearance(), background_url: 'https://example.test/image' })
  expect(images).toHaveLength(3)
})
