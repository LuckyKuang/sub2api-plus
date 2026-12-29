import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CNOAuthPanel from '../CNOAuthPanel'
import CnBaseUrlPresets from '../CnBaseUrlPresets'
import StepFunUsageSettings from '../StepFunUsageSettings'
import { cnSupportsNativeResponses, defaultCNBaseUrl } from '../credentialsBuilder'
import { identityNames, versionlessIdentityPresets } from '@/api/admin/outboundIdentity'
import { CONCRETE_PLATFORM_OPTIONS } from '@/constants/platforms'

const request = vi.hoisted(() => vi.fn())
vi.mock('@/api/admin/cnOAuth', () => ({ cnOAuthRequest: request }))
vi.mock('@/lib/compatRuntime', async original => ({
  ...await original<typeof import('@/lib/compatRuntime')>(),
  useI18n: () => ({ t: (key: string) => key }),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))

const pending = () => ({
  session_id: 'session',
  authorize_url: 'https://platform.stepfun.ai/cli-login-remote?flow_id=public-flow',
  expires_at: new Date(Date.now() + 60000).toISOString(),
  interval_seconds: 5,
  status: 'pending' as const,
  poll_secret: 'private-poll-secret',
  api_key: 'private-model-key',
})
async function mountCNO(props: Record<string, unknown> = {}) {
  const view = render(<CNOAuthPanel platform="stepfun" {...props} />)
  await act(async () => {})
  return view
}
async function start() {
  fireEvent.click(document.querySelector('button.btn-secondary')!)
  await act(async () => {})
}
function chooseRegion(label: string) {
  fireEvent.click(document.querySelector('[role="combobox"]')!)
  fireEvent.click(screen.getByRole('option', { name: label }))
}
function button(text: string) {
  const found = Array.from(document.querySelectorAll('button')).find(item => item.textContent?.includes(text))
  if (!found) throw new Error(`missing button ${text}`)
  return found
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-18T12:00:00Z'))
  request.mockReset().mockResolvedValue(pending())
})
afterEach(() => vi.useRealTimers())

