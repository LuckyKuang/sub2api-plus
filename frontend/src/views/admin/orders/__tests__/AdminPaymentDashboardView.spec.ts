import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

import AdminPaymentDashboardView from '../AdminPaymentDashboardView.vue'

const { getDashboard, showError } = vi.hoisted(() => ({
  getDashboard: vi.fn(),
  showError: vi.fn(),
}))

vi.mock('@/api/admin/payment', () => ({
  default: { getDashboard },
  adminPaymentAPI: { getDashboard },
}))

vi.mock('@/stores/app', () => ({
  useAppStore: () => ({ showError }),
}))

vi.mock('vue-i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-i18n')>()
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key }),
  }
})

describe('AdminPaymentDashboardView', () => {
  beforeEach(() => {
    getDashboard.mockReset()
    showError.mockReset()
    getDashboard.mockResolvedValue({
      data: {
        daily_series: [],
        payment_methods: [],
        top_users: {},
      },
    })
  })

  it('wraps the top source, day-range, and refresh toolbar in a standalone card', async () => {
    const wrapper = mount(AdminPaymentDashboardView, {
      global: {
        stubs: {
          AppLayout: { template: '<div><slot /></div>' },
          Select: { props: ['modelValue', 'options'], template: '<div data-testid="source-select" />' },
          Icon: true,
          LoadingSpinner: true,
          OrderStatsCards: true,
          DailyRevenueChart: true,
        },
      },
    })
    await flushPromises()

    const toolbar = wrapper.get('[data-testid="payment-dashboard-toolbar"]')
    expect(toolbar.classes()).toContain('card')
    expect(getDashboard).toHaveBeenCalledWith(30, '')

    const sevenDayBtn = toolbar.findAll('button').find((button) => button.text().includes('7'))!
    await sevenDayBtn.trigger('click')
    await flushPromises()

    expect(getDashboard).toHaveBeenLastCalledWith(7, '')
    wrapper.unmount()
  })
})
