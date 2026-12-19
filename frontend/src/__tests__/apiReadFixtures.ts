import { beforeEach, expect, vi } from 'vitest'
import { apiClient } from '@/api/client'

// Allow only the auxiliary GETs declared by this suite. Empty results are
// valid. Undeclared reads, mutations or requests escaping Axios must fail
// even when a component handles the error and renders a fallback.
export function useApiReadFixtures(responses: Record<string, unknown>) {
  beforeEach(() => {
    const open = vi.spyOn(XMLHttpRequest.prototype, 'open').mockImplementation(() => {
      throw new Error('Unexpected XMLHttpRequest in component test')
    })
    const adapter = apiClient.defaults.adapter
    const requests: string[] = []
    apiClient.defaults.adapter = async config => {
      const url = config.url ?? ''
      requests.push(`${config.method} ${url}`)
      if (config.method !== 'get' || !Object.hasOwn(responses, url)) {
        throw new Error('Unexpected API request in component test')
      }
      return { config, status: 200, statusText: 'OK', headers: {}, data: { code: 0, data: structuredClone(responses[url]) } }
    }
    return () => {
      apiClient.defaults.adapter = adapter
      try {
        expect(open).not.toHaveBeenCalled()
        const allowed = Object.keys(responses).map(url => `get ${url}`)
        for (const request of requests) expect(allowed).toContain(request)
      } finally {
        open.mockRestore()
      }
    }
  })
}
