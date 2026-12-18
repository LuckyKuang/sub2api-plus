import { afterEach, describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'

import { findRowIndexByDomPosition, useSwipeSelect, type SwipeSelectAdapter, type SwipeSelectVirtualContext } from '../useSwipeSelect'

/**
 * Build a fake scroll element whose `tbody tr[data-index]` rows expose stubbed
 * vertical rects, so we can exercise findRowIndexByDomPosition without a real DOM.
 * `index` is the value placed in the row's data-index attribute (its absolute
 * position in the sorted data), which need not equal the array position.
 */
function makeScrollEl(rows: Array<{ index: number; top: number; bottom: number }>): Element {
  const trs = rows.map((r) => ({
    getAttribute: (name: string) => (name === 'data-index' ? String(r.index) : null),
    getBoundingClientRect: () => ({
      top: r.top,
      bottom: r.bottom,
      left: 0,
      right: 0,
      width: 0,
      height: r.bottom - r.top,
      x: 0,
      y: r.top,
      toJSON: () => ({})
    })
  })) as unknown as HTMLElement[]

  return {
    querySelectorAll: (sel: string) =>
      (sel === 'tbody tr[data-index]' ? trs : []) as unknown as NodeListOf<Element>
  } as unknown as Element
}

describe('findRowIndexByDomPosition (swipe-select full-render fallback)', () => {
  // Variable row heights on purpose — the third row is taller.
  const rows = [
    { index: 0, top: 100, bottom: 200 },
    { index: 1, top: 200, bottom: 300 },
    { index: 2, top: 300, bottom: 450 }
  ]
  const el = makeScrollEl(rows)

  it('returns -1 when no rows are rendered', () => {
    expect(findRowIndexByDomPosition(makeScrollEl([]), 250)).toBe(-1)
  })

  it('locates the row whose rect contains the Y coordinate', () => {
    expect(findRowIndexByDomPosition(el, 150)).toBe(0)
    expect(findRowIndexByDomPosition(el, 250)).toBe(1)
    expect(findRowIndexByDomPosition(el, 400)).toBe(2) // inside the tall row
  })

  it('clamps to the first/last row when Y is outside the rendered range', () => {
    expect(findRowIndexByDomPosition(el, 50)).toBe(0) // above the first row
    expect(findRowIndexByDomPosition(el, 999)).toBe(2) // below the last row
  })

  it('picks the closer row when Y falls in a gap between rows', () => {
    const gapped = makeScrollEl([
      { index: 0, top: 100, bottom: 180 },
      { index: 1, top: 220, bottom: 300 }
    ])
    expect(findRowIndexByDomPosition(gapped, 190)).toBe(0) // 10px from row0.bottom vs 30px from row1.top
    expect(findRowIndexByDomPosition(gapped, 215)).toBe(1) // 35px from row0.bottom vs 5px from row1.top
  })

  it('returns the data-index attribute value, not the array position', () => {
    const remapped = makeScrollEl([
      { index: 5, top: 100, bottom: 200 },
      { index: 9, top: 200, bottom: 300 }
    ])
    expect(findRowIndexByDomPosition(remapped, 150)).toBe(5)
    expect(findRowIndexByDomPosition(remapped, 250)).toBe(9)
  })
})

function mountSwipe(initialSelected: number[] = [], batch = false, virtual = false, customVirtual?: SwipeSelectVirtualContext) {
  const containerRef = ref<HTMLElement | null>(null)
  const selected = new Set(initialSelected)
  const adapter: SwipeSelectAdapter = {
    isSelected: id => selected.has(id),
    select: id => { selected.add(id) },
    deselect: id => { selected.delete(id) },
    ...(batch ? { batchUpdate: (update: (draft: Set<number>) => void) => {
      const draft = new Set(selected)
      update(draft)
      selected.clear()
      draft.forEach(id => selected.add(id))
    } } : {}),
  }
  const data = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]
  const virtualContext: SwipeSelectVirtualContext | undefined = virtual ? (customVirtual ?? {
    getVirtualizer: () => ({
      scrollElement: containerRef.value,
      getVirtualItems: () => [
        { index: 0, start: 0, end: 150 },
        { index: 1, start: 150, end: 250 },
        { index: 2, start: 250, end: 350 },
        { index: 3, start: 350, end: 450 },
      ],
      options: { estimateSize: () => 100 },
    }) as never,
    getSortedData: () => data,
    getRowId: row => row.id,
  }) : undefined
  const Harness = defineComponent({
    setup() {
      const { isDragging } = useSwipeSelect(containerRef, adapter, virtualContext)
      return { containerRef, isDragging, adapter }
    },
    template: `<div class="table-page-layout"><p>copyable</p><div ref="containerRef"><table><tbody>
      <tr data-row-id="1"><td>One</td></tr><tr data-row-id="2"><td>Two</td></tr>
      <tr data-row-id="3"><td>Three</td></tr><tr data-row-id="bad"><td>Invalid</td></tr>
    </tbody></table></div></div>`,
  })
  const host = document.createElement('div')
  document.body.appendChild(host)
  const wrapper = mount(Harness, { attachTo: host })
  if (virtual) {
    Object.defineProperty(containerRef.value, 'getBoundingClientRect', {
      value: () => new DOMRect(0, 0, 500, 1000),
    })
  }
  const rows = wrapper.findAll('tbody tr')
  rows.forEach((row, index) => {
    Object.defineProperty(row.element, 'getBoundingClientRect', {
      value: () => new DOMRect(0, 100 + index * 100, 500, 100),
    })
  })
  return { wrapper, host, rows, selected, adapter }
}

