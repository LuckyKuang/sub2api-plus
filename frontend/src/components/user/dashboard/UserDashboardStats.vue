<template>
  <div
    v-if="showSummary"
    class="grid grid-cols-1 gap-3 sm:grid-cols-2"
    :class="[
      section === 'overview' ? 'mt-3' : '',
      workspace && section !== 'overview' ? 'dashboard-kpis workspace-fixed' : '',
      isSimple ? 'xl:grid-cols-3' : 'xl:grid-cols-4',
    ]"
  >
    <div v-if="!isSimple" :class="kpiCardClass" data-testid="kpi-card">
      <p class="text-xs sm:text-[13px] surface-muted">{{ t('dashboard.balance') }} · {{ t('common.available') }}</p>
      <p class="stat-value mt-2 text-xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">${{ formatBalance(balance) }}</p>
      <p v-if="frozenBalance" class="mt-1.5 text-xs text-amber-600">{{ t('inspection.frozen') }} ${{ formatBalance(frozenBalance) }}</p>
    </div>
    <div :class="kpiCardClass" data-testid="kpi-card">
      <p class="text-xs sm:text-[13px] surface-muted">{{ t('inspection.todayRecords') }}</p>
      <p class="stat-value mt-2 text-xl font-semibold tabular-nums">{{ formatNumber(stats.today_requests) }}</p>
      <p class="mt-1.5 text-xs surface-muted">{{ t('inspection.recordsHint') }}</p>
    </div>
    <div :class="kpiCardClass" data-testid="kpi-card">
      <p class="text-xs sm:text-[13px] surface-muted">{{ t('dashboard.todayCost') }} · {{ t('dashboard.actual') }}</p>
      <p class="stat-value mt-2 text-xl font-semibold tabular-nums">{{ usageMoney(stats.today_actual_cost) }}</p>
      <p class="mt-1.5 text-xs surface-muted">{{ t('dashboard.standard') }} ${{ formatCost(stats.today_cost) }}</p>
    </div>
    <div :class="kpiCardClass" data-testid="kpi-card">
      <p class="text-xs sm:text-[13px] surface-muted">{{ t('dashboard.todayTokens') }}</p>
      <p class="stat-value mt-2 text-xl font-semibold tabular-nums">{{ formatTokens(stats.today_tokens) }}</p>
      <div class="mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5 text-xs tabular-nums surface-muted">
        <span>{{ t('dashboard.input') }}: {{ formatTokens(stats.today_input_tokens) }}<template v-if="todayTokenShare(stats.today_input_tokens)"> ({{ todayTokenShare(stats.today_input_tokens) }})</template></span>
        <span>{{ t('dashboard.output') }}: {{ formatTokens(stats.today_output_tokens) }}<template v-if="todayTokenShare(stats.today_output_tokens)"> ({{ todayTokenShare(stats.today_output_tokens) }})</template></span>
        <span>{{ t('dashboard.cache') }}: {{ formatTokens(todayCacheTokens) }}<template v-if="todayTokenShare(todayCacheTokens)"> ({{ todayTokenShare(todayCacheTokens) }})</template></span>
      </div>
    </div>
  </div>
  <div
    v-if="showSummary && groupBalances.length"
    class="mt-3"
    data-testid="dashboard-group-balances"
  >
    <GroupBalanceList :balances="groupBalances" compact />
  </div>
  <section
    v-if="showPerformance"
    :class="section === 'overview' ? 'mt-3 border-t border-[var(--surface-edge)] pt-3' : 'card p-3.5 sm:p-4'"
    data-testid="dashboard-performance"
    :aria-label="t('dashboard.performance')"
  >
    <h3 :class="section === 'overview' ? 'mb-2 text-xs font-semibold surface-muted' : 'mb-2.5 text-sm font-semibold text-gray-900 dark:text-white'">{{ t('dashboard.performance') }}</h3>
    <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
      <div data-testid="performance-card" class="surface-subcard min-w-0 rounded-lg p-3"><p class="text-xs surface-muted">{{ t('dashboard.apiKeys') }}</p><p class="mt-1 text-base font-semibold tabular-nums text-gray-900 dark:text-white">{{ stats.active_api_keys }} / {{ stats.total_api_keys }}</p></div>
      <div data-testid="performance-card" class="surface-subcard min-w-0 rounded-lg p-3"><p class="text-xs surface-muted">RPM / TPM</p><p class="mt-1 text-base font-semibold tabular-nums text-gray-900 dark:text-white">{{ formatNumber(stats.rpm) }} / {{ formatTokens(stats.tpm) }}</p><p class="mt-1 text-xs surface-muted">{{ t('inspection.performanceHint') }}</p></div>
      <div data-testid="performance-card" class="surface-subcard min-w-0 rounded-lg p-3"><p class="text-xs surface-muted">{{ t('dashboard.avgResponse') }}</p><p class="mt-1 text-base font-semibold tabular-nums text-gray-900 dark:text-white">{{ stats.total_requests ? formatDuration(stats.average_duration_ms) : '—' }}</p><p class="mt-1 text-xs surface-muted">{{ t('inspection.durationHint') }}</p></div>
      <div data-testid="performance-card" class="surface-subcard min-w-0 rounded-lg p-3"><p class="text-xs surface-muted">{{ t('dashboard.totalTokens') }}</p><p class="mt-1 text-base font-semibold tabular-nums text-gray-900 dark:text-white">{{ formatTokens(stats.total_tokens) }}</p><p class="mt-1 text-xs tabular-nums surface-muted">{{ t('dashboard.cache') }} {{ formatTokens(totalCacheTokens) }}<template v-if="totalTokenShare(totalCacheTokens)"> ({{ totalTokenShare(totalCacheTokens) }})</template></p></div>
    </div>
  </section>

  <!-- Row 3: Per-platform breakdown -->
  <div v-if="showPlatforms && !isSimple && platformCards.length > 0" class="card p-3.5 sm:p-4">
    <div class="mb-2.5 flex items-center justify-between gap-2">
      <h3 class="text-sm font-semibold text-gray-900 dark:text-white">{{ t('dashboard.platformBreakdown') }}</h3>
      <span class="badge badge-gray">
        {{ t('dashboard.platformCount', { count: platformCount }) }}
      </span>
    </div>
    <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-5">
      <div
        v-for="item in platformCards"
        :key="item.platform"
        data-testid="platform-card"
        :data-platform="item.platform"
        :class="[
          'surface-subcard min-w-0 p-3',
          item.isOther ? 'border-dashed' : ''
        ]"
      >
        <div class="flex items-center justify-between">
          <span class="text-sm font-semibold text-gray-900 dark:text-white">
            {{ item.isOther ? t('dashboard.platformOther') : platformLabel(item.platform) }}
          </span>
          <span class="font-mono text-sm text-purple-600 dark:text-purple-400" :title="t('dashboard.actual')">
            ${{ formatCost(item.total_actual_cost) }}
          </span>
        </div>
        <div class="mt-2 space-y-1 text-xs">
          <div class="flex items-center justify-between">
            <span class="surface-muted">{{ t('dashboard.todayCost') }}</span>
            <span class="font-mono text-gray-900 dark:text-white">${{ formatCost(item.today_actual_cost) }}</span>
          </div>
          <div class="flex items-center justify-between">
            <span class="surface-muted">{{ t('dashboard.requests') }}</span>
            <span class="font-mono surface-muted">
              {{ item.total_requests > 0 ? formatNumber(item.total_requests) : '-' }}
            </span>
          </div>
          <div class="flex items-center justify-between">
            <span class="surface-muted">{{ t('dashboard.tokens') }}</span>
            <span class="font-mono surface-muted">
              <template v-if="item.total_tokens > 0">
                {{ formatTokens(item.total_tokens) }} <span v-if="platformTokenShare(item.total_tokens)" class="surface-muted">({{ platformTokenShare(item.total_tokens) }})</span>
              </template>
              <template v-else>-</template>
            </span>
          </div>
        </div>

        <!-- Quota 区：仅当 quota 配置存在、非 __other__ 且至少有一个窗口配了 limit 时显示 -->
        <div v-if="hasAnyLimit(item.quota) && !item.isOther" class="mt-3 space-y-1.5 border-t border-[var(--surface-edge)] pt-2.5">
          <p class="text-[10px] uppercase tracking-wide surface-muted">
            {{ t('dashboard.platformQuota.title') }}
          </p>
          <template v-for="w in (['daily', 'weekly', 'monthly'] as const)" :key="w">
            <div v-if="quotaVal(item.quota, `${w}_limit_usd`) != null" class="space-y-0.5">
              <!-- limit=0：完全禁用 -->
              <template v-if="(quotaVal(item.quota, `${w}_limit_usd`) as number) === 0">
                <div class="flex items-center justify-between text-xs">
                  <span class="surface-muted">{{ t(`dashboard.platformQuota.${w}`) }}</span>
                  <span class="font-mono text-red-500">{{ t('dashboard.platformQuota.disabled') }}</span>
                </div>
                <div class="h-1.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-dark-700">
                  <div class="console-data-mark h-full w-full rounded-full bg-red-500" />
                </div>
              </template>
              <!-- limit>0：正常用量进度条 -->
              <template v-else>
                <div class="flex items-center justify-between text-xs">
                  <span class="surface-muted">{{ t(`dashboard.platformQuota.${w}`) }}</span>
                  <span class="font-mono surface-muted">
                    ${{ formatUsd((quotaVal(item.quota, `${w}_usage_usd`) as number) ?? 0) }} / ${{ formatUsd(quotaVal(item.quota, `${w}_limit_usd`) as number) }}
                  </span>
                </div>
                <div class="h-1.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-dark-700">
                  <div
                    class="console-data-mark h-full rounded-full transition-all"
                    :class="quotaBarClass(calcPercent((quotaVal(item.quota, `${w}_usage_usd`) as number) ?? 0, quotaVal(item.quota, `${w}_limit_usd`) as number))"
                    :style="{ width: calcPercent((quotaVal(item.quota, `${w}_usage_usd`) as number) ?? 0, quotaVal(item.quota, `${w}_limit_usd`) as number) + '%' }"
                  />
                </div>
                <p v-if="quotaVal(item.quota, `${w}_window_resets_at`)" class="text-[10px] surface-muted">
                  {{ t('dashboard.platformQuota.resetsAt', { time: formatResetTime(quotaVal(item.quota, `${w}_window_resets_at`) as string) }) }}
                </p>
              </template>
            </div>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { usageMoney } from '@/utils/usageInspection'
