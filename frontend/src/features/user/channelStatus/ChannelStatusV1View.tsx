/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/views/user/ChannelStatusV1View.vue
import { useSetup, ref, reactive, computed, watch, onMounted, onBeforeUnmount, useI18n } from '@/lib/vueCompat'
import { useAppStore } from '@/lib/vueCompatServices'
import { extractApiErrorMessage } from '@/utils/apiError'
import {
  list as listChannelMonitorViews,
  status as fetchChannelMonitorDetail,
  type UserMonitorView,
  type UserMonitorDetail,
} from '@/api/channelMonitor'
import { DEFAULT_INTERVAL_SECONDS, STATUS_OPERATIONAL } from '@/constants/channelMonitor'
import { useAutoRefresh } from '@/lib/vueAutoRefresh'
import MonitorHero, { type MonitorWindow, type OverallStatus } from '@/components/user/monitor/MonitorHero'
import MonitorCardGrid from '@/components/user/monitor/MonitorCardGrid'
import MonitorDetailDialog from '@/components/user/MonitorDetailDialog'
import './channelStatusV1.css'

export default function ChannelStatusV1View() {
  const $s = useSetup(function useSetupState() {


    const { t } = useI18n()
    const appStore = useAppStore()

    // ── State ──
    const items = ref<UserMonitorView[]>([])
    const loading = ref(false)
    const currentWindow = ref<MonitorWindow>('7d')
    const detailCache = reactive<Record<number, UserMonitorDetail>>({})
    const showDetail = ref(false)
    const detailTarget = ref<UserMonitorView | null>(null)

    let abortController: AbortController | null = null

    const autoRefresh = useAutoRefresh({
      storageKey: 'channel-status-auto-refresh',
      intervals: [30, 60, 120] as const,
      defaultInterval: DEFAULT_INTERVAL_SECONDS,
      onRefresh: () => refresh(true),
      shouldPause: () => document.hidden || loading.value,
    })
    const countdown = autoRefresh.countdown

    // ── Computed ──
    const overallStatus = computed<OverallStatus>(() => {
      if (items.value.length === 0) return 'operational'
      for (const it of items.value) {
        if (it.primary_status === 'failed' || it.primary_status === 'error') return 'degraded'
        if (it.primary_status !== STATUS_OPERATIONAL) return 'degraded'
      }
      return 'operational'
    })

    const detailTitle = computed(() => {
      return detailTarget.value?.name || t('channelStatus.detailTitle')
    })

    // ── Loaders ──
    async function reload(silent = false) {
      if (abortController) abortController.abort()
      const ctrl = new AbortController()
      abortController = ctrl
      if (!silent) loading.value = true
      try {
        const res = await listChannelMonitorViews({ signal: ctrl.signal })
        if (ctrl.signal.aborted || abortController !== ctrl) return
        items.value = res.items || []
      } catch (err: unknown) {
        const e = err as { name?: string; code?: string }
        if (e?.name === 'AbortError' || e?.code === 'ERR_CANCELED') return
        appStore.showError(extractApiErrorMessage(err, t('channelStatus.loadError')))
      } finally {
        if (abortController === ctrl) {
          if (!silent) loading.value = false
          autoRefresh.resetCountdown()
          abortController = null
        }
      }
    }

    async function refresh(silent = false) {
      await reload(silent)
      // After base reload, refresh any cached detail records so non-7d availability
      // values stay in sync without forcing the user to switch tabs again.
      if (currentWindow.value !== '7d') {
        await Promise.all(items.value.map(it => loadDetail(it.id, true)))
      }
    }

    async function loadDetail(id: number, force = false) {
      if (!force && detailCache[id]) return
      try {
        detailCache[id] = await fetchChannelMonitorDetail(id)
      } catch (err: unknown) {
        appStore.showError(extractApiErrorMessage(err, t('channelStatus.detailLoadError')))
      }
    }

    async function ensureDetailsForWindow() {
      if (currentWindow.value === '7d') return
      await Promise.all(items.value.map(it => loadDetail(it.id)))
    }

    // ── Handlers ──
    async function handleWindowChange(value: MonitorWindow) {
      currentWindow.value = value
      await ensureDetailsForWindow()
    }

    function openDetail(row: UserMonitorView) {
      detailTarget.value = row
      showDetail.value = true
    }

    function closeDetail() {
      showDetail.value = false
      detailTarget.value = null
    }

    watch(items, () => {
      void ensureDetailsForWindow()
    })

    watch(
      () => appStore.cachedPublicSettings?.channel_monitor_enabled,
      (enabled) => {
        if (enabled === false) autoRefresh.stop()
        else if (autoRefresh.enabled.value) autoRefresh.start()
      },
    )

    onMounted(() => {
      void reload(false)
      if (appStore.cachedPublicSettings?.channel_monitor_enabled !== false && autoRefresh.enabled.value) {
        autoRefresh.start()
      }
    })

    onBeforeUnmount(() => {
      if (abortController) abortController.abort()
    })

    return { autoRefresh, handleWindowChange, refresh, countdown, detailCache, openDetail, closeDetail, overallStatus, currentWindow, loading, items, showDetail, detailTarget, detailTitle }
  })
  const { autoRefresh, handleWindowChange, refresh, countdown, detailCache, openDetail, closeDetail, overallStatus, currentWindow, loading, items, showDetail, detailTarget, detailTitle } = $s
  return (
    <>
      <div className="workspace-page legacy-status-page">
              <MonitorHero className="card workspace-fixed legacy-status-heading"
                overallStatus={overallStatus.value}
                intervalSeconds={DEFAULT_INTERVAL_SECONDS}
                window={currentWindow.value}
                loading={loading.value}
                autoRefresh={autoRefresh}
                onUpdateWindow={handleWindowChange}
                onRefresh={() => refresh()} />
              <div className="workspace-scroll legacy-status-cards" tabIndex={0}>
                <MonitorCardGrid items={items.value}
                  window={currentWindow.value}
                  countdownSeconds={countdown.value}
                  loading={loading.value}
                  detailCache={detailCache}
                  onCardClick={openDetail} />
              </div>
            </div>
      <MonitorDetailDialog show={showDetail.value} monitorId={detailTarget.value?.id ?? null} title={detailTitle.value} onClose={closeDetail} />
    </>
  )
}
