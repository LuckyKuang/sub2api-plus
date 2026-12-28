import { useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useLocation } from 'react-router-dom'
import { useAuthStore } from '@/stores/auth'

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, gcTime: 5 * 60_000, refetchOnWindowFocus: false, retry: 0 },
      mutations: { retry: false },
    },
  })
}

function QueryScope({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient)
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

export function RouteQueries({ children }: { children: ReactNode }) {
  const actor = useAuthStore(state => state.user?.id)
  const { pathname } = useLocation()
  // Remount observers with their cache at the route boundary, before profile
  // verification. Resolving the profile must not remount the verifier itself.
  const target = pathname.match(/^\/admin\/support\/users\/(\d+)\//)?.[1]
  return <QueryScope key={`${actor ?? 'guest'}:${target ?? 'self'}`}>{children}</QueryScope>
}