import type { PlatformDashboardStats, UserDashboardStats as UserStatsType } from '@/api/usage'
import type { PlatformQuotaItem } from '@/types'
import type { GroupBalanceSummary } from '@/api/redeem'
import GroupBalanceList from '@/components/user/GroupBalanceList.vue'
import { formatTokenShare, sumTokenBuckets } from '@/utils/tokenShare'

interface FusedPlatformCard {
  platform: string
  total_actual_cost: number
  today_actual_cost: number
  total_requests: number
  total_tokens: number
  isOther?: boolean
  quota?: PlatformQuotaItem
}

const props = withDefaults(defineProps<{
  section?: 'summary' | 'details' | 'overview' | 'platforms' | 'all'
  workspace?: boolean
  stats: UserStatsType
  balance: number
  frozenBalance?: number
  isSimple: boolean
  platformQuotas?: PlatformQuotaItem[] | null
  groupBalances?: GroupBalanceSummary[]
}>(), { section: 'all', workspace: false, groupBalances: () => [] })
const { t } = useI18n()

const showSummary = computed(() => props.section === 'all' || props.section === 'summary' || props.section === 'overview')
const showPerformance = computed(() => props.section === 'all' || props.section === 'details' || props.section === 'overview')
const showPlatforms = computed(() => props.section === 'all' || props.section === 'details' || props.section === 'platforms')
const kpiCardClass = computed(() =>
  props.section === 'overview'
    ? 'surface-subcard min-w-0 rounded-lg p-3 sm:p-3.5'
    : 'card p-3.5 sm:p-4',
)

