import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import EndpointPopover from '../EndpointPopover'

const copyToClipboard = vi.hoisted(() => vi.fn().mockResolvedValue(true))

const messages: Record<string, string> = {
  'keys.endpoints.title': 'API 端点',
  'keys.endpoints.default': '默认',
  'keys.endpoints.copied': '已复制',
  'keys.endpoints.copiedHint': '已复制到剪贴板',
  'keys.endpoints.clickToCopy': '点击可复制此端点',
  'keys.endpoints.speedTest': '测速',
}
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => messages[key] ?? key, i18n: { language: 'en' } }),
}))
vi.mock('@/hooks/useClipboard', () => ({ useClipboard: () => ({ copied: false, copyToClipboard }) }))

beforeEach(() => { vi.clearAllMocks(); copyToClipboard.mockResolvedValue(true) })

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
})
