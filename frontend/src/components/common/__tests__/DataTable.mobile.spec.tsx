import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DataTable } from '../DataTable'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

describe('DataTable mobile record cards', () => {
  it('renders only the row checkbox for a select column', () => {
    render(<DataTable
      forceMobile
      data={[{ id: 1, name: 'Primary' }]}
      columns={[
        { key: 'select', label: <input type="checkbox" aria-label="Header checkbox" />, render: () => <input type="checkbox" aria-label="Row checkbox" /> },
        { key: 'name', label: 'Name', render: row => row.name },
      ]}
    />)
    const field = document.querySelector('.record-cards [data-field="select"]') as HTMLElement
    expect(within(field).getAllByRole('checkbox')).toHaveLength(1)
    expect(within(field).getByRole('checkbox', { name: 'Row checkbox' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Header checkbox')).not.toBeInTheDocument()
  })
})
