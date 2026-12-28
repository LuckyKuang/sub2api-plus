import { describe, expect, it, vi } from 'vitest'
import { saveAs } from 'file-saver'
import { createManagedObjectURL, downloadZip } from './files'

vi.mock('file-saver', () => ({ saveAs: vi.fn() }))

describe('file helpers', () => {
  it('revokes an object URL only once', () => {
    const revoke = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test')
    const release = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const managed = createManagedObjectURL(new Blob(['data']))
    expect(managed.url).toBe('blob:test')
    managed.revoke(); managed.revoke()
    expect(revoke).toHaveBeenCalledTimes(1)
    expect(release).toHaveBeenCalledTimes(1)
  })
  it('creates a ZIP archive and saves it once', async () => {
    await downloadZip([{ name: 'a.txt', data: 'alpha' }, { name: 'b.txt', data: new Uint8Array([98]) }], 'export.zip')
    expect(saveAs).toHaveBeenCalledTimes(1)
    const [blob, name] = vi.mocked(saveAs).mock.calls[0]
    expect(name).toBe('export.zip')
    expect(blob).toBeInstanceOf(Blob)
    expect((blob as Blob).size).toBeGreaterThan(0)
  })
})