function mouse(target: Element, type: string, clientY: number, clientX = 100) {
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientY, clientX }))
}

// Requirement: the documented 5px threshold, native-control/scrollbar exclusions,
// snapshot restoration, and blur/unmount cleanup apply in DOM and virtual modes.
describe('useSwipeSelect drag lifecycle', () => {
  beforeEach(() => {
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1000)
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(1000)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.replaceChildren()
  })

  it('ignores sub-threshold clicks and native controls without selecting or leaving a marquee', async () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const { wrapper, host, rows, selected } = mountSwipe()
    try {
      mouse(rows[0].get('td').element, 'mousedown', 110)
      mouse(document, 'mousemove', 114)
      mouse(document, 'mouseup', 114)
      expect(selected.size).toBe(0)
      expect(wrapper.vm.isDragging).toBe(false)
      expect(document.querySelector('[style*="position: fixed"]')).toBeNull()

      const cellContent = document.createElement('span')
      cellContent.textContent = 'copyable'
      rows[0].get('td').element.appendChild(cellContent)
      for (const target of [cellContent, wrapper.get('p').element]) {
        mouse(target, 'mousedown', 110)
        mouse(document, 'mousemove', 160)
        mouse(document, 'mouseup', 160)
        expect(selected.size).toBe(0)
        expect(wrapper.vm.isDragging).toBe(false)
      }
      const button = document.createElement('button')
      rows[0].element.appendChild(button)
      mouse(button, 'mousedown', 110)
      mouse(document, 'mousemove', 160)
      expect(selected.size).toBe(0)
    } finally {
      wrapper.unmount()
      host.remove()
    }
  })

  it('restores the initial snapshot when a selection drag contracts and ignores invalid row IDs', async () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const { wrapper, host, rows, selected } = mountSwipe([3])
    try {
      mouse(rows[0].get('td').element, 'mousedown', 110)
      mouse(document, 'mousemove', 320)
      expect(wrapper.vm.isDragging).toBe(true)
      expect([...selected].sort()).toEqual([1, 2, 3])
      mouse(document, 'mousemove', 110)
      expect([...selected].sort()).toEqual([1, 3])
      mouse(document, 'mouseup', 110)
      expect(wrapper.vm.isDragging).toBe(false)
      expect(document.querySelector('[style*="position: fixed"]')).toBeNull()
    } finally {
      wrapper.unmount()
      host.remove()
    }
  })

  it('uses virtual data for batched ranges and restores rows outside the contracted range', async () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const { wrapper, host, rows, selected } = mountSwipe([4], true, true)
    try {
      mouse(rows[0].get('td').element, 'mousedown', 100)
      mouse(document, 'mousemove', 400)
      expect([...selected].sort()).toEqual([1, 2, 3, 4])
      mouse(document, 'mousemove', 100)
      expect([...selected].sort()).toEqual([1, 4])
      mouse(document, 'mouseup', 110)
      expect(wrapper.vm.isDragging).toBe(false)
    } finally {
      wrapper.unmount()
      host.remove()
    }
  })

  it('does not begin a drag on scrollbars or non-primary buttons', async () => {
    const { wrapper, host, rows, selected } = mountSwipe()
    try {
      Object.defineProperty(rows[0].element.parentElement!.parentElement!, 'scrollHeight', { value: 500 })
      Object.defineProperty(rows[0].element.parentElement!.parentElement!, 'clientHeight', { value: 100 })
      const table = rows[0].element.parentElement!.parentElement!
      Object.defineProperty(table, 'getBoundingClientRect', {
        value: () => new DOMRect(0, 100, 400, 100),
      })
      mouse(rows[0].get('td').element, 'mousedown', 110, 450)
      mouse(document, 'mousemove', 310)
      expect(selected.size).toBe(0)
      expect(wrapper.vm.isDragging).toBe(false)

      rows[0].get('td').element.dispatchEvent(new MouseEvent('mousedown', {
        bubbles: true, button: 2, clientY: 110, clientX: 100,
      }))
      mouse(document, 'mousemove', 310)
      expect(selected.size).toBe(0)
      expect(document.querySelector('[style*="position: fixed"]')).toBeNull()
    } finally {
      wrapper.unmount()
      host.remove()
    }
  })

  it.each(['threshold', 'drag'] as const)('cleans up the %s phase when the window loses focus', async phase => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const { wrapper, host, rows, selected } = mountSwipe()
    try {
      mouse(rows[0].get('td').element, 'mousedown', 110)
      if (phase === 'drag') mouse(document, 'mousemove', 210)
      window.dispatchEvent(new Event('blur'))
      const selectedAtBlur = [...selected]
      mouse(document, 'mousemove', 310)
      mouse(document, 'mouseup', 310)
      expect([...selected]).toEqual(selectedAtBlur)
      expect(wrapper.vm.isDragging).toBe(false)
      expect(document.querySelector('[style*="position: fixed"]')).toBeNull()
      const selectStart = new Event('selectstart', { cancelable: true })
      document.dispatchEvent(selectStart)
      expect(selectStart.defaultPrevented).toBe(false)
    } finally {
      wrapper.unmount()
      host.remove()
    }
  })

  it('deselects from a selected row, batches updates, and cleans up an active drag on unmount', async () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const { wrapper, host, rows, selected } = mountSwipe([1, 2, 3], true)
    const swipeAdapter = (wrapper.vm as unknown as { adapter: SwipeSelectAdapter }).adapter
    const batchUpdate = vi.spyOn(swipeAdapter, 'batchUpdate')
    try {
      mouse(rows[1].get('td').element, 'mousedown', 210)
      mouse(document, 'mousemove', 310)
      expect([...selected]).toEqual([1])
      mouse(document, 'mousemove', 410)
      expect([...selected]).toEqual([1])
      mouse(document, 'mousemove', 110)
      expect([...selected]).toEqual([3])
      expect(batchUpdate).toHaveBeenCalled()
      wrapper.unmount()
      mouse(document, 'mousemove', 110)
      mouse(document, 'mouseup', 110)
      expect(document.querySelector('[style*="position: fixed"]')).toBeNull()
      expect(wrapper.vm.isDragging).toBe(false)
    } finally {
      host.remove()
    }
  })

  it('blocks text selection only during threshold/drag and ignores horizontal scrollbar drags', async () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const { wrapper, host, rows, selected } = mountSwipe()
    try {
      mouse(rows[0].get('td').element, 'mousedown', 110)
      const thresholdSelectStart = new Event('selectstart', { cancelable: true })
      document.dispatchEvent(thresholdSelectStart)
      expect(thresholdSelectStart.defaultPrevented).toBe(true)

      mouse(document, 'mousemove', 210)
      const dragSelectStart = new Event('selectstart', { cancelable: true })
      document.dispatchEvent(dragSelectStart)
      expect(dragSelectStart.defaultPrevented).toBe(true)

      mouse(document, 'mouseup', 210)
      const afterDrag = new Event('selectstart', { cancelable: true })
      document.dispatchEvent(afterDrag)
      expect(afterDrag.defaultPrevented).toBe(false)
      selected.clear()

      const table = rows[0].element.parentElement!.parentElement!
      Object.defineProperty(table, 'scrollWidth', { value: 500 })
      Object.defineProperty(table, 'clientWidth', { value: 100 })
      Object.defineProperty(table, 'scrollHeight', { value: 100 })
      Object.defineProperty(table, 'clientHeight', { value: 100 })
      Object.defineProperty(table, 'getBoundingClientRect', {
        value: () => new DOMRect(0, 100, 100, 100),
      })
      mouse(rows[0].get('td').element, 'mousedown', 250, 50)
      mouse(document, 'mousemove', 310)
      expect(selected.size).toBe(0)
      expect(wrapper.vm.isDragging).toBe(false)
    } finally {
      wrapper.unmount()
      host.remove()
    }
  })

  it('re-applies selection on wheel scroll and ignores a wheel frame that completes after drag end', async () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const { wrapper, host, rows, selected, adapter } = mountSwipe([], true)
    const batchUpdate = vi.spyOn(adapter, 'batchUpdate')
    try {
      mouse(rows[0].get('td').element, 'mousedown', 110)
      mouse(document, 'mousemove', 210)
      const beforeWheel = batchUpdate.mock.calls.length
      document.dispatchEvent(new Event('wheel'))
      expect(batchUpdate.mock.calls.length).toBeGreaterThan(beforeWheel)
      mouse(document, 'mouseup', 210)

      let nextId = 0
      const pending = new Map<number, FrameRequestCallback>()
      vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
        const id = ++nextId
        pending.set(id, callback)
        return id
      })
      vi.stubGlobal('cancelAnimationFrame', (id: number) => { pending.delete(id) })
      mouse(rows[0].get('td').element, 'mousedown', 110)
      mouse(document, 'mousemove', 210)
      document.dispatchEvent(new Event('wheel'))
      mouse(document, 'mouseup', 210)
      const afterMouseUp = batchUpdate.mock.calls.length
      for (const callback of pending.values()) callback(0)
      expect(batchUpdate.mock.calls.length).toBe(afterMouseUp)
      expect(selected.size).toBeGreaterThanOrEqual(0)
    } finally {
      wrapper.unmount()
      host.remove()
    }
  })

  it('handles virtual mode when the virtualizer, scroll element, items, or data are missing', async () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const state: { virt: any; data: Array<{ id: number }> } = {
      virt: null,
      data: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }],
    }
    const customVirtual: SwipeSelectVirtualContext = {
      getVirtualizer: () => state.virt,
      getSortedData: () => state.data,
      getRowId: row => row.id,
    }
    const { wrapper, host, rows, selected } = mountSwipe([], false, true, customVirtual)
    try {
      mouse(rows[0].get('td').element, 'mousedown', 110)
      mouse(document, 'mousemove', 210)
      expect(wrapper.vm.isDragging).toBe(true)
      mouse(document, 'mouseup', 210)
      expect(selected.size).toBe(0)

      state.virt = {
        scrollElement: null,
        getVirtualItems: () => [{ index: 0, start: 0, end: 150 }],
        options: { estimateSize: () => 100 },
      }
      mouse(rows[0].get('td').element, 'mousedown', 110)
      mouse(document, 'mousemove', 210)
      mouse(document, 'mouseup', 210)
      expect(selected.size).toBe(0)

      const scrollEl = document.createElement('div')
      Object.defineProperty(scrollEl, 'getBoundingClientRect', {
        value: () => new DOMRect(0, 0, 500, 1000),
      })
      state.virt = {
        scrollElement: scrollEl,
        getVirtualItems: () => [{ index: 0, start: 0, end: 150 }],
        options: { estimateSize: () => 100 },
      }
      mouse(rows[0].get('td').element, 'mousedown', 110)
      mouse(document, 'mousemove', 120)
      expect([...selected]).toEqual([1])
      mouse(document, 'mouseup', 120)

      selected.clear()
      state.virt.getVirtualItems = () => []
      mouse(rows[0].get('td').element, 'mousedown', 60)
      mouse(document, 'mousemove', 120)
      expect([...selected]).toEqual([1, 2])
      mouse(document, 'mouseup', 120)

      selected.clear()
      state.data = []
      mouse(rows[0].get('td').element, 'mousedown', 110)
      mouse(document, 'mousemove', 210)
      expect(wrapper.vm.isDragging).toBe(false)
    } finally {
      wrapper.unmount()
      host.remove()
    }
  })

  it('skips drag start when the table has no data rows', () => {
    const { wrapper, host, selected } = mountSwipe()
    try {
      wrapper.findAll('tbody tr').forEach((row) => row.element.remove())
      mouse(wrapper.get('table').element, 'mousedown', 110)
      mouse(document, 'mousemove', 210)
      expect(selected.size).toBe(0)
      expect(wrapper.vm.isDragging).toBe(false)
    } finally {
      wrapper.unmount()
      host.remove()
    }
  })
})

