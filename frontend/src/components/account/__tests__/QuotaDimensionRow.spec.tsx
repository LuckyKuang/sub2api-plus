import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import QuotaDimensionRow from '../QuotaDimensionRow'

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

const hourOptions = [0, 5, 23]
const dayOptions = [{ value: 1, key: 'monday' }, { value: 3, key: 'wednesday' }]

function props(overrides: Record<string, unknown> = {}) {
  return {
    dim: 'daily' as const,
    label: 'Daily limit',
    limit: 25,
    quotaNotifyGlobalEnabled: false,
    notifyEnabled: false,
    notifyThreshold: null,
    notifyThresholdType: null,
    resetMode: 'rolling' as const,
    resetHour: null,
    resetDay: null,
    resetTimezone: null,
    hintRolling: 'Rolling hint',
    hintFixed: 'Fixed hint',
    hourOptions,
    dayOptions,
    ...overrides,
  }
}

function choose(combobox: HTMLElement, label: string) {
  fireEvent.click(combobox)
  fireEvent.click(screen.getByRole('option', { name: label }))
}

describe('QuotaDimensionRow', () => {
  it('parses limit input and clears it for an empty or invalid value', () => {
    const onUpdateLimit = vi.fn()
    render(<QuotaDimensionRow {...props({ dim: 'total', resetMode: null, onUpdateLimit })} />)

    expect(screen.getByText('Daily limit')).toBeVisible()
    expect(screen.getByText('Rolling hint')).toBeVisible()
    expect(screen.queryByText('admin.accounts.quotaResetMode')).not.toBeInTheDocument()
    expect(screen.queryAllByRole('combobox')).toHaveLength(0)

    const input = screen.getByRole('spinbutton')
    expect(input).toHaveValue(25)
    fireEvent.input(input, { target: { value: '12.5' } })
    expect(onUpdateLimit).toHaveBeenLastCalledWith(12.5)
    fireEvent.input(input, { target: { value: '' } })
    expect(onUpdateLimit).toHaveBeenLastCalledWith(null)
  })

  it.each([['daily', false], ['weekly', true]] as const)('fills fixed-schedule defaults only when absent on %s rows', (dim, expectDay) => {
    const onUpdateResetMode = vi.fn()
    const onUpdateResetHour = vi.fn()
    const onUpdateResetDay = vi.fn()
    const onUpdateResetTimezone = vi.fn()
    render(<QuotaDimensionRow {...props({
      dim,
      onUpdateResetMode,
      onUpdateResetHour,
      onUpdateResetDay,
      onUpdateResetTimezone,
    })} />)

    choose(screen.getByRole('combobox'), 'admin.accounts.quotaResetModeFixed')

    expect(onUpdateResetMode).toHaveBeenLastCalledWith('fixed')
    expect(onUpdateResetHour).toHaveBeenLastCalledWith(0)
    expect(onUpdateResetTimezone).toHaveBeenLastCalledWith('UTC')
    expect(onUpdateResetDay).toHaveBeenCalledTimes(expectDay ? 1 : 0)
    if (expectDay) expect(onUpdateResetDay).toHaveBeenLastCalledWith(1)
  })

  it('keeps existing fixed-schedule values when switching mode', () => {
    const onUpdateResetHour = vi.fn()
    const onUpdateResetDay = vi.fn()
    const onUpdateResetTimezone = vi.fn()
    render(<QuotaDimensionRow {...props({
      dim: 'weekly',
      resetMode: 'rolling',
      resetHour: 5,
      resetDay: 3,
      resetTimezone: 'Asia/Shanghai',
      onUpdateResetHour,
      onUpdateResetDay,
      onUpdateResetTimezone,
    })} />)

    choose(screen.getByRole('combobox'), 'admin.accounts.quotaResetModeFixed')

    expect(onUpdateResetHour).not.toHaveBeenCalled()
    expect(onUpdateResetDay).not.toHaveBeenCalled()
    expect(onUpdateResetTimezone).not.toHaveBeenCalled()
  })

  it('emits fixed weekly day, hour and timezone selections and renders offset labels', () => {
    const onUpdateResetDay = vi.fn()
    const onUpdateResetHour = vi.fn()
    const onUpdateResetTimezone = vi.fn()
    render(<QuotaDimensionRow {...props({
      dim: 'weekly',
      resetMode: 'fixed',
      resetDay: 1,
      resetHour: 5,
      resetTimezone: 'UTC',
      timezoneOptions: ['UTC', 'Bad/Zone'],
      onUpdateResetDay,
      onUpdateResetHour,
      onUpdateResetTimezone,
    })} />)

    expect(screen.getByText('Fixed hint')).toBeVisible()
    const combos = screen.getAllByRole('combobox')
    expect(combos).toHaveLength(4)

    choose(combos[1]!, 'admin.accounts.dayOfWeek.wednesday')
    expect(onUpdateResetDay).toHaveBeenLastCalledWith(3)

    choose(combos[2]!, '23:00')
    expect(onUpdateResetHour).toHaveBeenLastCalledWith(23)

    expect(combos[3]).toHaveTextContent('UTC (GMT+0)')
    fireEvent.click(combos[3]!)
    const utcOption = screen.getByRole('option', { name: 'UTC (GMT+0)' })
    expect(screen.getByRole('option', { name: 'Bad/Zone ()' })).toBeVisible()
    fireEvent.click(utcOption)
    expect(onUpdateResetTimezone).toHaveBeenLastCalledWith('UTC')
  })

  it('omits the day selector and timezone selector on fixed daily rows without timezone options', () => {
    render(<QuotaDimensionRow {...props({ dim: 'daily', resetMode: 'fixed', resetHour: 0 })} />)

    expect(screen.getAllByRole('combobox')).toHaveLength(2)
    expect(screen.queryByText('admin.accounts.quotaWeeklyResetDay')).not.toBeInTheDocument()
    expect(screen.getByText('Fixed hint')).toBeVisible()
  })

  it('shows alert controls only when notifications are enabled and a positive limit exists', () => {
    const onUpdateNotifyEnabled = vi.fn()
    const onUpdateNotifyThreshold = vi.fn()
    const onUpdateNotifyThresholdType = vi.fn()
    const { rerender } = render(<QuotaDimensionRow {...props({
      quotaNotifyGlobalEnabled: true,
      limit: 25,
      notifyEnabled: true,
      notifyThreshold: 80,
      notifyThresholdType: 'percentage',
      onUpdateNotifyEnabled,
      onUpdateNotifyThreshold,
      onUpdateNotifyThresholdType,
    })} />)

    expect(screen.getByText('admin.accounts.quotaNotify.alert')).toBeVisible()
    const toggle = screen.getByRole('switch')
    fireEvent.click(toggle)
    expect(onUpdateNotifyEnabled).toHaveBeenLastCalledWith(false)

    const spinbuttons = screen.getAllByRole('spinbutton')
    expect(spinbuttons).toHaveLength(2)
    expect(spinbuttons[1]).toHaveValue(80)
    expect(spinbuttons[1]).toHaveAttribute('max', '100')
    fireEvent.input(spinbuttons[1]!, { target: { value: '65' } })
    expect(onUpdateNotifyThreshold).toHaveBeenLastCalledWith(65)
    fireEvent.input(spinbuttons[1]!, { target: { value: '' } })
    expect(onUpdateNotifyThreshold).toHaveBeenLastCalledWith(null)

    choose(screen.getAllByRole('combobox')[0]!, '$')
    expect(onUpdateNotifyThresholdType).toHaveBeenLastCalledWith('fixed')

    rerender(<QuotaDimensionRow {...props({ quotaNotifyGlobalEnabled: true, limit: 0, onUpdateNotifyEnabled })} />)
    expect(screen.queryByText('admin.accounts.quotaNotify.alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
    expect(screen.queryAllByRole('combobox')).toHaveLength(1)
  })

  it('renders a plain label without alert controls when global notifications are disabled', () => {
    render(<QuotaDimensionRow {...props({ quotaNotifyGlobalEnabled: false, limit: 25 })} />)

    expect(screen.getByText('Daily limit').tagName).toBe('LABEL')
    expect(screen.queryByText('admin.accounts.quotaNotify.alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
  })

  it('tolerates missing update handlers on every interaction', () => {
    render(<QuotaDimensionRow {...props({ dim: 'weekly', quotaNotifyGlobalEnabled: true, notifyEnabled: true })} />)

    fireEvent.input(screen.getAllByRole('spinbutton')[0]!, { target: { value: '10' } })
    choose(screen.getAllByRole('combobox')[1]!, 'admin.accounts.quotaResetModeFixed')
    fireEvent.click(screen.getByRole('switch'))
    expect(screen.getAllByRole('spinbutton')[0]).toBeVisible()
  })
})
