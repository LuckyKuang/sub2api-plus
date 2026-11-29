import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import IpGeoBatchToolbar from '../IpGeoBatchToolbar.vue'
import { fetchBatch, getEntry } from '@/utils/ipGeoLookup'

vi.mock('@/utils/ipGeoLookup', () => ({ fetchBatch: vi.fn(), getEntry: vi.fn() }))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({
    t: (key: string, values?: { count: number }) => values ? `${key}: ${values.count}` : key,
  }),
}))

describe('IpGeoBatchToolbar', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(getEntry).mockReturnValue({ status: 'idle' })
  })

  it('counts unique pending IPs and submits the deduplicated page addresses', async () => {
    vi.mocked(getEntry).mockImplementation(ip => ({ status: ip === '192.0.2.3' ? 'success' : 'idle' }))
    vi.mocked(fetchBatch).mockResolvedValue(true)
    const wrapper = mount(IpGeoBatchToolbar, { props: {
      ips: ['192.0.2.1', '', '192.0.2.1', null, '192.0.2.2', '192.0.2.3'],
    } })

    expect(wrapper.text()).toContain('usage.ipGeo.pending: 2')
    expect(fetchBatch).not.toHaveBeenCalled()
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(fetchBatch).toHaveBeenCalledExactlyOnceWith(['192.0.2.1', '192.0.2.2', '192.0.2.3'])
    expect(wrapper.emitted('failed')).toBeUndefined()
  })

  it('disables the button during a request and emits a failed result', async () => {
    let complete!: (ok: boolean) => void
    vi.mocked(fetchBatch).mockReturnValue(new Promise(resolve => { complete = resolve }))
    const wrapper = mount(IpGeoBatchToolbar, { props: { ips: ['192.0.2.1'] } })
    const button = wrapper.get('button')
    await button.trigger('click')
    expect(button.element.disabled).toBe(true)
    complete(false)
    await flushPromises()
    expect(wrapper.emitted('failed')).toHaveLength(1)
    expect(button.element.disabled).toBe(false)
  })

  it('supports the disabled usage action when the current page has no IPs', async () => {
    const wrapper = mount(IpGeoBatchToolbar, { props: { ips: [] } })
    expect(wrapper.find('button').exists()).toBe(false)
    await wrapper.setProps({ showWhenEmpty: true })
    expect(wrapper.get('button').element.disabled).toBe(true)
    expect(wrapper.text()).not.toContain('usage.ipGeo.pending')
  })
})
