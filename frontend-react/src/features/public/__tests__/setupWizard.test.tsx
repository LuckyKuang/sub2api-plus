import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderPage } from './helpers'
import SetupWizardPage from '../SetupWizardPage'

const mocks = vi.hoisted(() => ({ status: vi.fn(), testDb: vi.fn(), testRedis: vi.fn(), install: vi.fn() }))
vi.mock('@/components/common', async () => ({ ...(await import('@/components/common/primitives')), ...(await import('@/components/common/Select')) }))
vi.mock('@/api/setup', () => ({ getSetupStatus: mocks.status, testDatabase: mocks.testDb, testRedis: mocks.testRedis, install: mocks.install }))
beforeEach(() => { vi.clearAllMocks(); mocks.status.mockResolvedValue({ needs_setup: true, step: 'database' }); mocks.testDb.mockResolvedValue(undefined); mocks.testRedis.mockResolvedValue(undefined); mocks.install.mockResolvedValue({ message: 'ok', restart: true }) })

describe('SetupWizardPage requirement scenarios', () => {
  it('requires successful database and Redis tests before installation and sends the complete configuration', async () => {
    const u = userEvent.setup()
    await renderPage(<SetupWizardPage />)
    expect(await screen.findByRole('button', { name: 'Next' })).toBeDisabled()
    await u.click(screen.getByRole('button', { name: /Test Connection/i }))
    expect(await screen.findByText('Connection Successful')).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    await u.click(screen.getByRole('button', { name: /Test Connection/i }))
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await u.type(screen.getByLabelText('Email'), 'admin@example.com')
    await u.type(screen.getByLabelText('Password'), 'longpassword')
    await u.type(screen.getByLabelText('Confirm Password'), 'longpassword')
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await u.click(screen.getByRole('button', { name: 'Complete Installation' }))
    await waitFor(() => expect(mocks.install).toHaveBeenCalledTimes(1))
    expect(mocks.install).toHaveBeenCalledWith(expect.objectContaining({ database: expect.objectContaining({ dbname: 'sub2api' }), redis: expect.objectContaining({ port: 6379 }), admin: { email: 'admin@example.com', password: 'longpassword' }, server: expect.objectContaining({ mode: 'release' }) }))
  })
  it('failed connection test cannot advance', async () => {
    mocks.testDb.mockRejectedValue({ response: { data: { detail: 'DB unavailable' } } })
    const u = userEvent.setup(); await renderPage(<SetupWizardPage />)
    await u.click(await screen.findByRole('button', { name: /Test Connection/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent('DB unavailable'); expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
  })
  it('72 UTF-8 password bytes are accepted and 73 bytes are rejected', async () => {
    const u = userEvent.setup(); await renderPage(<SetupWizardPage />)
    await u.click(await screen.findByRole('button', { name: /Test Connection/i })); await u.click(await screen.findByRole('button', { name: 'Next' }))
    await u.click(await screen.findByRole('button', { name: /Test Connection/i })); await u.click(await screen.findByRole('button', { name: 'Next' }))
    await u.type(screen.getByLabelText('Email'), 'admin@example.com'); await u.type(screen.getByLabelText('Password'), 'a'.repeat(72)); await u.type(screen.getByLabelText('Confirm Password'), 'a'.repeat(72))
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled()
    await u.clear(screen.getByLabelText('Password')); await u.type(screen.getByLabelText('Password'), 'a'.repeat(73))
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled(); expect(screen.getByText('Password must be 8–72 UTF-8 bytes. Non-ASCII characters may use multiple bytes.')).toBeInTheDocument()
    expect(mocks.install).not.toHaveBeenCalled()
  })

  async function openAdminStep() {
    const u = userEvent.setup()
    await renderPage(<SetupWizardPage />)
    await u.click(await screen.findByRole('button', { name: /Test Connection/i }))
    await waitFor(() => expect(mocks.testDb).toHaveBeenCalledOnce())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled())
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await u.click(await screen.findByRole('button', { name: /Test Connection/i }))
    await waitFor(() => expect(mocks.testRedis).toHaveBeenCalledOnce())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled())
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await screen.findByLabelText('Email')
    return u
  }

  it.each([
    ['seven ASCII bytes', 'a'.repeat(7), false],
    ['eight ASCII bytes', 'a'.repeat(8), true],
    ['six Chinese bytes', '中'.repeat(2), false],
    ['nine Chinese bytes', '中'.repeat(3), true],
    ['72 Chinese bytes', '中'.repeat(24), true],
    ['75 Chinese bytes', '中'.repeat(25), false],
    ['eight emoji bytes', '😀'.repeat(2), true],
    ['72 emoji bytes', '😀'.repeat(18), true],
    ['76 emoji bytes', '😀'.repeat(19), false],
  ])('uses the backend byte limits for %s', async (_name, password, accepted) => {
    const u = await openAdminStep()
    expect(screen.getByLabelText('Email')).toHaveValue('')
    expect(screen.getByLabelText('Password')).toHaveValue('')
    await u.type(screen.getByLabelText('Email'), 'owner@example.com')
    await u.type(screen.getByLabelText('Password'), password)
    await u.type(screen.getByLabelText('Confirm Password'), password)
    const next = screen.getByRole('button', { name: 'Next' })
    if (accepted) expect(next).toBeEnabled()
    else expect(next).toBeDisabled()
    if (!accepted) {
      expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
      expect(screen.getByText('Password must be 8–72 UTF-8 bytes. Non-ASCII characters may use multiple bytes.')).toBeInTheDocument()
      expect(screen.getByLabelText('Email')).toBeInTheDocument()
      expect(mocks.install).not.toHaveBeenCalled()
      return
    }
    expect(screen.queryByText('Password must be 8–72 UTF-8 bytes. Non-ASCII characters may use multiple bytes.')).not.toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await u.click(await screen.findByRole('button', { name: 'Complete Installation' }))
    await waitFor(() => expect(mocks.install).toHaveBeenCalledWith(expect.objectContaining({ admin: { email: 'owner@example.com', password } })))
  })

  it('requires a matching confirmation and a nonblank email', async () => {
    const u = await openAdminStep()
    await u.type(screen.getByLabelText('Email'), 'owner@example.com')
    await u.type(screen.getByLabelText('Password'), 'valid-password')
    await u.type(screen.getByLabelText('Confirm Password'), 'different-password')
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    expect(screen.getByText('Passwords do not match')).toBeInTheDocument()
    await u.clear(screen.getByLabelText('Confirm Password'))
    await u.type(screen.getByLabelText('Confirm Password'), 'valid-password')
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled()
    await u.clear(screen.getByLabelText('Email'))
    await u.type(screen.getByLabelText('Email'), '   ')
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    expect(mocks.install).not.toHaveBeenCalled()
  })

  it('keeps setup reachable when its status fails and redirects once setup is complete', async () => {
    const originalLocation = window.location
    const replace = vi.fn()
    Object.defineProperty(window, 'location', { configurable: true, writable: true, value: { ...window.location, replace } })
    try {
      mocks.status.mockRejectedValueOnce(new Error('status unavailable'))
      const failed = await renderPage(<SetupWizardPage />)
      expect(await screen.findByRole('button', { name: /Test Connection/i })).toBeInTheDocument()
      expect(replace).not.toHaveBeenCalled()
      failed.unmount()

      mocks.status.mockResolvedValueOnce({ needs_setup: false, step: 'ready' })
      const { useAuthStore } = await import('@/stores/auth')
      useAuthStore.setState({ isAuthenticated: true, isAdmin: false })
      await renderPage(<SetupWizardPage />)
      await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'))
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, writable: true, value: originalLocation })
    }
  })

  it('keeps the Redis TLS setting in the Redis connection step', async () => {
    const u = userEvent.setup(); await renderPage(<SetupWizardPage />)
    expect(screen.queryByText('Enable TLS')).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    await u.click(await screen.findByRole('button', { name: /Test Connection/i }))
    await waitFor(() => expect(mocks.testDb).toHaveBeenCalled())
    expect(mocks.testDb.mock.calls[0][0]).toMatchObject({ sslmode: 'disable' })
    expect(mocks.testDb.mock.calls[0][0]).not.toHaveProperty('enable_tls')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled())
    await u.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
    expect(screen.getByText('Enable TLS')).toBeInTheDocument()
    await u.click(screen.getByRole('checkbox'))
    await u.click(screen.getByRole('button', { name: /Test Connection/i }))
    await waitFor(() => expect(mocks.testRedis).toHaveBeenCalledWith(expect.objectContaining({ enable_tls: true })))
    expect(mocks.install).not.toHaveBeenCalled()
  })
})
