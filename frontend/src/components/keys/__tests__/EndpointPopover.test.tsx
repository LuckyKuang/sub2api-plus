import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EndpointPopover from '../EndpointPopover'

const copyToClipboard = vi.hoisted(() => vi.fn().mockResolvedValue(true))

const messages: Record<string, string> = {
  'keys.endpoints.title': 'API 端点',
  'keys.endpoints.default': '默认',
  'keys.endpoints.defaultName': '默认API端点',
  'keys.endpoints.copied': '已复制',
  'keys.endpoints.copiedHint': '已复制到剪贴板',
  'keys.endpoints.clickToCopy': '点击可复制此端点',
  'keys.endpoints.speedTest': '测速',
  'keys.endpoints.latencyTesting': '测速中…',
  'keys.endpoints.unreachable': '不可达',
  'keys.endpoints.refreshLatency': '重新测速',
  'keys.endpoints.latencyHint': '延迟是当前浏览器请求各线路 /health 的耗时。',
}
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => messages[key] ?? key, i18n: { language: 'en' } }),
}))
vi.mock('@/hooks/useClipboard', () => ({ useClipboard: () => ({ copied: false, copyToClipboard }) }))

const fetchMock = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  copyToClipboard.mockResolvedValue(true)
  fetchMock.mockRejectedValue(new Error('offline'))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('EndpointPopover', () => {
  it('keeps the hint bubble hidden until the endpoint is clicked', () => {
    const { container } = render(<EndpointPopover apiBaseUrl="https://default.example.com/v1" customEndpoints={[
      { name: '备用线路', endpoint: 'https://backup.example.com/v1', description: '自定义说明' },
    ]} />)
    expect(container.textContent).toContain('自定义说明')
    expect(container.textContent).toContain('点击可复制此端点')
    const tooltip = container.querySelector('[role="status"]')!
    expect(tooltip).toHaveAttribute('aria-hidden', 'true')
    expect(tooltip).toHaveClass('opacity-0')
    expect(tooltip.className).not.toContain('group-hover/endpoint')
    expect(container.querySelector('[role="button"]')).not.toHaveAttribute('title')
    expect(container.querySelector('[title="自定义说明"]')).toBeNull()
  })

  it('shows the copied hint only after clicking and hides it again', async () => {
    vi.useFakeTimers()
    try {
      const { container } = render(<EndpointPopover apiBaseUrl="https://default.example.com/v1" customEndpoints={[]} />)
      const tooltip = container.querySelector('[role="status"]')!
      expect(tooltip).toHaveAttribute('aria-hidden', 'true')
      expect(tooltip).toHaveClass('opacity-0')

      await act(async () => { fireEvent.click(container.querySelector('[role="button"]')!) })
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
      expect(copyToClipboard).toHaveBeenCalledWith('https://default.example.com/v1', '已复制')
      expect(tooltip).toHaveAttribute('aria-hidden', 'false')
      expect(tooltip).toHaveClass('opacity-100')
      expect(tooltip).toHaveTextContent('已复制到剪贴板')
      expect(screen.getByRole('button', { name: '已复制到剪贴板' })).toBeInTheDocument()

      act(() => { vi.advanceTimersByTime(1800) })
      expect(tooltip).toHaveAttribute('aria-hidden', 'true')
      expect(tooltip).toHaveClass('opacity-0')
      expect(tooltip).toHaveTextContent('点击可复制此端点')
    } finally {
      vi.useRealTimers()
    }
  })

  it('renders custom endpoint names in the green accent class and shows measured latency', async () => {
    let clock = 0
    vi.spyOn(performance, 'now').mockImplementation(() => (clock += 100))
    fetchMock.mockImplementation((url: string) => url.includes('backup')
      ? Promise.reject(new Error('unreachable'))
      : Promise.resolve({ ok: true, type: 'opaque' }))
    const { container } = render(<EndpointPopover apiBaseUrl="https://default.example.com/v1" customEndpoints={[
      { name: '优化端点', endpoint: 'https://backup.example.com/v1', description: '' },
    ]} />)
    const names = [...container.querySelectorAll('.surface-subcard > span.font-medium')]
    expect(names[0]).toHaveTextContent('默认API端点')
    expect(names[0]).toHaveClass('text-primary-600')
    expect(names[0]).not.toHaveClass('endpoint-name-custom')
    expect(names[1]).toHaveClass('endpoint-name-custom')
    expect(container.textContent).toContain('延迟是当前浏览器请求各线路 /health 的耗时。')

    await waitFor(() => expect(container.querySelectorAll('.endpoint-latency')).toHaveLength(2))
    await waitFor(() => {
      const badges = [...container.querySelectorAll('.endpoint-latency')]
      expect(badges[0]).toHaveClass('is-ok')
      expect(badges[0]!.textContent).toMatch(/\d+ ms/)
      expect(badges[1]).toHaveClass('is-unreachable')
      expect(badges[1]!.textContent).toBe('不可达')
    })
    expect(fetchMock).toHaveBeenCalledWith('https://default.example.com/health', expect.objectContaining({ mode: 'no-cors', cache: 'no-store' }))
    expect(fetchMock).toHaveBeenCalledWith('https://backup.example.com/health', expect.objectContaining({ mode: 'no-cors' }))

    // Refresh re-runs every probe and restores the measured state.
    const calls = fetchMock.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: '重新测速' }))
    await waitFor(() => expect(fetchMock.mock.calls.length).toBe(calls + 2))
    await waitFor(() => {
      const badges = [...container.querySelectorAll('.endpoint-latency')]
      expect(badges[0]).toHaveClass('is-ok')
      expect(badges[1]).toHaveClass('is-unreachable')
    })
  })
})
