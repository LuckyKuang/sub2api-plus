import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '@/types'
import { ZhipuStartPlanCell } from '../ZhipuStartPlanCell'

const queryQuota = vi.hoisted(() => vi.fn())
vi.mock('@/api/admin/cnProviders', () => ({ default: { queryQuota } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const account = (owner = 'owner-a') => ({ id: 771, platform: 'zhipu', type: 'oauth', oauth_credential_owner: owner, credentials: { account_mode: 'coding', plan_kind: 'start-plan', oauth_provider: 'zai' }, proxy_id: 91 }) as Account
const observation = (state: string, modelsKnown = true, models: string[] = []) => ({ success: true, persisted: true, start_plan: { state, models_known: modelsKnown, models, observed_at: Math.floor(Date.now() / 1000), server_time: 2000000000 } })

beforeEach(() => queryQuota.mockReset())
const byTest = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`)!
describe('Zhipu Start plan entitlement', () => {
  it.each(['available', 'unavailable', 'pending', 'unknown'])('shows independent %s state', async state => {
    queryQuota.mockResolvedValueOnce(observation(state))
    render(<ZhipuStartPlanCell account={account()} />)
    await waitFor(() => expect(byTest('start-plan-state')).toHaveTextContent(`admin.accounts.cnProviders.startPlan.${state}`))
    expect(queryQuota).toHaveBeenCalledExactlyOnceWith(771)
  })
  it('distinguishes unknown models, explicit empty models and discovered model IDs', async () => {
    queryQuota.mockResolvedValueOnce(observation('available', false))
    render(<ZhipuStartPlanCell account={account()} />)
    expect(await screen.findByText('admin.accounts.cnProviders.startPlan.modelsUnknown')).toBeVisible()
    queryQuota.mockResolvedValueOnce(observation('available', true))
    fireEvent.click(byTest('start-plan-probe'))
    expect(await screen.findByText('admin.accounts.cnProviders.startPlan.modelsEmpty')).toBeVisible()
    queryQuota.mockResolvedValueOnce(observation('available', true, ['GLM-5.3']))
    fireEvent.click(byTest('start-plan-probe'))
    expect(await screen.findByText('GLM-5.3')).toBeVisible()
  })
  it('discards a late result from the previous credential owner', async () => {
    let resolveOld!: (value: unknown) => void
    queryQuota.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve })).mockResolvedValueOnce(observation('pending'))
    const view = render(<ZhipuStartPlanCell account={account()} />)
    view.rerender(<ZhipuStartPlanCell account={account('owner-b')} />)
    expect(await screen.findByText('admin.accounts.cnProviders.startPlan.pending')).toBeVisible()
    await act(async () => resolveOld(observation('available', true, ['old-owner-model'])))
    expect(screen.queryByText('old-owner-model')).toBeNull()
    expect(byTest('start-plan-state')).toHaveTextContent('.pending')
  })
  it('retains pending and a proven negative state after failures without exposing error text', async () => {
    vi.useFakeTimers()
    const result = observation('pending'); Object.assign(result.start_plan, { effective_at: 2000000001 })
    queryQuota.mockResolvedValueOnce(result)
    render(<ZhipuStartPlanCell account={account()} />)
    await act(async () => {})
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(byTest('start-plan-state')).toHaveTextContent('.pending')
    queryQuota.mockRejectedValueOnce(new Error('private-token-must-not-render'))
    fireEvent.click(byTest('start-plan-probe'))
    await act(async () => {})
    expect(byTest('start-plan-error')).toHaveTextContent('queryFailed')
    expect(document.body).not.toHaveTextContent('private-token')
    expect(byTest('start-plan-state')).toHaveTextContent('.pending')
  })
  it('shows reauthorization and rejects uncommitted observations', async () => {
    const rejected = observation('unavailable'); Object.assign(rejected.start_plan, { reason: 'auth_failed' })
    queryQuota.mockResolvedValueOnce(rejected)
    render(<ZhipuStartPlanCell account={account()} />)
    expect(await screen.findByText('admin.accounts.cnProviders.startPlan.reauthorize')).toBeVisible()
    queryQuota.mockResolvedValueOnce({ ...observation('available', true, ['uncommitted']), persisted: false })
    fireEvent.click(byTest('start-plan-probe'))
    expect(await screen.findByText('admin.accounts.cnProviders.startPlan.queryFailed')).toBeVisible()
    expect(screen.queryByText('uncommitted')).toBeNull()
    expect(byTest('start-plan-state')).toHaveTextContent('.unavailable')
  })
  it.each(['off-peak', 'individual-coding-plan', 'team-coding-plan'])('does not probe non-Start plan %s', async plan => {
    const value = account(); value.credentials!.plan_kind = plan
    const view = render(<ZhipuStartPlanCell account={value} />)
    await act(async () => {})
    expect(view.container).toBeEmptyDOMElement()
    expect(queryQuota).not.toHaveBeenCalled()
  })
})
