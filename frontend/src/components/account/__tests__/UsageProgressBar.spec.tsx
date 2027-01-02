import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UsageProgressBar from '../UsageProgressBar'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-03-17T00:00:00Z')) })
afterEach(() => vi.useRealTimers())

function bar(container: HTMLElement) { return container.querySelector<HTMLElement>('.h-1\\.5 > div')! }
function percent(container: HTMLElement) { return container.querySelector<HTMLElement>('.h-1\\.5 + span')! }
function label(container: HTMLElement) { return container.querySelector<HTMLElement>('.gap-1 > span')! }

describe('UsageProgressBar', () => {
  it.each([[0, true], [12, true], [0, false]])('shows the future countdown for utilization %s and showNowWhenIdle=%s', (utilization, showNowWhenIdle) => {
    const { container } = render(<UsageProgressBar label="5h" utilization={utilization} resetsAt="2026-03-17T02:30:00Z" showNowWhenIdle={showNowWhenIdle} color="indigo" />)
    expect(container).toHaveTextContent('2h 30m')
    expect(container).not.toHaveTextContent('usage.resetNow')
    expect(container).not.toHaveTextContent('usage.resetPending')
  })

  it('refreshes an active window countdown when a background tab becomes visible', () => {
    const view = render(<UsageProgressBar label="5h" utilization={12} resetsAt="2026-03-17T02:30:00Z" color="indigo" />)
    expect(view.container).toHaveTextContent('2h 30m')
    vi.setSystemTime(new Date('2026-03-17T01:00:00Z'))
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(view.container).toHaveTextContent('1h 30m')
    view.unmount()
    vi.setSystemTime(new Date('2026-03-17T01:30:00Z'))
    document.dispatchEvent(new Event('visibilitychange'))
    expect(screen.queryByText('1h 30m')).not.toBeInTheDocument()
  })

  it('shows pending after expiry only when utilization is positive', () => {
    const view = render(<UsageProgressBar label="5h" utilization={53} resetsAt="2026-03-16T22:00:00Z" color="indigo" />)
    expect(view.container).toHaveTextContent('usage.resetPending')
    expect(view.container).not.toHaveTextContent('usage.resetNow')
    view.rerender(<UsageProgressBar label="5h" utilization={0} resetsAt="2026-03-16T22:00:00Z" color="indigo" />)
    expect(view.container).toHaveTextContent('usage.resetNow')
    expect(view.container).not.toHaveTextContent('usage.resetPending')
  })

  it('shows full capacity green, then shrinks and turns red as remaining capacity falls', () => {
    const view = render(<UsageProgressBar label="Req" utilization={100} remainingCapacity color="indigo" />)
    expect(view.container).toHaveTextContent('100%')
    expect(bar(view.container)).toHaveStyle({ width: '100%' })
    expect(bar(view.container)).toHaveClass('bg-green-500')
    view.rerender(<UsageProgressBar label="Req" utilization={15} remainingCapacity color="indigo" />)
    expect(view.container).toHaveTextContent('15%')
    expect(bar(view.container)).toHaveStyle({ width: '15%' })
    expect(bar(view.container)).toHaveClass('bg-red-500')
    view.rerender(<UsageProgressBar label="Req" utilization={0} remainingCapacity color="indigo" />)
    expect(bar(view.container)).toHaveStyle({ width: '0%' })
    expect(bar(view.container)).toHaveClass('bg-red-500')
  })

  it('caps over-limit utilization at a full red bar and grades the 75/90 boundaries', () => {
    const view = render(<UsageProgressBar label="5h" utilization={120} color="indigo" />)
    expect(view.container).toHaveTextContent('120%')
    expect(bar(view.container)).toHaveStyle({ width: '100%' })
    expect(bar(view.container)).toHaveClass('bg-red-500')
    for (const [value, color, textClass] of [[74, 'bg-green-500', 'surface-muted'], [75, 'bg-amber-500', 'text-amber-600'], [89, 'bg-amber-500', 'text-amber-600'], [90, 'bg-red-500', 'text-red-600']] as const) {
      view.rerender(<UsageProgressBar label="5h" utilization={value} color="indigo" />)
      expect(bar(view.container)).toHaveClass(color)
      expect(percent(view.container)).toHaveClass(textClass)
    }
  })

  it('keeps fixed label columns by default and bounded left-aligned labels in auto width', () => {
    const view = render(<UsageProgressBar label="5h" utilization={30} color="indigo" />)
    expect(label(view.container)).toHaveClass('w-[32px]', 'text-center')
    expect(label(view.container)).not.toHaveClass('max-w-[72px]')
    expect(percent(view.container)).toHaveClass('w-[32px]', 'text-right')
    view.rerender(<UsageProgressBar label="Pro/7 天" utilization={30} color="purple" labelWidth="auto" />)
    expect(label(view.container)).toHaveTextContent('Pro/7 天')
    expect(label(view.container)).toHaveClass('max-w-[72px]', 'truncate', 'text-left')
    expect(label(view.container)).not.toHaveClass('w-[32px]', 'text-center')
    expect(percent(view.container)).toHaveClass('w-[32px]', 'text-right')
  })
})
