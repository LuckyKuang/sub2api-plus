import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import UpstreamRequestIdHeaderField from '../UpstreamRequestIdHeaderField'

vi.mock('@/lib/compatRuntime', async original => ({ ...await original<typeof import('@/lib/compatRuntime')>(), useI18n: () => ({ t: (key: string, params?: { platform?: string }) => params?.platform ? `${key}:${params.platform}` : key }) }))

describe('UpstreamRequestIdHeaderField', () => {
  it('lists relay and official header examples for API key accounts', () => {
    render(<UpstreamRequestIdHeaderField platform="openai" type="apikey" />)
    const text = document.body.textContent!
    for (const expected of ['admin.accounts.upstreamRequestIdHeaderHelp.intro', 'admin.accounts.upstreamRequestIdHeaderHelp.examplesTitle', 'X-Client-Request-ID', 'admin.accounts.upstreamRequestIdHeaderHelp.sub2apiNote', 'X-Oneapi-Request-Id', 'admin.accounts.upstreamRequestIdHeaderHelp.official:OpenAI', 'x-request-id']) expect(text).toContain(expected)
  })

  it('lists only the official header for accounts that connect to the platform directly', () => {
    render(<UpstreamRequestIdHeaderField platform="anthropic" type="oauth" />)
    const text = document.body.textContent!
    expect(text).toContain('admin.accounts.upstreamRequestIdHeaderHelp.official:Anthropic')
    expect(text).toContain('request-id')
    expect(text).not.toContain('X-Client-Request-ID')
    expect(text).not.toContain('X-Oneapi-Request-Id')
  })

  it('omits the examples section when no header is known for the platform', () => {
    render(<UpstreamRequestIdHeaderField platform="kimi" type="oauth" />)
    const text = document.body.textContent!
    expect(text).toContain('admin.accounts.upstreamRequestIdHeaderHelp.intro')
    expect(text).not.toContain('admin.accounts.upstreamRequestIdHeaderHelp.examplesTitle')
    expect(document.querySelectorAll('code')).toHaveLength(0)
  })

  it('binds the header name through v-model', () => {
    const update = vi.fn()
    render(<UpstreamRequestIdHeaderField platform="openai" type="apikey" modelValue="X-Request-ID" onUpdateModelValue={update} />)
    const input = screen.getByTestId('upstream-request-id-header')
    expect(input).toHaveValue('X-Request-ID')
    fireEvent.change(input, { target: { value: 'X-Oneapi-Request-Id' } })
    expect(update).toHaveBeenCalledExactlyOnceWith('X-Oneapi-Request-Id')
  })
})