describe('StepFun official access requirements', () => {
  it('offers regional cloud browser login and polls only the opaque session handle', async () => {
    const completed = vi.fn()
    await mountCNO({ accountInput: { name: 'Step Plan' }, onCompleted: completed })
    chooseRegion('admin.accounts.oauth.domestic.international')
    await start()
    expect(request).toHaveBeenCalledWith('stepfun', 'start', { region: 'global', proxy_id: undefined, account_id: undefined })
    expect(document.querySelector('a')).toHaveAttribute('href', 'https://platform.stepfun.ai/cli-login-remote?flow_id=public-flow')
    expect(screen.queryByTestId('cn-oauth-user-code')).not.toBeInTheDocument()
    expect(document.querySelector('textarea')).not.toBeInTheDocument()
    expect(document.body).toHaveTextContent('admin.accounts.oauth.domestic.stepfunDescription')
    await act(async () => { await vi.advanceTimersByTimeAsync(4999) })
    expect(request).toHaveBeenCalledTimes(1)
    request.mockResolvedValueOnce({ ...pending(), status: 'ready' })
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(request).toHaveBeenLastCalledWith('stepfun', 'poll', { session_id: 'session' })
    expect(document.body.innerHTML).not.toContain('private-poll-secret')
    expect(document.body.innerHTML).not.toContain('private-model-key')
    request.mockResolvedValueOnce({ ...pending(), status: 'completed', account_id: 42 })
    fireEvent.click(button('domestic.create'))
    await act(async () => {})
    expect(completed).toHaveBeenCalledWith(42)
  })

  it('stops cloud polling on cancellation and expiry without exposing opaque credentials', async () => {
    const first = await mountCNO()
    await start()
    expect(document.querySelector('textarea')).not.toBeInTheDocument()
    expect(document.body.innerHTML).not.toContain('private-poll-secret')
    fireEvent.click(button('common.cancel'))
    await act(async () => {})
    expect(request).toHaveBeenLastCalledWith('stepfun', 'cancel', { session_id: 'session' })
    const callsAfterCancel = request.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(61000) })
    expect(request).toHaveBeenCalledTimes(callsAfterCancel)
    first.unmount()

    request.mockResolvedValue(pending())
    const expiring = await mountCNO()
    await start()
    await act(async () => { await vi.advanceTimersByTimeAsync(61000) })
    expect(document.body).toHaveTextContent('admin.accounts.oauth.domestic.expired')
    expect(document.querySelector('a')).toBeNull()
    expect(document.querySelector('textarea')).toBeNull()
    expect(document.body.innerHTML).not.toContain('private-poll-secret')
    expect(document.body.innerHTML).not.toContain('private-model-key')
    expect(request.mock.calls.filter(([, action]) => action === 'poll')).toHaveLength(11)
    const callsAfterExpiry = request.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(request).toHaveBeenCalledTimes(callsAfterExpiry)
    expiring.unmount()
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(request).toHaveBeenLastCalledWith('stepfun', 'cancel', { session_id: 'session' })
  })

  it('withdraws model-discovery access when a ready authorization expires', async () => {
    request.mockResolvedValueOnce({ ...pending(), status: 'ready' })
    const readySession = vi.fn()
    await mountCNO({ onReadySession: readySession })
    await start()
    expect(readySession.mock.calls.at(-1)?.[0]).toBe('session')
    await act(async () => { await vi.advanceTimersByTimeAsync(61000) })
    expect(readySession.mock.calls.at(-1)?.[0]).toBeUndefined()
  })

  it('keeps reauthorization on the existing account region', async () => {
    await mountCNO({ accountId: 42, initialRegion: 'global' })
    expect(screen.getByRole('combobox')).toHaveAttribute('aria-disabled', 'true')
    await start()
    expect(request).toHaveBeenCalledWith('stepfun', 'start', { region: 'global', proxy_id: undefined, account_id: 42 })
  })

  it.each([
    ['payg', 'https://api.stepfun.com/v1', 'https://api.stepfun.ai/v1'],
    ['coding', 'https://api.stepfun.com/step_plan/v1', 'https://api.stepfun.ai/step_plan/v1'],
  ] as const)('selects the %s endpoint without crossing product paths', async (mode, cn, global) => {
    expect(defaultCNBaseUrl('stepfun', mode)).toBe(cn)
    const onSelect = vi.fn()
    render(<CnBaseUrlPresets platform="stepfun" mode={mode} protocol="chat_completions" currentUrl={cn} onSelect={onSelect} />)
    expect(screen.getAllByRole('combobox')).toHaveLength(1)
    chooseRegion('admin.accounts.oauth.domestic.international')
    expect(onSelect).toHaveBeenCalledWith({
      mode,
      protocol: 'chat_completions',
      label: mode === 'coding' ? 'Step Plan Intl' : 'StepFun Intl',
      url: global,
    })
  })

  it('registers one official versionless identity for both account types', () => {
    expect(CONCRETE_PLATFORM_OPTIONS).toContainEqual({ value: 'stepfun', label: 'StepFun' })
    expect(identityNames.stepfun).toBe('StepFun · Step-Code')
    expect(versionlessIdentityPresets).toContain('stepfun')
    expect(cnSupportsNativeResponses('stepfun')).toBe(false)
  })

  it('only enables Step Plan lookup after a mode is chosen', () => {
    const onUpdateModelValue = vi.fn()
    render(<StepFunUsageSettings modelValue="" onUpdateModelValue={onUpdateModelValue} />)
    expect(document.body).toHaveTextContent('admin.accounts.cnProviders.stepfun.usageNotConfigured')
    expect(document.body).toHaveTextContent('GET https://api.stepfun.com/step_plan/v1/usage')
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(screen.getByRole('option', { name: 'admin.accounts.cnProviders.stepfun.usageAuto' }))
    expect(onUpdateModelValue).toHaveBeenCalledWith('auto')
  })
})
