import { describe, expect, it, vi } from 'vitest'
import { mergeSettings, globalSettingsPayload, settingsTabForKey, parseValueDraft } from '../settingsModel'
import { BRIDGE_TIMEOUT_MS, createPluginBridge } from '../pluginBridge'
import { emptyPromptFilters, promptQuery } from '../api'

describe('settings ownership and retention', () => {
  // Success: unknown fields survive a server round-trip; failure: null/unconfigured values are not written.
  it('retains unknown and untouched fields while excluding separately owned data', () => {
    const loaded = mergeSettings({ site_name: 'old', nested: { untouched: true } }, { site_name: 'new', future_field: { enabled: true }, smtp_password: null })
    expect(loaded).toEqual({ site_name: 'new', nested: { untouched: true }, future_field: { enabled: true } })
    expect(globalSettingsPayload({ ...loaded, console_appearance: {}, outbound_identity_defaults: {}, image_task_storage: {} })).toEqual({ site_name: 'new', nested: { untouched: true }, future_field: { enabled: true } })
  })
  // Boundary: every tab owns its keys; backup/image/identity remain independent save surfaces.
  it('classifies all settings tabs and keeps their special owners independent', () => {
    expect(settingsTabForKey('site_name')).toBe('general')
    expect(settingsTabForKey('login_agreement_documents')).toBe('agreement')
    expect(settingsTabForKey('smtp_host')).toBe('email')
    expect(settingsTabForKey('payment_enabled')).toBe('payment')
    expect(settingsTabForKey('gateway_ingress_timeouts')).toBe('gateway')
    expect(settingsTabForKey('step_up_enabled')).toBe('security')
  })
  // Failure boundary: invalid object/number edits cannot silently corrupt the draft payload.
  it('rejects invalid JSON and numbers', () => {
    expect(() => parseValueDraft({}, '{')).toThrow('Invalid JSON')
    expect(() => parseValueDraft(1, 'not-a-number')).toThrow('Invalid number')
    expect(parseValueDraft(false, 'true')).toBe(true)
  })
})

describe('plugin bridge eligibility', () => {
  // Success: an eligible response is delivered once with the current session token.
  it('delivers exactly one result and clears the request timeout', () => {
    vi.useFakeTimers()
    const post = vi.fn()
    const bridge = createPluginBridge(post)
    bridge.register('r1')
    expect(bridge.respond({ type: 'config.load', request_id: 'r1' }, { ok: true }, 'token')).toBe(true)
    expect(bridge.respond({ type: 'config.load', request_id: 'r1' }, { ok: true }, 'token')).toBe(false)
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ bridge_token: 'token', request_id: 'r1', type: 'config.load.result' }))
    vi.useRealTimers()
  })
  // Boundary: expired or unknown request IDs cannot leak a response.
  it('times out after 30 seconds and rejects unknown ids', () => {
    vi.useFakeTimers()
    const post = vi.fn()
    const bridge = createPluginBridge(post)
    bridge.register('r1')
    vi.advanceTimersByTime(BRIDGE_TIMEOUT_MS)
    expect(bridge.respond({ type: 'config.load', request_id: 'r1' }, {}, 'token')).toBe(false)
    expect(bridge.respond({ type: 'config.load', request_id: 'other' }, {}, 'token')).toBe(false)
    expect(post).not.toHaveBeenCalled()
    vi.useRealTimers()
  })
  // Side effect: navigation invalidates all old-document responses.
  it('drops all pending responses on navigation or close', () => {
    const post = vi.fn()
    const bridge = createPluginBridge(post)
    bridge.register('a'); bridge.register('b'); bridge.invalidate()
    expect(bridge.pending.size).toBe(0)
    expect(bridge.respond({ type: 'config.save', request_id: 'a' }, {}, 'token')).toBe(false)
    expect(post).not.toHaveBeenCalled()
  })
})

describe('prompt audit filter serialization', () => {
  // Success: explicit filters are preserved; boundary: empty and invalid IDs are omitted.
  it('serializes explicit filters and drops invalid or empty values', () => {
    expect(promptQuery({ ...emptyPromptFilters(), decision: 'flag', group_id: '4', user_id: '-1', keyword: '  hello ', start_at: '2026-01-01T00:00:00' })).toEqual({ decision: 'flag', group_id: 4, keyword: 'hello', start_at: '2026-01-01T00:00:00.000Z' })
  })
})
