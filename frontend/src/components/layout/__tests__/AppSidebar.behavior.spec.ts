import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick, reactive, ref } from 'vue'
import { useAppStore } from '@/stores/app'
import { adminSupportContext, setAdminSupportContext, supportTransitioning } from '@/utils/adminSupportContext'
import AppSidebar from '../AppSidebar.vue'

const push = vi.hoisted(() => vi.fn())
const auth = reactive({ isAdmin: true, isSimpleMode: false, user: { id: 42 } })
const adminSettings = reactive({
  customMenuItems: [] as unknown[], opsMonitoringEnabled: true, paymentEnabled: true, fetch: vi.fn(),
})
const route = reactive({ path: '/admin/channels/pricing', fullPath: '/admin/channels/pricing', params: {} })
const portal = ref<'admin' | 'user'>('admin')
vi.mock('@/stores', () => ({
  useAppStore: () => useAppStore(),
  useAuthStore: () => auth,
  useAdminSettingsStore: () => adminSettings,
  useOnboardingStore: () => ({ isCurrentStep: () => false, nextStep: vi.fn() }),
}))
vi.mock('vue-router', () => ({ useRoute: () => route, useRouter: () => ({ push }) }))
vi.mock('vue-i18n', async () => ({
  ...await vi.importActual<typeof import('vue-i18n')>('vue-i18n'),
  useI18n: () => ({ t: (key: string) => key }),
}))
vi.mock('@vueuse/core', () => ({ useMediaQuery: () => ref(true) }))
vi.mock('@/composables/useDialogFocus', () => ({ useDialogFocus: vi.fn() }))
vi.mock('@/composables/usePortalArea', () => ({ usePortalArea: () => portal }))
vi.mock('@/composables/useImageTaskModes', () => ({
  useImageTaskModes: () => ({ anyAvailable: ref(false), ordinaryAvailable: ref(false), batchAvailable: ref(false), refreshImageTaskModes: vi.fn() }),
}))
enableAutoUnmount(afterEach)

function page() {
  return mount(AppSidebar, { global: { stubs: {
    RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
    VersionBadge: true, AdminSupportUserSelector: true, Icon: true, transition: false,
  } } })
}

describe('AppSidebar navigation behavior', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
    auth.isAdmin = true
    auth.isSimpleMode = false
    route.path = '/admin/channels/pricing'
    route.fullPath = route.path
    portal.value = 'admin'
    adminSettings.customMenuItems = []
    adminSettings.opsMonitoringEnabled = true
    adminSettings.paymentEnabled = true
    adminSettings.fetch.mockClear()
    push.mockReset()
    setAdminSupportContext(null)
  })
  afterEach(() => { supportTransitioning.value && setAdminSupportContext(null) })

  it('honors a manual collapse while a child route is active and expands it again', async () => {
    const wrapper = page()
    const group = wrapper.findAll('button').find(button => button.text().includes('nav.channelManagement'))!
    expect(wrapper.find('a[href="/admin/channels/pricing"]').exists()).toBe(true)
    await group.trigger('click')
    expect(wrapper.find('a[href="/admin/channels/pricing"]').exists()).toBe(false)
    await group.trigger('click')
    expect(wrapper.find('a[href="/admin/channels/pricing"]').exists()).toBe(true)
    expect(push).not.toHaveBeenCalled()
  })

  it('hides explicitly disabled feature groups and stops fetching admin settings for non-admins', async () => {
    useAppStore().cachedPublicSettings = { channel_monitor_enabled: false, subscription_enabled: false } as never
    adminSettings.opsMonitoringEnabled = false
    adminSettings.paymentEnabled = false
    const wrapper = page()
    expect(wrapper.find('a[href="/admin/ops"]').exists()).toBe(false)
    expect(wrapper.find('a[href="/admin/subscriptions"]').exists()).toBe(false)
    expect(wrapper.findAll('button').some(button => button.text().includes('nav.orderManagement'))).toBe(false)
    expect(wrapper.findAll('button').some(button => button.text().includes('nav.channelManagement'))).toBe(true)
    expect(wrapper.find('a[href="/admin/channels/monitor"]').exists()).toBe(false)
    expect(wrapper.find('a[href="/admin/channels/pricing"]').exists()).toBe(true)
    const calls = adminSettings.fetch.mock.calls.length
    auth.isAdmin = false
    await nextTick()
    expect(wrapper.find('a[href="/admin/ops"]').exists()).toBe(false)
    expect(wrapper.find('a[href="/keys"]').exists()).toBe(true)
    expect(adminSettings.fetch).toHaveBeenCalledTimes(calls)
  })

  it('clears assistance on portal entry and ends the support transition even when navigation fails', async () => {
    setAdminSupportContext({ userId: 7, actorId: 42 })
    useAppStore().mobileOpen = true
    let rejectPush!: (error: Error) => void
    push.mockReturnValueOnce(new Promise((_resolve, reject) => { rejectPush = reject }))
    const wrapper = page()
    await wrapper.get('#sidebar-user-portal').trigger('click')
    expect(adminSupportContext.value).toBeNull()
    expect(useAppStore().mobileOpen).toBe(false)
    expect(push).toHaveBeenLastCalledWith('/dashboard')

    portal.value = 'user'
    await nextTick()
    push.mockReturnValueOnce(new Promise((_resolve, reject) => { rejectPush = reject }))
    const exit = (wrapper.vm as unknown as { exitToAdmin: () => Promise<void> }).exitToAdmin()
    expect(supportTransitioning.value).toBe(true)
    expect(push).toHaveBeenLastCalledWith('/admin/dashboard')
    rejectPush(new Error('navigation cancelled'))
    await expect(exit).rejects.toThrow('navigation cancelled')
    expect(supportTransitioning.value).toBe(false)
  })
})
