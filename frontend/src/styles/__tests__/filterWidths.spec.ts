import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import postcss from 'postcss'

// The stylesheets that own the filter contract, in the application's import order.
const files = ['console.css', 'surfaces.css', 'tables.css', 'tableHeaders.css', 'workspace.css', 'product.css']
const stylesheet = postcss.parse(files
  .map(file => readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', file), 'utf8'))
  .join('\n'))

const CONTROLS = ['.input', '.select-trigger', '.date-picker-trigger', '.date-time-picker', '.date-picker-input']

interface Declaration {
  selector: string
  prop: string
  value: string
}

function declarations(predicate: (selector: string) => boolean): Declaration[] {
  const found: Declaration[] = []
  stylesheet.walkRules(rule => {
    if (!rule.selectors.some(predicate)) return
    rule.walkDecls(declaration => {
      found.push({ selector: rule.selector, prop: declaration.prop, value: declaration.value })
    })
  })
  return found
}

function rootToken(token: string): string | undefined {
  let value: string | undefined
  stylesheet.walkDecls(declaration => {
    if (declaration.prop === token && declaration.parent?.selector?.includes(':root')) {
      value = declaration.value
    }
  })
  return value
}

/** Declarations from rules that live inside the given media query. */
function insideMedia(query: string): Declaration[] {
  const found: Declaration[] = []
  stylesheet.walkAtRules('media', atRule => {
    if (!atRule.params.includes(query)) return
    atRule.walkRules(rule => {
      rule.walkDecls(declaration => {
        found.push({ selector: rule.selector, prop: declaration.prop, value: declaration.value })
      })
    })
  })
  return found
}

const desktop = insideMedia('min-width: 1024px')
const narrow = insideMedia('max-width: 1023px')
const all = declarations(() => true)

const find = (list: Declaration[], selector: string, prop: string) =>
  list.find(entry => entry.selector === selector && entry.prop === prop)

describe('data-table filter widths', () => {
  // User audit: search boxes and selects share one compact width (the old
  // 200/240px pair left large blanks after short labels such as 全部平台).
  it('declares one compact width shared by search and select controls', () => {
    expect(rootToken('--filter-control-width')).toBe('144px')
    expect(rootToken('--filter-search-width')).toBe('var(--filter-control-width)')
    expect(rootToken('--filter-date-width')).toBe('184px')
    expect(rootToken('--filter-gap')).toBe('8px')
  })

  it('keeps every filter control at its shared width beside an inline label', () => {
    expect(find(all, '.filter-field > div:not(.absolute)', 'flex')?.value).toBe('1 1 var(--filter-control-width)')
    expect(find(all, '.filter-field--search > div:not(.absolute)', 'flex-basis')?.value).toBe('var(--filter-search-width)')
    // Date ranges are the only wider sibling: they show two dates.
    expect(find(all, '.filter-field--date > div:not(.absolute)', 'flex-basis')?.value).toBe('var(--filter-date-width)')
  })

  it('keeps the label and its colon on the same line as the control', () => {
    expect(find(all, '.filter-field', 'flex-direction')?.value).toBe('row')
    expect(find(all, '.filter-field', 'align-items')?.value).toBe('center')
    expect(find(all, '.filter-field > .input-label', 'margin-bottom')?.value).toBe('0')
    expect(find(all, '.filter-field > .input-label', 'white-space')?.value).toBe('nowrap')
    expect(find(all, '.filter-field > .input-label::after', 'content')?.value).toBe("':'")
  })

  it('fills the field with the control instead of letting the field follow content', () => {
    // A select wrapper in a flex row otherwise takes its max-content width,
    // which is the longest option label.
    const selector = `.filter-field :where(${CONTROLS.join(', ')})`
    expect(find(desktop, selector, 'width')?.value).toBe('100%')
  })

  it('lays the row out as one non-wrapping flex row with a shared gap', () => {
    expect(find(all, '.filter-bar', 'display')?.value).toBe('flex')
    expect(find(all, '.filter-bar', 'flex-wrap')?.value).toBe('nowrap')
    expect(find(all, '.filter-bar', 'gap')?.value).toBe('var(--filter-gap)')
    expect(find(all, '.filter-field', 'display')?.value).toBe('flex')
    expect(find(all, '.filter-field', 'min-width')?.value).toBe('0')
  })

  it('stacks full-width controls on narrow screens', () => {
    expect(find(narrow, '.filter-field', 'width')?.value).toBe('100%')
    expect(narrow.some(entry => entry.selector === '.filter-field' && entry.value === 'var(--filter-control-width)')).toBe(false)
  })

  it('never applies the field width outside a filter field', () => {
    // Forms, dialogs and settings pages keep their own control sizing.
    const sizedRules = all.filter(entry => ['flex', 'flex-basis', 'width'].includes(entry.prop) && [
      'var(--filter-control-width)', 'var(--filter-search-width)', 'var(--filter-date-width)',
    ].some(token => entry.value.includes(token)))
    expect(sizedRules.length).toBeGreaterThan(0)
    for (const entry of sizedRules) {
      expect(entry.selector.split(',').every(selector => selector.trim().startsWith('.filter-field')), entry.selector).toBe(true)
    }
  })

  it('keeps the expanded select menu no narrower than the unified control', () => {
    const componentPath = resolve(dirname(fileURLToPath(import.meta.url)), '../../components/common/overlay.tsx')
    const source = readFileSync(componentPath, 'utf8')
    const control = Number.parseFloat(rootToken('--filter-control-width') ?? '')
    expect(Number.isFinite(control)).toBe(true)
    // The shared floating panel is content-sized, floored at the trigger width
    // and capped so one long label cannot stretch it across the viewport.
    const floor = Number(/minWidth = (\d+)/.exec(source)?.[1])
    const cap = Number(/maxWidth = (\d+)/.exec(source)?.[1])
    expect(floor).toBeGreaterThanOrEqual(control)
    expect(cap).toBe(480)
    expect(source).toContain('const naturalWidth = minWidth === 0 ? Math.max(panel.scrollWidth, panel.offsetWidth) : anchorRect.width')
    expect(source).toContain('Math.min(maxWidth, Math.max(minWidth, naturalWidth))')
    expect(source).toContain('Math.min(preferredWidth, Math.max(0, right - leftInset))')
  })
})
