import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { getPlatformTagClass, getPlatformTextClass } from '@/components/admin/channel/types'
import { platformAccentColor } from '@/utils/platformColors'
import StepFunUsageSettings from '../StepFunUsageSettings'

vi.mock('i18next', () => ({
  default: {
    t: (key: string) => key,
    resolvedLanguage: 'en',
    language: 'en',
    on: vi.fn(),
    off: vi.fn(),
  },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

describe('StepFunUsageSettings', () => {
  it('shows the configured mode and endpoint without the automatic hint in manual mode', () => {
    render(<StepFunUsageSettings modelValue="manual" className="custom" />)

    expect(screen.getByText('admin.accounts.cnProviders.stepfun.usageQuery')).toBeVisible()
    expect(screen.getByText('GET https://api.stepfun.com/step_plan/v1/usage')).toBeVisible()
    expect(screen.getByRole('combobox')).toHaveTextContent('admin.accounts.cnProviders.stepfun.usageManual')
    expect(screen.queryByText('admin.accounts.cnProviders.stepfun.usageAutoHint')).not.toBeInTheDocument()
    expect(document.querySelector('.custom')).not.toBeNull()
  })

  it('shows the automatic hint only when the persisted mode is auto', () => {
    const view = render(<StepFunUsageSettings modelValue="manual" />)
    expect(screen.queryByText('admin.accounts.cnProviders.stepfun.usageAutoHint')).not.toBeInTheDocument()

    view.rerender(<StepFunUsageSettings modelValue="auto" />)
    expect(screen.getByText('admin.accounts.cnProviders.stepfun.usageAutoHint')).toBeVisible()
    expect(screen.getByRole('combobox')).toHaveTextContent('admin.accounts.cnProviders.stepfun.usageAuto')
  })

  it.each([
    ['admin.accounts.cnProviders.stepfun.usageAuto', 'auto'],
    ['admin.accounts.cnProviders.stepfun.usageManual', 'manual'],
    ['admin.accounts.cnProviders.stepfun.usageNotConfigured', ''],
  ])('emits the selected normalized mode for %s', (label, expected) => {
    const onUpdateModelValue = vi.fn()
    render(<StepFunUsageSettings modelValue="manual" onUpdateModelValue={onUpdateModelValue} />)

    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(screen.getByRole('option', { name: label }))

    expect(onUpdateModelValue).toHaveBeenLastCalledWith(expected)
  })

  it('does not require an update handler or a configured value', () => {
    render(<StepFunUsageSettings />)

    expect(screen.getByRole('combobox')).toBeVisible()
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(screen.getByRole('option', { name: 'admin.accounts.cnProviders.stepfun.usageAuto' }))
    expect(screen.getByRole('combobox')).toBeVisible()
  })

  it('uses the same cyan platform identity in charts and channel pricing', () => {
    expect(platformAccentColor('stepfun')).toBe('#06b6d4')
    expect(getPlatformTagClass('stepfun')).toContain('bg-cyan-100')
    expect(getPlatformTextClass('stepfun')).toContain('text-cyan-700')
  })
})
