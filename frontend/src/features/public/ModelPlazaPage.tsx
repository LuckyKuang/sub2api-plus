import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { getModelPlaza, type ModelPlazaResponse } from '@/api/modelPlaza'
import ModelPlazaContent from '@/components/modelPlaza/ModelPlazaContent'
import PlazaNavBar from '@/components/modelPlaza/PlazaNavBar'
import { modelPlazaLayout, useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import { useLocaleRefresh } from '@/utils/localeRefresh'

/** Port of frontend/src/views/ModelPlazaView.vue. */
export default function ModelPlazaPage() {
  const { search } = useLocation()
  const isAuthenticated = useAuthStore(state => state.isAuthenticated)
  const layout = useAppStore(modelPlazaLayout)
  const fetchPublicSettings = useAppStore(state => state.fetchPublicSettings)
  const [data, setData] = useState<ModelPlazaResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const version = useRef(0)

  const loadPlaza = useCallback(async () => {
    const current = ++version.current
    setLoading(true)
    setFailed(false)
    try {
      const response = await getModelPlaza()
      if (current === version.current) setData(response)
    } catch {
      if (current === version.current) setFailed(true)
    } finally {
      if (current === version.current) setLoading(false)
    }
  }, [])

  useLocaleRefresh(loadPlaza)
  useEffect(() => {
    void fetchPublicSettings()
    void loadPlaza()
    return () => { version.current += 1 }
  }, [fetchPublicSettings, loadPlaza])

  // embedded=1 但未登录(如转发的链接)自动降级为独立形态。
  const embedded = new URLSearchParams(search).get('embedded') === '1' && isAuthenticated
  if (embedded) {
    return <ModelPlazaContent response={data} loading={loading} error={failed} layout={layout} embedded />
  }
  return <div className="home-page flex min-h-screen flex-col gap-[var(--shell-gap)] p-[var(--shell-gutter)]">
    <PlazaNavBar />
    <main className="mx-auto w-full min-w-0 max-w-7xl">
      <ModelPlazaContent response={data} loading={loading} error={failed} layout={layout} />
    </main>
  </div>
}
