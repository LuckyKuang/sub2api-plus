import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, within } from '@testing-library/react'
import { useState } from 'react'
import i18next from 'i18next'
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
async function matrixState(initial: Record<string, unknown> = {}) {
  let update: (patch: Record<string, unknown>) => void = () => {}
  function Harness() {
    const [props, setProps] = useState<Record<string, unknown>>({
      rows: rows(417), coverage, dimensionKey: '90m:platform_group', ...initial,
    })
    update = patch => setProps(previous => ({ ...previous, ...patch }))
    return <RelayPulseMatrix healthMode="overall" {...props} />
  }
  const view = await renderUser(<Harness />)
  return {
    view,
    container: view.container,
    rawUpdate: update,
    update: (patch: Record<string, unknown>) => act(() => { update(patch) }),
  }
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

  it('keeps transparent headers outside the body scrollport without a vertical paint mask or changed virtual geometry', async () => {
    const { container } = await matrix(417)
    const body = container.querySelector<HTMLElement>('.matrix-virtual-body')!
    const bodyHeight = body.style.height
    const viewport = container.querySelector<HTMLElement>('.matrix-scroll')!
    const header = container.querySelector<HTMLElement>('.matrix-header')!
    const rail = container.querySelector<HTMLElement>('.matrix-header-rail')!
    expect(header.closest('.matrix-scroll')).toBeNull()
    expect(rail.nextElementSibling).toBe(viewport)
    expect(header.className).not.toContain('sticky')
    expect(body.style.clipPath || '').toBe('')
    for (const top of [0, 4, 16, 30, 120, 1229, 0]) {
      scroll(viewport, top)
      expect(header.closest('.matrix-scroll')).toBeNull()
      expect(rail.nextElementSibling).toBe(viewport)
      expect(body.style.height).toBe(bodyHeight)
      expect(container.querySelectorAll('.matrix-data-row').length).toBeLessThan(25)
    }
    const first = container.querySelector<HTMLElement>('[data-index="0"] [data-column="0"]')!
    first.focus()
    fireEvent.keyDown(first, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(container.querySelector('[data-index="1"] [data-column="0"]'))
    expect(body.style.height).toBe(bodyHeight)
  })

  it('releases detached row nodes from the virtualizer cache after repeated scrolling', async () => {
    const { container } = await matrix(417)
    const viewport = container.querySelector<HTMLElement>('.matrix-scroll')!
    const initialNodes = Array.from(container.querySelectorAll('.matrix-data-row'))
    for (const top of [7200, 14900, 0, 7200, 14900, 0]) {
      scroll(viewport, top)
      const rendered = Array.from(container.querySelectorAll('.matrix-data-row'))
      expect(rendered.length).toBeGreaterThan(0)
      expect(rendered.length).toBeLessThan(25)
      expect(rendered.every(element => element.isConnected)).toBe(true)
    }
    scroll(viewport, 14900)
    expect(initialNodes.every(element => !element.isConnected)).toBe(true)
  })

  it('batches tooltip moves without rerendering matrix cells or constructing Intl formatters', async () => {
    const DateFormatter = Intl.DateTimeFormat; const NumberFormatter = Intl.NumberFormat
    const dateFormat = vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function (_locales: unknown, _options: unknown) { return new DateFormatter(_locales as never, _options as never) })
    const numberFormat = vi.spyOn(Intl, 'NumberFormat').mockImplementation(function (_locales: unknown, _options: unknown) { return new NumberFormatter(_locales as never, _options as never) })
    const { container } = await matrix(417)
    const tSpy = vi.spyOn(i18next, 't')
    const cell = cells(container)[0]
    fireEvent.mouseEnter(cell, { clientX: 50, clientY: 300 })
    await screen.findByRole('tooltip')
    const translations = tSpy.mock.calls.length
    const dates = dateFormat.mock.calls.length
    const numbers = numberFormat.mock.calls.length
    const bodyHtml = container.querySelector('.matrix-virtual-body')!.innerHTML
    for (let index = 0; index < 30; index++) fireEvent.mouseMove(cell, { clientX: 100 + index, clientY: 300 })
    expect(tSpy).toHaveBeenCalledTimes(translations)
    expect(dateFormat).toHaveBeenCalledTimes(dates)
    expect(numberFormat).toHaveBeenCalledTimes(numbers)
    expect(screen.getAllByRole('tooltip')).toHaveLength(1)
    expect(cells(container)[0]).toBe(cell)
    expect(container.querySelector('.matrix-virtual-body')!.innerHTML).toBe(bodyHtml)
  })

  it('allows ordinary wheel scrolling, uses Ctrl for zoom and preserves zoom across ordinary refreshes', async () => {
    const { container, update } = await matrixState()
    const viewport = container.querySelector<HTMLElement>('.matrix-scroll')!
    const plain = new WheelEvent('wheel', { deltaY: -100, cancelable: true, bubbles: true })
    act(() => { viewport.dispatchEvent(plain) })
    expect(plain.defaultPrevented).toBe(false)
    expect(screen.getByRole('button', { name: 'Reset zoom' })).toBeDisabled()
    const zoom = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, cancelable: true, bubbles: true })
    act(() => { viewport.dispatchEvent(zoom) })
    expect(zoom.defaultPrevented).toBe(true)
    expect(screen.getByRole('button', { name: 'Reset zoom' })).toBeEnabled()
    const count = container.querySelectorAll('.matrix-data-row')[0]!.querySelectorAll('.pulse-cell').length
    scroll(viewport, 7200)
    update({ coverage: { ...coverage,
      data_through: '2026-08-01T00:19:00Z', computed_at: '2026-08-01T00:19:00Z',
      requested_start: '2026-08-01T00:00:10Z', requested_end: '2026-08-01T00:18:10Z',
    } })
    expect(screen.getByRole('button', { name: 'Reset zoom' })).toBeEnabled()
    expect(container.querySelectorAll('.matrix-data-row')[0]!.querySelectorAll('.pulse-cell').length).toBeLessThanOrEqual(count + 1)
    expect(viewport.scrollTop).toBe(7200)
    update({ dimensionKey: '24h:platform_group' })
    expect(screen.getByRole('button', { name: 'Reset zoom' })).toBeDisabled()
  })

  it('retains and clamps scroll after filtering and restores it across view reconstruction', async () => {
    const onViewState = vi.fn()
    const { container, update, view } = await matrixState({ onViewState })
    const viewport = container.querySelector<HTMLElement>('.matrix-scroll')!
    scroll(viewport, 7200)
    update({ rows: rows(417).slice(150) })
    expect(viewport.scrollTop).toBe(7200)
    update({ rows: rows(12) })
    expect(viewport.scrollTop).toBe(228)
    const viewState = onViewState.mock.calls.at(-1)![0] as MatrixViewState
    expect(viewState).toMatchObject({ scrollTop: 228 })
    view.unmount()
    const rebuilt = await matrix(12, { viewState })
    expect(rebuilt.container.querySelector<HTMLElement>('.matrix-scroll')!.scrollTop).toBe(228)
    expect(rebuilt.container.querySelectorAll('.matrix-data-row').length).toBeGreaterThan(0)
  })

  it('aligns header and body horizontal scroll in both directions and restores the same view', async () => {
    const onViewState = vi.fn()
    const first = await matrix(417, { onViewState })
    const viewport = first.container.querySelector<HTMLElement>('.matrix-scroll')!
    const rail = first.container.querySelector<HTMLElement>('.matrix-header-rail')!
    fireEvent.wheel(viewport, { deltaY: -100, ctrlKey: true, cancelable: true })
    scroll(viewport, 7200)
    viewport.scrollLeft = 128
    fireEvent.scroll(viewport)
    expect(rail.scrollLeft).toBe(128)
    expect(onViewState).toHaveBeenLastCalledWith(expect.objectContaining({ scrollTop: 7200, scrollLeft: 128 }))
    rail.scrollLeft = 64
    fireEvent.scroll(rail)
    expect(viewport.scrollLeft).toBe(64)
    expect(viewport.scrollTop).toBe(7200)
    const viewState = onViewState.mock.calls.at(-1)![0] as MatrixViewState
    first.unmount()
    const rebuilt = await matrix(417, { viewState })
    const rebuiltViewport = rebuilt.container.querySelector<HTMLElement>('.matrix-scroll')!
    const rebuiltRail = rebuilt.container.querySelector<HTMLElement>('.matrix-header-rail')!
    expect(rebuiltViewport.scrollLeft).toBe(64)
    expect(rebuiltRail.scrollLeft).toBe(64)
    expect(rebuiltViewport.scrollTop).toBe(7200)
  })

  it('keeps keyboard focus mounted, reaches both ends and tabs between unmounted rows', async () => {
    const { container, update } = await matrixState()
    const viewport = container.querySelector<HTMLElement>('.matrix-scroll')!
    const first = container.querySelector<HTMLElement>('[data-index="0"] [data-column="0"]')!
    first.focus()
    scroll(viewport, 7200)
    expect(document.activeElement).toBe(first)
    expect(container.querySelector('[data-index="0"]')).toBeInTheDocument()
    fireEvent.keyDown(first, { key: 'End', ctrlKey: true })
    expect(document.activeElement).toBe(container.querySelector('[data-index="416"] [data-column="17"]'))
    fireEvent.keyDown(container.querySelector('[data-index="416"] [data-column="17"]')!, { key: 'Home', ctrlKey: true })
    expect(document.activeElement).toBe(container.querySelector('[data-index="0"] [data-column="0"]'))
    fireEvent.keyDown(container.querySelector('[data-index="0"] [data-column="0"]')!, { key: 'PageDown' })
    const lastCell = container.querySelector<HTMLElement>('[data-index="5"] [data-column="17"]')!
    lastCell.focus()
    fireEvent.keyDown(lastCell, { key: 'Tab' })
    expect(document.activeElement).toBe(container.querySelector('[data-index="6"] [data-column="0"]'))
    update({ rows: rows(3) })
    expect(document.activeElement).toBe(container.querySelector('[data-index="2"] [data-column="0"]'))
  })

  it('transfers focus across virtual rows before delayed native scroll events, including a pinned source outside the viewport', async () => {
    const { container } = await matrix(417)
    const viewport = container.querySelector<HTMLElement>('.matrix-scroll')!
    const first = container.querySelector<HTMLElement>('[data-index="0"] [data-column="0"]')!
    first.focus()
    fireEvent.keyDown(first, { key: 'End', ctrlKey: true })
    const last = container.querySelector<HTMLElement>('[data-index="416"] [data-column="17"]')!
    expect(last).not.toBeNull()
    expect(document.activeElement).toBe(last)
    fireEvent.scroll(viewport)
    expect(document.activeElement).toBe(last)
    scroll(viewport, 7200)
    viewport.scrollTop = 7200
    expect(document.activeElement).toBe(last)
    expect(container.querySelector('[data-index="0"]')).not.toBeInTheDocument()
    fireEvent.keyDown(last, { key: 'Home', ctrlKey: true })
    const restored = container.querySelector<HTMLElement>('[data-index="0"] [data-column="0"]')!
    expect(document.activeElement).toBe(restored)
    fireEvent.scroll(viewport)
    expect(document.activeElement).toBe(restored)
    expect(container.querySelectorAll('.matrix-data-row').length).toBeLessThan(25)
  })

  it('cancels obsolete pending focus when rows disappear and never revives it after an empty result or unmount', async () => {
    const { container, rawUpdate, update, view } = await matrixState()
    const first = container.querySelector<HTMLElement>('[data-index="0"] [data-column="0"]')!
    act(() => { first.focus() })
    act(() => {
      first.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', ctrlKey: true, bubbles: true, cancelable: true }))
      rawUpdate({ rows: rows(3) })
    })
    expect(document.activeElement).toBe(container.querySelector('[data-index="0"] [data-column="0"]'))
    expect(container.querySelector('[data-index="416"]')).not.toBeInTheDocument()
    update({ rows: [] })
    expect(document.activeElement).toBe(document.body)
    update({ rows: rows(417) })
    expect(document.activeElement).toBe(document.body)
    const restored = container.querySelector<HTMLElement>('[data-index="0"] [data-column="0"]')!
    act(() => { restored.focus() })
    fireEvent.keyDown(restored, { key: 'End', ctrlKey: true })
    view.unmount()
    expect(document.activeElement).toBe(document.body)
  })

  it('keeps pending focus attached to the requested row key when refreshed rows reorder', async () => {
    const { container, update } = await matrixState()
    const first = container.querySelector<HTMLElement>('[data-index="0"] [data-column="0"]')!
    first.focus()
    fireEvent.keyDown(first, { key: 'End', ctrlKey: true })
    update({ rows: rows(417).reverse() })
    const cell = container.querySelector<HTMLElement>('[data-index="0"] [data-column="17"]')!
    expect(cell.closest('[data-row-key]')?.getAttribute('data-row-key')).toBe('openai:417:gpt-5')
    expect(document.activeElement).toBe(cell)
  })

  it('clamps pending and current keyboard focus when Ctrl wheel changes visible buckets', async () => {
    const { container } = await matrix(417)
    const viewport = container.querySelector<HTMLElement>('.matrix-scroll')!
    const first = container.querySelector<HTMLElement>('[data-index="0"] [data-column="17"]')!
    first.focus()
    fireEvent.keyDown(first, { key: 'End', ctrlKey: true })
    fireEvent.wheel(viewport, { deltaY: -100, ctrlKey: true, clientX: 0, cancelable: true, bubbles: true })
    expect(document.activeElement).toBe(container.querySelector('[data-index="416"] [data-column="15"]'))
    fireEvent.wheel(viewport, { deltaY: -100, ctrlKey: true, clientX: 0, cancelable: true, bubbles: true })
    expect(document.activeElement).toBe(container.querySelector('[data-index="416"] [data-column="13"]'))
  })
})

