import { describe, expect, it } from 'vitest'
import en from '../locales/en'
import zh from '../locales/zh'

function paths(value: unknown, prefix = ''): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [prefix]
  return Object.entries(value).flatMap(([key, child]) => paths(child, prefix ? `${prefix}.${key}` : key))
}

describe('locale key parity', () => {
  it('keeps English and Chinese key sets identical and non-empty', () => {
    const english = paths(en).sort()
    const chinese = paths(zh).sort()
    expect(chinese).toEqual(english)
    expect(english.length).toBeGreaterThan(1000)
  })
})
