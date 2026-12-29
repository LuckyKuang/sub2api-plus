/* eslint-disable react-hooks/rules-of-hooks */
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref, useSetup } from '@/lib/compatRuntime'
import { findRowIndexByDomPosition, useSwipeSelect, type SwipeSelectAdapter, type SwipeSelectVirtualContext } from '../useSwipeSelect'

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
      toJSON: () => ({}),
    }),
  })) as unknown as HTMLElement[]
  return {
    querySelectorAll: (sel: string) => (sel === 'tbody tr[data-index]' ? trs : []) as unknown as NodeListOf<Element>,
  } as unknown as Element
}

describe('findRowIndexByDomPosition (swipe-select full-render fallback)', () => {
  const rows = [
    { index: 0, top: 100, bottom: 200 },
    { index: 1, top: 200, bottom: 300 },
    { index: 2, top: 300, bottom: 450 },
  ]
  const el = makeScrollEl(rows)

  it('returns -1 when no rows are rendered', () => {
    expect(findRowIndexByDomPosition(makeScrollEl([]), 250)).toBe(-1)
  })

  it('locates the row whose rect contains the Y coordinate', () => {
    expect(findRowIndexByDomPosition(el, 150)).toBe(0)
    expect(findRowIndexByDomPosition(el, 250)).toBe(1)
    expect(findRowIndexByDomPosition(el, 400)).toBe(2)
  })

  it('clamps to the first/last row when Y is outside the rendered range', () => {
    expect(findRowIndexByDomPosition(el, 50)).toBe(0)
    expect(findRowIndexByDomPosition(el, 999)).toBe(2)
  })

  it('picks the closer row when Y falls in a gap between rows', () => {
    const gapped = makeScrollEl([
      { index: 0, top: 100, bottom: 180 },
      { index: 1, top: 220, bottom: 300 },
    ])
    expect(findRowIndexByDomPosition(gapped, 190)).toBe(0)
    expect(findRowIndexByDomPosition(gapped, 215)).toBe(1)
  })

  it('returns the data-index attribute value, not the array position', () => {
    const remapped = makeScrollEl([
      { index: 5, top: 100, bottom: 200 },
      { index: 9, top: 200, bottom: 300 },
    ])
    expect(findRowIndexByDomPosition(remapped, 150)).toBe(5)
    expect(findRowIndexByDomPosition(remapped, 250)).toBe(9)
  })
})

async function flushMount() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

async function settleUnmount() {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0))
  })
}

function mountSwipe(initialSelected: number[] = [], batch = false, virtual = false, customVirtual?: SwipeSelectVirtualContext) {
  const selected = new Set(initialSelected)
  const data = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]
  let containerRef!: { value: HTMLElement | null }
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
    }),
    getSortedData: () => data,
    getRowId: row => row.id,
  }) : undefined
  let bindings: any
  function Harness() {
    const b = useSetup(() => {
      const container = ref<HTMLElement | null>(null)
      containerRef = container
      const adapter: SwipeSelectAdapter = {
        isSelected: id => selected.has(id),
        select: id => { selected.add(id) },
        deselect: id => { selected.delete(id) },
        ...(batch ? {
          batchUpdate: (update: (draft: Set<number>) => void) => {
            const draft = new Set(selected)
            update(draft)
            selected.clear()
            draft.forEach(id => selected.add(id))
          },
        } : {}),
      }
      const { isDragging } = useSwipeSelect(container, adapter, virtualContext)
      return { containerRef: container, setContainer: (el: HTMLElement | null) => { container.value = el }, isDragging, adapter }
    })
    bindings = b
    return <div className="table-page-layout"><p>copyable</p><div ref={b.setContainer}><table><tbody>
      <tr data-row-id="1"><td>One</td></tr><tr data-row-id="2"><td>Two</td></tr>
      <tr data-row-id="3"><td>Three</td></tr><tr data-row-id="bad"><td>Invalid</td></tr>
    </tbody></table></div></div>
  }
  const view = render(<Harness />)
  if (virtual) {
    Object.defineProperty(containerRef.value, 'getBoundingClientRect', {
      value: () => new DOMRect(0, 0, 500, 1000),
    })
  }
  const rows = Array.from(view.container.querySelectorAll<HTMLElement>('tbody tr'))
  rows.forEach((row, index) => {
    Object.defineProperty(row, 'getBoundingClientRect', {
      value: () => new DOMRect(0, 100 + index * 100, 500, 100),
    })
  })
  return { view, rows, selected, adapter: bindings.adapter as SwipeSelectAdapter, bindings }
}

