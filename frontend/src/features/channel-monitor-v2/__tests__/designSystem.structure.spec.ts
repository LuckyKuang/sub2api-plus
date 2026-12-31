import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(resolve(__dirname, path), 'utf8')
const v2 = '../RelayPulseMatrix.tsx'

describe('channel monitor React design-system structure', () => {
  it('uses page, card, button, tab and badge chrome in the user V2 shell', () => {
    const src = read('../../user/channelStatus/ChannelStatusV2View.tsx')
    for (const token of ['page-header', 'card workspace-shell', 'btn btn-secondary', 'tab-active', 'badge-warning', 'monitor-toolbar', 'clearFilters', 'healthModeOptions', "'cache'", 'summaryAria', 'MonitorTrendChart', "'platform_group'"]) expect(src).toContain(token)
    // The page title lives in the top bar; the V2 toolbar keeps only the live status line.
    expect(src).not.toContain('page-title')
    expect(src).toContain('channel-monitor-toolbar card workspace-shell workspace-fixed')
    expect(src).toContain('data-testid="channel-status-activity"')
    expect(src.indexOf('summaryAria')).toBeLessThan(src.indexOf('<MonitorTrendChart'))
    expect(src).not.toMatch(/min-width:\s*980px|min-w-\[980px\]/)
  })

  it('keeps the main visualization borderless and the trend chart reusable', () => {
    const view = read('../../user/channelStatus/ChannelStatusV2View.tsx')
    const trend = read('../MonitorTrendChart.tsx')
    expect(view).toMatch(/<MonitorTrendChart\s+className="workspace-shell"/s)
    expect(view).toMatch(/className="card workspace-shell[^"]*"/s)
    expect(read(v2)).toContain('card workspace-shell')
    expect(trend).not.toContain('workspace-shell')
  })

  it('uses card chrome, sibling header rail and hover tooltip without a click modal', () => {
    const src = read(v2)
    for (const token of ['card workspace-shell', 'card-header', 'card-body', 'matrix-scroll', 'matrix-header-rail', 'overflow-auto', 'role="tooltip"']) expect(src).toContain(token)
    for (const forbidden of ['--matrix-scroll-top', 'clip-path:', 'paddingStart:', 'scrollPaddingStart:', 'matrix-row sticky', 'rounded-3xl!', 'dark:bg-dark-800!', 'modal-overlay', 'modal-content']) expect(src).not.toContain(forbidden)
    expect(src).toMatch(/max-h-\[min\(42vh/)
  })

  it('uses stat card utilities for metrics', () => {
    const src = read('../MetricCell.tsx')
    for (const token of ['stat-card', 'stat-label', 'stat-value']) expect(src).toContain(token)
    expect(src).not.toContain('rounded-3xl!')
  })

  it('keeps the trend chart card shell and empty state', () => {
    const src = read('../MonitorTrendChart.tsx')
    expect(src).toContain('card flex min-h-[360px]')
    expect(src).toContain('EmptyStateAdapter')
    expect(src).not.toContain('rounded-3xl!')
    expect(src).not.toContain('dark:bg-dark-800!')
  })

  it('uses the shared dropdown chrome for checkbox filters', () => {
    const src = read('../FilterMultiSelect.tsx')
    expect(src).toContain('rounded-lg')
    expect(src).toContain('dropdown')
    expect(src).toContain('dropdown-item')
  })

  it('uses page, card, primary button and tabs in monitor settings', () => {
    const src = read('../MonitorSettingsPanel.tsx')
    for (const token of ['page-header', 'btn btn-primary', 'card workspace-shell', 'tab-active']) expect(src).toContain(token)
    expect(src).toMatch(/max-h-\[min\(40vh/)
  })

  it('uses shared accessible workspace tabs in the admin monitor', () => {
    const src = read('../../admin/ChannelMonitorPage.tsx')
    const tabs = read('../../../components/common/WorkspaceTabs.tsx')
    const styles = read('../../../styles/workspace.css')
    // The page title lives in the top bar; the monitor header keeps only the tabs card.
    expect(src).toContain('page-head-card'); expect(src).not.toContain('page-head-title'); expect(src).toContain('<WorkspaceTabs'); expect(src).toContain('MonitorSettingsPanel')
    expect(tabs).toContain('role="tablist"'); expect(tabs).toContain('role="tab"'); expect(tabs).toContain('aria-selected')
    expect(styles).toMatch(/\.workspace-tab\s*\{[^}]*border-radius:\s*var\(--surface-radius-control\)/s)
  })
})
