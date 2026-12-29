import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import MonitorRankBadge from '../MonitorRankBadge'

vi.mock('@/lib/compatRuntime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/compatRuntime')>()
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string, params?: { n: number }) => params ? `${key}:${params.n}` : key,
    }),
  }
})

function renderBadge(rank: number | null | undefined) {
  return render(<MonitorRankBadge rank={rank} />)
}

describe('MonitorRankBadge', () => {
  // Success: podium ranks have matching medal colors and accessible names.
  // Boundary: missing, non-finite, non-positive and fractional ranks.
  // Side effects: only podium ranks expose decorative trophy artwork; prop updates
  // remove stale medals and colors, and no interactive element is introduced.
  it.each([
    [1, '#1', 'text-amber-600 dark:text-amber-400', 'channelMonitorV2.rank.gold', ['#FFD524', '#F5B200', '#B45309']],
    [2, '#2', 'text-slate-500 dark:text-slate-300', 'channelMonitorV2.rank.silver', ['#E5E7EB', '#9CA3AF', '#4B5563']],
    [3, '#3', 'text-amber-800 dark:text-amber-600', 'channelMonitorV2.rank.bronze', ['#E8A86A', '#CD7F32', '#8B5A2B']],
  ] as const)('renders rank %i with its medal palette and accessible name', (rank, label, colorClass, title, palette) => {
    const { container } = renderBadge(rank)
    const root = container.querySelector('span')!
    expect(root.textContent).toContain(label)
    expect(root.className.split(' ')).toEqual(expect.arrayContaining(colorClass.split(' ')))
    expect(root.getAttribute('title')).toBe(title)
    expect(container.querySelector('.sr-only')?.textContent).toBe(title)
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    const fills = Array.from(container.querySelectorAll('path')).map(path => path.getAttribute('fill'))
    expect(fills).toEqual(expect.arrayContaining([...palette]))
  })

  it.each([
    [4, '#4', 'channelMonitorV2.rank.place:4'],
    [12.9, '#12', 'channelMonitorV2.rank.place:12'],
    [0, '—', 'channelMonitorV2.rank.unranked'],
    [-2, '—', 'channelMonitorV2.rank.unranked'],
    [null, '—', 'channelMonitorV2.rank.unranked'],
    [undefined, '—', 'channelMonitorV2.rank.unranked'],
    [NaN, '—', 'channelMonitorV2.rank.unranked'],
    [Infinity, '—', 'channelMonitorV2.rank.unranked'],
  ] as const)('renders rank %s without a trophy or medal color', (rank, label, title) => {
    const { container } = renderBadge(rank)
    const root = container.querySelector('span')!
    expect(root.textContent).toBe(label)
    expect(root.getAttribute('title')).toBe(title)
    expect(root.className).not.toContain('text-amber-600')
    expect(root.className).not.toContain('dark:text-amber-400')
    expect(root.querySelector('svg')).toBeNull()
    expect(root.querySelector('.sr-only')).toBeNull()
  })

  it('floors a fractional podium rank and removes stale styling when rank changes', () => {
    const view = renderBadge(1.9)
    const root = () => view.container.querySelector('span')!
    expect(root().textContent).toContain('#1')
    expect(view.container.querySelectorAll('path')).toHaveLength(5)

    view.rerender(<MonitorRankBadge rank={9} />)
    expect(root().textContent).toBe('#9')
    expect(root().getAttribute('title')).toBe('channelMonitorV2.rank.place:9')
    expect(view.container.querySelector('svg')).toBeNull()
    expect(view.container.querySelector('.text-xs')?.className).toContain('surface-muted')

    view.rerender(<MonitorRankBadge rank={null} />)
    expect(root().textContent).toBe('—')
  })

  it('is presentational and exposes no button, link or input', () => {
    const view = renderBadge(1)
    expect(view.container.querySelector('button')).toBeNull()
    expect(view.container.querySelector('a')).toBeNull()
    expect(view.container.querySelector('input')).toBeNull()
  })
})
