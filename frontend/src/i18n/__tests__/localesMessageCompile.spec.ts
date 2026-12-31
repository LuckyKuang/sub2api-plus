import { describe, expect, it } from 'vitest'

import { pluralCompatible } from '../index'
import en from '../locales/en'
import zh from '../locales/zh'

// Messages use i18next single-brace interpolation configured in ../index.ts.
// Every brace must be a placeholder ({name} or {0}) or a legacy literal escape
// ({'@'}, {'{'} or {'}'}) normalized by pluralCompatible; anything else would
// leak into the rendered text or be misread as a placeholder.
const placeholder = /\{([a-zA-Z_][a-zA-Z0-9_]*|\d+)\}/g
const literalEscape = /\{'[@{}]'\}/g

function parameters(message: string): string[] {
  const values = new Set<string>()
  for (const match of message.matchAll(placeholder)) {
    const key = match[1]
    values.add(/^\d+$/.test(key) ? `list:${key}` : `named:${key}`)
  }
  return [...values].sort()
}

function parameterMismatches(english: unknown, chinese: unknown, path = ''): string[] {
  if (typeof english === 'string' && typeof chinese === 'string') {
    return JSON.stringify(parameters(english)) === JSON.stringify(parameters(chinese)) ? [] : [path]
  }
  if (!english || typeof english !== 'object' || !chinese || typeof chinese !== 'object') return []
  return Object.entries(english).flatMap(([key, value]) =>
    parameterMismatches(value, (chinese as Record<string, unknown>)[key], path ? `${path}.${key}` : key)
  )
}

function braceErrors(node: unknown, path: string, out: string[]): void {
  if (typeof node === 'string') {
    if (/[{}]/.test(node.replace(placeholder, '').replace(literalEscape, ''))) {
      out.push(`${path}: unescaped brace`)
    }
    return
  }
  if (Array.isArray(node)) {
    node.forEach((item, index) => braceErrors(item, `${path}[${index}]`, out))
    return
  }
  if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      braceErrors(value, path ? `${path}.${key}` : key, out)
    }
  }
}

describe('locale messages', () => {
  it('uses the same interpolation parameters in English and Chinese', () => {
    expect(parameterMismatches(en, zh)).toEqual([])
  })
  it.each([
    ['zh', zh],
    ['en', en]
  ] as const)('%s messages only use valid placeholders or literal escapes', (locale, messages) => {
    const errors: string[] = []
    braceErrors(messages, locale, errors)
    expect(errors).toEqual([])
  })
  it('normalizes legacy literal brace escapes', () => {
    expect(pluralCompatible({ hint: "Use {'{'}name{'}'} at {'@'}host" })).toEqual({ hint: 'Use {name} at @host' })
  })
})