const PLATFORM_LABELS: Record<string, string> = {
  anthropic: 'Claude',
  openai: 'OpenAI',
  gemini: 'Gemini',
  antigravity: 'Antigravity',
  grok: 'Grok',
  kimi: 'Kimi',
  zhipu: 'Zhipu GLM',
  deepseek: 'DeepSeek',
  minimax: 'MiniMax',
  stepfun: 'StepFun',
  typesafe: 'TypeSafe / Jev',
}

const platformLabel = (p: string) => PLATFORM_LABELS[p] ?? p

// 处理"各平台之和 < 总值"的差值：后端按平台聚合时过滤了无法归属平台的行
// （group 与 account 都缺 platform）。这里把差值作为"其他"卡片显式展示，
// 避免 Row 1 总值与 Row 3 平台拆分加总对不上、用户困惑。
const OTHER_THRESHOLD = 0.0001
const platformCards = computed<FusedPlatformCard[]>(() => {
  // 建立 by_platform Map
  const byPlat = new Map<string, PlatformDashboardStats>()
  for (const item of props.stats?.by_platform ?? []) byPlat.set(item.platform, item)

  // 建立 quota Map。三档全空的记录不产生卡片，挂到卡片上也不渲染配额区。
  const byQuota = new Map<string, PlatformQuotaItem>()
  for (const q of props.platformQuotas ?? []) byQuota.set(q.platform, q)

  // 卡片集合 = 有用量的平台 ∪ 至少配置了一档限额的平台。
  // 三档全空的限额记录等价于不限额，不单独产生卡片。
  // 后端 by_platform / quota 接口均不会返回 platform='__other__'，
  // 无需显式排除；__other__ 由下方差值补差逻辑单独追加。
  const platforms = new Set<string>(byPlat.keys())
  for (const [platform, q] of byQuota) {
    if (hasAnyLimit(q)) platforms.add(platform)
  }

  const PLATFORM_ORDER = ['anthropic', 'openai', 'gemini', 'antigravity', 'grok', 'typesafe']
  const cards: FusedPlatformCard[] = []

  for (const p of platforms) {
    const stat = byPlat.get(p)
    cards.push({
      platform: p,
      total_actual_cost: stat?.total_actual_cost ?? 0,
      today_actual_cost: stat?.today_actual_cost ?? 0,
      total_requests: stat?.total_requests ?? 0,
      total_tokens: stat?.total_tokens ?? 0,
      quota: byQuota.get(p),
    })
  }

  // 排序：按 PLATFORM_ORDER，未知平台按名称排序
  cards.sort((a, b) => {
    const ai = PLATFORM_ORDER.indexOf(a.platform)
    const bi = PLATFORM_ORDER.indexOf(b.platform)
    if (ai === -1 && bi === -1) return a.platform.localeCompare(b.platform)
    if (ai === -1) return 1
    if (bi === -1) return -1
    return ai - bi
  })

  // __other__ 补差逻辑：只对 by_platform 有 usage 数据的总和计算
  const total = props.stats?.total_actual_cost ?? 0
  const today = props.stats?.today_actual_cost ?? 0
  const sumTotal = cards.reduce((s, c) => s + c.total_actual_cost, 0)
  const sumToday = cards.reduce((s, c) => s + c.today_actual_cost, 0)
  const diffTotal = Math.max(0, total - sumTotal)
  const diffToday = Math.max(0, today - sumToday)
  const summedTokens = cards.reduce((sum, card) => sum + card.total_tokens, 0)
  const diffTotalTokens = Math.max(0, (props.stats?.total_tokens ?? 0) - summedTokens)

  if (diffTotal > OTHER_THRESHOLD || diffToday > OTHER_THRESHOLD || diffTotalTokens > 0) {
    cards.push({
      platform: '__other__',
      total_actual_cost: diffTotal,
      today_actual_cost: diffToday,
      total_requests: 0,
      total_tokens: diffTotalTokens,
      isOther: true,
    })
  }

  return cards
})