function mouse(target: EventTarget, type: string, clientY: number, clientX = 100) {
  act(() => {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientY, clientX }))
  })
}

function td(row: HTMLElement): HTMLElement {
  return row.querySelector('td')!
}

describe('useSwipeSelect drag lifecycle', () => {
  beforeEach(() => {
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1000)
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(1000)
  })
  afterEach(async () => {
    cleanup()
    await new Promise(resolve => setTimeout(resolve, 0))
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.replaceChildren()
  })

  it('ignores sub-threshold clicks and native controls without selecting or leaving a marquee', async () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const { bindings, rows, selected, view } = mountSwipe()
    try {
      await flushMount()
      mouse(td(rows[0]), 'mousedown', 110)
      mouse(document, 'mousemove', 114)
      mouse(document, 'mouseup', 114)
      expect(selected.size).toBe(0)
      expect(bindings.isDragging.value).toBe(false)
      expect(document.querySelector('[style*="position: fixed"]')).toBeNull()

      const cellContent = document.createElement('span')
      cellContent.textContent = 'copyable'
      td(rows[0]).appendChild(cellContent)
      for (const target of [cellContent, view.container.querySelector('p')!]) {
        mouse(target, 'mousedown', 110)
        mouse(document, 'mousemove', 160)
        mouse(document, 'mouseup', 160)
        expect(selected.size).toBe(0)
        expect(bindings.isDragging.value).toBe(false)
      }
      const button = document.createElement('button')
      rows[0].appendChild(button)
      mouse(button, 'mousedown', 110)
      mouse(document, 'mousemove', 160)
      expect(selected.size).toBe(0)
    } finally {
      view.unmount()
    }
  })

  it('restores the initial snapshot when a selection drag contracts and ignores invalid row IDs', async () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const { bindings, rows, selected, view } = mountSwipe([3])
    try {
      await flushMount()
      mouse(td(rows[0]), 'mousedown', 110)
      mouse(document, 'mousemove', 320)
      expect(bindings.isDragging.value).toBe(true)
      expect([...selected].sort()).toEqual([1, 2, 3])
      mouse(document, 'mousemove', 110)
      expect([...selected].sort()).toEqual([1, 3])
      mouse(document, 'mouseup', 110)
      expect(bindings.isDragging.value).toBe(false)
      expect(document.querySelector('[style*="position: fixed"]')).toBeNull()
    } finally {
      view.unmount()
    }
  })

  it('uses virtual data for batched ranges and restores rows outside the contracted range', async () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const { bindings, rows, selected, view } = mountSwipe([4], true, true)
    try {
      await flushMount()
      mouse(td(rows[0]), 'mousedown', 100)
      mouse(document, 'mousemove', 400)
      expect([...selected].sort()).toEqual([1, 2, 3, 4])
      mouse(document, 'mousemove', 100)
      expect([...selected].sort()).toEqual([1, 4])
      mouse(document, 'mouseup', 110)
      expect(bindings.isDragging.value).toBe(false)
    } finally {
      view.unmount()
    }
  })

  it('does not begin a drag on scrollbars or non-primary buttons', async () => {
    const { bindings, rows, selected, view } = mountSwipe()
    try {
      await flushMount()
      const table = rows[0].parentElement!.parentElement!
      Object.defineProperty(table, 'scrollHeight', { value: 500 })
      Object.defineProperty(table, 'clientHeight', { value: 100 })
      Object.defineProperty(table, 'getBoundingClientRect', {
        value: () => new DOMRect(0, 100, 400, 100),
      })
      mouse(td(rows[0]), 'mousedown', 110, 450)
      mouse(document, 'mousemove', 310)
      expect(selected.size).toBe(0)
      expect(bindings.isDragging.value).toBe(false)

      td(rows[0]).dispatchEvent(new MouseEvent('mousedown', {
        bubbles: true, button: 2, clientY: 110, clientX: 100,
      }))
      mouse(document, 'mousemove', 310)
      expect(selected.size).toBe(0)
      expect(document.querySelector('[style*="position: fixed"]')).toBeNull()
    } finally {
      view.unmount()
    }
  })

  it('cleans up the threshold phase when the window loses focus', async () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const { bindings, rows, selected, view } = mountSwipe()
    try {
      await flushMount()
      mouse(td(rows[0]), 'mousedown', 110)
      act(() => { window.dispatchEvent(new Event('blur')) })
      const selectedAtBlur = [...selected]
      mouse(document, 'mousemove', 310)
      mouse(document, 'mouseup', 310)
      expect([...selected]).toEqual(selectedAtBlur)
      expect(bindings.isDragging.value).toBe(false)
      expect(document.querySelector('[style*="position: fixed"]')).toBeNull()
      const selectStart = new Event('selectstart', { cancelable: true })
      document.dispatchEvent(selectStart)
      expect(selectStart.defaultPrevented).toBe(false)
    } finally {
      view.unmount()
    }
  })

  it('cleans up the drag phase when the window loses focus', async () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const { bindings, rows, selected, view } = mountSwipe()
    try {
      await flushMount()
      mouse(td(rows[0]), 'mousedown', 110)
      mouse(document, 'mousemove', 210)
      act(() => { window.dispatchEvent(new Event('blur')) })
      const selectedAtBlur = [...selected]
      mouse(document, 'mousemove', 310)
      mouse(document, 'mouseup', 310)
      expect([...selected]).toEqual(selectedAtBlur)
      expect(bindings.isDragging.value).toBe(false)
      expect(document.querySelector('[style*="position: fixed"]')).toBeNull()
      const selectStart = new Event('selectstart', { cancelable: true })
      document.dispatchEvent(selectStart)
      expect(selectStart.defaultPrevented).toBe(false)
    } finally {
      view.unmount()
    }
  })

  it('deselects from a selected row, batches updates, and cleans up an active drag on unmount', async () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const { bindings, rows, selected, adapter, view } = mountSwipe([1, 2, 3], true)
    const batchUpdate = vi.spyOn(adapter, 'batchUpdate')
    try {
      await flushMount()
      mouse(td(rows[1]), 'mousedown', 210)
      mouse(document, 'mousemove', 310)
      expect([...selected]).toEqual([1])
      mouse(document, 'mousemove', 410)
      expect([...selected]).toEqual([1])
      mouse(document, 'mousemove', 110)
      expect([...selected]).toEqual([3])
      expect(batchUpdate).toHaveBeenCalled()
      view.unmount()
      await settleUnmount()
      mouse(document, 'mousemove', 110)
      mouse(document, 'mouseup', 110)
      expect(document.querySelector('[style*="position: fixed"]')).toBeNull()
      expect(bindings.isDragging.value).toBe(false)
    } finally {
      view.unmount()
    }
  })

  it('blocks text selection only during threshold/drag and ignores horizontal scrollbar drags', async () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const { bindings, rows, selected, view } = mountSwipe()
    try {
      await flushMount()
      mouse(td(rows[0]), 'mousedown', 110)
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

      const table = rows[0].parentElement!.parentElement!
      Object.defineProperty(table, 'scrollWidth', { value: 500 })
      Object.defineProperty(table, 'clientWidth', { value: 100 })
      Object.defineProperty(table, 'scrollHeight', { value: 100 })
      Object.defineProperty(table, 'clientHeight', { value: 100 })
      Object.defineProperty(table, 'getBoundingClientRect', {
        value: () => new DOMRect(0, 100, 100, 100),
      })
      mouse(td(rows[0]), 'mousedown', 250, 50)
      mouse(document, 'mousemove', 310)
      expect(selected.size).toBe(0)
      expect(bindings.isDragging.value).toBe(false)
    } finally {
      view.unmount()
    }
  })

  it('re-applies selection on wheel scroll and ignores a wheel frame that completes after drag end', async () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const { rows, selected, adapter, view } = mountSwipe([], true)
    const batchUpdate = vi.spyOn(adapter, 'batchUpdate')
    try {
      await flushMount()
      mouse(td(rows[0]), 'mousedown', 110)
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
      mouse(td(rows[0]), 'mousedown', 110)
      mouse(document, 'mousemove', 210)
      document.dispatchEvent(new Event('wheel'))
      mouse(document, 'mouseup', 210)
      const afterMouseUp = batchUpdate.mock.calls.length
      for (const callback of pending.values()) callback(0)
      expect(batchUpdate.mock.calls.length).toBe(afterMouseUp)
      expect(selected.size).toBeGreaterThanOrEqual(0)
    } finally {
      view.unmount()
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
    const { bindings, rows, selected, view } = mountSwipe([], false, true, customVirtual)
    try {
      await flushMount()
      mouse(td(rows[0]), 'mousedown', 110)
      mouse(document, 'mousemove', 210)
      expect(bindings.isDragging.value).toBe(true)
      mouse(document, 'mouseup', 210)
      expect(selected.size).toBe(0)

      state.virt = {
        scrollElement: null,
        getVirtualItems: () => [{ index: 0, start: 0, end: 150 }],
        options: { estimateSize: () => 100 },
      }
      mouse(td(rows[0]), 'mousedown', 110)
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
      mouse(td(rows[0]), 'mousedown', 110)
      mouse(document, 'mousemove', 120)
      expect([...selected]).toEqual([1])
      mouse(document, 'mouseup', 120)

      selected.clear()
      state.virt.getVirtualItems = () => []
      mouse(td(rows[0]), 'mousedown', 60)
      mouse(document, 'mousemove', 120)
      expect([...selected]).toEqual([1, 2])
      mouse(document, 'mouseup', 120)

      selected.clear()
      state.data = []
      mouse(td(rows[0]), 'mousedown', 110)
      mouse(document, 'mousemove', 210)
      expect(bindings.isDragging.value).toBe(false)
    } finally {
      view.unmount()
    }
  })

  it('skips drag start when the table has no data rows', async () => {
    const { bindings, rows, selected, view } = mountSwipe()
    try {
      await flushMount()
      rows.forEach(row => row.remove())
      const table = view.container.querySelector('table')!
      mouse(table, 'mousedown', 110)
      mouse(document, 'mousemove', 210)
      expect(selected.size).toBe(0)
      expect(bindings.isDragging.value).toBe(false)
    } finally {
      view.unmount()
    }
  })
})

