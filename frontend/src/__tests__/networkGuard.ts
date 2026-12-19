const unexpectedRequest = 'Unexpected network request in a unit test. Declare a mocked response for this test.'
const unexpectedDiagnostic = 'Unexpected console diagnostic in a unit test. Declare it with expectConsoleDiagnostic.'

type ConsoleKind = 'warn' | 'error'
type MatchMode = 'exact' | 'prefix'

interface ConsoleExpectation {
  kind: ConsoleKind
  message: string
  match: MatchMode
  count: number
}

interface ConsoleObservation {
  kind: ConsoleKind
  message: string
  failure: Error
}

let requestViolations: Error[] = []
let consoleObservations: ConsoleObservation[] = []
let consoleExpectations: ConsoleExpectation[] = []
let preambleFailures: Error[] = []
let installed = false
let uninstall: (() => void) | null = null

function diagnosticFailure(kind: ConsoleKind): Error {
  const error = new Error(`console.${kind}: ${unexpectedDiagnostic}`)
  error.name = 'UnexpectedTestSideEffect'
  return error
}

function requestFailure(kind: string): Error {
  const error = new Error(`${kind}: ${unexpectedRequest}`)
  error.name = 'UnexpectedTestSideEffect'
  return error
}

function safeDiagnosticMessage(args: unknown[]): string {
  const first = args[0]
  if (typeof first === 'string') return first
  if (first instanceof Error) return first.message
  return '[non-string diagnostic]'
}

function resetCurrentTest(): void {
  requestViolations = []
  consoleObservations = []
  consoleExpectations = []
}

function compareConsoleDiagnostics(): Error[] {
  const remaining = [...consoleObservations]
  const failures: Error[] = []

  for (const expected of consoleExpectations) {
    let matched = 0
    for (let index = remaining.length - 1; index >= 0; index -= 1) {
      const actual = remaining[index]!
      const matchesMessage = expected.match === 'exact'
        ? actual.message === expected.message
        : actual.message.startsWith(expected.message)
      if (actual.kind === expected.kind && matchesMessage && matched < expected.count) {
        remaining.splice(index, 1)
        matched += 1
      }
    }
    if (matched !== expected.count) {
      const error = new Error(
        `Expected ${expected.count} console.${expected.kind} diagnostic(s) with ${expected.match} message "${expected.message}", matched ${matched}`
      )
      error.name = 'UnexpectedTestSideEffect'
      failures.push(error)
    }
  }

  for (const actual of remaining) {
    failures.push(actual.failure)
  }
  return failures
}

function collectPreambleFailures(): void {
  preambleFailures.push(...requestViolations)
  for (const observation of consoleObservations) {
    preambleFailures.push(observation.failure)
  }
  for (const expected of consoleExpectations) {
    const error = new Error(
      `console.${expected.kind} expectation was declared outside a test: "${expected.message}"`
    )
    error.name = 'UnexpectedTestSideEffect'
    preambleFailures.push(error)
  }
  resetCurrentTest()
}

/**
 * State that the current test deliberately exercises a console diagnostic.
 * The matching message and exact count are verified at teardown. Failure
 * messages include only the declared matcher, never the logged arguments.
 */
export function expectConsoleDiagnostic(
  kind: ConsoleKind,
  message: string,
  options: { match?: MatchMode; count?: number } = {}
): void {
  const count = options.count ?? 1
  if (!message || !Number.isSafeInteger(count) || count < 1) {
    throw new TypeError('expectConsoleDiagnostic requires a message and a positive integer count')
  }
  consoleExpectations.push({
    kind,
    message,
    match: options.match ?? 'exact',
    count,
  })
}

/**
 * Start a test without discarding diagnostics from module evaluation,
 * beforeAll, or a preceding suite hook. Those belong to the guard, not to
 * the test that happens to run next.
 */
export function beginNetworkGuardTest(): void {
  collectPreambleFailures()
}

/** Consume the current test's observations and reset its declaration state. */
export function takeNetworkGuardFailures(): Error[] {
  const failures = [...preambleFailures, ...requestViolations, ...compareConsoleDiagnostics()]
  preambleFailures = []
  resetCurrentTest()
  return failures
}

export function installNetworkGuard(): void {
  if (installed) return
  installed = true

  const originalFetch = globalThis.fetch
  const originalOpen = XMLHttpRequest.prototype.open
  const originalWebSocket = globalThis.WebSocket
  const originalConsole = globalThis.console

  globalThis.fetch = (() => {
    const error = requestFailure('fetch')
    requestViolations.push(error)
    return Promise.reject(error)
  }) as typeof fetch

  XMLHttpRequest.prototype.open = (function () {
    const error = requestFailure('XMLHttpRequest')
    requestViolations.push(error)
    throw error
  }) as typeof XMLHttpRequest.prototype.open

  if (typeof originalWebSocket === 'function') {
    globalThis.WebSocket = new Proxy(originalWebSocket, {
      construct() {
        const error = requestFailure('WebSocket')
        requestViolations.push(error)
        throw error
      }
    })
  }

  const guardedWarn = (...args: unknown[]) => {
    const failure = diagnosticFailure('warn')
    consoleObservations.push({
      kind: 'warn',
      message: safeDiagnosticMessage(args),
      failure
    })
  }
  const guardedError = (...args: unknown[]) => {
    const failure = diagnosticFailure('error')
    consoleObservations.push({
      kind: 'error',
      message: safeDiagnosticMessage(args),
      failure
    })
  }

  // Keep the original console intact for later test files in this worker.
  // The isolated object protects these methods only for the guarded suite.
  const guardedConsole = Object.create(originalConsole) as Console
  Object.defineProperties(guardedConsole, {
    warn: {
      configurable: false,
      enumerable: true,
      writable: false,
      value: guardedWarn
    },
    error: {
      configurable: false,
      enumerable: true,
      writable: false,
      value: guardedError
    }
  })
  globalThis.console = guardedConsole

  uninstall = () => {
    if (!installed) return
    globalThis.console = originalConsole
    globalThis.fetch = originalFetch
    XMLHttpRequest.prototype.open = originalOpen
    globalThis.WebSocket = originalWebSocket
    installed = false
    uninstall = null
    resetCurrentTest()
    preambleFailures = []
  }
}

export function uninstallNetworkGuard(): void {
  uninstall?.()
}