const todayCacheTokens = computed(() => sumTokenBuckets(
  props.stats?.today_cache_creation_tokens,
  props.stats?.today_cache_read_tokens,
))

const totalCacheTokens = computed(() => sumTokenBuckets(
  props.stats?.total_cache_creation_tokens,
  props.stats?.total_cache_read_tokens,
))

const todayTokenShare = (tokens: number | null | undefined): string | null =>
  formatTokenShare(tokens, props.stats?.today_tokens)

const totalTokenShare = (tokens: number | null | undefined): string | null =>
  formatTokenShare(tokens, props.stats?.total_tokens)

const platformTokenShare = (tokens: number | null | undefined): string | null =>
  formatTokenShare(tokens, props.stats?.total_tokens)

// 标题右侧的平台计数 = 实际渲染的平台卡片数，不含"其他"差额卡。
const platformCount = computed(() => platformCards.value.filter((c) => !c.isOther).length)

// Quota helpers

type QuotaWindow = 'daily' | 'weekly' | 'monthly'
type QuotaField = `${QuotaWindow}_limit_usd` | `${QuotaWindow}_usage_usd` | `${QuotaWindow}_window_resets_at`

function quotaVal(q: PlatformQuotaItem | undefined, key: QuotaField): PlatformQuotaItem[QuotaField] {
  return q?.[key]
}

