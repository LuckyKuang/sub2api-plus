import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ProfileAvatarCard from '../ProfileAvatarCard'
import type { User } from '@/types'

const { updateProfile, showSuccess, showError, authState, translate } = vi.hoisted(() => ({
  updateProfile: vi.fn(), showSuccess: vi.fn(), showError: vi.fn(),
  authState: { user: null as User | null },
  translate: (key: string, params?: Record<string, string>) =>
    ({
      'profile.avatar.title': 'Profile avatar',
      'profile.avatar.description': 'Upload and manage your avatar',
      'profile.avatar.uploadAction': 'Upload image',
      'profile.avatar.uploadHint': 'Uploaded images are compressed to 20KB when possible',
      'profile.avatar.saveSuccess': 'Avatar updated',
      'profile.avatar.deleteSuccess': 'Avatar removed',
      'profile.avatar.invalidType': 'Please choose an image file',
      'profile.avatar.gifTooLarge': 'GIF avatars must already be 20KB or smaller',
      'profile.avatar.compressTooLarge': 'Unable to compress this image below 20KB',
      'profile.avatar.compressFailed': 'Failed to compress the selected image',
      'profile.avatar.readFailed': 'Failed to read the selected image',
      'common.save': 'Save',
      'common.delete': 'Delete',
      'profile.avatar.compressedReady': `Compressed from ${params?.from} to ${params?.to}`,
      'profile.avatar.sizeReady': `Ready: ${params?.size}`,
    } as Record<string, string>)[key] ?? key,
}))
vi.mock('@/api', () => ({ userAPI: { updateProfile } }))
vi.mock('@/stores/app', () => {
  const state = { showSuccess, showError }
  return { useAppStore: Object.assign((selector?: (s: typeof state) => unknown) => selector ? selector(state) : state, { getState: () => state, subscribe: () => () => {} }) }
})
vi.mock('@/stores/auth', () => ({
  useAuthStore: Object.assign(
    (selector?: (state: { user: User | null }) => unknown) => selector ? selector({ user: authState.user }) : { user: authState.user },
    { getState: () => ({ user: authState.user }), setState: (patch: { user?: User | null }) => { if ('user' in patch) authState.user = patch.user ?? null }, subscribe: () => () => {} },
  ),
}))
vi.mock('i18next', () => ({
  default: { t: translate, resolvedLanguage: 'en', language: 'en', on: vi.fn(), off: vi.fn() },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: translate, i18n: { resolvedLanguage: 'en', language: 'en' } }) }))

function createUser(overrides: Partial<User> = {}): User {
  return {
    id: 5, username: 'alice', email: 'alice@example.com', avatar_url: null, role: 'user', balance: 10,
    concurrency: 2, status: 'active', allowed_groups: null, balance_notify_enabled: true,
    balance_notify_threshold: null, balance_notify_extra_emails: [],
    created_at: '2026-04-20T00:00:00Z', updated_at: '2026-04-20T00:00:00Z',
    ...overrides,
  }
}

async function flushAsyncWork(): Promise<void> {
  await act(async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve() })
}

const originalFileReader = globalThis.FileReader
const originalImage = globalThis.Image
const originalCreateElement = document.createElement.bind(document)

function installAvatarCompressionMocks(blobSize = 8 * 1024) {
  class MockFileReader {
    result: string | ArrayBuffer | null = null
    onload: ((this: FileReader, ev: ProgressEvent<FileReader>) => unknown) | null = null
    onerror: ((this: FileReader, ev: ProgressEvent<FileReader>) => unknown) | null = null
    error: DOMException | null = null
    readAsDataURL(blob: Blob) {
      this.result = blob.type === 'image/webp'
        ? 'data:image/webp;base64,' + Buffer.from('compressed-avatar').toString('base64')
        : 'data:image/png;base64,' + Buffer.from('original-avatar').toString('base64')
      this.onload?.call(this as unknown as FileReader, new ProgressEvent('load'))
    }
  }
  class MockImage {
    naturalWidth = 1200
    naturalHeight = 1200
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    set src(_value: string) { this.onload?.() }
  }
  globalThis.FileReader = MockFileReader as unknown as typeof FileReader
  globalThis.Image = MockImage as unknown as typeof Image
  vi.spyOn(document, 'createElement').mockImplementation(((tagName: string, options?: ElementCreationOptions) => {
    if (tagName === 'canvas') {
      return {
        width: 0, height: 0,
        getContext: () => ({ clearRect: vi.fn(), drawImage: vi.fn() }),
        toBlob: (callback: BlobCallback) => { callback(new Blob([new Uint8Array(blobSize)], { type: 'image/webp' })) },
      } as unknown as HTMLCanvasElement
    }
    return originalCreateElement(tagName, options)
  }) as typeof document.createElement)
}

beforeEach(() => {
  vi.clearAllMocks()
  authState.user = null
})
afterEach(() => {
  globalThis.FileReader = originalFileReader
  globalThis.Image = originalImage
  vi.restoreAllMocks()
})

describe('ProfileAvatarCard', () => {
  it('does not render a manual avatar input field', () => {
    authState.user = createUser()
    const { container } = render(<ProfileAvatarCard user={authState.user} />)
    expect(container.querySelector('[data-testid="profile-avatar-input"]')).toBeNull()
  })

  it('compresses an uploaded image that exceeds the 20KB target before saving', async () => {
    installAvatarCompressionMocks()
    const updatedUser = createUser({ avatar_url: 'data:image/webp;base64,Y29tcHJlc3NlZC1hdmF0YXI=' })
    updateProfile.mockResolvedValue(updatedUser)
    authState.user = createUser()
    render(<ProfileAvatarCard user={authState.user} />)
    const fileInput = screen.getByTestId('profile-avatar-file-input')
    Object.defineProperty(fileInput, 'files', {
      value: [new File([new Uint8Array(220 * 1024)], 'avatar.png', { type: 'image/png' })], configurable: true,
    })
    fireEvent.change(fileInput)
    await flushAsyncWork()
    fireEvent.click(screen.getByTestId('profile-avatar-save'))
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({ avatar_url: 'data:image/webp;base64,Y29tcHJlc3NlZC1hdmF0YXI=' }))
    expect(showError).not.toHaveBeenCalled()
  })

  it('shows a preview after selecting an avatar in embedded mode', async () => {
    installAvatarCompressionMocks()
    authState.user = createUser()
    render(<ProfileAvatarCard user={authState.user} embedded />)
    const fileInput = screen.getByTestId('profile-avatar-file-input')
    Object.defineProperty(fileInput, 'files', {
      value: [new File([new Uint8Array(220 * 1024)], 'avatar.png', { type: 'image/png' })], configurable: true,
    })
    fireEvent.change(fileInput)
    await flushAsyncWork()
    expect(screen.getByTestId('profile-avatar-preview')).toHaveAttribute('src', 'data:image/webp;base64,Y29tcHJlc3NlZC1hdmF0YXI=')
  })

  it('deletes the current avatar', async () => {
    const updatedUser = createUser({ avatar_url: null })
    updateProfile.mockResolvedValue(updatedUser)
    authState.user = createUser({ avatar_url: 'https://cdn.example.com/old.png' })
    render(<ProfileAvatarCard user={authState.user} />)
    fireEvent.click(screen.getByTestId('profile-avatar-delete'))
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({ avatar_url: '' }))
    expect(authState.user?.avatar_url).toBeNull()
    expect(showSuccess).toHaveBeenCalledWith('Avatar removed')
  })
})
