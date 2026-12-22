import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

import MonitorRankBadge from '../MonitorRankBadge.vue'

vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string, params?: { n: number }) => params ? `${key}:${params.n}` : key,
  }),
}))

const mountBadge = (rank: number | null | undefined) => mount(MonitorRankBadge, { props: { rank } })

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
    const wrapper = mountBadge(rank)
    const root = wrapper.get('span')

    expect(root.text()).toContain(label)
    expect(root.classes()).toEqual(expect.arrayContaining(colorClass.split(' ')))
    expect(root.attributes('title')).toBe(title)
    expect(wrapper.get('.sr-only').text()).toBe(title)
    expect(wrapper.get('svg').attributes('aria-hidden')).toBe('true')
    expect(wrapper.findAll('path').map(path => path.attributes('fill'))).toEqual(expect.arrayContaining([...palette]))
    wrapper.unmount()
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
    const wrapper = mountBadge(rank)
    const root = wrapper.get('span')

    expect(root.text()).toBe(label)
    expect(root.attributes('title')).toBe(title)
    expect(root.classes()).not.toContain('text-amber-600')
    expect(root.classes()).not.toContain('dark:text-amber-400')
    expect(root.find('svg').exists()).toBe(false)
    expect(root.find('.sr-only').exists()).toBe(false)
    wrapper.unmount()
  })

  it('floors a fractional podium rank and removes stale styling when rank changes', async () => {
    const wrapper = mountBadge(1.9)
    expect(wrapper.get('span').text()).toContain('#1')
    expect(wrapper.findAll('path')).toHaveLength(5)

    await wrapper.setProps({ rank: 9 })
    expect(wrapper.get('span').text()).toBe('#9')
    expect(wrapper.get('span').attributes('title')).toBe('channelMonitorV2.rank.place:9')
    expect(wrapper.find('svg').exists()).toBe(false)
    expect(wrapper.get('.text-xs').classes()).toContain('surface-muted')

    await wrapper.setProps({ rank: null })
    expect(wrapper.get('span').text()).toBe('—')
    wrapper.unmount()
  })

  it('is presentational and exposes no button, link or input', () => {
    const wrapper = mountBadge(1)
    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.find('a').exists()).toBe(false)
    expect(wrapper.find('input').exists()).toBe(false)
    wrapper.unmount()
  })
})
