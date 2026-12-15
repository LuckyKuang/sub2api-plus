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
})
