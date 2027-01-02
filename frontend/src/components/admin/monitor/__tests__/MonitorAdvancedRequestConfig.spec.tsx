import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import MonitorAdvancedRequestConfig from '../MonitorAdvancedRequestConfig'

const base = { extraHeaders: {}, bodyOverrideMode: 'off' as const, bodyOverride: null }
describe('monitor advanced request configuration', () => {
  it.each(['off', 'merge', 'replace'] as const)('keeps exactly one controlled stream switch in %s mode', mode => {
    const change = vi.fn()
    const view = render(<MonitorAdvancedRequestConfig {...base} provider="openai" apiMode="responses" streamProbe={false} onUpdateStreamProbe={change} bodyOverrideMode={mode} />)
    const checkbox = screen.getByRole('checkbox')
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
    expect(checkbox).not.toBeChecked()
    fireEvent.click(checkbox)
    expect(change).toHaveBeenCalledExactlyOnceWith(true)
    view.rerender(<MonitorAdvancedRequestConfig {...base} provider="openai" apiMode="responses" streamProbe onUpdateStreamProbe={change} bodyOverrideMode={mode} />)
    expect(checkbox).toBeChecked()
    expect(screen.getByText('monitorCommon.streamProbeHint')).toBeVisible()
  })

  it.each(['anthropic', 'gemini', 'antigravity'] as const)('does not expose unsupported streaming for %s', provider => {
    render(<MonitorAdvancedRequestConfig {...base} provider={provider} />)
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('rejects invalid header names without emitting a partial map', async () => {
    const update = vi.fn()
    render(<MonitorAdvancedRequestConfig {...base} extraHeaders={{ 'X-Trace': 'old' }} onUpdateExtraHeaders={update} />)
    const [name, value] = screen.getAllByRole('textbox')
    await act(async () => { fireEvent.change(name, { target: { value: 'Bad Header' } }); fireEvent.blur(name) })
    expect(screen.getByText(/headerNameInvalid/)).toBeVisible()
    expect(update).not.toHaveBeenCalled()
    fireEvent.change(name, { target: { value: 'X-New' } })
    fireEvent.change(value, { target: { value: 'fresh' } })
    fireEvent.blur(value)
    expect(update).toHaveBeenCalledExactlyOnceWith({ 'X-New': 'fresh' })
  })

  it('validates body JSON as an object and clears it only on explicit reset', async () => {
    const update = vi.fn()
    const mode = vi.fn()
    render(<MonitorAdvancedRequestConfig {...base} provider="openai" bodyOverrideMode="merge" onUpdateBodyOverride={update} onUpdateBodyOverrideMode={mode} />)
    const textarea = document.querySelector('textarea')!
    await act(async () => { fireEvent.change(textarea, { target: { value: '[]' } }) })
    await act(async () => { fireEvent.blur(textarea) })
    expect(screen.getByText(/bodyJsonObjectError|Body must be a JSON object/)).toBeVisible()
    expect(update).not.toHaveBeenCalled()
    fireEvent.change(textarea, { target: { value: '{"max_tokens":20}' } })
    await act(async () => { fireEvent.blur(textarea) })
    expect(update).toHaveBeenCalledExactlyOnceWith({ max_tokens: 20 })
    fireEvent.change(textarea, { target: { value: '' } })
    await act(async () => { fireEvent.blur(textarea) })
    expect(update).toHaveBeenLastCalledWith(null)
    fireEvent.click(screen.getByRole('button', { name: 'admin.channelMonitor.advanced.bodyModeOff' }))
    expect(mode).toHaveBeenCalledWith('off')
    expect(update).toHaveBeenLastCalledWith(null)
  })
})
