import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TablePageLayout } from '../TablePageLayout'
const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../TablePageLayout.css'), 'utf8')

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

// The table alone scrolls. Empty slots add no fixed zones. At the 1024px
// boundary the filters must retain their values and actions, including when
// input changes without an attribute mutation. A narrow screen still scrolls.
describe('TablePageLayout responsive table scrolling', () => {
  afterEach(() => vi.unstubAllGlobals())
  const table = <table><tbody><tr><td>row</td></tr></tbody></table>
  it('does not disable the table horizontal scroll container in mobile mode', () => {
    const styles = [...css.matchAll(/([^{}]*\.table-wrapper[^{}]*)\{([^{}]*)\}/g)]
    const base = styles.find(([, rule]) => !rule.includes('.mobile-mode'))
    expect(base?.[2]).toMatch(/overflow-x:\s*auto/)
    for (const [, rule, body] of styles) {
      if (rule.includes('.mobile-mode')) expect(body).not.toMatch(/overflow(-x)?:\s*visible/)
    }
  })
  it('emits the canonical zone classes alongside its own section classes', () => {
    const { container } = render(<TablePageLayout actions={<button>actions</button>} filters={<input aria-label="filters" />} table={table} pagination={<nav aria-label="pagination" />} />)
    expect(container.firstElementChild).toHaveClass('table-page-layout', 'workspace-page')
    const zones = container.querySelectorAll('.workspace-fixed')
    expect(zones).toHaveLength(3)
    for (const zone of zones) expect(zone).toHaveClass('layout-section-fixed')
    expect(zones[0]).toContainElement(screen.getByText('actions'))
    expect(zones[1]).toContainElement(screen.getByLabelText('filters'))
    expect(zones[2]).toHaveClass('table-page-pagination')
    expect(zones[2]).toContainElement(screen.getByLabelText('pagination'))
    const panel = container.querySelector('.layout-section-scrollable.workspace-scroll')
    expect(panel).toContainElement(screen.getByText('row'))
    expect(panel?.firstElementChild).toHaveClass('card', 'table-scroll-container', 'workspace-shell', 'workspace-table-card')
  })
  it('omits the fixed zones whose slots are empty', () => {
    const { container } = render(<TablePageLayout table={table} />)
    expect(container.querySelector('.layout-section-fixed')).toBeNull()
    expect(container.querySelector('.workspace-fixed')).toBeNull()
    expect(screen.getByText('row')).toBeVisible()
  })
  it('attaches bulk actions to the bottom of the query card above the table', () => {
    const { container } = render(<TablePageLayout filters={<input aria-label="filters" />} bulkActions={<div className="bulk-bar-card">bulk</div>} table={table} />)
    const layout = container.firstElementChild!
    const children = Array.from(layout.children)
    const query = layout.querySelector('.table-page-query')!
    const bulk = query.querySelector('.table-page-bulk')!
    const scroll = layout.querySelector('.layout-section-scrollable')!
    expect(layout.querySelector(':scope > .table-page-bulk')).toBeNull()
    expect(query.lastElementChild).toBe(bulk)
    expect(bulk).not.toHaveClass('workspace-fixed')
    expect(bulk.querySelector('.bulk-bar-card')).not.toBeNull()
    expect(children.indexOf(query)).toBeLessThan(children.indexOf(scroll))
    expect(css).toMatch(/\.table-page-bulk\s*\{[^}]*border-top:\s*1px solid var\(--surface-edge\)/)
    expect(css).toMatch(/\.table-page-bulk\s*\{[^}]*margin:\s*12px -16px -12px/)
  })
  it('counts filled filters on input, leaves actions reachable and preserves the draft at 1024px', async () => {
    vi.stubGlobal('innerWidth', 1023)
    const action = vi.fn()
    render(<TablePageLayout table={table} filters={<div>
      {['one', 'two', 'three'].map(key => <div key={key} className="filter-field"><input aria-label={key} /></div>)}
      <button onClick={action}>Reload</button>
    </div>} />)
    const toggle = screen.getByRole('button', { name: /common.filters/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(screen.getByText('Reload'))
    expect(action).toHaveBeenCalledOnce()
    fireEvent.click(toggle)
    fireEvent.input(screen.getByLabelText('one'), { target: { value: 'draft' } })
    fireEvent.input(screen.getByLabelText('two'), { target: { value: '   ' } })
    expect(toggle).toHaveTextContent('1')
    vi.stubGlobal('innerWidth', 1024)
    await act(async () => { fireEvent.resize(window) })
    expect(screen.queryByRole('button', { name: /common.filters/ })).toBeNull()
    expect(screen.getByLabelText('one')).toHaveValue('draft')
    expect(action).toHaveBeenCalledOnce()
  })
})
