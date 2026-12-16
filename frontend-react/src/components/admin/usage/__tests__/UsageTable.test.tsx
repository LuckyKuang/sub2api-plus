import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { UsageTable } from '../UsageTable'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

describe('UsageTable empty state', () => {
  it('shows the shared no-data title and the usage-specific guidance together', () => {
    render(<UsageTable data={[]} columns={[{ key: 'user', label: 'User' }]} />)
    expect(screen.getByRole('heading', { name: 'common.noData' })).toBeInTheDocument()
    expect(screen.getByText('usage.noRecords')).toBeInTheDocument()
  })
})
