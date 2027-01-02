import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { AccountPlatform } from '@/types'
import PlatformTypeBadge from '../PlatformTypeBadge'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const show = (planType: string, platform: AccountPlatform = 'openai') =>
  render(<PlatformTypeBadge type="oauth" platform={platform} planType={planType} />).container

// legacy plan badges localize known SKUs, preserve unknowns and provider
// naming, and never infer a subscription from a different platform.
describe('PlatformTypeBadge ChatGPT plan tiers', () => {
  it('labels pro / chatgptpro as Pro 200 with the Pro color', () => {
    for (const sku of ['pro', 'chatgptpro', 'PRO']) {
      const view = show(sku)
      expect(view).toHaveTextContent('Pro 200')
      expect(view.innerHTML).toContain('bg-violet-100')
    }
  })
  it('labels prolite as Pro 100 sharing the Pro color', () => {
    for (const sku of ['prolite', 'PROLITE', 'pro_lite']) {
      const view = show(sku)
      expect(view).toHaveTextContent('Pro 100')
      expect(view.innerHTML).toContain('bg-violet-100')
      expect(view).not.toHaveTextContent('Pro 200')
    }
  })
  it('labels team as Business with the Team color', () => {
    const view = show('team')
    expect(view).toHaveTextContent('Business')
    expect(view.innerHTML).toContain('bg-indigo-100')
  })
  it('labels self_serve_business_prolite as Business Premium sharing the Team color', () => {
    for (const sku of ['self_serve_business_prolite', 'selfservebusinessprolite']) {
      const view = show(sku)
      expect(view).toHaveTextContent('Business Premium')
      expect(view.innerHTML).toContain('bg-indigo-100')
      expect(view).not.toHaveTextContent('self_serve_business_prolite')
    }
  })
  it('keeps plus, free and abnormal labels unchanged', () => {
    const plus = show('plus'), free = show('free'), abnormal = show('abnormal')
    expect(plus).toHaveTextContent('Plus')
    expect(plus.innerHTML).toContain('bg-sky-100')
    expect(free).toHaveTextContent('Free')
    expect(free.innerHTML).toContain('surface-inset')
    expect(abnormal).toHaveTextContent('admin.accounts.subscriptionAbnormal')
    expect(abnormal.innerHTML).toContain('bg-red-100')
  })
  it('falls back to the raw value for unknown plans', () => {
    const view = show('future_sku')
    expect(view).toHaveTextContent('future_sku')
    expect(view.innerHTML).not.toMatch(/bg-(indigo|violet)-100/)
  })
  it('does not apply the ChatGPT tier naming to other platforms', () => {
    for (const platform of ['antigravity', 'grok'] as const) {
      const view = show('pro', platform)
      expect(view).toHaveTextContent('Pro')
      expect(view).not.toHaveTextContent('Pro 200')
    }
    const team = show('team', 'antigravity')
    expect(team).toHaveTextContent('Team')
    expect(team).not.toHaveTextContent('Business')
  })
})

describe('new Codex subscription labels', () => {
  it.each([
    ['promax', 'Pro 500', 'bg-violet-100'], ['go', 'Go', ''], ['ent26', 'Enterprise', 'bg-indigo-100'],
    ['enterprise_cbp_automation', 'Enterprise (Automation)', 'bg-indigo-100'],
    ['self_serve_business_usage_based', 'Business', 'bg-indigo-100'], ['business', 'Enterprise', 'bg-indigo-100'],
    ['edu_plus', 'Edu Plus', 'bg-indigo-100'], ['edu_pro', 'Edu Pro', 'bg-indigo-100'],
  ])('displays %s', (sku, label, color) => {
    const view = show(sku)
    expect(view).toHaveTextContent(label)
    if (color) expect(view.innerHTML).toContain(color)
  })
})
