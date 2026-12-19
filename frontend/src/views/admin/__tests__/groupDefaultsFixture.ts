import { beforeEach, expect, vi } from 'vitest'
import { apiClient } from '@/api/client'

// Group dialogs should load defaults from the test fixture, including when
// the list is empty. Opening, cancelling and saving must never contact a server.
export function useGroupDefaultsFixture() {
  beforeEach(() => {
    const open = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const adapter = apiClient.defaults.adapter
    const requests: string[] = []
    apiClient.defaults.adapter = async config => {
      requests.push(`${config.method} ${config.url}`)
      return { config, status: 200, statusText: 'OK', headers: {}, data: { code: 0, data: {} } }
    }
    return () => {
      apiClient.defaults.adapter = adapter
      try {
        expect(open).not.toHaveBeenCalled()
        for (const request of requests) {
          expect(request).toBe('get /admin/channels/long-context-defaults')
        }
      } finally {
        open.mockRestore()
      }
    }
  })
}
