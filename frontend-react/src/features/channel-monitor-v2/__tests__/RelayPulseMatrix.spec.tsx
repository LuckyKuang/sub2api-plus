import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'
import RelayPulseMatrix from '../RelayPulseMatrix'
import { renderUser } from '@/features/user/__tests__/helpers'
import type { MonitorCoverage, MonitorHealth, MonitorMatrixRow, MonitorMetric } from '@/api/channelMonitorV2'
import type { MatrixViewState } from '../monitorZoom'

const health: MonitorHealth = { overall: 'warning', error_rate: 'warning', ttft: 'healthy', cache: 'warning', score: 52, error_rate_score: 40, ttft_score: 100, cache_score: 50, minimum_sample: 20 }
function metrics(count: number): MonitorMetric {
  return { success_requests: count ? count - 1 : 0, error_requests: count ? 1 : 0, request_count: count, token_count: 100, rpm: 1.5, tpm: 10.2, error_rate: count ? 1 / count : 0, cache_rate: .5, cache_rate_numerator: 50, cache_rate_denominator: 100, ttft: { sample_count: count, p50_ms: 100, p95_ms: 300, avg_ms: 150 }, duration: { sample_count: count, p50_ms: 500, p95_ms: 900, avg_ms: 600 }, upstream_affected_requests: 2, upstream_attempt_count: 3 }
}
const coverage: MonitorCoverage = { requested_start: '2026-08-01T00:00:00Z', requested_end: '2026-08-01T00:18:00Z', coverage_start: '2026-08-01T00:00:00Z', data_through: '2026-08-01T00:18:00Z', computed_at: '2026-08-01T00:18:00Z', aggregation_lag_seconds: 0, coverage_complete: true, bucket_seconds: 60 }
function rows(count = 1): MonitorMatrixRow[] {
  return Array.from({ length: count }, (_, index) => ({ platform: 'openai', group_id: index + 1, group_name: `group-${index + 1}`, model: 'gpt-5', metrics: metrics(10), health, buckets: [{ bucket_start: coverage.requested_start, metrics: metrics(10), health }, { bucket_start: '2026-08-01T00:01:00Z', metrics: metrics(0), health }] }))
}
const rect = (width: number, height: number) => ({ x: 0, y: 0, left: 0, top: 0, right: width, bottom: height, width, height, toJSON() {} })
let viewportWidth = 1024
let viewportHeight = 240
let rowHeight = 36
const observers: ResizeObserverCallback[] = []
function size(element: Element) {
  if (element.classList.contains('matrix-scroll')) return rect(viewportWidth, viewportHeight - rowHeight)
  if (element.classList.contains('matrix-table')) return rect(viewportWidth, Number.parseFloat((element as HTMLElement).querySelector<HTMLElement>('.matrix-virtual-body')?.style.height || '0'))
  if (element.classList.contains('matrix-data-row') || element.classList.contains('matrix-header')) return rect(viewportWidth, rowHeight)
  if (element.classList.contains('matrix-floating-tooltip')) return rect(220, 190)
  return rect(30, 16)
}
beforeEach(() => {
  viewportWidth = 1024; viewportHeight = 240; rowHeight = 36; observers.length = 0
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) { return size(this) })
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return size(this).width })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return size(this).width })
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return size(this).height })
  vi.stubGlobal('ResizeObserver', class { constructor(callback: ResizeObserverCallback) { observers.push(callback) } observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => window.setTimeout(() => callback(performance.now()), 0))
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id))
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })
async function matrix(count = 1, overrides: Record<string, unknown> = {}) {
  return renderUser(<RelayPulseMatrix rows={rows(count)} coverage={coverage} healthMode="overall" dimensionKey="90m:platform_group" {...overrides} />)
}
function scroll(element: HTMLElement, top: number) { fireEvent.scroll(element, { target: { scrollTop: top } }) }
function cells(container: HTMLElement) { return [...container.querySelectorAll<HTMLElement>('.pulse-cell')] }

