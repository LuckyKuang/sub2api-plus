import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import postcss from 'postcss'

const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const stylesheet = postcss.parse(readFileSync(resolve(sourceRoot, 'styles/tables.css'), 'utf8'))
const headerStylesheet = postcss.parse(readFileSync(resolve(sourceRoot, 'styles/tableHeaders.css'), 'utf8'))

// Evaluate matching rules against real table structures. State attributes stand
// in for browser hover/focus so jsdom can evaluate the selectors.
function paint(element: Element, pseudo = '', rules = stylesheet) {
  const result = new Map<string, string>()
  rules.walkRules(rule => {
    const matches = rule.selectors.some(original => {
      let selector = original.replace(/:hover/g, '[data-hover]')
      if (pseudo) {
        if (!selector.endsWith(pseudo)) return false
        selector = selector.slice(0, -pseudo.length)
      } else if (selector.includes('::')) return false
      return element.matches(selector)
    })
    if (matches) rule.walkDecls(declaration => { result.set(declaration.prop, declaration.value) })
  })
  return result
}

function table(markup = '<thead><tr><th>User</th><th>Account</th></tr></thead><tbody><tr><td>User</td><td>Account</td></tr><tr><td>User 2</td><td>Account 2</td></tr></tbody>') {
  const container = document.createElement('div')
  container.className = 'record-table-scroll'
  container.innerHTML = `<table class="record-table">${markup}</table>`
  document.body.append(container)
  return container
}

afterEach(() => {
  document.body.replaceChildren()
})

