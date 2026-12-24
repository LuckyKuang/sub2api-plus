import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { expectConsoleDiagnostic } from '@/__tests__/networkGuard'

import DataTable from '../DataTable.vue'

vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string) => key
  })
}))

const stubDesktopMatchMedia = () => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn()
    }))
  })
}

const stubMobileMatchMedia = () => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn()
    }))
  })
}

describe('DataTable', () => {
  beforeEach(() => {
    stubDesktopMatchMedia()
    localStorage.clear()
  })

  it('pins an explicitly declared prefix using measured widths in both header and records', async () => {
    const widths: Record<string, number> = { user: 187.5, api_key: 104.25, account: 143.75 }
    const measure = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, 0, widths[this.dataset.field ?? ''] ?? 40, 48)
    })
    const callbacks: ResizeObserverCallback[] = []
    const originalObserver = globalThis.ResizeObserver
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { callbacks.push(callback) }
      observe() {}
      unobserve() {}
      disconnect() {}
    })
    const columns = [
      { key: 'user', label: 'User', sticky: 'left' as const },
      { key: 'api_key', label: 'API Key', sticky: 'left' as const },
      { key: 'account', label: 'Account', sticky: 'left' as const },
      { key: 'cost', label: 'Cost' }
    ]
    const wrapper = mount(DataTable, {
      props: { columns, data: [{ id: 1, user: 'User', api_key: 'Key', account: 'Account' }] }
    })
    try {
      await flushPromises()
      for (const selector of ['thead', 'tbody']) {
        const account = wrapper.get(`${selector} [data-field="account"]`)
        expect(account.classes()).toContain('sticky-col-left')
        expect((account.element as HTMLElement).style.left).toBe('291.75px')
        expect(wrapper.get(`${selector} [data-field="cost"]`).classes()).not.toContain('sticky-col')
      }

      // Hiding the optional middle column and resizing the first column both
      // change the pin offset; translated labels need no hard-coded widths.
      await wrapper.setProps({ columns: columns.filter(column => column.key !== 'api_key') })
      await flushPromises()
      expect((wrapper.get('thead [data-field="account"]').element as HTMLElement).style.left).toBe('187.5px')
      widths.user = 221
      callbacks.forEach(callback => callback([], {} as ResizeObserver))
      await wrapper.vm.$nextTick()
      for (const selector of ['thead', 'tbody']) {
        expect((wrapper.get(`${selector} [data-field="account"]`).element as HTMLElement).style.left).toBe('221px')
      }
    } finally {
      wrapper.unmount()
      measure.mockRestore()
      vi.stubGlobal('ResizeObserver', originalObserver)
    }
  })

  it('preserves default first/actions pinning and lets a column explicitly opt out', async () => {
    const wrapper = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name' }, { key: 'cost', label: 'Cost' }, { key: 'actions', label: 'Actions' }],
        data: [{ id: 1, name: 'Name' }]
      }
    })
    await flushPromises()
    for (const selector of ['thead', 'tbody']) {
      expect(wrapper.get(`${selector} [data-field="name"]`).classes()).toContain('sticky-col-left')
      expect(wrapper.get(`${selector} [data-field="actions"]`).classes()).toContain('sticky-col-right')
      expect(wrapper.get(`${selector} [data-field="cost"]`).classes()).not.toContain('sticky-col')
    }
    await wrapper.setProps({ columns: [{ key: 'name', label: 'Name', sticky: false }, { key: 'actions', label: 'Actions', sticky: false }] })
    expect(wrapper.findAll('.sticky-col')).toHaveLength(0)
    wrapper.unmount()
  })

  it('refreshes measurement refs and sticky offsets when the shared header layout replaces its hidden copy', async () => {
    let firstWidth = 120
    const measure = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, 0, this.dataset.field === 'user' ? firstWidth : 80, 48)
    })
    const observed: Element[] = []
    const originalObserver = globalThis.ResizeObserver
    vi.stubGlobal('ResizeObserver', class {
      observe(element: Element) { observed.push(element) }
      unobserve() {}
      disconnect() {}
    })
    const wrapper = mount(DataTable, {
      props: {
        columns: [{ key: 'user', label: 'User', sticky: 'left' }, { key: 'account', label: 'Account', sticky: 'left' }],
        data: [{ id: 1, user: 'User', account: 'Account' }],
      },
    })
    try {
      await flushPromises()
      const realHead = wrapper.get('thead').element
      const copy = realHead.cloneNode(true) as HTMLTableSectionElement
      realHead.replaceWith(copy)
      observed.length = 0
      firstWidth = 221
      wrapper.get('.table-wrapper').element.dispatchEvent(new Event('static-table-header-measured'))
      await flushPromises()
      expect(observed).toContain(copy.rows[0]!.cells[0])
      expect((wrapper.get('tbody [data-field="account"]').element as HTMLElement).style.left).toBe('221px')
      expect((realHead.querySelector('[data-field="account"]') as HTMLElement).style.left).toBe('221px')
    } finally {
      wrapper.unmount()
      measure.mockRestore()
      vi.stubGlobal('ResizeObserver', originalObserver)
    }
  })

  it('includes the measured selection control width in the pinned first-column offset', async () => {
    const measure = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, 0, this.dataset.field ? 180 : 46, 48)
    })
    const wrapper = mount(DataTable, {
      props: { selectable: true, columns: [{ key: 'name', label: 'Name' }], data: [{ id: 1, name: 'Name' }] }
    })
    try {
      await flushPromises()
      expect(wrapper.get('thead th:first-child').classes()).toContain('sticky-col-left')
      for (const selector of ['thead', 'tbody']) {
        expect((wrapper.get(`${selector} [data-field="name"]`).element as HTMLElement).style.left).toBe('46px')
      }
    } finally {
      wrapper.unmount()
      measure.mockRestore()
    }
  })

  it.each(['desktop', 'mobile'])('keeps existing rows mounted during background refresh on %s', async viewport => {
    if (viewport === 'mobile') stubMobileMatchMedia()
    const wrapper = mount(DataTable, {
      props: { columns: [{ key: 'name', label: 'Name' }], data: [{ id: 1, name: 'Existing request' }] },
      slots: { 'cell-name': '<span data-record>Existing request</span>' }
    })
    const original = wrapper.get('[data-record]').element
    await wrapper.setProps({ loading: true })
    expect(wrapper.get('[data-record]').element).toBe(original)
    expect(wrapper.get('[aria-busy]').attributes('aria-busy')).toBe('true')
    expect(wrapper.find('.animate-pulse').exists()).toBe(false)
    wrapper.unmount()
  })

  it('lets row controls act without also opening the detail', async () => {
    const row = { id: 1, name: 'Request' }
    const wrapper = mount(DataTable, {
      props: { columns: [{ key: 'name', label: 'Name' }], data: [row], clickableRows: true },
      slots: { 'cell-name': '<div><span data-label>Request</span><button>Copy</button><a href="#detail">Link</a><input /></div>' }
    })
    for (const selector of ['button', 'a', 'input']) await wrapper.get(`tbody ${selector}`).trigger('click')
    expect(wrapper.emitted('rowClick')).toBeUndefined()
    await wrapper.get('[data-label]').trigger('click')
    expect(wrapper.emitted('rowClick')).toEqual([[row]])
    wrapper.unmount()
  })

  it('renders paired sort arrows and highlights the active direction', async () => {
    const wrapper = mount(DataTable, {
      props: {
        columns: [
          { key: 'name', label: 'Name', sortable: true },
          { key: 'created_at', label: 'Created', sortable: true }
        ],
        data: [
          { id: 1, name: 'Beta', created_at: '2026-01-02T00:00:00Z' },
          { id: 2, name: 'Alpha', created_at: '2026-01-01T00:00:00Z' }
        ],
        defaultSortKey: 'name',
        defaultSortOrder: 'asc'
      },
      slots: {
        'header-name': '<span data-test="custom-name-header">Name</span>'
      }
    })

    await wrapper.vm.$nextTick()

    const nameHeader = wrapper.findAll('th')[0]
    expect(nameHeader.find('[data-test="custom-name-header"]').exists()).toBe(true)
    expect(nameHeader.attributes('aria-sort')).toBe('ascending')
    expect(nameHeader.findAll('svg')).toHaveLength(2)
    expect(nameHeader.findAll('svg')[0].classes()).toContain('text-primary-600')
    expect(nameHeader.findAll('svg')[1].classes()).toContain('text-gray-300')

    await nameHeader.trigger('click')
    await wrapper.vm.$nextTick()

    expect(nameHeader.attributes('aria-sort')).toBe('descending')
    expect(nameHeader.findAll('svg')[0].classes()).toContain('text-gray-300')
    expect(nameHeader.findAll('svg')[1].classes()).toContain('text-primary-600')
  })

  it('renders every row with no virtual padding spacer for small datasets (virtualization off)', async () => {
    const data = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, name: `Row ${i + 1}` }))
    const wrapper = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name' }],
        data
      }
    })

    await wrapper.vm.$nextTick()

    // Virtualization is OFF for a small list…
    expect((wrapper.vm as any).shouldVirtualize).toBe(false)
    // …every row is in the DOM…
    expect(wrapper.findAll('tbody tr[data-index]')).toHaveLength(data.length)
    // …and there are no aria-hidden virtual padding spacer rows.
    expect(wrapper.findAll('tbody tr[aria-hidden="true"]')).toHaveLength(0)
  })

  it('switches to windowed rendering once row count exceeds virtualizeThreshold', async () => {
    const data = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: `Row ${i + 1}` }))
    const wrapper = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name' }],
        data,
        virtualizeThreshold: 3
      }
    })

    await wrapper.vm.$nextTick()

    // Virtualization is ON: the mode-switch decision flipped…
    expect((wrapper.vm as any).shouldVirtualize).toBe(true)
    // …and the virtualizer drives off the full row count.
    const exposed = (wrapper.vm as any).virtualizer
    const instance = exposed?.value ?? exposed
    expect(instance.options.count).toBe(data.length)
  })

  it('keys the virtualizer size cache by row identity, not index (avoids stale heights on sort/filter)', async () => {
    const data = Array.from({ length: 12 }, (_, i) => ({ id: 100 + i, name: `Row ${i + 1}` }))
    const wrapper = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name' }],
        data,
        rowKey: 'id',
        virtualizeThreshold: 3
      }
    })

    await wrapper.vm.$nextTick()

    const exposed = (wrapper.vm as any).virtualizer
    const instance = exposed?.value ?? exposed
    // getItemKey must resolve to the row's stable key (id), not the positional index.
    expect(instance.options.getItemKey(0)).toBe(100)
    expect(instance.options.getItemKey(5)).toBe(105)
  })

  it('clears stale row and element caches when pagination replaces the row ID set', async () => {
    const firstPage = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, name: `First ${i + 1}` }))
    const secondPage = Array.from({ length: 100 }, (_, i) => ({ id: i + 101, name: `Second ${i + 1}` }))
    const wrapper = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name' }],
        data: firstPage,
        rowKey: 'id',
        virtualizeThreshold: 1
      }
    })

    await wrapper.vm.$nextTick()

    const exposed = (wrapper.vm as any).virtualizer
    const instance = exposed?.value ?? exposed
    const firstPageIDs = firstPage.map(row => row.id)
    ;(instance as any).itemSizeCache = new Map(firstPageIDs.map(id => [id, 156]))
    instance.elementsCache.clear()
    for (const id of firstPageIDs) {
      instance.elementsCache.set(id, document.createElement('tr'))
    }
    const measureElementSpy = vi.spyOn(instance, 'measureElement')

    await wrapper.setProps({ data: secondPage })
    await wrapper.vm.$nextTick()

    const sizeCache = (instance as any).itemSizeCache as Map<number, number>
    expect(sizeCache.size).toBeLessThanOrEqual(secondPage.length)
    expect(instance.elementsCache.size).toBeLessThanOrEqual(secondPage.length)
    expect(firstPageIDs.some(id => sizeCache.has(id))).toBe(false)
    expect(firstPageIDs.some(id => instance.elementsCache.has(id))).toBe(false)
    expect(measureElementSpy.mock.calls.some(([node]) => node === null)).toBe(true)
  })

  it('clears stale caches when equal-length pages replace rows without stable keys', async () => {
    const firstPage = Array.from({ length: 12 }, (_, i) => ({ name: `First ${i + 1}` }))
    const secondPage = Array.from({ length: 12 }, (_, i) => ({ name: `Second ${i + 1}` }))
    const wrapper = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name' }],
        data: firstPage,
        virtualizeThreshold: 1
      }
    })

    await wrapper.vm.$nextTick()

    const exposed = (wrapper.vm as any).virtualizer
    const instance = exposed?.value ?? exposed
    const measureElementSpy = vi.spyOn(instance, 'measureElement')

    await wrapper.setProps({ data: secondPage })
    await wrapper.vm.$nextTick()

    expect(measureElementSpy.mock.calls.some(([node]) => node === null)).toBe(true)
  })

  it('conservatively clears caches when duplicate row-key multiplicity changes', async () => {
    const firstPage = [
      { id: 1, name: 'First A' },
      { id: 1, name: 'First B' },
      { id: 2, name: 'First C' }
    ]
    const secondPage = [
      { id: 1, name: 'Second A' },
      { id: 2, name: 'Second B' },
      { id: 2, name: 'Second C' }
    ]
    const wrapper = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name' }],
        data: firstPage,
        rowKey: 'id',
        virtualizeThreshold: 1
      }
    })

    await wrapper.vm.$nextTick()

    const exposed = (wrapper.vm as any).virtualizer
    const instance = exposed?.value ?? exposed
    const measureElementSpy = vi.spyOn(instance, 'measureElement')

    await wrapper.setProps({ data: secondPage })
    await wrapper.vm.$nextTick()

    expect(measureElementSpy.mock.calls.some(([node]) => node === null)).toBe(true)
  })

  it('preserves cache when rows without stable keys only reorder the same objects', async () => {
    const data = Array.from({ length: 12 }, (_, i) => ({ name: `Row ${i + 1}` }))
    const wrapper = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name' }],
        data,
        virtualizeThreshold: 1
      }
    })

    await wrapper.vm.$nextTick()

    const exposed = (wrapper.vm as any).virtualizer
    const instance = exposed?.value ?? exposed
    const measureSpy = vi.spyOn(instance, 'measure')

    await wrapper.setProps({ data: [...data].reverse() })
    await wrapper.vm.$nextTick()

    expect(measureSpy).not.toHaveBeenCalled()
  })

  it('preserves stable row height cache when the same row IDs are only reordered', async () => {
    const data = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, name: `Row ${i + 1}` }))
    const wrapper = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name' }],
        data,
        rowKey: 'id',
        virtualizeThreshold: 1
      }
    })

    await wrapper.vm.$nextTick()

    const exposed = (wrapper.vm as any).virtualizer
    const instance = exposed?.value ?? exposed
    ;(instance as any).itemSizeCache = new Map(data.map(row => [row.id, 156]))
    const measureSpy = vi.spyOn(instance, 'measure')

    await wrapper.setProps({ data: [...data].reverse() })
    await wrapper.vm.$nextTick()

    const sizeCache = (instance as any).itemSizeCache as Map<number, number>
    expect(measureSpy).not.toHaveBeenCalled()
    expect(sizeCache.size).toBe(100)
  })

  it('emits controlled current-page selection while preserving off-page keys', async () => {
    const wrapper = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name' }],
        data: [
          { id: 1, name: 'One' },
          { id: 2, name: 'Two' }
        ],
        rowKey: 'id',
        selectable: true,
        selectedKeys: [99]
      }
    })

    await wrapper.get('[data-test="select-all"]').setValue(true)

    const selectedAll = wrapper.emitted('update:selectedKeys')?.at(-1)?.[0]
    expect(selectedAll).toEqual([99, 1, 2])

    await wrapper.setProps({ selectedKeys: selectedAll as number[] })
    const rowCheckboxes = wrapper.findAll<HTMLInputElement>('[data-test="select-row"]')
    expect(rowCheckboxes.every((checkbox) => checkbox.element.checked)).toBe(true)

    await rowCheckboxes[0].setValue(false)

    expect(wrapper.emitted('update:selectedKeys')?.at(-1)?.[0]).toEqual([99, 2])
    expect(wrapper.emitted('selectionChange')?.at(-1)?.[0]).toEqual([99, 2])
  })

  it('keeps the single usage field shrinkable in a 320px mobile card', () => {
    stubMobileMatchMedia()
    const viewport = document.createElement('div')
    viewport.style.width = '320px'
    document.body.appendChild(viewport)
    const wrapper = mount(DataTable, {
      attachTo: viewport,
      props: {
        columns: [{ key: 'usage', label: 'Usage' }],
        data: [{ id: 1, usage: 'snapshot' }],
        rowKey: 'id'
      },
      slots: {
        'cell-usage': '<div data-test="usage-cell">snapshot</div>'
      }
    })

    expect(viewport.style.width).toBe('320px')
    expect(wrapper.findAll('[data-field="usage"]')).toHaveLength(1)
    expect(wrapper.find('[data-field="ollama_cloud_usage"]').exists()).toBe(false)
    const field = wrapper.get('[data-field="usage"]')
    expect(field.classes()).toContain('min-w-0')
    expect(field.get('div').classes()).toEqual(expect.arrayContaining(['min-w-0', 'max-w-full']))
    expect(wrapper.findAll('[data-test="usage-cell"]')).toHaveLength(1)

    wrapper.unmount()
    viewport.remove()
  })

  it('offers current-page select all in the mobile card layout', async () => {
    stubMobileMatchMedia()
    const wrapper = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name' }],
        data: [
          { id: 1, name: 'One' },
          { id: 2, name: 'Two' }
        ],
        rowKey: 'id',
        selectable: true,
        selectedKeys: [99]
      }
    })

    await wrapper.get('[data-test="select-all-mobile"]').setValue(true)

    expect(wrapper.emitted('update:selectedKeys')?.at(-1)?.[0]).toEqual([99, 1, 2])
  })

  it('sorts mixed values with empty values last and keeps equal values stable', async () => {
    const data = [
      { id: 1, score: '' }, { id: 2, score: '10' }, { id: 3, score: 2 },
      { id: 4, score: null }, { id: 5, score: 2 }, { id: 6, score: 'invalid' },
    ]
    const wrapper = mount(DataTable, {
      props: { columns: [{ key: 'score', label: 'Score', sortable: true }], data, defaultSortKey: 'score' },
    })
    try {
      await flushPromises()
      expect(wrapper.findAll('tbody tr[data-row-id]').map(row => row.attributes('data-row-id'))).toEqual(['3', '5', '2', '6', '1', '4'])
      await wrapper.get('th').trigger('click')
      expect(wrapper.findAll('tbody tr[data-row-id]').map(row => row.attributes('data-row-id'))).toEqual(['1', '4', '6', '2', '3', '5'])
    } finally {
      wrapper.unmount()
    }
  })

  it('emits server-side sorting without reordering the supplied page', async () => {
    const wrapper = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name', sortable: true }],
        data: [{ id: 1, name: 'Zulu' }, { id: 2, name: 'Alpha' }], serverSideSort: true,
      },
    })
    try {
      await wrapper.get('th').trigger('click')
      await wrapper.get('th').trigger('click')
      expect(wrapper.emitted('sort')).toEqual([['name', 'asc'], ['name', 'desc']])
      expect(wrapper.findAll('tbody tr[data-row-id]').map(row => row.attributes('data-row-id'))).toEqual(['1', '2'])
    } finally {
      wrapper.unmount()
    }
  })

  it('restores only valid persisted sort state and falls back when the sorted column disappears', async () => {
    localStorage.setItem('table-sort-test', JSON.stringify({ key: 'name', order: 'desc' }))
    const wrapper = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name', sortable: true }, { key: 'cost', label: 'Cost', sortable: true }],
        data: [{ id: 1, name: 'Zulu' }, { id: 2, name: 'Alpha' }], sortStorageKey: 'table-sort-test',
      },
    })
    try {
      expect(wrapper.findAll('tbody tr[data-row-id]').map(row => row.attributes('data-row-id'))).toEqual(['1', '2'])
      await wrapper.get('th').trigger('click')
      expect(JSON.parse(localStorage.getItem('table-sort-test')!)).toEqual({ key: 'name', order: 'asc' })
      await wrapper.setProps({ columns: [{ key: 'cost', label: 'Cost', sortable: true }] })
      expect(wrapper.get('th').attributes('aria-sort')).toBe('none')
      expect(wrapper.findAll('tbody tr[data-row-id]').map(row => row.attributes('data-row-id'))).toEqual(['1', '2'])
    } finally {
      wrapper.unmount()
    }
  })

  it('ignores corrupt persisted sort data and storage write failures', async () => {
    localStorage.setItem('broken-sort', '{bad json')
    expectConsoleDiagnostic('error', '[DataTable] Failed to read persisted sort state:')
    const wrapper = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name', sortable: true }],
        data: [{ id: 1, name: 'Zulu' }, { id: 2, name: 'Alpha' }], sortStorageKey: 'broken-sort',
      },
    })
    try {
      expect(wrapper.findAll('tbody tr[data-row-id]').map(row => row.attributes('data-row-id'))).toEqual(['1', '2'])
      await wrapper.get('th').trigger('click')
      expect(wrapper.emitted('sort')).toBeUndefined()
      expect(wrapper.findAll('tbody tr[data-row-id]').map(row => row.attributes('data-row-id'))).toEqual(['2', '1'])
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
      expectConsoleDiagnostic('error', '[DataTable] Failed to persist sort state:')
      await wrapper.get('th').trigger('click')
    } finally {
      wrapper.unmount()
      vi.restoreAllMocks()
    }
  })
})

