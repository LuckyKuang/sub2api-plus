import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import UsageExportProgress from '../UsageExportProgress.vue'

const ExportProgressDialog = {
  props: ['show', 'progress', 'current', 'total', 'estimatedTime'],
  emits: ['cancel'],
  template: '<section v-if="show"><button @click="$emit(\'cancel\')">Cancel export</button></section>',
}

const mountProgress = (props: Record<string, unknown> = {}) => mount(UsageExportProgress, {
  props: { show: true, progress: 35, current: 7, total: 20, estimatedTime: '5 seconds', ...props },
  global: { stubs: { ExportProgressDialog } },
})

describe('UsageExportProgress', () => {
  // Success: all progress state reaches the shared dialog unchanged.
  // Failure/boundary: visibility and raw numeric boundaries are forwarded, not clamped here.
  // Cancellation: the dialog emits exactly one cancel event and no local network/storage write.
  // Side effects: this wrapper neither stores export state nor mutates its props.
  it('forwards every progress prop and reacts to updates', async () => {
    const wrapper = mountProgress()
    expect(wrapper.getComponent(ExportProgressDialog).props()).toEqual({
      show: true, progress: 35, current: 7, total: 20, estimatedTime: '5 seconds',
    })

    await wrapper.setProps({ show: false, progress: 100, current: 20, total: 20, estimatedTime: '' })
    expect(wrapper.getComponent(ExportProgressDialog).props()).toEqual({
      show: false, progress: 100, current: 20, total: 20, estimatedTime: '',
    })
    expect(wrapper.find('button').exists()).toBe(false)
    wrapper.unmount()
  })

  it.each([
    { progress: 0, current: 0, total: 0 },
    { progress: -1, current: -1, total: 20 },
    { progress: 101, current: 21, total: 20 },
    { progress: NaN, current: 0, total: 20 },
    { progress: Infinity, current: 0, total: 20 },
  ])('forwards raw boundary values $progress/$current/$total to the normalizing dialog', props => {
    const wrapper = mountProgress(props)
    expect(wrapper.getComponent(ExportProgressDialog).props()).toMatchObject(props)
    wrapper.unmount()
  })

  it('emits one cancel action when the shared dialog cancels', async () => {
    const wrapper = mountProgress()
    await wrapper.get('button').trigger('click')

    expect(wrapper.emitted('cancel')).toEqual([[]])
    expect(wrapper.getComponent(ExportProgressDialog).props('show')).toBe(true)
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    wrapper.unmount()
  })
})
