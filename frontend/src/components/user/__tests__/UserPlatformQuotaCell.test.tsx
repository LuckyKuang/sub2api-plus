import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import UserPlatformQuotaCell from '../UserPlatformQuotaCell'
import type { PlatformQuotaItem } from '@/api/admin/users'

vi.mock('i18next', () => ({
  default: { t: (key: string) => key, resolvedLanguage: 'en', language: 'en', on: vi.fn(), off: vi.fn() },
}))

function item(over: Partial<PlatformQuotaItem> & { platform: PlatformQuotaItem['platform'] }): PlatformQuotaItem {
  return {
    daily_limit_usd: null, weekly_limit_usd: null, monthly_limit_usd: null,
    daily_usage_usd: 0, weekly_usage_usd: 0, monthly_usage_usd: 0,
    ...over,
  } as PlatformQuotaItem
}

describe('UserPlatformQuotaCell', () => {
  it('renders a loading placeholder when quotas are undefined', () => {
    const { container } = render(<UserPlatformQuotaCell quotas={undefined} />)
    expect(container).toHaveTextContent('…')
    expect(container.innerHTML).not.toContain('admin.users.platformQuota.cellNotConfigured')
  })

  it('renders not configured for an empty array', () => {
    const { container } = render(<UserPlatformQuotaCell quotas={[]} />)
    expect(container.innerHTML).toContain('admin.users.platformQuota.cellNotConfigured')
  })

  it('treats a platform record whose limits are all null as not configured', () => {
    const { container } = render(<UserPlatformQuotaCell quotas={[item({ platform: 'openai', daily_usage_usd: 5 })]} />)
    expect(container.innerHTML).toContain('admin.users.platformQuota.cellNotConfigured')
  })

  it('renders configured usage and limits, dashes null windows and trims money zeros', () => {
    const { container } = render(<UserPlatformQuotaCell quotas={[
      item({ platform: 'anthropic', daily_limit_usd: 100, daily_usage_usd: 30, weekly_limit_usd: null, weekly_usage_usd: 0, monthly_limit_usd: 2000, monthly_usage_usd: 90.5 }),
    ]} />)
    expect(container.innerHTML).toContain('anthropic')
    expect(container.innerHTML).toContain('30/100')
    expect(container.innerHTML).toContain('0/—')
    expect(container.innerHTML).toContain('90.5/2000')
  })

  it('orders platforms by the catalog and hides platforms without limits', () => {
    const { container } = render(<UserPlatformQuotaCell quotas={[
      item({ platform: 'gemini', monthly_limit_usd: 50 }),
      item({ platform: 'typesafe', daily_limit_usd: 5 }),
      item({ platform: 'anthropic', daily_limit_usd: 10 }),
      item({ platform: 'openai', daily_usage_usd: 9 }),
    ]} />)
    const text = container.textContent!
    expect(text.indexOf('anthropic')).toBeLessThan(text.indexOf('gemini'))
    expect(text.indexOf('gemini')).toBeLessThan(text.indexOf('typesafe'))
    expect(text).not.toContain('openai')
  })
})
