import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { GroupModelRateLink } from '../GroupModelRateLink'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

describe('shared channel pricing group ownership parity', () => {
  it('requires choosing one bound group and links to that group editor only', async () => {
    render(<MemoryRouter><GroupModelRateLink groups={[{ id: 1, name: 'A' }, { id: 2, name: 'B' }]} /></MemoryRouter>)
    expect(screen.queryByRole('link')).toBeNull()
    await act(async () => { fireEvent.click(screen.getByRole('combobox')) })
    await act(async () => { fireEvent.click(await screen.findByRole('option', { name: 'B' })) })
    await waitFor(() => expect(screen.getByRole('link')).toHaveAttribute('href', '/admin/groups?edit_group_id=2'))
    expect(screen.getAllByRole('link')).toHaveLength(1)
  })
})
