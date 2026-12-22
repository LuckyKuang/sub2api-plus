import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DataTable, type DataColumn } from '../DataTable'

const captured = vi.hoisted(() => ({ current: null as null | {
  options: { count: number; getItemKey: (index: number) => unknown }
  itemSizeCache: Map<unknown, number>
  elementsCache: Map<unknown, Element>
  measure: ReturnType<typeof vi.fn>
} }))
vi.mock('@tanstack/react-virtual', async importOriginal => {
  const actual = await importOriginal<typeof import('@tanstack/react-virtual')>()
  return {
    ...actual,
    useVirtualizer: (options: unknown) => {
      const instance = actual.useVirtualizer(options as never)
      captured.current = instance as unknown as NonNullable<typeof captured.current>
      return instance
    },
  }
})

interface Row { id?: number; name: string }
const columns: DataColumn<Row>[] = [{ key: 'name', label: 'Name' }]
const page = (prefix: string, count = 12): Row[] => Array.from({ length: count }, (_, index) => ({ id: index + 1, name: `${prefix} ${index + 1}` }))
const instance = () => captured.current!
const seed = (rows: Row[]) => {
  rows.forEach((row, index) => {
    const key = row.id ?? index
    instance().itemSizeCache.set(key, 156)
    instance().elementsCache.set(key, document.createElement('tr'))
  })
}

beforeEach(() => {
  captured.current = null
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600)
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
})

describe('DataTable virtual row identity and cache lifetime', () => {
  it('keys the virtualizer by stable row identity, not index', () => {
    const rows = page('Row').map((row, index) => ({ ...row, id: 100 + index }))
    render(<DataTable columns={columns} data={rows} rowKey="id" virtualizeThreshold={3} />)
    expect(instance().options.count).toBe(12)
    expect(instance().options.getItemKey(0)).toBe(100)
    expect(instance().options.getItemKey(5)).toBe(105)
    expect(screen.getAllByRole('row')[1]).toHaveAttribute('data-row-id', '100')
  })

  it('clears stale row and element caches when pagination replaces the ID set', () => {
    const first = page('First', 100); const second = page('Second', 100).map(row => ({ ...row, id: row.id! + 100 }))
    const view = render(<DataTable columns={columns} data={first} rowKey="id" virtualizeThreshold={1} />)
    seed(first)
    const measure = vi.spyOn(instance(), 'measure')
    view.rerender(<DataTable columns={columns} data={second} rowKey="id" virtualizeThreshold={1} />)
    expect(instance().itemSizeCache.size).toBe(0)
    expect(instance().elementsCache.size).toBe(0)
    expect(measure).toHaveBeenCalled()
  })

  it('clears caches when equal-length pages replace rows without stable keys', () => {
    const first: Row[] = Array.from({ length: 12 }, (_, index) => ({ name: `First ${index + 1}` }))
    const second: Row[] = Array.from({ length: 12 }, (_, index) => ({ name: `Second ${index + 1}` }))
    const view = render(<DataTable columns={columns} data={first} virtualizeThreshold={1} />)
    seed(first)
    const measure = vi.spyOn(instance(), 'measure')
    view.rerender(<DataTable columns={columns} data={second} virtualizeThreshold={1} />)
    expect(instance().itemSizeCache.size).toBeLessThanOrEqual(12)
    expect(instance().elementsCache.size).toBeLessThanOrEqual(12)
    expect(measure).toHaveBeenCalled()
  })

  it('conservatively clears caches when duplicate key multiplicity changes', () => {
    const first: Row[] = [{ id: 1, name: 'First A' }, { id: 1, name: 'First B' }, { id: 2, name: 'First C' }]
    const second: Row[] = [{ id: 1, name: 'Second A' }, { id: 2, name: 'Second B' }, { id: 2, name: 'Second C' }]
    const view = render(<DataTable columns={columns} data={first} rowKey="id" virtualizeThreshold={1} />)
    seed(first)
    const measure = vi.spyOn(instance(), 'measure')
    view.rerender(<DataTable columns={columns} data={second} rowKey="id" virtualizeThreshold={1} />)
    expect(instance().itemSizeCache.size).toBe(0)
    expect(instance().elementsCache.size).toBe(0)
    expect(measure).toHaveBeenCalled()
  })

  it('preserves cache when rows without stable keys only reorder the same objects', () => {
    const rows: Row[] = Array.from({ length: 12 }, (_, index) => ({ name: `Row ${index + 1}` }))
    const view = render(<DataTable columns={columns} data={rows} virtualizeThreshold={1} />)
    seed(rows)
    const measure = vi.spyOn(instance(), 'measure')
    view.rerender(<DataTable columns={columns} data={[...rows].reverse()} virtualizeThreshold={1} />)
    expect(measure).not.toHaveBeenCalled()
    expect(instance().itemSizeCache.size).toBe(12)
  })

  it('preserves stable row heights when the same IDs only reorder', () => {
    const rows = page('Row', 100)
    const view = render(<DataTable columns={columns} data={rows} rowKey="id" virtualizeThreshold={1} />)
    seed(rows)
    const measure = vi.spyOn(instance(), 'measure')
    view.rerender(<DataTable columns={columns} data={[...rows].reverse()} rowKey="id" virtualizeThreshold={1} />)
    expect(measure).not.toHaveBeenCalled()
    expect(instance().itemSizeCache.size).toBe(100)
    expect(instance().itemSizeCache.get(1)).toBe(156)
  })
})
