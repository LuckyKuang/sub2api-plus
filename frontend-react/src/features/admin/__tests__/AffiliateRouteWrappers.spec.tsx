import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import AffiliateInvitesPage from '../AffiliateInvitesPage'
import AffiliateRebatesPage from '../AffiliateRebatesPage'
import AffiliateTransfersPage from '../AffiliateTransfersPage'

vi.mock('../AffiliateRecordsPage', () => ({
  default: ({ type }: { type: string }) => <div data-testid="affiliate-records-type">{type}</div>,
}))

describe('admin affiliate route wrappers', () => {
  it.each([
    [AffiliateInvitesPage, 'invites'],
    [AffiliateRebatesPage, 'rebates'],
    [AffiliateTransfersPage, 'transfers'],
  ] as const)('passes the route record type to the shared table', (Component, type) => {
    render(<Component />)
    expect(screen.getByTestId('affiliate-records-type')).toHaveTextContent(type)
  })
})
