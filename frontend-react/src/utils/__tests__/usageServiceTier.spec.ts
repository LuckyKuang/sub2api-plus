import { describe, expect, it } from 'vitest'
import { formatRequestedServiceTier, formatResponseServiceTier, formatUsageServiceTier, getUsageServiceTierLabel, normalizeUsageServiceTier } from '@/utils/usageServiceTier'

const t = (key: string) => ({
  'admin.usage.serviceTierUnrecorded': '未记录',
  'admin.usage.serviceTierUnspecified': '未指定',
  'admin.usage.serviceTierNotReturned': '未返回',
  'usage.serviceTierPriority': 'Fast',
  'usage.serviceTierStandard': 'Standard',
  'usage.serviceTierFlex': 'Flex',
  'usage.serviceTierUltrafast': 'Ultra Fast',
})[key] ?? key

describe('admin service tier diagnostics', () => {
  // Requirement: request Fast and response default must remain distinct.
  it.each(['priority', 'fast', ' PRIORITY '])('labels requested %s as Fast', tier => {
    expect(formatRequestedServiceTier(tier, t)).toBe('Fast')
  })
  it.each(['default', 'priority', 'fast', 'auto', 'provider-tier'])('preserves response %s', tier => {
    expect(formatResponseServiceTier(tier, t)).toBe(tier)
  })
  it('distinguishes historical records from newly captured absence', () => {
    expect(formatRequestedServiceTier(null, t)).toBe('未记录')
    expect(formatResponseServiceTier(undefined, t)).toBe('未记录')
    expect(formatRequestedServiceTier('', t)).toBe('未指定')
    expect(formatResponseServiceTier('', t)).toBe('未返回')
    expect(formatRequestedServiceTier('flex', t)).toBe('flex')
  })

  // Requirement: cost details use the upstream formatter, including its
  // Standard fallback for missing values and passthrough for unknown values.
  it.each([
    ['priority', 'Fast'],
    [' FAST ', 'Fast'],
    ['default', 'Standard'],
    ['standard', 'Standard'],
    ['flex', 'Flex'],
    ['ultrafast', 'Ultra Fast'],
    ['provider-tier', 'provider-tier'],
    ['auto', 'auto'],
    ['scale', 'scale'],
  ])('labels service tier %s as %s', (tier, label) => {
    expect(getUsageServiceTierLabel(tier, t)).toBe(label)
  })

  it.each([null, undefined, '', '   '])('defaults missing service tier %s to Standard', tier => {
    expect(normalizeUsageServiceTier(tier)).toBeNull()
    expect(formatUsageServiceTier(tier)).toBe('standard')
    expect(getUsageServiceTierLabel(tier, t)).toBe('Standard')
  })
})
