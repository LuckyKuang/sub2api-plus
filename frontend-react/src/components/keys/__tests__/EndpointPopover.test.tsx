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
vi.mock('i18next', () => ({
  default: {
    t: (key: string) => messages[key] ?? key,
    resolvedLanguage: 'en', language: 'en', on: vi.fn(), off: vi.fn(),
  },
}))
vi.mock('@/lib/vueCompatServices', () => ({ useClipboard: () => ({ copyToClipboard }) }))

beforeEach(() => { vi.clearAllMocks(); copyToClipboard.mockResolvedValue(true) })

describe('EndpointPopover', () => {
  it('renders the description hint above the URL rather than an old title icon', () => {
    const { container } = render(<EndpointPopover apiBaseUrl="https://default.example.com/v1" customEndpoints={[
      { name: '备用线路', endpoint: 'https://backup.example.com/v1', description: '自定义说明' },
    ]} />)
    expect(container.textContent).toContain('自定义说明')
    expect(container.textContent).toContain('点击可复制此端点')
    expect(container.querySelector('[role="button"]')).not.toHaveAttribute('title')
    expect(container.querySelector('[title="自定义说明"]')).toBeNull()
  })

  it('copies the URL on click and switches to the copied hint', async () => {
    const { container } = render(<EndpointPopover apiBaseUrl="https://default.example.com/v1" customEndpoints={[]} />)
    await act(async () => { await Promise.resolve() })
    fireEvent.click(container.querySelector('[role="button"]')!)
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(copyToClipboard).toHaveBeenCalledWith('https://default.example.com/v1', '已复制')
    expect(container.textContent).toContain('已复制到剪贴板')
    expect(screen.getByRole('button', { name: '已复制到剪贴板' })).toBeInTheDocument()
  })
})
