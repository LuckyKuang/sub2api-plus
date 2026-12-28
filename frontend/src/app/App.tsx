import { useTransparentTableClipping } from '@/composables/useTransparentTableClipping'
import { useEffect, type ReactNode } from 'react'
import { ToastProvider } from '@/components/common'
import { AppRouter } from '@/router'

function ChunkRecovery(): null {
  useEffect(() => {
    const handler = (event: PromiseRejectionEvent) => {
      const message = String(event.reason?.message || event.reason || '')
      if (!/dynamically imported module|failed to fetch|importing a module/i.test(message)) return
      const key = 'chunk_reload_attempted'
      const last = Number(sessionStorage.getItem(key) || 0)
      if (Date.now() - last < 10_000) return
      sessionStorage.setItem(key, String(Date.now()))
      window.location.reload()
    }
    window.addEventListener('unhandledrejection', handler)
    return () => window.removeEventListener('unhandledrejection', handler)
  }, [])
  return null
}

export function App(): ReactNode {
  useTransparentTableClipping(document.body, true)
  return <ToastProvider><ChunkRecovery /><AppRouter /></ToastProvider>
}
