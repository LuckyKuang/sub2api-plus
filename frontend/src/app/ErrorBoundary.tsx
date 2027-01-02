import { Component, type ErrorInfo, type ReactNode } from 'react'

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application error', error.name, info.componentStack)
    if (!/dynamically imported module|failed to fetch|importing a module/i.test(error.message)) return
    const key = 'chunk_reload_attempted'
    const last = Number(sessionStorage.getItem(key) || 0)
    if (Date.now() - last < 10_000) return
    sessionStorage.setItem(key, String(Date.now()))
    window.location.reload()
  }
  render() {
    if (this.state.error) return <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center"><h1 className="text-2xl font-semibold">Something went wrong</h1><p className="text-secondary">{this.state.error.message}</p><button className="btn btn-primary" onClick={() => window.location.reload()}>Reload</button></main>
    return this.props.children
  }
}