describe('modern record table appearance', () => {
  // Requirement: modern row-based table inside the table card — inset header,
  // hairline separators, no per-row card outlines, no geometry overrides.
  it('renders rows with hairline separators and an inset header', () => {
    const container = table()
    const recordTable = paint(container.querySelector('table')!)
    expect(recordTable.get('border-collapse')).toBe('separate')
    expect(recordTable.get('border-spacing')).toBe('0')
    expect(recordTable.get('--record-row-radius')).toBe('var(--surface-radius-tag)')
    const header = paint(container.querySelector('thead th')!)
    expect(header.get('background-color')).toBe('var(--surface-2, var(--surface-soft))')
    expect(header.get('border-bottom')).toBe('1px solid var(--surface-edge)')
    expect(header.get('border-radius')).toBe('0')
    expect(header.get('box-shadow')).toBe('none')
    for (const cell of container.querySelectorAll('tbody tr:first-child td')) {
      const cellPaint = paint(cell)
      expect(cellPaint.get('background-color')).toBe('transparent')
      expect(cellPaint.get('border-bottom')).toBe('1px solid var(--surface-edge)')
      expect(cellPaint.get('box-shadow')).toBe('none')
    }
    expect(paint(container.querySelector('tbody tr:last-child td')!).get('border-bottom')).toBe('0')
    // No table geometry may be converted to a block/grid or clip menus.
    stylesheet.walkRules(rule => {
      if (!rule.selector.includes('table.record-table') || rule.selector.includes('::')) return
      rule.walkDecls(declaration => {
        expect(['display', 'overflow', 'transform', 'position']).not.toContain(declaration.prop)
      })
    })
  })

  // Hover and selection tint the row and round its ends inside the table.
  it('tints hover and selection with rounded row ends', () => {
    const container = table('<tbody><tr data-hover><td>User</td><td>Account</td></tr><tr class="table-row-selected"><td>User</td><td>Account</td></tr></tbody>')
    const hoverRow = container.querySelector('tr[data-hover]')!
    for (const cell of hoverRow.children) {
      expect(paint(cell).get('background-color')).toBe('var(--record-row-hover)')
    }
    expect(paint(hoverRow.firstElementChild!).get('border-top-left-radius')).toBe('var(--record-row-radius)')
    expect(paint(hoverRow.lastElementChild!).get('border-bottom-right-radius')).toBe('var(--record-row-radius)')
    const selected = container.querySelector('tr.table-row-selected')!
    expect(paint(selected.firstElementChild!).get('background-color')).toBe('var(--record-row-selected)')
    expect(paint(selected.lastElementChild!).get('border-top-right-radius')).toBe('var(--record-row-radius)')
  })

  it('keeps hierarchical parent and leaf rows distinct with stepped fills and indent', () => {
    const container = table('<tbody><tr class="record-row-parent"><td>gpt-image-2</td><td>5</td></tr><tr class="record-row-leaf"><td>admin@example.com</td><td>5</td></tr></tbody>')
    const [parent, leaf] = container.querySelectorAll('tr')
    expect(paint(parent.firstElementChild!).get('background-color')).toBe('var(--surface-soft)')
    expect(paint(leaf.firstElementChild!).get('padding-left')).toBe('30px')
    const recordTable = container.querySelector('table')!
    recordTable.classList.add('record-table-compact')
    expect(paint(recordTable).get('--record-row-radius')).toBe('var(--surface-radius-tag)')
    recordTable.classList.add('record-table-dense')
    expect(paint(recordTable).get('--record-row-radius')).toBe('var(--surface-radius-xs)')
  })

  it('paints rowspan groups without inner separators', () => {
    const container = table('<tbody class="record-group"><tr><td rowspan="2">Channel</td><td>Platform</td></tr><tr><td>Details</td></tr></tbody>')
    for (const cell of container.querySelectorAll('.record-group td')) {
      expect(paint(cell).get('border-bottom')).toBe('0')
    }
  })

  it('keeps frozen columns solid with a hairline seam and matching state fills', () => {
    const container = table('<thead><tr><th class="sticky-col sticky-col-left">Name</th><th>Model</th><th class="sticky-col sticky-col-right">Actions</th></tr></thead><tbody><tr data-hover><td class="sticky-col sticky-col-left">Name</td><td>Model</td><td class="sticky-col sticky-col-right">Actions</td></tr><tr><td class="sticky-col sticky-col-left">Name</td><td>Model</td><td class="sticky-col sticky-col-right">Actions</td></tr></tbody>')
    const bodyCell = container.querySelector('tbody tr:last-child .sticky-col-left')!
    expect(paint(bodyCell).get('position')).toBe('sticky')
    expect(paint(bodyCell).get('background-color')).toBe('var(--surface-sticky)')
    expect(paint(bodyCell).get('box-shadow')).toBe('inset -1px 0 0 var(--surface-edge)')
    const rightCell = container.querySelector('tbody tr:last-child .sticky-col-right')!
    expect(paint(rightCell).get('box-shadow')).toBe('inset 1px 0 0 var(--surface-edge)')
    const hoverCell = container.querySelector('tbody tr[data-hover] .sticky-col-left')!
    expect(paint(hoverCell).get('background-color')).toContain('color-mix')
    const headerCell = container.querySelector('thead .sticky-col-left')!
    expect(paint(headerCell).get('box-shadow')).toBe('inset -1px 0 0 var(--surface-edge)')
    const headerSticky = container.querySelector('thead .sticky-header-cell')
    if (headerSticky) expect(paint(headerSticky).get('background-color')).toBe('var(--surface-2, var(--surface-soft))')
  })

  it('leaves virtual spacer rows unpainted', () => {
    const container = table('<tbody><tr><td>row</td></tr><tr aria-hidden="true"><td colspan="2" style="height:300px"></td></tr></tbody>')
    const spacer = container.querySelector('[aria-hidden="true"] td')!
    const p = paint(spacer)
    expect(p.get('border')).toBe('0')
    expect(p.get('padding')).toBe('0')
    expect(p.get('background')).toBe('none')
    expect(p.get('box-shadow')).toBe('none')
  })

  // Dialog tables bound the body locally without forcing a fixed height.
  it('bounds dialog tables without imposing a fixed height', () => {
    const container = table()
    container.classList.add('record-table-dialog-scroll')
    const dialogPaint = paint(container, '', headerStylesheet)
    expect(dialogPaint.get('--record-table-max-height')).toBe('min(42vh, 420px)')
    expect(dialogPaint.get('max-height')).toBe('var(--record-table-max-height)')
    expect(dialogPaint.get('height')).toBeUndefined()
    expect(dialogPaint.get('overflow')).toBe('auto')
    expect(dialogPaint.get('overscroll-behavior')).toBe('contain')
    container.setAttribute('data-static-table-body-viewport', '')
    expect(paint(container, '', headerStylesheet).get('max-height')).toBe('none')
  })

  it('separates the static header rail from the body scrollport', () => {
    const header = document.createElement('table')
    header.className = 'static-table-header-table'
    header.innerHTML = '<thead><tr><th>Name</th></tr></thead>'
    document.body.append(header)
    const headerCell = paint(header.querySelector('th')!, '', headerStylesheet)
    expect(headerCell.get('border-bottom-width')).toBe('1px')
    expect(headerCell.get('border-bottom-color')).toBe('var(--surface-edge)')
    expect(headerCell.get('position')).toBe('static')
  })

  it('shapes row action menus like dropdowns', () => {
    const menu = paint(fixtureWithClass('action-menu-content'))
    expect(menu.get('border-radius')).toBe('var(--surface-radius-panel)')
    expect(menu.get('padding')).toBe('4px')
    expect(paint(fixtureWithClass('table-action')).get('border-radius')).toBe('var(--surface-radius-tag)')
  })

  // Requirement: table content never hugs the card border — the first and last
  // columns keep the 16px card gutter on every row, including the split header
  // rail, while interior cells keep their own rhythm.
  it('keeps the 16px card gutter on the first and last columns', () => {
    const container = table()
    const [headFirst, headLast] = container.querySelectorAll('thead th')
    expect(paint(headFirst!).get('padding-left')).toBe('16px')
    expect(paint(headLast!).get('padding-right')).toBe('16px')
    const [bodyFirst, bodyLast] = container.querySelectorAll('tbody tr:first-child td')
    expect(paint(bodyFirst!).get('padding-left')).toBe('16px')
    expect(paint(bodyLast!).get('padding-right')).toBe('16px')
    const middle = document.createElement('td')
    const row = document.createElement('tr')
    row.append(document.createElement('td'), middle, document.createElement('td'))
    container.querySelector('tbody')!.append(row)
    expect(paint(middle).get('padding-left')).toBeUndefined()
    expect(paint(middle).get('padding-right')).toBeUndefined()
    const header = document.createElement('table')
    header.className = 'static-table-header-table'
    header.innerHTML = '<thead><tr><th>Name</th><th>Account</th></tr></thead>'
    document.body.append(header)
    const [railFirst, railLast] = header.querySelectorAll('th')
    expect(paint(railFirst!).get('padding-left')).toBe('16px')
    expect(paint(railLast!).get('padding-right')).toBe('16px')
  })

  // Requirement: header and row checkboxes share the row text's vertical
  // center. Inline-block baseline alignment lifted them above the text, so
  // checkbox-only cells render the box as a block inside the middle-aligned
  // cell; centered cells keep centering, top-aligned rows keep baseline flow.
  it('centers checkbox-only cells as blocks and leaves top-aligned rows on the baseline', () => {
    const container = table('<thead><tr><th class="text-center"><input type="checkbox"></th><th>Name</th></tr></thead><tbody><tr><td class="text-center"><input type="checkbox"></td><td>User</td></tr><tr><td><input type="checkbox"></td><td>User</td></tr><tr class="align-top"><td><input type="checkbox"></td><td>User</td></tr></tbody>')
    const centered = paint(container.querySelector('tbody tr:first-child td input')!)
    expect(centered.get('display')).toBe('block')
    expect(centered.get('margin-block')).toBe('0')
    expect(centered.get('margin-inline')).toBe('auto')
    const headCheckbox = paint(container.querySelector('thead input')!)
    expect(headCheckbox.get('display')).toBe('block')
    expect(headCheckbox.get('margin-inline')).toBe('auto')
    const leftAligned = paint(container.querySelector('tbody tr:nth-child(2) td input')!)
    expect(leftAligned.get('display')).toBe('block')
    expect(leftAligned.get('margin-inline')).toBeUndefined()
    const topAligned = paint(container.querySelector('tbody tr.align-top td input')!)
    expect(topAligned.get('display')).toBeUndefined()
  })
})

function fixtureWithClass(className: string) {
  const element = document.createElement('div')
  element.className = className
  document.body.append(element)
  return element
}