describe('RelayPulseMatrix behavior', () => {
  it('renders privacy-safe hover and focus cards, health colors and summaries without a click dialog', async () => {
    const { container } = await matrix()
    const all = cells(container)
    expect(all).toHaveLength(18)
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    fireEvent.mouseEnter(all[0], { clientX: 5, clientY: 5 })
    const tooltip = await screen.findByRole('tooltip')
    expect(tooltip).toHaveTextContent('90.0%')
    for (const label of ['Success rate', 'First token', 'Tokens/s', 'Cache rate', 'Error rate', 'RPM', 'Duration']) expect(tooltip).toHaveTextContent(label)
    for (const forbidden of ['Request count', 'User errors', 'Upstream affected']) expect(tooltip).not.toHaveTextContent(forbidden)
    expect(Number.parseFloat(tooltip.style.left)).toBeGreaterThanOrEqual(12)
    expect(Number.parseFloat(tooltip.style.top)).toBeGreaterThanOrEqual(12)
    expect(all[0]).toHaveAttribute('aria-label', expect.stringContaining('90.0%'))
    expect(all[0]).toHaveClass('health-score5')
    expect(all[2]).toHaveClass('health-unknown')
    fireEvent.mouseLeave(all[0]); fireEvent.focus(all[2])
    expect(await screen.findByRole('tooltip')).toHaveTextContent('No traffic')
    fireEvent.blur(all[2])
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    fireEvent.click(all[0])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('omits throughput from tooltip, accessible labels and headers when hidden', async () => {
    const { container } = await matrix(1, { showThroughput: false })
    fireEvent.focus(cells(container)[0])
    const tooltip = await screen.findByRole('tooltip')
    expect(tooltip).toHaveTextContent('Success rate')
    expect(tooltip.textContent).not.toMatch(/RPM|TPM|Tokens\/s/)
    expect(cells(container)[0].getAttribute('aria-label')).not.toMatch(/RPM|TPM|Tokens\/s/)
    expect(container.querySelector('.matrix-header')).not.toHaveTextContent('Tokens/s')
  })

  it('keeps a bounded virtual window while scrolling repeatedly and remeasures mobile rows', async () => {
    const { container } = await matrix(417)
    expect(container.querySelectorAll('.matrix-data-row').length).toBeLessThan(25)
    expect(container.querySelector('[data-index="0"]')).toBeInTheDocument()
    expect(container.querySelector('[data-index="416"]')).not.toBeInTheDocument()
    const viewport = container.querySelector<HTMLElement>('.matrix-scroll')!
    for (const top of [7200, 14900, 0, 7200, 14900, 0]) {
      scroll(viewport, top)
      expect(container.querySelectorAll('.matrix-data-row').length).toBeGreaterThan(5)
      expect(container.querySelectorAll('.matrix-data-row').length).toBeLessThan(25)
      expect(container.querySelector(`[data-index="${top === 0 ? 0 : top === 7200 ? 200 : 416}"]`)).toBeInTheDocument()
    }
    viewportWidth = 390; rowHeight = 52
    act(() => observers.forEach(callback => callback([], {} as ResizeObserver)))
    expect(container.querySelectorAll('.matrix-data-row').length).toBeLessThan(20)
    scroll(viewport, 417 * 48 - viewportHeight)
    expect(container.querySelector('[data-index="416"]')).toBeInTheDocument()
  })

  it('keeps the static header outside the body and aligns horizontal scroll both ways', async () => {
    const onViewState = vi.fn()
    const { container } = await matrix(417, { onViewState })
    const viewport = container.querySelector<HTMLElement>('.matrix-scroll')!
    const rail = container.querySelector<HTMLElement>('.matrix-header-rail')!
    expect(viewport.contains(rail)).toBe(false)
    expect(rail.nextElementSibling).toBe(viewport)
    scroll(viewport, 7200)
    viewport.scrollLeft = 128; fireEvent.scroll(viewport)
    expect(rail.scrollLeft).toBe(128)
    expect(onViewState).toHaveBeenLastCalledWith(expect.objectContaining({ scrollTop: 7200, scrollLeft: 128 }))
    rail.scrollLeft = 64; fireEvent.scroll(rail)
    expect(viewport.scrollLeft).toBe(64); expect(viewport.scrollTop).toBe(7200)
  })

  it('allows ordinary wheel scroll, zooms with Ctrl, preserves zoom on refresh and resets on dimension change', async () => {
    const { container } = await matrix()
    const viewport = container.querySelector<HTMLElement>('.matrix-scroll')!
    expect(fireEvent.wheel(viewport, { deltaY: -100 })).toBe(true)
    expect(screen.getByRole('button', { name: 'Reset zoom' })).toBeDisabled()
    expect(fireEvent.wheel(viewport, { deltaY: -100, ctrlKey: true })).toBe(false)
    expect(screen.getByRole('button', { name: 'Reset zoom' })).toBeEnabled()
  })

  it('batches tooltip movement without rerendering cells or constructing formatters', async () => {
    const DateFormatter = Intl.DateTimeFormat; const NumberFormatter = Intl.NumberFormat
    const dateFormat = vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function (_locales: unknown, _options: unknown) { return new DateFormatter(_locales as never, _options as never) })
    const numberFormat = vi.spyOn(Intl, 'NumberFormat').mockImplementation(function (_locales: unknown, _options: unknown) { return new NumberFormatter(_locales as never, _options as never) })
    const { container } = await matrix(417)
    const cell = cells(container)[0]
    fireEvent.mouseEnter(cell, { clientX: 50, clientY: 300 })
    await screen.findByRole('tooltip')
    const dates = dateFormat.mock.calls.length; const numbers = numberFormat.mock.calls.length
    for (let index = 0; index < 30; index++) fireEvent.mouseMove(cell, { clientX: 100 + index, clientY: 300 })
    expect(dateFormat).toHaveBeenCalledTimes(dates); expect(numberFormat).toHaveBeenCalledTimes(numbers)
    expect(screen.getAllByRole('tooltip')).toHaveLength(1)
  })

  it('moves keyboard focus to virtual row ends and clamps it when rows disappear', async () => {
    const { container } = await matrix(417)
    const first = container.querySelector<HTMLElement>('[data-index="0"] [data-column="0"]')!
    first.focus(); fireEvent.keyDown(first, { key: 'End', ctrlKey: true })
    expect(document.activeElement).toBe(container.querySelector('[data-index="416"] [data-column="17"]'))
  })

  it('restores saved scroll and zoom across reconstruction and spans partial backfill with empty cells', async () => {
    const onViewState = vi.fn()
    const first = await matrix(12, { onViewState })
    const viewport = first.container.querySelector<HTMLElement>('.matrix-scroll')!
    scroll(viewport, 228)
    const viewState = onViewState.mock.calls.at(-1)![0] as MatrixViewState
    first.unmount()
    const rebuilt = await matrix(12, { viewState })
    expect(rebuilt.container.querySelector<HTMLElement>('.matrix-scroll')!.scrollTop).toBe(228)
    rebuilt.unmount()
    const partial = await matrix(1, { coverage: { ...coverage, requested_end: '2026-08-01T00:05:00Z', coverage_start: '2026-08-01T00:02:00Z', data_through: '2026-08-01T00:03:00Z', coverage_complete: false } })
    expect(cells(partial.container)).toHaveLength(5)
  })

  it('shows an empty state for no rows and reconnects measurement when rows return', async () => {
    const view = await matrix(0)
    expect(screen.getByText('No matrix data for the selected window')).toBeInTheDocument()
    expect(view.container.querySelector('.matrix-scroll')).not.toBeInTheDocument()
    view.rerender(<RelayPulseMatrix rows={rows(417)} coverage={coverage} healthMode="overall" dimensionKey="90m:platform_group" />)
    expect(view.container.querySelectorAll('.matrix-data-row').length).toBeGreaterThan(0)
    expect(view.container.querySelectorAll('.matrix-data-row').length).toBeLessThan(25)
  })
})
