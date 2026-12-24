<template>
  <AppLayout appearance="user" workspace>
    <div class="workspace-page user-dashboard">
      <UserCardScroll class="dashboard-activity" data-testid="dashboard-activity">
        <section class="card workspace-shell user-dashboard-overview p-3.5 sm:p-4" data-testid="user-dashboard-overview">
          <div class="dashboard-toolbar flex flex-wrap items-center gap-2.5 border-b border-[var(--surface-edge)] pb-3">
            <DateRangePicker v-model:start-date="startDate" v-model:end-date="endDate" @change="changeCharts" />
            <div class="flex items-center gap-2">
              <span class="text-xs sm:text-[13px] surface-muted">{{ t('dashboard.granularity') }}</span>
              <Select v-model="granularity" class="w-24" :options="granularityOptions" @change="changeCharts" />
            </div>
            <div class="dashboard-refresh flex flex-wrap items-center gap-2.5 text-xs surface-muted">
              <span v-if="stats">{{ t('inspection.timezone', { zone: stats.timezone || 'UTC' }) }}</span>
              <RefreshControl :state="overviewRefresh" />
              <button v-if="!stats && overviewRefresh.error.value" class="btn btn-secondary" @click="refreshAll">{{ t('inspection.retry') }}</button>
            </div>
          </div>
          <div v-if="loading && !stats" class="flex items-center justify-center py-10"><LoadingSpinner /></div>
          <UserDashboardStats
            v-else-if="stats"
            workspace
            section="overview"
            :stats="stats"
            :balance="user?.balance || 0"
            :frozen-balance="user?.frozen_balance"
            :is-simple="authStore.isSimpleMode"
            :platform-quotas="platformQuotas"
            :group-balances="groupBalances"
          />
        </section>
        <template v-if="stats">
          <section class="dashboard-section" data-testid="dashboard-charts-panel">
            <UserDashboardCharts workspace :show-toolbar="false" v-model:startDate="startDate" v-model:endDate="endDate" v-model:granularity="granularity" :loading="loadingCharts" :trend="trendData" :models="modelStats" @dateRangeChange="changeCharts" @granularityChange="changeCharts" @refresh="refreshAll" />
          </section>
          <section class="dashboard-section user-dashboard-details" data-testid="dashboard-quotas-panel">
            <UserDashboardStats section="platforms" :stats="stats" :balance="user?.balance || 0" :frozen-balance="user?.frozen_balance" :is-simple="authStore.isSimpleMode" :platform-quotas="platformQuotas" />
          </section>
          <section class="dashboard-section" data-testid="dashboard-recent-panel">
            <UserDashboardRecentUsage class="workspace-shell" :data="recentUsage" :loading="loadingUsage" :start-date="startDate" :end-date="endDate" />
          </section>
        </template>
      </UserCardScroll>
    </div>
  </AppLayout>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'; import { useUserView as useAuthStore } from '@/composables/useUserView'; import { usageAPI, type UserDashboardStats as UserStatsType } from '@/api/usage'
import AppLayout from '@/components/layout/AppLayout.vue'; import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import UserDashboardStats from '@/components/user/dashboard/UserDashboardStats.vue'; import UserDashboardCharts from '@/components/user/dashboard/UserDashboardCharts.vue'
import UserDashboardRecentUsage from '@/components/user/dashboard/UserDashboardRecentUsage.vue'
import UserCardScroll from '@/components/user/UserCardScroll.vue'
import DateRangePicker from '@/components/common/DateRangePicker.vue'
import Select from '@/components/common/Select.vue'
import type { UsageLog, TrendDataPoint, ModelStat, PlatformQuotaItem } from '@/types'
import { getMyPlatformQuotas } from '@/api/user'
import { redeemAPI, type GroupBalanceSummary } from '@/api/redeem'
import { formatDateLocalInput } from '@/utils/format'
import { useI18n } from 'vue-i18n'
import { useAutoRefresh } from '@/composables/useAutoRefresh'
import RefreshControl from '@/components/common/RefreshControl.vue'
import { useColumnPreferenceKey } from '@/composables/useColumnPreferenceKey'
import { supportRequestGeneration } from '@/utils/adminSupportContext'
const { t } = useI18n()
const granularityOptions = computed(() => [
  { value: 'day', label: t('dashboard.day') },
  { value: 'hour', label: t('dashboard.hour') },
])

