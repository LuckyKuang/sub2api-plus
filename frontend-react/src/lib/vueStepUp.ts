/**
 * React-side port of Vue composables/useStepUp for transpiled SFC pages.
 * The controller shape matches the Vue one (`visible.value`, `blockedReason.value`,
 * `run`, `prompt`, `onVerified`, `onCancel`) so ported templates can drive it.
 */
export const STEP_UP_REQUIRED = 'STEP_UP_REQUIRED'
export const STEP_UP_TOTP_NOT_ENABLED = 'STEP_UP_TOTP_NOT_ENABLED'
export const STEP_UP_ADMIN_API_KEY_FORBIDDEN = 'STEP_UP_ADMIN_API_KEY_FORBIDDEN'

export class StepUpCancelledError extends Error {
  readonly code = 'STEP_UP_CANCELLED'
  constructor() {
    super('step-up verification cancelled by user')
    this.name = 'StepUpCancelledError'
  }
}

export function isStepUpCancelled(err: unknown): boolean {
  return err instanceof StepUpCancelledError
}

function markerOf(err: unknown): string {
  const e = (err ?? {}) as { code?: string | number; reason?: string }
  const candidates = [e.code, e.reason].map(v => (typeof v === 'string' ? v : ''))
  return candidates.find(v => v.startsWith('STEP_UP')) || ''
}

export function isStepUpRequired(err: unknown): boolean {
  return markerOf(err) === STEP_UP_REQUIRED
}

export function isStepUpBlocked(err: unknown): boolean {
  const m = markerOf(err)
  return m === STEP_UP_TOTP_NOT_ENABLED || m === STEP_UP_ADMIN_API_KEY_FORBIDDEN
}

export function stepUpBlockReason(err: unknown): string {
  return markerOf(err)
}

interface StepUpState {
  visible: boolean
  blockedReason: string
}

export interface StepUpController {
  visible: { value: boolean }
  blockedReason: { value: string }
  prompt: () => Promise<boolean>
  onVerified: () => void
  onCancel: () => void
  run: <T>(action: () => Promise<T>) => Promise<T>
  subscribe: (listener: () => void) => () => void
}

export function useStepUp(): StepUpController {
  const state: StepUpState = { visible: false, blockedReason: '' }
  const listeners = new Set<() => void>()
  let resolver: ((ok: boolean) => void) | null = null
  let pendingPrompt: Promise<boolean> | null = null
  const notify = () => { for (const listener of [...listeners]) listener() }
  const visible = {
    get value() { return state.visible },
    set value(next: boolean) { if (state.visible !== next) { state.visible = next; notify() } },
  }
  const blockedReason = {
    get value() { return state.blockedReason },
    set value(next: string) { state.blockedReason = next },
  }
  function prompt(): Promise<boolean> {
    if (pendingPrompt) return pendingPrompt
    visible.value = true
    pendingPrompt = new Promise<boolean>(resolve => { resolver = resolve })
    return pendingPrompt
  }
  function onVerified() {
    visible.value = false
    resolver?.(true)
    resolver = null
    pendingPrompt = null
  }
  function onCancel() {
    visible.value = false
    resolver?.(false)
    resolver = null
    pendingPrompt = null
  }
  async function run<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action()
    } catch (err) {
      if (isStepUpBlocked(err)) {
        blockedReason.value = markerOf(err)
        throw err
      }
      if (!isStepUpRequired(err)) throw err
      const ok = await prompt()
      if (!ok) throw new StepUpCancelledError()
      return await action()
    }
  }
  return {
    visible,
    blockedReason,
    prompt,
    onVerified,
    onCancel,
    run,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}
