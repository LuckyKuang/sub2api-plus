import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProfileEditForm from '../ProfileEditForm'

const { updateProfile, showError, showSuccess, authState } = vi.hoisted(() => ({
  updateProfile: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
  authState: { user: { username: 'alice' } },
}))
vi.mock('@/api', () => ({ userAPI: { updateProfile } }))
vi.mock('@/stores/app', () => {
  const state = { showError, showSuccess }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('@/stores/auth', () => ({
  useAuthStore: Object.assign(
    (selector?: (state: { user: { username: string } }) => unknown) => selector ? selector({ user: authState.user }) : { user: authState.user },
    { getState: () => ({ user: authState.user }), setState: (patch: { user?: { username: string } }) => { if (patch.user) authState.user = patch.user }, subscribe: () => () => {} },
  ),
}))
vi.mock('i18next', () => ({
  default: { t: (key: string) => key, resolvedLanguage: 'en', language: 'en', on: vi.fn(), off: vi.fn() },
}))

beforeEach(() => {
  vi.clearAllMocks()
  authState.user = { username: 'alice' }
})

function Harness({ initialUsername }: { initialUsername: string }) {
  return <ProfileEditForm initialUsername={initialUsername} />
}

describe('profile username draft', () => {
  it.each(['next-draft', 'alice'])('preserves %s typed while the previous username is being saved', async (draft) => {
    let finish!: (value: unknown) => void
    updateProfile.mockReturnValue(new Promise(resolve => { finish = resolve }))
    const view = render(<Harness initialUsername="alice" />)
    await act(async () => { await Promise.resolve() })
    const input = () => view.container.querySelector<HTMLInputElement>('#username')!
    fireEvent.change(input(), { target: { value: 'submitted' } })
    fireEvent.submit(view.container.querySelector('form')!)
    expect(updateProfile).toHaveBeenCalledWith({ username: 'submitted' })
    fireEvent.change(input(), { target: { value: draft } })
    finish({ username: 'submitted' })
    await waitFor(() => expect(authState.user.username).toBe('submitted'))
    view.rerender(<Harness initialUsername="submitted" />)
    await act(async () => { await Promise.resolve() })
    expect(input().value).toBe(draft)
  })

  it('still synchronizes a pristine input with profile updates', async () => {
    const view = render(<Harness initialUsername="alice" />)
    await act(async () => { await Promise.resolve() })
    view.rerender(<Harness initialUsername="updated" />)
    await waitFor(() => expect(view.container.querySelector<HTMLInputElement>('#username')!.value).toBe('updated'))
  })

  it('shows the server username after saving without further edits', async () => {
    updateProfile.mockResolvedValue({ username: 'saved-name' })
    const view = render(<Harness initialUsername="alice" />)
    await act(async () => { await Promise.resolve() })
    fireEvent.change(view.container.querySelector('#username')!, { target: { value: ' saved-name ' } })
    fireEvent.submit(view.container.querySelector('form')!)
    await waitFor(() => expect(view.container.querySelector<HTMLInputElement>('#username')!.value).toBe('saved-name'))
  })
})
