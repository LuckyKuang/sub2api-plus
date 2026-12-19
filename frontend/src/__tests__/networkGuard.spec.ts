import { describe, expect, it, vi } from 'vitest'

import {
  beginNetworkGuardTest,
  expectConsoleDiagnostic,
  installNetworkGuard,
  takeNetworkGuardFailures,
  uninstallNetworkGuard,
} from './networkGuard'

function failureMessages(): string[] {
  return takeNetworkGuardFailures().map(error => error.message)
}

describe('unit-test side-effect guard', () => {
  it('rejects fetch and reports it even when the caller handles the rejection', async () => {
    await expect(fetch('/must-not-leave-the-test')).rejects.toThrow('Unexpected network request')
    expect(failureMessages()).toEqual([
      'fetch: Unexpected network request in a unit test. Declare a mocked response for this test.'
    ])
  })

  it('rejects XMLHttpRequest and reports it even when the caller handles the exception', () => {
    expect(() => new XMLHttpRequest().open('GET', '/must-not-leave-the-test')).toThrow(
      'Unexpected network request'
    )
    expect(failureMessages()).toEqual([
      'XMLHttpRequest: Unexpected network request in a unit test. Declare a mocked response for this test.'
    ])
  })

  it('rejects WebSocket and reports it even when the caller handles the exception', () => {
    expect(() => new WebSocket('ws://must-not-leave-the-test')).toThrow('Unexpected network request')
    expect(failureMessages()).toEqual([
      'WebSocket: Unexpected network request in a unit test. Declare a mocked response for this test.'
    ])
  })

  it('accepts only an exact count whose messages match the declared prefixes', () => {
    expectConsoleDiagnostic('warn', '[Vue warn]: injected', { match: 'prefix', count: 1 })
    expectConsoleDiagnostic('error', 'render failed', { match: 'prefix', count: 2 })
    console.warn('[Vue warn]: injected synthetic warning with private text')
    console.error('render failed: synthetic error with private text', new Error('private argument'))
    console.error('render failed: another error')

    expect(failureMessages()).toEqual([])
  })

  it('rejects a missing diagnostic and a diagnostic with the wrong message', () => {
    expectConsoleDiagnostic('error', 'expected failure')
    expect(failureMessages()).toEqual([
      'Expected 1 console.error diagnostic(s) with exact message "expected failure", matched 0'
    ])

    expectConsoleDiagnostic('error', 'expected failure')
    console.error('different failure containing private text')
    const messages = failureMessages()
    expect(messages).toEqual([
      'Expected 1 console.error diagnostic(s) with exact message "expected failure", matched 0',
      'console.error: Unexpected console diagnostic in a unit test. Declare it with expectConsoleDiagnostic.'
    ])
    expect(messages.join('\n')).not.toContain('private text')
  })

  it('rejects additional diagnostics beyond the declared count', () => {
    expectConsoleDiagnostic('warn', 'known warning')
    console.warn('known warning')
    console.warn('unexpected warning containing private text')

    const messages = failureMessages()
    expect(messages).toEqual([
      'console.warn: Unexpected console diagnostic in a unit test. Declare it with expectConsoleDiagnostic.'
    ])
    expect(messages.join('\n')).not.toContain('private text')
  })

  it('keeps module and hook diagnostics as failures even if the next test declares them', () => {
    console.error('diagnostic from file evaluation or beforeAll')
    beginNetworkGuardTest()
    expectConsoleDiagnostic('error', 'diagnostic from file evaluation or beforeAll')

    expect(failureMessages()).toEqual([
      'console.error: Unexpected console diagnostic in a unit test. Declare it with expectConsoleDiagnostic.',
      'Expected 1 console.error diagnostic(s) with exact message "diagnostic from file evaluation or beforeAll", matched 0'
    ])
  })

  it('keeps the original logging callsite without exposing its arguments', () => {
    function deliberateDiagnostic() {
      console.error('private message', new Error('private argument'))
    }
    deliberateDiagnostic()

    const failure = takeNetworkGuardFailures()[0]
    expect(failure?.stack).toContain('deliberateDiagnostic')
    expect(failure?.stack).not.toContain('private message')
    expect(failure?.stack).not.toContain('private argument')
  })

  it('restores shared browser and console methods for the next suite', () => {
    const guardedConsole = console
    uninstallNetworkGuard()

    let restoredConsole: Console | null = null
    try {
      restoredConsole = console
      expect(restoredConsole).not.toBe(guardedConsole)
      const originalSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      originalSpy.mockRestore()
    } finally {
      installNetworkGuard()
    }

    expect(console).not.toBe(restoredConsole)
    expect(() => vi.spyOn(console, 'error').mockImplementation(() => {})).toThrow()
  })

  it('prevents replacing the guarded console methods', () => {
    expect(() => vi.spyOn(console, 'error').mockImplementation(() => {})).toThrow()
    console.error('the original wrapper remains active')
    expect(failureMessages()).toEqual([
      'console.error: Unexpected console diagnostic in a unit test. Declare it with expectConsoleDiagnostic.'
    ])
  })
})
