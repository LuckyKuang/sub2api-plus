import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { MobileBottomNav } from '../MobileBottomNav'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/components/layout/useSidebarNav', () => ({
  useSidebarNav: () => ({
    isAdmin: false,
    userNavSections: [{
      id: 'main', title: 'Main', items: [
        { path: '/dashboard', label: 'Dashboard', icon: 'grid' },
        { path: '/keys', label: 'API Keys', icon: 'key' },
        { path: '/usage', label: 'Usage', icon: 'chart' },
        { path: '/purchase', label: 'Recharge', icon: 'rechargeSubscription' },
        { path: '/profile', label: 'Profile', icon: 'user' },
      ],
    }],
  }),
}))

// The purchase glyph is drawn on a 1024-unit filled grid and must not be sent
// through the 24-unit stroked Icon table, which would render it off-canvas.
describe('MobileBottomNav', () => {
  it('renders a visible icon for every primary destination', () => {
    const { container } = render(<MemoryRouter initialEntries={['/dashboard']}><MobileBottomNav /></MemoryRouter>)
    const items = [...container.querySelectorAll('.mobile-bottom-nav-item')]
    expect(items).toHaveLength(5)
    for (const item of items) expect(item.querySelector('svg')).not.toBeNull()
    const purchase = items.find(item => item.getAttribute('href') === '/purchase')!
    const purchaseIcon = purchase.querySelector('svg')!
    expect(purchaseIcon).toHaveAttribute('viewBox', '0 0 1024 1024')
    expect(purchaseIcon.querySelectorAll('path')).toHaveLength(5)
    expect(items[0]!.querySelector('svg')).toHaveAttribute('viewBox', '0 0 24 24')
  })
})
