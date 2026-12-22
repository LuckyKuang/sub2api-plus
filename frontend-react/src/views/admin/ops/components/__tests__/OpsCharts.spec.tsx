import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OpsErrorDistributionChart from '../OpsErrorDistributionChart'
import OpsErrorTrendChart from '../OpsErrorTrendChart'
import OpsLatencyChart from '../OpsLatencyChart'
import OpsSwitchRateTrendChart from '../OpsSwitchRateTrendChart'
import OpsThroughputTrendChart from '../OpsThroughputTrendChart'

// Requirement: chart series use their documented units and categories; empty/loading charts
// cannot navigate, and group selection takes precedence over platform selection.
const chart = vi.hoisted(() => ({ resetZoom: vi.fn(), toBase64Image: vi.fn(() => 'data:image/png;base64,test') }))
vi.mock('@/lib/vueChartShim', async () => {
  const { forwardRef, useImperativeHandle } = await import('react')
  const component = (name: string) => forwardRef<unknown, { data: unknown; options: { plugins?: { tooltip?: { callbacks?: { label?: (context: unknown) => string } } } } }>(function TestChart({ data, options }, ref) {
    useImperativeHandle(ref, () => ({ chart: { resetZoom: chart.resetZoom, toBase64Image: chart.toBase64Image } }))
    return <div data-testid={name} data-chart={JSON.stringify(data)} data-options={JSON.stringify(options)} />
  })
  return { Line: component('line-chart'), Bar: component('bar-chart'), Doughnut: component('doughnut-chart') }
})
vi.mock('@/lib/vueCompatServices', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/vueCompatServices')>()), useDocumentDarkMode: () => ({ value: false }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const point = { bucket_start: '2026-12-17T10:00:00Z', error_count_total: 2, error_count_sla: 2, business_limited_count: 1, upstream_error_count_excl_429_529: 3, upstream_429_count: 4, upstream_529_count: 5, request_count: 10, token_consumed: 100, qps: 2.5, tps: 2500, switch_count: 2 }

beforeEach(() => { vi.clearAllMocks() })

describe('Ops chart data and navigation', () => {
  it('aggregates error status buckets by owner category and keeps detail navigation unavailable while empty', () => {
    const open = vi.fn()
    const view = render(<OpsErrorDistributionChart loading={false} data={{ total: 0, items: [] }} onOpenDetails={open} />)
    expect(screen.getByRole('button', { name: 'admin.ops.requestDetails.details' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'admin.ops.requestDetails.details' }))
    expect(open).not.toHaveBeenCalled()
    view.rerender(<OpsErrorDistributionChart loading={false} data={{ total: 26, items: [
      { status_code: 502, total: 9, sla: 2, business_limited: 7 }, { status_code: 503, total: 1, sla: 1, business_limited: 0 },
      { status_code: 429, total: 1, sla: 4, business_limited: 0 }, { status_code: 500, total: 1, sla: 5, business_limited: 0 },
      { status_code: 302, total: 1, sla: 3, business_limited: 0 },
    ] }} onOpenDetails={open} />)
    expect(screen.getByText('admin.ops.upstream 3')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.client 4')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.system 5')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.other 3')).toBeInTheDocument()
    const data = JSON.parse(screen.getByTestId('doughnut-chart').getAttribute('data-chart')!)
    expect(data.datasets[0].data).toEqual([3, 4, 5, 3])
    fireEvent.click(screen.getByRole('button', { name: 'admin.ops.requestDetails.details' }))
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('shows the empty state when only business-limited errors are present', () => {
    render(<OpsErrorDistributionChart loading={false} data={{ total: 4, items: [{ status_code: 500, total: 4, sla: 0, business_limited: 4 }] }} />)
    expect(screen.queryByTestId('doughnut-chart')).not.toBeInTheDocument()
    expect(screen.getByText('common.noData')).toBeInTheDocument()
    expect(screen.getByText('admin.ops.charts.emptyError')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'admin.ops.requestDetails.details' })).toBeDisabled()
  })

  it('enables only error categories with observed errors and preserves the three independent series', () => {
    const request = vi.fn(); const upstream = vi.fn()
    const view = render(<OpsErrorTrendChart points={[{ ...point, error_count_sla: 0, upstream_error_count_excl_429_529: 0, upstream_429_count: 0, upstream_529_count: 0 }]} loading={false} timeRange="1h" onOpenRequestErrors={request} onOpenUpstreamErrors={upstream} />)
    expect(screen.getByRole('button', { name: 'admin.ops.errorDetails.requestErrors' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'admin.ops.errorDetails.upstreamErrors' })).toBeDisabled()
    view.rerender(<OpsErrorTrendChart points={[point]} loading={false} timeRange="1h" onOpenRequestErrors={request} onOpenUpstreamErrors={upstream} />)
    const data = JSON.parse(screen.getByTestId('line-chart').getAttribute('data-chart')!)
    expect(data.datasets.map((dataset: { data: number[] }) => dataset.data)).toEqual([[2], [3], [1]])
    fireEvent.click(screen.getByRole('button', { name: 'admin.ops.errorDetails.requestErrors' }))
    fireEvent.click(screen.getByRole('button', { name: 'admin.ops.errorDetails.upstreamErrors' }))
    expect(request).toHaveBeenCalledTimes(1); expect(upstream).toHaveBeenCalledTimes(1)
  })

  it('uses request totals rather than bucket presence to decide latency chart readiness', () => {
    const view = render(<OpsLatencyChart loading latencyData={null} />)
    expect(screen.getByText('common.loading')).toBeInTheDocument()
    view.rerender(<OpsLatencyChart loading={false} latencyData={{ start_time: '', end_time: '', platform: '', total_requests: 1, buckets: [{ range: '0-100', count: 1 }] }} />)
    const data = JSON.parse(screen.getByTestId('bar-chart').getAttribute('data-chart')!)
    expect(data.labels).toEqual(['0-100'])
    expect(data.datasets[0].data).toEqual([1])
  })

  it('plots switch rate as switches per request and guards zero-request buckets', () => {
    render(<OpsSwitchRateTrendChart points={[point, { ...point, request_count: 0, switch_count: 2 }]} loading={false} timeRange="1h" />)
    const data = JSON.parse(screen.getByTestId('line-chart').getAttribute('data-chart')!)
    expect(data.datasets[0].data).toEqual([0.2, 0])
  })

  it('scales TPS to thousands, prefers group selection, resets zoom and downloads a PNG', () => {
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    const selectPlatform = vi.fn(); const selectGroup = vi.fn(); const open = vi.fn()
    const { rerender } = render(<OpsThroughputTrendChart points={[point]} loading={false} timeRange="1h" byPlatform={[{ platform: 'openai', request_count: 10, token_consumed: 100 }]} onSelectPlatform={selectPlatform} onSelectGroup={selectGroup} onOpenDetails={open} />)
    const data = JSON.parse(screen.getByTestId('line-chart').getAttribute('data-chart')!)
    expect(data.datasets[1].data).toEqual([2.5])
    fireEvent.click(screen.getByText('openai').closest('button')!)
    expect(selectPlatform).toHaveBeenCalledWith('openai')
    rerender(<OpsThroughputTrendChart points={[point]} loading={false} timeRange="1h" byPlatform={[{ platform: 'openai', request_count: 10, token_consumed: 100 }]} topGroups={[{ group_id: 7, group_name: 'Primary', request_count: 8, token_consumed: 80 }]} onSelectPlatform={selectPlatform} onSelectGroup={selectGroup} onOpenDetails={open} />)
    expect(screen.queryByText('openai')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('Primary').closest('button')!)
    expect(selectGroup).toHaveBeenCalledWith(7)
    fireEvent.click(screen.getByTitle('admin.ops.charts.resetZoomHint'))
    expect(chart.resetZoom).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByTitle('admin.ops.charts.downloadChartHint'))
    expect(chart.toBase64Image).toHaveBeenCalledWith('image/png', 1)
    expect(anchorClick).toHaveBeenCalledTimes(1)
    anchorClick.mockRestore()
    fireEvent.click(screen.getByTitle('admin.ops.requestDetails.title'))
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('disables chart actions while loading or empty and hides them in fullscreen', () => {
    const open = vi.fn()
    const { rerender } = render(<OpsThroughputTrendChart points={[]} loading timeRange="1h" onOpenDetails={open} />)
    for (const title of ['admin.ops.requestDetails.title', 'admin.ops.charts.resetZoomHint', 'admin.ops.charts.downloadChartHint']) {
      expect(screen.getByTitle(title)).toBeDisabled()
    }
    rerender(<OpsThroughputTrendChart points={[point]} loading={false} timeRange="1h" fullscreen onOpenDetails={open} />)
    expect(screen.queryByTitle('admin.ops.requestDetails.title')).not.toBeInTheDocument()
    expect(screen.getByTestId('line-chart')).toBeInTheDocument()
  })
})
