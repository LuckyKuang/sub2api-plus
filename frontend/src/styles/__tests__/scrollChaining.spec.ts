import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import postcss from 'postcss'
import { describe, expect, it } from 'vitest'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const parse = (file: string) => postcss.parse(readFileSync(resolve(root, file), 'utf8'))

function declarations(css: postcss.Root, selector: string, property: string): string[] {
  const values: string[] = []
  css.walkRules(rule => {
    if (!rule.selectors?.includes(selector)) return
    rule.walkDecls(property, decl => values.push(decl.value))
  })
  return values
}

// Page-level scroll areas must let vertical wheel input chain back to the
// document at their edges; only overlays, dialogs and menus trap scrolling.
describe('scroll chaining contracts', () => {
  it('dashboard card scrollers and platform grid do not trap page scroll', () => {
    const cardScroll = parse('src/components/user/UserCardScroll.css')
    expect(declarations(cardScroll, '.user-card-scroll-viewport', 'overscroll-behavior')).toEqual([])
    expect(declarations(cardScroll, '.user-card-scroll-viewport', 'overscroll-behavior-y')).toEqual([])
    const dashboard = parse('src/components/user/dashboard/userDashboard.css')
    expect(declarations(dashboard, '.dashboard-bento-platforms .dashboard-platform-grid', 'overscroll-behavior')).toEqual([])
  })

  it('table viewports keep only horizontal containment and chain vertical scroll', () => {
    const workspace = parse('src/styles/workspace.css')
    expect(declarations(workspace, '.workspace-table-viewport', 'overscroll-behavior')).toEqual([])
    expect(declarations(workspace, '.workspace-table-viewport', 'overscroll-behavior-x')).toEqual(['contain'])
  })

  it('sidebar navigation and status grids do not block page scrolling', () => {
    const consoleCss = parse('src/styles/console.css')
    expect(declarations(consoleCss, '.sidebar-nav', 'overscroll-behavior')).toEqual([])
    const status = parse('src/features/user/channelStatus/channelStatusV3.css')
    expect(declarations(status, '.status-card-grid', 'overscroll-behavior')).toEqual([])
  })

  it('dialogs, menus and overlays keep their scroll containment', () => {
    const tableHeaders = parse('src/styles/tableHeaders.css')
    expect(declarations(tableHeaders, '.record-table-dialog-scroll', 'overscroll-behavior')).toEqual(['contain'])
    const consoleCss = parse('src/styles/console.css')
    expect(declarations(consoleCss, '.header-user-dropdown', 'overscroll-behavior')).toEqual(['contain'])
    expect(declarations(consoleCss, '.announcement-dropdown-list', 'overscroll-behavior')).toEqual(['contain'])
  })
})