const authStore = useAuthStore(); const user = computed(() => authStore.user)
const stats = ref<UserStatsType | null>(null); const loading = ref(false); const loadingUsage = ref(false); const loadingCharts = ref(false)
const trendData = ref<TrendDataPoint[]>([]); const modelStats = ref<ModelStat[]>([]); const recentUsage = ref<UsageLog[]>([])
const platformQuotas = ref<PlatformQuotaItem[] | null>(null)
const groupBalances = ref<GroupBalanceSummary[]>([])

const startDate = ref(formatDateLocalInput(new Date(Date.now() - 6 * 86400000))); const endDate = ref(formatDateLocalInput(new Date())); const granularity = ref('day')

let disposed = false
let chartSeq = 0
let recentSeq = 0
let chartUpdatedAt = 0
let forceCharts = true
const scope = supportRequestGeneration()
const current = () => !disposed && scope === supportRequestGeneration()

const loadStats = async () => {
  loading.value = true
  try {
    const data = await usageAPI.getDashboardStats()
    if (current()) stats.value = data
    await authStore.refreshUser()
  } finally { if (current()) loading.value = false }
}
const loadCharts = async () => {
  const seq = ++chartSeq
  loadingCharts.value = true
  try {
    const params = { start_date: startDate.value, end_date: endDate.value }
    const [trend, models] = await Promise.all([
      usageAPI.getDashboardTrend({ ...params, granularity: granularity.value as 'day' | 'hour' }),
      usageAPI.getDashboardModels(params),
    ])
    if (!current() || seq !== chartSeq) return
    trendData.value = trend.trend || []
    modelStats.value = models.models || []
    chartUpdatedAt = Date.now()
  } finally { if (current() && seq === chartSeq) loadingCharts.value = false }
}
const loadRecent = async () => {
  const seq = ++recentSeq
  loadingUsage.value = true
  try {
    const data = await usageAPI.getByDateRange(startDate.value, endDate.value)
    if (current() && seq === recentSeq) recentUsage.value = data.items.slice(0, 5)
  } finally { if (current() && seq === recentSeq) loadingUsage.value = false }
}
const loadPlatformQuotas = async () => {
  const data = await getMyPlatformQuotas()
  if (current()) platformQuotas.value = data.platform_quotas ?? []
}
const loadGroupBalances = async () => {
  try {
    const balances = await redeemAPI.getGroupBalances()
    if (current()) groupBalances.value = balances
  } catch (error) {
    console.error('Failed to load group balances:', error)
  }
}
const overviewRefresh = useAutoRefresh({
  storageKey: useColumnPreferenceKey('user-overview-refresh'), intervals: [30, 60, 120], defaultInterval: 30, defaultEnabled: true,
  shouldPause: () => loadingCharts.value,
  onRefresh: async () => {
    const includeCharts = forceCharts || Date.now() - chartUpdatedAt >= 60000
    forceCharts = false
    const results = await Promise.allSettled([loadStats(), loadRecent(), loadPlatformQuotas(), loadGroupBalances(), ...(includeCharts ? [loadCharts()] : [])])
    const failure = results.find(result => result.status === 'rejected')
    if (failure?.status === 'rejected') throw failure.reason
  },
})
const refreshAll = () => { forceCharts = true; return overviewRefresh.refresh() }
const changeCharts = async () => {
  try { await Promise.all([loadCharts(), loadRecent()]) }
  catch (error) { overviewRefresh.error.value = error }
}
onMounted(() => { void refreshAll() })
onBeforeUnmount(() => { disposed = true; chartSeq++; recentSeq++ })
</script>

<style scoped>
.dashboard-section { flex: none; min-width: 0; }
/* Chart.js resizes on its next animation frame. Constrain the previous
   canvas width immediately when the dashboard's viewport becomes narrower. */
.dashboard-section :deep(canvas) { max-width: 100%; }
.user-dashboard-details { display: flex; flex-direction: column; gap: 10px; }
.user-dashboard-details > * { margin-block: 0; }
.user-dashboard-overview { flex: none; min-width: 0; }
.dashboard-refresh { margin-left: auto; }
</style>
