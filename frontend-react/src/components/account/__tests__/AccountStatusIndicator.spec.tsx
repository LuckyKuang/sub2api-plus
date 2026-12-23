import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Account } from '@/types'
import { AccountStatusIndicator } from '../AccountStatusIndicator'
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const until = '2099-07-11T13:00:00Z'
function show(models: string[], overages = false, overrides: Partial<Account> = {}) {
  const limits = Object.fromEntries(models.map(model => [model, { rate_limit_reset_at: until }]))
  return render(<AccountStatusIndicator account={{
    id: 1, platform: 'antigravity', type: 'oauth', status: 'active', schedulable: true,
    extra: { allow_overages: overages, model_rate_limits: limits }, ...overrides,
  } as Account} />).container
}

// A recoverable limit wins over an older scheduling block. Expired model
// limits vanish, overages require available credits, display never writes.
describe('AccountStatusIndicator', () => {
  it('Claude 5 系列模型限流时显示 Opus 和 Sonnet 的短别名', () => {
    const view = show(['claude-opus-5', 'claude-sonnet-5', 'claude-sonnet-5-5'])
    for (const short of ['COpus5', 'CSon5', 'CSon55']) expect(view).toHaveTextContent(short)
    expect(view).not.toHaveTextContent('claude-sonnet-5')
  })
  it.each([['claude-fable-5-2', 'CFable52'], ['claude-mythos-5-2', 'CMythos52'], ['claude-opus-5-6', 'COpus56'], ['claude-sonnet-5-6', 'CSon56']])('shows a short rate-limit badge for %s', (model, alias) => {
    const view = show([model], false, { platform: 'anthropic' })
    expect(view).toHaveTextContent(alias)
    expect(view).not.toHaveTextContent(model)
  })
  it('Grok 账号额度限流时显示自动恢复时间而非临时不可调度', () => {
    const view = show([], false, { platform: 'grok', rate_limit_reset_at: until, temp_unschedulable_until: '2099-07-11T12:30:00Z' })
    expect(view.querySelector('.badge-warning')?.textContent).toBe('admin.accounts.status.rateLimited')
    expect(view).toHaveTextContent('admin.accounts.status.rateLimitedAutoResume')
    expect(view).not.toHaveTextContent('admin.accounts.status.tempUnschedulable')
  })
  it('模型限流 + overages 启用 + 无 AICredits key → 显示 ⚡ (credits_active)', () => {
    const view = show(['claude-sonnet-4-5'], true)
    expect(view).toHaveTextContent('⚡')
    expect(view).toHaveTextContent('CSon45')
  })
  it('模型限流 + overages 未启用 → 普通限流样式（无 ⚡）', () => {
    const view = show(['claude-sonnet-4-5'])
    expect(view).toHaveTextContent('CSon45')
    expect(view).not.toHaveTextContent('⚡')
  })
  it('AICredits key 生效 → 显示积分已用尽 (credits_exhausted)', () => {
    expect(show(['AICredits'], true)).toHaveTextContent('admin.accounts.status.creditsExhausted')
  })
  it('模型限流 + overages 启用 + AICredits key 生效 → 普通限流样式（积分耗尽，无 ⚡）', () => {
    const view = show(['claude-sonnet-4-5', 'AICredits'], true)
    expect(view).toHaveTextContent('CSon45')
    expect(view).not.toHaveTextContent('⚡')
    expect(view).toHaveTextContent('admin.accounts.status.creditsExhausted')
  })
  it('hides expired limits', () => {
    const view = show([], false, { rate_limit_reset_at: '2000-01-01T00:00:00Z' })
    expect(view).toHaveTextContent('admin.accounts.status.active')
    expect(view).not.toHaveTextContent('admin.accounts.status.rateLimited')
  })
  it('shows the error status instead of a stale limit or scheduling countdown', () => {
    const view = show([], false, { status: 'error', rate_limit_reset_at: until, overload_until: until, temp_unschedulable_until: until })
    expect(view.querySelector('.badge-danger')?.textContent).toBe('admin.accounts.status.error')
    expect(view).not.toHaveTextContent('admin.accounts.status.rateLimited')
    expect(view).not.toHaveTextContent('admin.accounts.status.overloaded')
    expect(view).not.toHaveTextContent('admin.accounts.status.tempUnschedulable')
  })
})