describe('useSwipeSelect additional branches', () => {
  beforeEach(() => {
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1000)
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(1000)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.replaceChildren()
    document.documentElement.classList.remove('dark')
  })

  function manualRaf() {
    let nextId = 0
    const pending = new Map<number, FrameRequestCallback>()
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      const id = ++nextId
      pending.set(id, callback)
      return id
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { pending.delete(id) })
    return {
      pending,
      flushOne() {
        const first = pending.entries().next().value
        if (first) {
          pending.delete(first[0])
          first[1](0)
        }
      },
    }
  }

  it('deselects in DOM non-batch mode and restores the snapshot when contracting', async () => {
    const raf = manualRaf()
    const { wrapper, host, rows, selected } = mountSwipe([1, 3], false)
    try {
      mouse(rows[0].get('td').element, 'mousedown', 110)
      mouse(document, 'mousemove', 310)
      raf.flushOne()
      expect([...selected].sort()).toEqual([])
      mouse(document, 'mousemove', 210)
      raf.flushOne()
      expect([...selected].sort()).toEqual([3])
      mouse(document, 'mousemove', 110)
      raf.flushOne()
      expect([...selected].sort()).toEqual([3])
      mouse(document, 'mouseup', 110)
    } finally {
      wrapper.unmount()
      host.remove()
    }
  })

  it('handles virtual mode non-batch selection, deselection and snapshot restoration', async () => {
    const raf = manualRaf()
    const { wrapper, host, rows, selected } = mountSwipe([1, 3], false, true)
    try {
      mouse(rows[0].get('td').element, 'mousedown', 100)
      mouse(document, 'mousemove', 300)
      raf.flushOne()
      expect([...selected].sort()).toEqual([])
      mouse(document, 'mousemove', 400)
      raf.flushOne()
      expect([...selected].sort()).toEqual([])
      mouse(document, 'mousemove', 100)
      raf.flushOne()
      expect([...selected].sort()).toEqual([3])
      mouse(document, 'mouseup', 100)
    } finally {
      wrapper.unmount()
      host.remove()
    }
  })

  it('uses thead height, DOM fallback and estimate fallback in virtual mode', async () => {
    const raf = manualRaf()
    const state: { virt: any; data: Array<{ id: number }> } = {
      virt: null,
      data: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }],
    }
    const scrollEl = document.createElement('div')
    Object.defineProperty(scrollEl, 'getBoundingClientRect', {
      value: () => new DOMRect(0, 0, 500, 1000),
    })
    const thead = document.createElement('thead')
    Object.defineProperty(thead, 'getBoundingClientRect', {
      value: () => new DOMRect(0, 0, 500, 50),
    })
    scrollEl.appendChild(thead)
    const tbody = document.createElement('tbody')
    ;[0, 1].forEach((index) => {
      const tr = document.createElement('tr')
      tr.setAttribute('data-index', String(index))
      Object.defineProperty(tr, 'getBoundingClientRect', {
        value: () => new DOMRect(0, 100 + index * 100, 500, 100),
      })
      tbody.appendChild(tr)
    })
    scrollEl.appendChild(tbody)
    state.virt = {
      scrollElement: scrollEl,
      getVirtualItems: () => [],
      options: { estimateSize: () => 100 },
    }
    const customVirtual: SwipeSelectVirtualContext = {
      getVirtualizer: () => state.virt,
      getSortedData: () => state.data,
      getRowId: row => row.id,
    }
    const { wrapper, host, rows, selected } = mountSwipe([], false, true, customVirtual)
    try {
      mouse(rows[0].get('td').element, 'mousedown', 110)
      mouse(document, 'mousemove', 250)
      raf.flushOne()
      expect([...selected].sort()).toEqual([1, 2])
      mouse(document, 'mouseup', 250)

      selected.clear()
      mouse(rows[0].get('td').element, 'mousedown', 110)
      state.data = []
      mouse(document, 'mousemove', 250)
      raf.flushOne()
      expect(wrapper.vm.isDragging).toBe(true)
      expect(selected.size).toBe(0)
      mouse(document, 'mouseup', 250)

      state.data = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]
      state.virt.getVirtualItems = () => [{ index: 0, start: 0, end: 50 }]
      mouse(rows[0].get('td').element, 'mousedown', 110)
      mouse(document, 'mousemove', 250)
      raf.flushOne()
      expect([...selected].sort()).toEqual([1, 2, 3])
      mouse(document, 'mouseup', 250)
    } finally {
      wrapper.unmount()
      host.remove()
    }
  })

  it('handles text nodes, handles, rows without cells and containers outside table layouts', async () => {
    const raf = manualRaf()
    const { wrapper, host, rows, selected } = mountSwipe()
    const containerRef = ref<HTMLElement | null>(null)
    const selectedSet = new Set<number>()
    const Harness = defineComponent({
      setup() {
        useSwipeSelect(containerRef, {
          isSelected: id => selectedSet.has(id),
          select: id => selectedSet.add(id),
          deselect: id => selectedSet.delete(id),
        })
        return { containerRef }
      },
      template: `<div><div ref="containerRef"><table><tbody>
        <tr data-row-id="1"><td>One</td></tr><tr data-row-id="2"><td>Two</td></tr>
      </tbody></table><p class="spacer">   </p></div><p class="outside">outside</p></div>`,
    })
    const host2 = document.createElement('div')
    document.body.appendChild(host2)
    const wrapper2 = mount(Harness, { attachTo: host2 })
    try {
      const rect = () => new DOMRect(0, 100, 500, 100)
      const rowEls = wrapper2.findAll('tbody tr')
      rowEls.forEach((row, index) => {
        Object.defineProperty(row.element, 'getBoundingClientRect', {
          value: () => new DOMRect(0, 100 + index * 100, 500, 100),
        })
      })
      const container = rowEls[0].element.parentElement!.parentElement!.parentElement!
      Object.defineProperty(container, 'getBoundingClientRect', { value: rect })

      mouse(wrapper2.get('.outside').element, 'mousedown', 110)
      mouse(document, 'mousemove', 210)
      expect(selectedSet.size).toBe(0)

      const rowWithoutCell = rowEls[0].element
      mouse(rowWithoutCell, 'mousedown', 110)
      mouse(document, 'mousemove', 210)
      raf.flushOne()
      expect([...selectedSet].sort()).toEqual([1, 2])
      mouse(document, 'mouseup', 210)

      selectedSet.clear()
      const handle = document.createElement('span')
      handle.setAttribute('data-swipe-select-handle', '')
      handle.textContent = 'handle'
      rowEls[0].get('td').element.appendChild(handle)
      mouse(handle, 'mousedown', 110)
      mouse(document, 'mousemove', 210)
      raf.flushOne()
      expect([...selectedSet].sort()).toEqual([1, 2])
      mouse(document, 'mouseup', 210)

      selectedSet.clear()
      const whitespace = wrapper2.get('.spacer').element
      mouse(whitespace, 'mousedown', 110)
      mouse(document, 'mousemove', 210)
      raf.flushOne()
      expect([...selectedSet].sort()).toEqual([1, 2])
      mouse(document, 'mouseup', 210)

      mouse(rows[0].get('td').element, 'mousedown', 110)
      mouse(document, 'mouseup', 110)
      expect(selected.size).toBe(0)
    } finally {
      wrapper.unmount()
      wrapper2.unmount()
      host.remove()
      host2.remove()
    }
  })

  it('applies dark marquee styling and auto-scrolls scrollable parents and the document', async () => {
    const raf = manualRaf()
    const { wrapper, host, rows } = mountSwipe()
    try {
      document.documentElement.classList.add('dark')
      const container = rows[0].element.parentElement!.parentElement!.parentElement!
      container.style.overflowY = 'auto'
      let scrollTop = 0
      Object.defineProperty(container, 'scrollTop', {
        get: () => scrollTop,
        set: (value: number) => { scrollTop = value },
        configurable: true,
      })
      Object.defineProperty(container, 'getBoundingClientRect', {
        value: () => new DOMRect(0, 100, 500, 400),
      })

      mouse(rows[0].get('td').element, 'mousedown', 110)
      mouse(document, 'mousemove', 150)
      const marquee = document.querySelector('[style*="position: fixed"]') as HTMLElement
      expect(marquee.style.background).toContain('96, 165, 250')
      raf.flushOne()
      expect(scrollTop).toBe(-8)
      mouse(document, 'mouseup', 150)

      scrollTop = 0
      mouse(rows[0].get('td').element, 'mousedown', 110)
      mouse(document, 'mousemove', 460)
      raf.flushOne()
      expect(scrollTop).toBe(8)
      mouse(document, 'mouseup', 460)
      wrapper.unmount()

      document.documentElement.classList.remove('dark')
      const originalHeight = window.innerHeight
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 500 })
      const second = mountSwipe()
      try {
        mouse(second.rows[0].get('td').element, 'mousedown', 110)
        mouse(document, 'mousemove', 50)
        raf.flushOne()
        expect(second.wrapper.vm.isDragging).toBe(true)
        mouse(document, 'mouseup', 50)

        mouse(second.rows[0].get('td').element, 'mousedown', 110)
        mouse(document, 'mousemove', 480)
        raf.flushOne()
        expect(second.wrapper.vm.isDragging).toBe(true)
        mouse(document, 'mouseup', 480)
      } finally {
        second.wrapper.unmount()
        second.host.remove()
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalHeight })
      }
    } finally {
      host.remove()
    }
  })
})
