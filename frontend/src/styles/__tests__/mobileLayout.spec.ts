import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import postcss, { type Rule } from 'postcss'
import { describe, expect, it } from 'vitest'

const dir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (...files: string[]) => postcss.parse(files.map(file => readFileSync(resolve(dir, file), 'utf8')).join('\n'))

function matchingRules(root: postcss.Root, selector: string, media?: string): Rule[] {
  const found: Rule[] = []
  root.walkRules(rule => {
    if (!rule.selectors?.includes(selector)) return
    if (media === undefined) {
      let parent = rule.parent
      while (parent) {
        if (parent.type === 'atrule' && parent.name === 'media') return
        parent = parent.parent
      }
    } else {
      const parent = rule.parent
      if (!parent || parent.type !== 'atrule' || parent.name !== 'media' || parent.params !== media) return
    }
    found.push(rule)
  })
  return found
}

function declaration(root: postcss.Root, selector: string, property: string, media?: string): string | undefined {
  const values: string[] = []
  for (const rule of matchingRules(root, selector, media)) {
    rule.walkDecls(property, decl => values.push(decl.value))
  }
  return values.at(-1)
}

// Phones: the user console scrolls above the fixed bottom nav, the drawer starts
// with the brand card and keeps its version panel inside the viewport, toolbar
// popovers dock as sheets, record cards wrap truncated values and entrance
// transforms do not trap fixed overlays.
describe('mobile layout contracts', () => {
  const consoleCss = read('console.css')
  const motionCss = read('motion.css')
  const workspaceCss = read('workspace.css')
  const tableLayoutCss = read('../components/layout/TablePageLayout.css')
  const dataTableCss = read('../components/common/DataTable.css')

  it('user portal scrolls inside the main column above the bottom navigation', () => {
    const phone = '(max-width: 767px)'
    expect(declaration(consoleCss, '.app-layout:has(.mobile-bottom-nav)', 'height', phone)).toBe('100dvh')
    expect(declaration(consoleCss, '.app-layout:has(.mobile-bottom-nav)', 'overflow', phone)).toBe('hidden')
    expect(declaration(consoleCss, '.app-layout:has(.mobile-bottom-nav) .app-header', 'position', phone)).toBe('relative')
    expect(declaration(consoleCss, '.app-layout:has(.mobile-bottom-nav) .app-main', 'overflow-y', phone)).toBe('auto')
    expect(declaration(consoleCss, '.app-layout:has(.mobile-bottom-nav) .app-page .pagination-card', 'position', phone)).toBe('static')
  })

  it('drawer cards stay opaque and the version panel extends into the viewport', () => {
    const tablet = '(max-width: 1023px)'
    expect(declaration(consoleCss, '.sidebar .sidebar-header', 'background-color', tablet)).toBe('var(--surface-panel)')
    expect(declaration(consoleCss, '.sidebar .sidebar-panel', 'background-color', tablet)).toBe('var(--surface-panel)')
    expect(declaration(consoleCss, '.sidebar', 'overflow', tablet)).toBe('visible')
    expect(declaration(consoleCss, '.sidebar .version-dropdown', 'left', tablet)).toBe('-59px')
    expect(declaration(consoleCss, '.sidebar .version-dropdown', 'width', tablet)).toContain('min(320px')
    expect(declaration(consoleCss, '.sidebar .version-dropdown', 'background-color')).toBe('var(--surface-panel)')
  })

  it('phone entrance transforms are disabled so fixed overlays anchor to the viewport', () => {
    const phone = '(max-width: 767px)'
    expect(declaration(motionCss, '.app-layout .app-page > :not([hidden])', 'animation', phone)).toBe('none')
    expect(declaration(motionCss, '.app-page .card-enter', 'animation', phone)).toBe('none')
    expect(declaration(motionCss, '.app-page .page-enter', 'animation', phone)).toBe('none')
  })

  it('phone record cards wrap values that truncate in desktop cells', () => {
    const phone = '(max-width: 767px)'
    expect(declaration(dataTableCss, '.record-cards .truncate', 'white-space', phone)).toBe('normal')
    expect(declaration(dataTableCss, '.record-cards .truncate', 'overflow', phone)).toBe('visible')
    expect(declaration(dataTableCss, '.record-cards .truncate', 'max-width', phone)).toBe('100%')
  })

  it('toolbar popovers dock inside the phone viewport', () => {
    const phone = '(max-width: 767px)'
    const selector = '.app-page [class*="absolute"][class*="right-0"][class*="surface-panel"]'
    expect(declaration(workspaceCss, selector, 'position', phone)).toBe('fixed')
    expect(declaration(workspaceCss, selector, 'left', phone)).toBe('12px')
    expect(declaration(workspaceCss, selector, 'right', phone)).toBe('12px')
    expect(declaration(workspaceCss, selector, 'bottom', phone)).toBe('var(--mobile-sheet-bottom)')
  })

  it('plain record tables stack into labeled cards on phones', () => {
    const phone = '(max-width: 767px)'
    expect(declaration(workspaceCss, '.record-table.record-table-cards thead', 'display', phone)).toBe('none')
    expect(declaration(workspaceCss, '.record-table.record-table-cards tbody', 'display', phone)).toBe('flex')
    expect(declaration(workspaceCss, '.record-table.record-table-cards tbody td', 'display', phone)).toBe('flex')
    expect(declaration(workspaceCss, '.record-table.record-table-cards tbody td[data-primary]', 'order', phone)).toBe('-1')
    expect(declaration(workspaceCss, '.record-table.record-table-cards tbody td[data-actions]', 'justify-content', phone)).toBe('flex-end')
    expect(declaration(workspaceCss, '.record-table.record-table-cards tbody td[colspan]', 'text-align', phone)).toBe('center')
  })

  it('expanded page-owned advanced filters survive the outer mobile filter fold', () => {
    expect(declaration(tableLayoutCss, '.table-page-layout .mobile-filters-collapsed .filter-field', 'display')).toBe('none')
    expect(declaration(tableLayoutCss, '.table-page-layout .mobile-filters-collapsed .audit-filter-advanced .filter-field', 'display')).toBe('flex')
  })
})
