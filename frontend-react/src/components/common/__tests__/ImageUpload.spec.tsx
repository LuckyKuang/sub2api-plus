import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ImageUpload from '../ImageUpload'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
// An image at the size limit is allowed, invalid or oversized images are
// rejected without touching the draft. Removing clears the value. SVG markup
// is text in the editor and only sanitized elements enter the preview.
describe('image uploads', () => {
  function select(file: File) {
    fireEvent.change(screen.getByLabelText('Upload'), { target: { files: [file] } })
  }
  it('accepts an image at the exact byte limit and returns a data URL', async () => {
    const change = vi.fn()
    render(<ImageUpload uploadLabel="Upload" value="" maxSize={3} onChange={change} />)
    select(new File(['abc'], 'example.png', { type: 'image/png' }))
    await waitFor(() => expect(change).toHaveBeenCalledExactlyOnceWith('data:image/png;base64,YWJj'))
  })
  it('reports invalid and oversized files without changing the selected image', () => {
    const change = vi.fn()
    render(<ImageUpload uploadLabel="Upload" removeLabel="Clear" value="/example.png" maxSize={3} onChange={change} />)
    select(new File(['abc'], 'example.txt', { type: 'text/plain' }))
    expect(screen.getByRole('alert')).toHaveTextContent('common.selectImageFile')
    select(new File(['abcd'], 'example.png', { type: 'image/png' }))
    expect(screen.getByRole('alert')).toHaveTextContent('common.fileTooLargeKb')
    expect(change).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Clear'))
    expect(change).toHaveBeenCalledExactlyOnceWith('')
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('reads SVG text, strips unsafe elements from the preview and retains the path', async () => {
    const value = '<svg><path d="M1 1"/><script>ignored</script></svg>'
    const change = vi.fn()
    const { container } = render(<ImageUpload uploadLabel="Upload" value={value} mode="svg" onChange={change} />)
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('path[d="M1 1"]')).toBeInTheDocument()
    select(new File([' <svg/> '], 'icon.svg', { type: 'image/svg+xml' }))
    await waitFor(() => expect(change).toHaveBeenCalledExactlyOnceWith('<svg/>'))
  })
})