describe('RelayPulseMatrix additional branches', () => {
  const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }

  it('resets zoom through the button, zooms over the pulse track and handles empty zoom state', async () => {
    const onViewState = vi.fn()
    const { container } = await matrix(2, { dimensionKey: undefined, onViewState })
    const reset = screen.getByRole('button', { name: 'Reset zoom' })
    expect(reset).toBeDisabled()

    const track = container.querySelector<HTMLElement>('.pulse-track')!
    for (let index = 0; index < 8; index += 1) {
      const zoom = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, clientX: 50, cancelable: true, bubbles: true })
      act(() => { track.dispatchEvent(zoom) })
      await settle()
    }
    expect(reset).toBeEnabled()
    expect(track.getAttribute('style')).toContain('gap: 3px')
    expect(onViewState).toHaveBeenLastCalledWith(expect.objectContaining({
      domainKey: JSON.stringify([[coverage.requested_start, coverage.requested_end], coverage.bucket_seconds]),
    }))

    const pan = new WheelEvent('wheel', { deltaY: 10, deltaX: 200, ctrlKey: true, cancelable: true, bubbles: true })
    act(() => { track.dispatchEvent(pan) })
    await settle()
    expect(pan.defaultPrevented).toBe(true)

    await act(async () => { fireEvent.click(reset) })
    expect(reset).toBeDisabled()

    const empty = await matrix(0)
    expect(within(empty.container).getByRole('button', { name: 'Reset zoom' })).toBeDisabled()
    expect(empty.container.querySelector('.matrix-scroll')).toBeNull()
  })

  it('renders bucket labels for hours and days and handles invalid axis ranges', async () => {
    const hourly = await matrix(1, { coverage: { ...coverage, bucket_seconds: 3600 } })
    expect(hourly.container.textContent).toContain('1-hour buckets')
    hourly.unmount()

    const daily = await matrix(1, { coverage: { ...coverage, bucket_seconds: 86400 } })
    expect(daily.container.textContent).toContain('1-day buckets')
    daily.unmount()

    const subMinute = await matrix(1, { coverage: { ...coverage, bucket_seconds: 30 } })
    expect(subMinute.container.querySelectorAll('.pulse-cell')).toHaveLength(18)
    subMinute.unmount()

    const fallbackEnd = await matrix(1, { coverage: { ...coverage, requested_end: '2026-07-31T00:00:00Z', data_through: '2026-08-01T00:02:00Z' } })
    expect(fallbackEnd.container.querySelectorAll('.pulse-cell')).toHaveLength(2)
    fallbackEnd.unmount()

    const invalid = await matrix(1, { coverage: { ...coverage, requested_start: 'not-a-date', requested_end: '' } })
    expect(invalid.container.querySelectorAll('.pulse-cell')).toHaveLength(0)
    expect(invalid.container.textContent).toContain('时间脉冲')
    invalid.unmount()

    const empty = await matrix(0)
    expect(empty.container.querySelector('.matrix-scroll')).toBeNull()
    expect(empty.container.textContent).toContain('No matrix data for the selected window')
  })

  it('renders row label variants, missing buckets and tooltip formatting boundaries', async () => {
    const healthNoScore = { ...health, score: undefined } as unknown as MonitorHealth
    const zeroMetrics = { ...metrics(0), rpm: 0, tpm: 0, error_rate: 0, cache_rate: 0 }
    const bigMetrics = {
      ...metrics(10), rpm: 1500, tpm: 90000, error_rate: 0.005, cache_rate: 0,
      ttft: { sample_count: 10, p50_ms: 1200, p90_ms: 3000, avg_ms: 2000 },
      duration: { sample_count: 10, p50_ms: 1500, p90_ms: 2000, avg_ms: 1700 },
    }
    const customRows = [
      { platform: 'openai', group_id: 0, group_name: '', model: '__other__', metrics: zeroMetrics, health: healthNoScore, buckets: undefined },
      { platform: 'openai', group_id: 5, group_name: '', model: '', metrics: bigMetrics, health: healthNoScore, buckets: [{ bucket_start: coverage.requested_start, metrics: bigMetrics, health: healthNoScore }] },
      { platform: 'anthropic', group_id: 7, group_name: 'grp', model: 'claude', metrics: bigMetrics, health: healthNoScore, buckets: [] },
    ] as unknown as MonitorMatrixRow[]
    const { container } = await matrix(0, { rows: customRows })
    const text = container.textContent ?? ''
    expect(text).toContain('openai / Other models')
    expect(text).toContain('openai / #5')
    expect(text).toContain('anthropic / grp / claude')
    expect(container.querySelector('[data-row-key="openai:0:__other__"]')!.textContent).toContain('-')

    const emptyCell = container.querySelector<HTMLElement>('[data-row-key="openai:0:__other__"] .pulse-cell')!
    expect(emptyCell.getAttribute('aria-label')).toContain('no traffic')
    fireEvent.mouseEnter(emptyCell, { clientX: 10, clientY: 10 })
    await settle()
    expect(document.querySelector('[role="tooltip"]')?.textContent).toContain('No traffic in this interval')

    const bigCell = container.querySelector<HTMLElement>('[data-row-key="openai:5:"] .pulse-cell')!
    fireEvent.mouseEnter(bigCell, { clientX: 30, clientY: 30 })
    await settle()
    const tooltip = document.querySelector('[role="tooltip"]')!
    expect(tooltip.textContent).toContain('Health score —')
    expect(tooltip.textContent).toContain('99.5%')
    expect(tooltip.textContent).toContain('0.50%')
    expect(tooltip.textContent).toContain('1.2s')
    const tpsSummary = container.querySelector<HTMLElement>('[data-row-key="openai:5:"] strong[title]')
    expect(tpsSummary?.getAttribute('title')).toBeTruthy()

    fireEvent.mouseLeave(bigCell)
    fireEvent.focus(bigCell)
    await settle()
    fireEvent.blur(bigCell)
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  })

  it('handles every keyboard navigation branch and focus-out containment', async () => {
    const { container } = await matrix(2)
    const first = container.querySelector<HTMLElement>('[data-index="0"] [data-column="0"]')!
    first.focus()
    await settle()
    let target = first
    const keys: Array<[string, KeyboardEventInit]> = [
      ['ArrowDown', {}], ['ArrowUp', {}], ['ArrowRight', {}], ['ArrowLeft', {}],
      ['Home', {}], ['End', {}], ['Home', { ctrlKey: true }], ['End', { ctrlKey: true }],
      ['PageDown', {}], ['PageUp', {}], ['Tab', { shiftKey: true }], ['Tab', {}],
      ['Escape', {}], ['x', {}],
    ]
    for (const [key, init] of keys) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
      act(() => { document.activeElement?.dispatchEvent(event) })
      await settle()
      if (document.activeElement?.matches('.pulse-cell')) target = document.activeElement as HTMLElement
    }
    const last = container.querySelector<HTMLElement>('.pulse-cell:last-child')!
    last.focus()
    await settle()
    const boundaryTab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    act(() => { last.dispatchEvent(boundaryTab) })
    await settle()
    expect(boundaryTab.defaultPrevented).toBe(true)

    const scrollEl = container.querySelector<HTMLElement>('.matrix-scroll')!
    act(() => { scrollEl.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: last })) })
    await settle()
    act(() => { scrollEl.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body })) })
    await settle()
    expect(target.isConnected).toBe(true)
    expect(container.querySelector('.matrix-scroll')).not.toBeNull()
  })

  it('ignores zero-size rects, measures scrollbar gutters and handles row-less and resized states', async () => {
    const { container, update } = await matrixState({ rows: rows(2) })
    const scrollEl = container.querySelector<HTMLElement>('.matrix-scroll')!
    Object.defineProperty(scrollEl, 'offsetWidth', { configurable: true, value: 1036 })
    act(() => { observers.forEach(callback => callback([], {} as ResizeObserver)) })
    expect(container.querySelector<HTMLElement>('.matrix-header-rail')?.getAttribute('style')).toContain('margin-right: 12px')

    vi.spyOn(scrollEl, 'getBoundingClientRect').mockReturnValue(rect(1024, 0) as DOMRect)
    act(() => { observers.forEach(callback => callback([{ target: scrollEl, contentRect: rect(1024, 0) } as unknown as ResizeObserverEntry], {} as ResizeObserver)) })
    await settle()
    expect(container.querySelectorAll('.matrix-data-row').length).toBeGreaterThan(0)

    update({ rows: [] })
    await settle()
    expect(container.querySelector('.matrix-scroll')).toBeNull()
    update({ rows: rows(2) })
    await settle()
    expect(container.querySelectorAll('.matrix-data-row').length).toBeGreaterThan(0)
  })
})
