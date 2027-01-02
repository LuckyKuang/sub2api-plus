import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Group } from '@/types'
import { AccountGroupsCell } from '../AccountGroupsCell'
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

// Four groups fit inline. Longer lists show three and an overflow count.
// No groups render a dash, no overflow. Escape removes the portaled panel.
describe('AccountGroupsCell', () => {
  const groups = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, name: 'Group ' + (i + 1), platform: 'openai' } as Group))
  it('keeps the summary to two lines and exposes every group from the overflow button', () => {
    const { container } = render(<AccountGroupsCell groups={groups} />)
    const summary = container.querySelector<HTMLElement>('[data-test=group-summary]')!
    expect(summary).toHaveClass('max-h-14', 'overflow-hidden')
    expect(within(summary).getAllByText(/^Group /)).toHaveLength(3)
    fireEvent.click(within(summary).getByText('+3'))
    const popover = within(screen.getByRole('dialog'))
    expect(popover.getAllByText(/^Group /)).toHaveLength(6)
    expect(popover.getByText('Group 6')).toBeVisible()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('renders the empty placeholder when the account has no groups', () => {
    const view = render(<AccountGroupsCell groups={[]} />)
    expect(view.container.textContent).toBe('-')
    view.rerender(<AccountGroupsCell groups={groups.slice(0, 4)} />)
    expect(screen.getAllByText(/^Group /)).toHaveLength(4)
    expect(screen.queryByRole('button')).toBeNull()
  })
})
