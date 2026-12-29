import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ChartData } from 'chart.js'
import { OpsThroughputTrendChart, OpsErrorTrendChart } from '../OpsTrends'

const draw = vi.hoisted(() => vi.fn())
vi.mock('react-chartjs-2', () => ({ Line: ({ data }: { data: ChartData<'line'> }) => {
  draw(data)
  return <canvas />
} }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

// legacy charts: responsive tools, TPS in thousands and three independent error
// series. Empty/unavailable samples cannot open request details. Rate limits
// alone still allow upstream drilldown. Never expand time buckets into rows.
const props = { timeRange: '1h', loading: false, onPlatform: vi.fn(), onGroup: vi.fn(), onDetails: vi.fn() }
const point = { bucket_start: '2026-12-14T11:05:00', request_count: 1, token_consumed: 5500, qps: 1.5, tps: 5500 }
const errors = { bucket_start: point.bucket_start, error_count_sla: 0, error_count_total: 7, business_limited_count: 0, upstream_error_count_excl_429_529: 0, upstream_429_count: 6, upstream_529_count: 1 }

describe('OpsThroughputTrendChart', () => {
  it('allows the header controls to wrap on narrow screens', () => {
    render(<OpsThroughputTrendChart {...props} points={[]} />)
    expect(screen.getByTestId('throughput-chart-header')).toHaveClass('flex-col', 'sm:flex-row')
    const toolbar = screen.getByTestId('throughput-chart-toolbar')
    expect(toolbar).toHaveClass('w-full', 'flex-wrap', 'sm:w-auto')
    const buttons = within(toolbar).getAllByRole('button')
    expect(buttons).toHaveLength(3)
    for (const button of buttons) {
      expect(button).toHaveClass('shrink-0')
      expect(button).not.toHaveClass('ml-2')
      expect(button).toBeDisabled()
      fireEvent.click(button)
    }
    expect(props.onDetails).not.toHaveBeenCalled()
  })

  it('retains all samples in one chart and drills down by group before platform', () => {
    const points = Array.from({ length: 3600 }, () => point)
    const { container } = render(<OpsThroughputTrendChart {...props} points={points}
      byPlatform={[{ platform: 'openai', request_count: 1, token_consumed: 5 }]}
      topGroups={[{ group_id: 7, group_name: 'Example', request_count: 1, token_consumed: 5 }]} />)
    expect(container.querySelectorAll('canvas')).toHaveLength(1)
    expect(container.querySelectorAll('tr')).toHaveLength(0)
    const data = draw.mock.lastCall![0]
    expect(data.labels).toHaveLength(3600)
    expect(data.labels[0]).toBe('11:05')
    expect(data.datasets[0].data[3599]).toBe(1.5)
    expect(data.datasets[1].data[3599]).toBe(5.5)
    expect(screen.queryByText('openai')).toBeNull()
    fireEvent.click(screen.getByText('Example'))
    expect(props.onGroup).toHaveBeenCalledExactlyOnceWith(7)
    fireEvent.click(screen.getByText('admin.ops.requestDetails.details'))
    expect(props.onDetails).toHaveBeenCalledOnce()
  })

  it('distinguishes pending requests from a zero volume window', () => {
    const view = render(<OpsThroughputTrendChart {...props} points={[]} loading />)
    expect(screen.getByText('common.loading')).toBeVisible()
    view.rerender(<OpsThroughputTrendChart {...props} points={[{ ...point, request_count: 0 }]} />)
    expect(screen.getByText('admin.ops.charts.emptyRequest')).toBeVisible()
    expect(view.container.querySelector('canvas')).toBeNull()
  })

  it('keeps 429 and 529 out of the trend without losing upstream error access', () => {
    const open = vi.fn()
    const view = render(<OpsErrorTrendChart timeRange="24h" loading={false} points={[errors]} onDetails={open} />)
    expect(screen.getByText('admin.ops.charts.emptyError')).toBeVisible()
    expect(screen.getByText('admin.ops.errorDetails.requestErrors')).toBeDisabled()
    fireEvent.click(screen.getByText('admin.ops.errorDetails.upstreamErrors'))
    expect(open).toHaveBeenCalledExactlyOnceWith('excluded')
    view.rerender(<OpsErrorTrendChart timeRange="24h" loading={false} points={[{ ...errors, error_count_sla: 3, upstream_error_count_excl_429_529: 2, business_limited_count: 1 }]} onDetails={open} />)
    const data = draw.mock.lastCall![0]
    expect(data.labels).toEqual(['12-14 11:05'])
    expect(data.datasets.map((d: { data: number[] }) => d.data)).toEqual([[3], [2], [1]])
    fireEvent.click(screen.getByText('admin.ops.errorDetails.requestErrors'))
    expect(open).toHaveBeenLastCalledWith('errors')
  })
})