function hasAnyLimit(q: PlatformQuotaItem | undefined): boolean {
  if (!q) return false
  return q.daily_limit_usd != null || q.weekly_limit_usd != null || q.monthly_limit_usd != null
}

function calcPercent(usage: number, limit: number): number {
  if (!limit || limit <= 0) return 0
  return Math.min(100, Math.max(0, Math.round((usage / limit) * 100)))
}

function quotaBarClass(p: number): string {
  if (p >= 95) return 'bg-red-500'
  if (p >= 75) return 'bg-amber-500'
  return 'bg-green-500'
}

// 与 formatBalance 一致使用 Intl.NumberFormat 做半偶舍入，避免 toFixed 在不同 JS 引擎
// 下偶发截断而非四舍五入（与后端展示精度不一致）。
const usdFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
function formatUsd(n: number): string {
  if (!Number.isFinite(n)) return '0.00'
  return usdFormatter.format(n)
}

function formatResetTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString(undefined, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

const formatBalance = (b: number) =>
  new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(b)

const formatNumber = (n: number) => n.toLocaleString()
const formatCost = (c: number) => c.toFixed(4)
const formatTokens = (t: number) => {
  if (t >= 1_000_000) return `${(t / 1_000_000).toFixed(1)}M`
  if (t >= 1000) return `${(t / 1000).toFixed(1)}K`
  return t.toString()
}
const formatDuration = (ms: number) => ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${ms.toFixed(0)}ms`
</script>

<style scoped>
@media (min-width: 1024px) {
  .dashboard-kpis { gap: 8px; }
  .dashboard-kpis > .card { min-width: 0; padding: 10px 12px; }
  .dashboard-kpis > .card > .mt-2 { margin-top: 6px; }
}
@media (min-width: 1024px) and (max-height: 799px) {
  .dashboard-kpis { display: flex; overflow-x: auto; scrollbar-width: thin; padding-bottom: 4px; }
  .dashboard-kpis > .card { flex: 0 0 280px; padding: 8px 10px; }
  .dashboard-kpis > .card > .mt-2, .dashboard-kpis > .card > .mt-1\.5 { margin-top: 4px; }
}
</style>