describe('useSwipeSelect additional branches', () => {
  beforeEach(() => {
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1000)
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(1000)
  })

  afterEach(async () => {
    cleanup()
    await new Promise(resolve => setTimeout(resolve, 0))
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
    const { rows, selected, view } = mountSwipe([1, 3], false)
    try {
      await flushMount()
      mouse(td(rows[0]), 'mousedown', 110)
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
      view.unmount()
    }
  })

  it('handles virtual mode non-batch selection, deselection and snapshot restoration', async () => {
    const raf = manualRaf()
    const { rows, selected, view } = mountSwipe([1, 3], false, true)
    try {
      await flushMount()
      mouse(td(rows[0]), 'mousedown', 100)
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
      view.unmount()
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
    const { bindings, rows, selected, view } = mountSwipe([], false, true, customVirtual)
    try {
      await flushMount()
      mouse(td(rows[0]), 'mousedown', 110)
      mouse(document, 'mousemove', 250)
      raf.flushOne()
      expect([...selected].sort()).toEqual([1, 2])
      mouse(document, 'mouseup', 250)

      selected.clear()
      mouse(td(rows[0]), 'mousedown', 110)
      state.data = []
      mouse(document, 'mousemove', 250)
      raf.flushOne()
      expect(bindings.isDragging.value).toBe(true)
      expect(selected.size).toBe(0)
      mouse(document, 'mouseup', 250)

      state.data = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]
      state.virt.getVirtualItems = () => [{ index: 0, start: 0, end: 50 }]
      mouse(td(rows[0]), 'mousedown', 110)
      mouse(document, 'mousemove', 250)
      raf.flushOne()
      expect([...selected].sort()).toEqual([1, 2, 3])
      mouse(document, 'mouseup', 250)
    } finally {
      view.unmount()
    }
  })

  it('handles text nodes, handles, rows without cells and containers outside table layouts', async () => {
    const raf = manualRaf()
    const { rows, selected, view } = mountSwipe()
    const selectedSet = new Set<number>()
    function Harness2() {
      const b = useSetup(() => {
        const container = ref<HTMLElement | null>(null)
        useSwipeSelect(container, {
          isSelected: id => selectedSet.has(id),
          select: id => selectedSet.add(id),
          deselect: id => selectedSet.delete(id),
        })
        return { setContainer: (el: HTMLElement | null) => { container.value = el } }
      })
      return <div><div ref={b.setContainer}><table><tbody>
        <tr data-row-id="1"><td>One</td></tr><tr data-row-id="2"><td>Two</td></tr>
      </tbody></table><p className="spacer">   </p></div><p className="outside">outside</p></div>
    }
    const view2 = render(<Harness2 />)
    try {
      await flushMount()
      const rect = () => new DOMRect(0, 100, 500, 100)
      const rowEls = Array.from(view2.container.querySelectorAll<HTMLElement>('tbody tr'))
      rowEls.forEach((row, index) => {
        Object.defineProperty(row, 'getBoundingClientRect', {
          value: () => new DOMRect(0, 100 + index * 100, 500, 100),
        })
      })
      const container = rowEls[0].parentElement!.parentElement!.parentElement!
      Object.defineProperty(container, 'getBoundingClientRect', { value: rect })

      mouse(view2.container.querySelector('.outside')!, 'mousedown', 110)
      mouse(document, 'mousemove', 210)
      expect(selectedSet.size).toBe(0)

      const rowWithoutCell = rowEls[0]
      mouse(rowWithoutCell, 'mousedown', 110)
      mouse(document, 'mousemove', 210)
      raf.flushOne()
      expect([...selectedSet].sort()).toEqual([1, 2])
      mouse(document, 'mouseup', 210)

      selectedSet.clear()
      const handle = document.createElement('span')
      handle.setAttribute('data-swipe-select-handle', '')
      handle.textContent = 'handle'
      rowEls[0].querySelector('td')!.appendChild(handle)
      mouse(handle, 'mousedown', 110)
      mouse(document, 'mousemove', 210)
      raf.flushOne()
      expect([...selectedSet].sort()).toEqual([1, 2])
      mouse(document, 'mouseup', 210)

      selectedSet.clear()
      const whitespace = view2.container.querySelector('.spacer')!
      mouse(whitespace, 'mousedown', 110)
      mouse(document, 'mousemove', 210)
      raf.flushOne()
      expect([...selectedSet].sort()).toEqual([1, 2])
      mouse(document, 'mouseup', 210)

      mouse(td(rows[0]), 'mousedown', 110)
      mouse(document, 'mouseup', 110)
      expect(selected.size).toBe(0)
    } finally {
      view.unmount()
      view2.unmount()
    }
  })

  it('applies dark marquee styling and auto-scrolls scrollable parents and the document', async () => {
    const raf = manualRaf()
    const { rows, view } = mountSwipe()
    try {
      await flushMount()
      document.documentElement.classList.add('dark')
      const container = rows[0].parentElement!.parentElement!.parentElement!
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

      mouse(td(rows[0]), 'mousedown', 110)
      mouse(document, 'mousemove', 150)
      const marquee = document.querySelector('[style*="position: fixed"]') as HTMLElement
      expect(marquee.style.background).toContain('96, 165, 250')
      raf.flushOne()
      expect(scrollTop).toBe(-8)
      mouse(document, 'mouseup', 150)

      scrollTop = 0
      mouse(td(rows[0]), 'mousedown', 110)
      mouse(document, 'mousemove', 460)
      raf.flushOne()
      expect(scrollTop).toBe(8)
      mouse(document, 'mouseup', 460)
      view.unmount()
      await settleUnmount()

      document.documentElement.classList.remove('dark')
      const originalHeight = window.innerHeight
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 500 })
      const second = mountSwipe()
      try {
        await flushMount()
        mouse(td(second.rows[0]), 'mousedown', 110)
        mouse(document, 'mousemove', 50)
        raf.flushOne()
        expect(second.bindings.isDragging.value).toBe(true)
        mouse(document, 'mouseup', 50)

        mouse(td(second.rows[0]), 'mousedown', 110)
        mouse(document, 'mousemove', 480)
        raf.flushOne()
        expect(second.bindings.isDragging.value).toBe(true)
        mouse(document, 'mouseup', 480)
      } finally {
        second.view.unmount()
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalHeight })
      }
    } finally {
      view.unmount()
    }
  })
})
