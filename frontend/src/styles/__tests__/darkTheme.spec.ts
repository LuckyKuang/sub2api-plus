import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import postcss from 'postcss'
import type { Root } from 'postcss'

const stylesDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const parseSheet = (file: string): Root => postcss.parse(readFileSync(resolve(stylesDir, file), 'utf8'))

const normalize = (selector: string) => selector.replace(/\s+/g, ' ').trim()

function declarationsOf(root: Root, selector: string): Map<string, string> {
  const output = new Map<string, string>()
  root.walkRules(rule => {
    if (normalize(rule.selector) !== normalize(selector)) return
    rule.walkDecls(decl => { output.set(decl.prop, decl.value.trim()) })
  })
  return output
}

// Requirement: the dark theme uses WorkBuddy-style neutral surfaces so both
// consoles and body-portalled layers read as one flat palette.
describe('neutral dark palette', () => {
  it('defines the WorkBuddy-style dark surfaces in console.css', () => {
    const dark = declarationsOf(parseSheet('console.css'), '.dark')
    expect(dark.get('--console-canvas')).toBe('#1f1f1f')
    expect(dark.get('--surface-solid')).toBe('rgb(36 36 36 / var(--console-card-alpha, 1))')
    expect(dark.get('--surface-soft')).toBe('rgb(41 41 41 / var(--console-card-alpha, 1))')
    expect(dark.get('--surface-hover')).toBe('rgb(46 46 46 / var(--console-card-alpha, 1))')
    expect(dark.get('--surface-panel')).toBe('rgb(36 36 36 / 97%)')
    expect(dark.get('--surface-text')).toBe('#ffffff')
    expect(dark.get('--surface-muted')).toBe('#a6a6a6')
    expect(dark.get('--surface-edge')).toBe('rgb(255 255 255 / 14%)')
    expect(dark.get('--surface-edge-strong')).toBe('rgb(255 255 255 / 22%)')
    expect(dark.get('--console-control-edge')).toBe('rgb(255 255 255 / 16%)')
    expect(dark.get('--console-control-hover-edge')).toBe('rgb(255 255 255 / 28%)')
    expect(dark.get('--surface-overlay')).toBe('rgb(0 0 0 / 62%)')
    expect(dark.get('--console-background-mask')).toBe('rgb(31 31 31 / var(--console-dark-mask-alpha, 0.48))')
  })

  it('mirrors the dark palette for body-portalled layers in product.css', () => {
    const dark = declarationsOf(parseSheet('product.css'), ':root.dark[data-product-ui]')
    expect(dark.get('--console-canvas')).toBe('#1f1f1f')
    expect(dark.get('--surface-solid')).toBe('rgb(36 36 36 / var(--console-card-alpha, 1))')
    expect(dark.get('--surface-soft')).toBe('rgb(41 41 41 / var(--console-card-alpha, 1))')
    expect(dark.get('--surface-panel')).toBe('rgb(36 36 36 / 97%)')
    expect(dark.get('--surface-text')).toBe('#ffffff')
    expect(dark.get('--surface-muted')).toBe('#a6a6a6')
    expect(dark.get('--surface-edge')).toBe('rgb(255 255 255 / 14%)')
    expect(dark.get('--surface-edge-strong')).toBe('rgb(255 255 255 / 22%)')
    expect(dark.get('--console-control-edge')).toBe('rgb(255 255 255 / 16%)')
    expect(dark.get('--console-background-mask')).toBe('rgb(31 31 31 / var(--console-dark-mask-alpha, .48))')
  })

  it('keeps the dark Tailwind color scale neutral', () => {
    const scale = new Map<string, string>()
    const root = postcss.parse(readFileSync(resolve(stylesDir, '../style.css'), 'utf8'))
    root.walkAtRules('theme', atRule => {
      atRule.walkDecls(decl => {
        if (decl.prop.startsWith('--color-dark-')) scale.set(decl.prop, decl.value.trim())
      })
    })
    expect(Object.fromEntries(scale)).toEqual({
      '--color-dark-50': '#ffffff',
      '--color-dark-100': '#f2f2f2',
      '--color-dark-200': '#d9d9d9',
      '--color-dark-300': '#bfbfbf',
      '--color-dark-400': '#a6a6a6',
      '--color-dark-500': '#8a8a8a',
      '--color-dark-600': '#3a3a3a',
      '--color-dark-700': '#2e2e2e',
      '--color-dark-800': '#292929',
      '--color-dark-900': '#242424',
      '--color-dark-950': '#1f1f1f',
    })
  })
})

// Requirement: selected text stays readable in dark mode regardless of the
// configured accent, including elements that paint text with a fill color.
describe('dark text selection', () => {
  it('paints white text over a 40% accent highlight and keeps light selection unchanged', () => {
    const root = parseSheet('tailwind-base.css')
    const light = declarationsOf(root, '::selection')
    let lightApply = ''
    root.walkRules(rule => {
      if (normalize(rule.selector) !== '::selection') return
      rule.walkAtRules('apply', atRule => { lightApply = atRule.params })
    })
    expect(lightApply).toBe('bg-primary-500/20 text-primary-900')
    expect(light.has('color')).toBe(false)

    const dark = declarationsOf(root, ':root.dark ::selection, :root.dark::selection')
    expect(dark.get('background-color')).toBe('rgb(var(--console-accent-500, 79 70 229) / 40%)')
    expect(dark.get('color')).toBe('#ffffff')
    expect(dark.get('-webkit-text-fill-color')).toBe('#ffffff')
  })

  it('keeps focus ring offsets and the custom background image in dark mode', () => {
    const base = declarationsOf(parseSheet('tailwind-base.css'), '.dark')
    expect(base.get('--tw-ring-offset-color')).toBe('#1f1f1f')

    const consoleRoot = parseSheet('console.css')
    expect(declarationsOf(consoleRoot, ':root[data-console-background] .app-layout::before').get('background-image'))
      .toContain('var(--console-custom-background-image)')
    expect(declarationsOf(consoleRoot, ':root.dark[data-console-background] .app-layout::before').size).toBe(0)
    const productRoot = parseSheet('product.css')
    expect(declarationsOf(productRoot, ':root[data-console-background] :is(.auth-layout, .home-page)').get('background-image'))
      .toContain('var(--console-custom-background-image)')
    expect(declarationsOf(productRoot, ':root.dark[data-console-background] :is(.auth-layout, .home-page)').size).toBe(0)
  })
})