describe('DataTable rendering and interaction branches', () => {
  beforeEach(() => {
    stubDesktopMatchMedia()
    localStorage.clear()
  })

  it('renders mobile loading skeletons, empty slots, formatters and selection controls', async () => {
    stubMobileMatchMedia()
    const formatter = vi.fn((value: unknown) => `formatted-${value}`)
    const wrapper = mount(DataTable, {
      props: {
        columns: [
          { key: 'name', label: 'Name', formatter },
          { key: 'plain', label: '' },
          { key: 'actions', label: 'Actions' },
        ],
        data: [],
        loading: true,
        selectable: true,
      },
      slots: {
        empty: '<div class="empty-slot">empty</div>',
        'cell-actions': '<button class="action-btn">act</button>',
      },
    })
    expect(wrapper.findAll('.surface-card').length).toBeGreaterThan(0)
    expect(wrapper.find('[data-test="select-all-mobile"]').exists()).toBe(false)

    await wrapper.setProps({ loading: false })
    expect(wrapper.get('.empty-slot').text()).toBe('empty')

    await wrapper.setProps({
      data: [
        { id: 1, name: 'Alpha', plain: 'P1', actions: 'A' },
        { id: 2, name: 'Beta', plain: 'P2', actions: 'B' },
      ],
      selectedKeys: [1],
      selectionLabel: (row: { name: string }) => `pick-${row.name}`,
      clickableRows: true,
    })
    expect(wrapper.text()).toContain('formatted-Alpha')
    expect(wrapper.text()).toContain('common.selectedCount')
    expect(wrapper.get('[data-test="select-row"]').attributes('aria-label')).toBe('pick-Alpha')
    expect(wrapper.findAll('[data-test="select-row"]')[0].element.checked).toBe(true)

    await wrapper.get('[data-test="select-all-mobile"]').setValue(true)
    expect(wrapper.emitted('update:selectedKeys')?.at(-1)?.[0]).toEqual([1, 2])
    expect(wrapper.emitted('selectionChange')?.at(-1)?.[0]).toEqual([1, 2])
    await wrapper.get('[data-test="select-all-mobile"]').setValue(false)
    expect(wrapper.emitted('update:selectedKeys')?.at(-1)?.[0]).toEqual([])

    await wrapper.findAll('[data-test="select-row"]')[1].setValue(true)
    expect(wrapper.emitted('update:selectedKeys')?.at(-1)?.[0]).toEqual([1, 2])

    await wrapper.findAll('.surface-card')[0].trigger('click')
    expect(wrapper.emitted('rowClick')).toEqual([[expect.objectContaining({ id: 1 })]])
    await wrapper.get('.action-btn').trigger('click')
    expect(wrapper.emitted('rowClick')).toHaveLength(1)

    await wrapper.setProps({ selectionLabel: 'choose row' })
    expect(wrapper.get('[data-test="select-row"]').attributes('aria-label')).toBe('choose row')
    await wrapper.setProps({ selectionLabel: undefined })
    expect(wrapper.get('[data-test="select-row"]').attributes('aria-label')).toContain('common.selectOption')

    await wrapper.get('.action-btn').trigger('click')
    await wrapper.setProps({ clickableRows: false })
    await wrapper.findAll('.surface-card')[0].trigger('click')
    expect(wrapper.emitted('rowClick')).toHaveLength(1)
    wrapper.unmount()
  })

  it('renders desktop loading, empty and formatted rows with header alignment and sticky variants', async () => {
    const wrapper = mount(DataTable, {
      props: {
        columns: [
          { key: 'select', label: 'Select', class: 'text-center' },
          { key: 'name', label: 'Name', class: 'text-right', sticky: false as never, sortable: true },
          { key: 'value', label: 'Value', class: 'text-left', sortable: true, formatter: (v: unknown) => `v:${v}` },
          { key: 'actions', label: 'Actions' },
        ],
        data: [],
        loading: true,
        selectable: true,
        clickableRows: true,
        stickyFirstColumn: false,
        stickyActionsColumn: false,
      },
      slots: {
        empty: '<div class="empty-slot">none</div>',
        'cell-actions': '<div><button>a</button><button>b</button></div>',
      },
    })
    expect(wrapper.findAll('tbody tr').length).toBe(5)
    expect(wrapper.findAll('thead th').length).toBe(5)

    await wrapper.setProps({ loading: false })
    expect(wrapper.get('.empty-slot').text()).toBe('none')

    await wrapper.setProps({
      data: [
        { id: 1, name: 'A', value: 1 },
        { id: 2, name: 'B', value: 2 },
      ],
      selectedKeys: [1],
    })
    expect(wrapper.text()).toContain('v:1')
    expect(wrapper.findAll('thead th')[1].get('div').classes()).toContain('justify-center')
    expect(wrapper.findAll('thead th')[2].get('div').classes()).toContain('justify-end')
    expect(wrapper.findAll('thead th')[3].get('div').classes()).toContain('justify-start')
    expect(wrapper.get('thead th[data-field="name"]').attributes('data-sticky')).toBeUndefined()
    expect(wrapper.get('thead th[data-field="actions"]').attributes('data-sticky')).toBeUndefined()

    await wrapper.get('thead th[data-field="name"]').trigger('click')
    expect(wrapper.get('thead th[data-field="name"]').attributes('aria-sort')).toBe('ascending')
    await wrapper.get('thead th[data-field="name"]').trigger('click')
    expect(wrapper.get('thead th[data-field="name"]').attributes('aria-sort')).toBe('descending')
    await wrapper.get('thead th[data-field="value"]').trigger('click')
    expect(wrapper.get('thead th[data-field="value"]').attributes('aria-sort')).toBe('ascending')
    await wrapper.get('thead th[data-field="actions"]').trigger('click')
    expect(wrapper.get('thead th[data-field="value"]').attributes('aria-sort')).toBe('ascending')

    await wrapper.findAll('tbody tr[data-row-id]')[0].trigger('click')
    expect(wrapper.emitted('rowClick')).toEqual([[expect.objectContaining({ id: 1 })]])
    const rowChecks = wrapper.findAll('[data-test="select-row"]')
    await rowChecks[1].setValue(true)
    expect(wrapper.emitted('update:selectedKeys')?.at(-1)?.[0]).toEqual([1, 2])
    await rowChecks[1].setValue(false)
    expect(wrapper.emitted('update:selectedKeys')?.at(-1)?.[0]).toEqual([1])
    await wrapper.get('[data-test="select-all"]').setValue(true)
    expect(wrapper.emitted('update:selectedKeys')?.at(-1)?.[0]).toEqual([1, 2])
    await wrapper.get('[data-test="select-all"]').setValue(false)
    expect(wrapper.emitted('update:selectedKeys')?.at(-1)?.[0]).toEqual([])
    wrapper.unmount()
  })

  it('sorts dates, booleans, objects and circular values without throwing', async () => {
    const circular: Record<string, unknown> = {}
    circular.self = circular
    const data = [
      { id: 1, val: new Date('2020-01-01T00:00:00Z') },
      { id: 2, val: true },
      { id: 3, val: false },
      { id: 4, val: { b: 1, a: 2 } },
      { id: 5, val: circular },
      { id: 6, val: 2 },
      { id: 7, val: '2' },
      { id: 8, val: '' },
    ]
    const wrapper = mount(DataTable, {
      props: {
        columns: [{
          key: 'val',
          label: 'Val',
          sortable: true,
          formatter: (value: unknown) => (typeof value === 'object' ? 'obj' : String(value)),
        }],
        data,
      },
    })
    await wrapper.get('th').trigger('click')
    expect(wrapper.get('th').attributes('aria-sort')).toBe('ascending')
    const ascIds = wrapper.findAll('tbody tr[data-row-id]').map((row) => row.attributes('data-row-id'))
    expect(ascIds.at(-1)).toBe('8')
    await wrapper.get('th').trigger('click')
    expect(wrapper.get('th').attributes('aria-sort')).toBe('descending')
    expect(wrapper.findAll('tbody tr[data-row-id]').map((row) => row.attributes('data-row-id')).at(0)).toBe('8')
    wrapper.unmount()
  })

  it('resolves row keys from functions, strings and fallback indexes', async () => {
    const wrapper = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name', sortable: true }],
        data: [{ name: 'a' }, { id: 5, name: 'b' }],
        rowKey: (row: { id?: number }) => row.id,
      },
    })
    expect(wrapper.findAll('tbody tr[data-row-id]').map((row) => row.attributes('data-row-id'))).toEqual(['0', '5'])
    await wrapper.setProps({ rowKey: 'id' })
    expect(wrapper.findAll('tbody tr[data-row-id]').map((row) => row.attributes('data-row-id'))).toEqual(['0', '5'])
    await wrapper.setProps({ rowKey: '' })
    expect(wrapper.findAll('tbody tr[data-row-id]').map((row) => row.attributes('data-row-id'))).toEqual(['0', '5'])
    await wrapper.setProps({ rowKey: 'missing' })
    expect(wrapper.findAll('tbody tr[data-row-id]').map((row) => row.attributes('data-row-id'))).toEqual(['0', '1'])
    wrapper.unmount()
  })

  it('measures expandable action widths and falls back to window resize without ResizeObserver', async () => {
    vi.stubGlobal('ResizeObserver', undefined)
    const offsetSpy = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(120)
    const clientSpy = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(200)
    const wrapper = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name' }, { key: 'actions', label: 'Actions' }],
        data: [{ id: 1, name: 'A' }],
        expandableActions: true,
      },
      slots: {
        'cell-actions': '<div><button>one</button><button>two</button><button>three</button></div>',
      },
    })
    await flushPromises()
    expect(wrapper.find('table').exists()).toBe(true)
    window.dispatchEvent(new Event('resize'))
    await flushPromises()

    const twoButtons = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name' }, { key: 'actions', label: 'Actions' }],
        data: [{ id: 1, name: 'A' }],
        expandableActions: true,
      },
      slots: { 'cell-actions': '<div><button>one</button><button>two</button></div>' },
    })
    await flushPromises()
    expect(twoButtons.find('table').exists()).toBe(true)

    const emptyActions = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name' }, { key: 'actions', label: 'Actions' }],
        data: [{ id: 1, name: 'A' }],
        expandableActions: true,
      },
    })
    await flushPromises()
    wrapper.unmount()
    twoButtons.unmount()
    emptyActions.unmount()
    offsetSpy.mockRestore()
    clientSpy.mockRestore()
    vi.unstubAllGlobals()
  })

  it('supports legacy media query listeners and cleans up on unmount', async () => {
    let listener: ((event: MediaQueryListEvent) => void) | null = null
    const addListener = vi.fn((fn: (event: MediaQueryListEvent) => void) => { listener = fn })
    const removeListener = vi.fn()
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn((query: string) => ({
        matches: true,
        media: query,
        addListener,
        removeListener,
      })),
    })
    const wrapper = mount(DataTable, {
      props: { columns: [{ key: 'name', label: 'Name' }], data: [{ id: 1, name: 'A' }] },
    })
    expect(addListener).toHaveBeenCalledTimes(1)
    listener!({ matches: false } as MediaQueryListEvent)
    await flushPromises()
    expect(wrapper.find('.record-cards').exists()).toBe(true)
    listener!({ matches: true } as MediaQueryListEvent)
    await flushPromises()
    expect(wrapper.find('table').exists()).toBe(true)
    wrapper.unmount()
    expect(removeListener).toHaveBeenCalledTimes(1)
  })

  it('keeps row selection labels stable and handles empty data arrays', async () => {
    const wrapper = mount(DataTable, {
      props: {
        columns: [{ key: 'name', label: 'Name' }],
        data: [] as Array<{ id: number; name: string }>,
        selectable: true,
        selectedKeys: [],
      },
    })
    expect(wrapper.text()).toContain('empty.noData')
    await wrapper.setProps({ data: [{ id: 1, name: 'One' }, { id: 2, name: 'Two' }] })
    await wrapper.get('[data-test="select-all"]').setValue(true)
    expect(wrapper.emitted('update:selectedKeys')?.at(-1)?.[0]).toEqual([1, 2])
    await wrapper.get('[data-test="select-all"]').setValue(false)
    expect(wrapper.emitted('update:selectedKeys')?.at(-1)?.[0]).toEqual([])
    wrapper.unmount()
  })
})
