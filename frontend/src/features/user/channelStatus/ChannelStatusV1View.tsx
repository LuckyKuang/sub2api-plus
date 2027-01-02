import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/stores/app'
import { extractApiErrorMessage } from '@/utils/apiError'
import {
  list as listChannelMonitorViews,
  status as fetchChannelMonitorDetail,
  type UserMonitorView,
  type UserMonitorDetail,
} from '@/api/channelMonitor'
import { DEFAULT_INTERVAL_SECONDS, STATUS_OPERATIONAL } from '@/constants/channelMonitor'
import { useAutoRefresh } from '@/hooks/useAutoRefresh'
import MonitorHero, { type MonitorWindow, type OverallStatus } from '@/components/user/monitor/MonitorHero'
import MonitorCardGrid from '@/components/user/monitor/MonitorCardGrid'
import MonitorDetailDialog from '@/components/user/MonitorDetailDialog'
import './channelStatusV1.css'

export default function ChannelStatusV1View() {
  const { t } = useTranslation()
  const [items, setItems] = useState<UserMonitorView[]>([])
  const [loading, setLoading] = useState(false)
  const [currentWindow, setCurrentWindow] = useState<MonitorWindow>('7d')
  const [detailCache, setDetailCache] = useState<Record<number, UserMonitorDetail>>({})
  const [showDetail, setShowDetail] = useState(false)
  const [detailTarget, setDetailTarget] = useState<UserMonitorView | null>(null)
  const abortController = useRef<AbortController | null>(null)
  const itemsRef = useRef<UserMonitorView[]>([])
  const windowRef = useRef<MonitorWindow>('7d')
  const detailCacheRef = useRef<Record<number, UserMonitorDetail>>({})
  detailCacheRef.current = detailCache
  const monitorEnabled = useAppStore(state => state.cachedPublicSettings?.channel_monitor_enabled)

  const autoRefresh = useAutoRefresh({
    storageKey: 'channel-status-auto-refresh',
    intervals: [30, 60, 120] as const,
    defaultInterval: DEFAULT_INTERVAL_SECONDS,
    onRefresh: () => refresh(true),
    shouldPause: () => document.hidden || loading,
  })
  const countdown = autoRefresh.countdown

  const overallStatus: OverallStatus = (() => {
    if (items.length === 0) return 'operational'
    for (const it of items) {
      if (it.primary_status === 'failed' || it.primary_status === 'error') return 'degraded'
      if (it.primary_status !== STATUS_OPERATIONAL) return 'degraded'
    }
    return 'operational'
  })()

  const detailTitle = detailTarget?.name || t('channelStatus.detailTitle')

  // ── Loaders ──
  async function reload(silent = false): Promise<UserMonitorView[]> {
    if (abortController.current) abortController.current.abort()
    const ctrl = new AbortController()
    abortController.current = ctrl
    if (!silent) setLoading(true)
    try {
      const res = await listChannelMonitorViews({ signal: ctrl.signal })
      if (ctrl.signal.aborted || abortController.current !== ctrl) return itemsRef.current
      const nextItems = res.items || []
      itemsRef.current = nextItems
      setItems(nextItems)
      return nextItems
    } catch (err: unknown) {
      const e = err as { name?: string; code?: string }
      if (e?.name === 'AbortError' || e?.code === 'ERR_CANCELED') return itemsRef.current
      useAppStore.getState().showError(extractApiErrorMessage(err, t('channelStatus.loadError')))
      return itemsRef.current
    } finally {
      if (abortController.current === ctrl) {
        if (!silent) setLoading(false)
        autoRefresh.resetCountdown()
        abortController.current = null
      }
    }
  }

  async function refresh(silent = false) {
    const current = await reload(silent)
    // After base reload, refresh any cached detail records so non-7d availability
    // values stay in sync without forcing the user to switch tabs again.
    if (windowRef.current !== '7d') {
      await Promise.all(current.map(it => loadDetail(it.id, true)))
    }
  }

  async function loadDetail(id: number, force = false) {
    if (!force && detailCacheRef.current[id]) return
    try {
      const detail = await fetchChannelMonitorDetail(id)
      detailCacheRef.current = { ...detailCacheRef.current, [id]: detail }
      setDetailCache(current => ({ ...current, [id]: detail }))
    } catch (err: unknown) {
      useAppStore.getState().showError(extractApiErrorMessage(err, t('channelStatus.detailLoadError')))
    }
  }

  async function ensureDetailsForWindow(win: MonitorWindow) {
    if (win === '7d') return
    await Promise.all(itemsRef.current.map(it => loadDetail(it.id)))
  }

  // ── Handlers ──
  async function handleWindowChange(value: MonitorWindow) {
    windowRef.current = value
    setCurrentWindow(value)
    await ensureDetailsForWindow(value)
  }

  function openDetail(row: UserMonitorView) {
    setDetailTarget(row)
    setShowDetail(true)
  }

  function closeDetail() {
    setShowDetail(false)
    setDetailTarget(null)
  }

  useEffect(() => {
    void ensureDetailsForWindow(windowRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items])

  const prevEnabled = useRef(monitorEnabled)
  useEffect(() => {
    if (prevEnabled.current === monitorEnabled) return
    prevEnabled.current = monitorEnabled
    if (monitorEnabled === false) autoRefresh.stop()
    else if (autoRefresh.enabled) autoRefresh.start()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monitorEnabled])

  useEffect(() => {
    void reload(false)
    if (useAppStore.getState().cachedPublicSettings?.channel_monitor_enabled !== false && autoRefresh.enabled) {
      autoRefresh.start()
    }
    return () => {
      if (abortController.current) abortController.current.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      <div className="workspace-page legacy-status-page">
        <MonitorHero className="card workspace-fixed legacy-status-heading"
          overallStatus={overallStatus}
          intervalSeconds={DEFAULT_INTERVAL_SECONDS}
          window={currentWindow}
          loading={loading}
          autoRefresh={autoRefresh}
          onUpdateWindow={handleWindowChange}
          onRefresh={() => refresh()} />
        <div className="workspace-scroll legacy-status-cards" tabIndex={0}>
          <MonitorCardGrid items={items}
            window={currentWindow}
            countdownSeconds={countdown}
            loading={loading}
            detailCache={detailCache}
            onCardClick={openDetail} />
        </div>
      </div>
      <MonitorDetailDialog show={showDetail} monitorId={detailTarget?.id ?? null} title={detailTitle} onClose={closeDetail} />
    </>
  )
}
