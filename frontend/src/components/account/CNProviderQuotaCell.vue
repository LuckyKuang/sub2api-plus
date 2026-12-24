<template>
  <div
    v-if="visible"
    data-test="cn-provider-quota"
    class="min-w-[220px] space-y-1"
  >
    <!-- Tier rows: 5h + weekly utilization bars from the current snapshot/probe.
         复用账号页 UsageProgressBar：同阈值配色、同倒计时格式。 -->
    <div v-if="data?.success && data.tiers?.length" class="space-y-1">
      <template v-for="tier in data.tiers" :key="tier.window">
        <div v-if="tier.unlimited" data-test="cn-provider-quota-unlimited" class="flex gap-2 text-xs surface-muted">
          <span>{{ windowLabel(tier.window) }}</span>
          <span>{{ t('admin.accounts.cnProviders.unlimited') }}</span>
        </div>
        <UsageProgressBar
          v-else
          data-test="cn-provider-quota-tier"
          :label="windowLabel(tier.window)"
          :color="tier.window === 'weekly' ? 'emerald' : 'indigo'"
          :utilization="tier.used_percent"
          :resets-at="tier.reset_at"
        />
      </template>
    </div>

    <template v-if="data?.success && data.stepfun_plan">
      <div v-if="data.stepfun_plan.name" class="text-xs surface-muted">{{ data.stepfun_plan.name }}</div>
      <div v-if="data.stepfun_plan.expires_at_ms" class="text-[10px] surface-muted">
        {{ t('admin.accounts.cnProviders.stepfun.expiresAt', { time: formatDateTime(new Date(data.stepfun_plan.expires_at_ms)) }) }}
      </div>
      <div v-if="data.stepfun_plan.family === 'none'" class="text-xs surface-muted">
        {{ t('admin.accounts.cnProviders.stepfun.noPlan') }}
      </div>
      <template v-else-if="data.stepfun_plan.family === 'token'">
        <div v-if="data.stepfun_plan.quota_state === 'partial'" class="text-xs surface-muted">
          {{ t('admin.accounts.cnProviders.stepfun.creditsUnavailable') }}
        </div>
        <template v-else>
          <div v-if="data.stepfun_plan.credits?.length" class="text-xs surface-muted">
            {{ t('admin.accounts.cnProviders.stepfun.creditsRemaining') }}
          </div>
          <div
            v-for="(bucket, index) in data.stepfun_plan.credits"
            :key="index"
            data-test="stepfun-credit"
            class="space-y-0.5"
          >
            <UsageProgressBar
              :label="t(`admin.accounts.cnProviders.stepfun.${bucket.type}`)"
              label-width="auto"
              :color="bucket.type === 'subscription' ? 'indigo' : 'emerald'"
              :utilization="bucket.remaining_percent ?? 0"
              :utilization-unknown="bucket.remaining_percent == null"
              remaining-capacity
            />
            <div v-if="bucket.remaining != null && bucket.total != null" class="text-[10px] surface-muted">
              {{ t('admin.accounts.cnProviders.stepfun.creditAmounts', { remaining: formatCredits(bucket.remaining), total: formatCredits(bucket.total) }) }}
              <span v-if="bucket.remaining_percent != null">
                · {{ t('admin.accounts.cnProviders.stepfun.usedPercent', { percent: formatPercent(100 - bucket.remaining_percent) }) }}
              </span>
            </div>
            <div v-if="bucket.resets_at_ms" class="text-[10px] surface-muted">
              {{ t('admin.accounts.cnProviders.stepfun.resetsAt', { time: formatDateTime(new Date(bucket.resets_at_ms)) }) }}
            </div>
            <div v-if="bucket.expires_at_ms" class="text-[10px] surface-muted">
              {{ t('admin.accounts.cnProviders.stepfun.expiresAt', { time: formatDateTime(new Date(bucket.expires_at_ms)) }) }}
            </div>
          </div>
          <div v-if="data.stepfun_plan.unsupported_credits" class="text-xs surface-muted">
            {{ t('admin.accounts.cnProviders.stepfun.unsupportedCredits') }}
          </div>
          <div v-else-if="!data.stepfun_plan.credits?.length" class="text-xs surface-muted">
            {{ t('admin.accounts.cnProviders.stepfun.noCredits') }}
          </div>
        </template>
      </template>
    </template>
    <div v-if="account.platform === 'stepfun' && !data && !loading && !error" class="text-xs surface-muted">
      {{ t('admin.accounts.cnProviders.stepfun.noSnapshot') }}
    </div>
    <div v-if="stepFunApiKey && data?.fetched_at" class="text-[10px] surface-muted">
      {{ t('admin.accounts.cnProviders.stepfun.updatedAt', { time: formatDateTime(new Date(data.fetched_at * 1000)) }) }}
    </div>

    <!-- Explicit refresh action (aligned with the OpenAI "Query" / Grok "Probe"
         buttons): a verb label tells users this chip is clickable. The previous
         noun label ("5h/weekly") read as a passive caption and users could not
         discover the manual refresh. -->
    <div v-if="!stepFunApiKey || stepFunMode === 'manual'" class="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        data-test="cn-provider-quota-probe"
        class="inline-flex items-center gap-0.5 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium leading-4 text-blue-600 transition-colors hover:bg-blue-50/25 disabled:cursor-not-allowed disabled:opacity-50 dark:text-blue-400 dark:hover:bg-blue-900/30 surface-control"
        :disabled="loading"
        :title="t('admin.accounts.cnProviders.probeTooltip')"
        @click="handleProbe()"
      >
        <svg
          class="h-2.5 w-2.5"
          :class="{ 'animate-spin': loading }"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
          />
        </svg>
        {{ t('admin.accounts.cnProviders.probe') }}
      </button>
    </div>
    <div v-else class="text-[10px] surface-muted">{{ t('admin.accounts.cnProviders.stepfun.usageAuto') }}</div>

    <div
      v-if="error"
      class="truncate text-[10px] leading-4 text-red-600 dark:text-red-400"
      :title="error"
    >
      {{ truncatedError }}
    </div>
    <div v-else-if="stepFunApiKey && !probeData && account.extra?.stepfun_usage_error === true" class="text-[10px] text-red-600 dark:text-red-400">
      {{ t('admin.accounts.cnProviders.stepfun.refreshFailed') }}
    </div>
  </div>
</template>

<script lang="ts">
// Shared across row remounts (pagination/filter refresh) so auto-probing debounces per account.
const lastAutoProbeAt = new Map<number, number>()
</script>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { adminAPI } from '@/api/admin'
import type { CNProviderQuotaProbeResult, StepFunPlanUsage } from '@/api/admin/cnProviders'
import type { Account } from '@/types'
import { formatDateTime } from '@/utils/format'
import { cnQuotaCellVisible, stepFunUsageQueryMode } from './credentialsBuilder'
import UsageProgressBar from './UsageProgressBar.vue'

const props = defineProps<{
  account: Account
}>()

const { t, locale } = useI18n()

const visible = computed(() => cnQuotaCellVisible(props.account))
const stepFunApiKey = computed(() => props.account.platform === 'stepfun' && props.account.type === 'apikey')
const stepFunMode = computed(() => stepFunUsageQueryMode(props.account.credentials?.stepfun_usage_query))
const formatCredits = (amount: string) => new Intl.NumberFormat(locale.value).format(BigInt(amount))
const formatPercent = (amount: number) => new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 2 }).format(amount / 100)

const loading = ref(false)
const error = ref<string | null>(null)
const probeData = ref<CNProviderQuotaProbeResult | null>(null)
let probeGeneration = 0

// 后端周期任务/手动探测写入的 extra 快照键（<provider>_ 前缀，与后端
// cnQuotaExtraUpdates 对齐）。页面加载即有数据，无需等待探测。
const SNAPSHOT_STALE_MS = 15 * 60 * 1000

// 自动探测去抖窗口与最近一次自动探测时间（模块级，跨实例共享）。
const AUTO_PROBE_DEBOUNCE_MS = 5 * 60 * 1000

const readExtraNumber = (key: string): number | null => {
  const v = (props.account.extra as Record<string, unknown> | undefined)?.[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

const readExtraString = (key: string): string => {
  const v = (props.account.extra as Record<string, unknown> | undefined)?.[key]
  return typeof v === 'string' ? v : ''
}

// Build the display from persisted rolling windows or a StepFun Plan observation.
const snapshotData = computed<CNProviderQuotaProbeResult | null>(() => {
  const platform = props.account.platform
  const stepfunPlan = platform === 'stepfun'
    ? props.account.extra?.stepfun_plan_usage as StepFunPlanUsage | undefined
    : undefined
  const tiers: NonNullable<CNProviderQuotaProbeResult['tiers']> = []
  for (const window of ['5h', 'weekly', 'monthly', 'monthly_code'] as const) {
    const unlimited = props.account.extra?.[`${platform}_${window}_unlimited`] === true
    const used = readExtraNumber(`${platform}_${window}_used_percent`)
    if (unlimited) {
      tiers.push({ window, unlimited: true, used_percent: 0 })
    } else if (used != null) {
      tiers.push({ window, used_percent: used, reset_at: readExtraString(`${platform}_${window}_reset_at`) || undefined })
    }
  }
  if (!tiers.length && !stepfunPlan) return null
  const updatedAt = Date.parse(readExtraString(`${platform}_usage_updated_at`))
  return { success: true, tiers, stepfun_plan: stepfunPlan, fetched_at: updatedAt / 1000 } as CNProviderQuotaProbeResult
})

const data = computed(() => probeData.value ?? snapshotData.value)

// A list refresh replaces account.extra even when its quota snapshot is
// unchanged. Keep a manual probe until the quota values or snapshot version
// actually change, rather than reverting it on unrelated account updates.
watch(
  [snapshotData, () => readExtraString(`${props.account.platform}_usage_updated_at`)],
  (next, previous) => {
    if (JSON.stringify(next) !== JSON.stringify(previous)) probeData.value = null
  }
)

// 快照是否过期（无更新时间或超过 staleness 窗口）→ 挂载时需要自动探测。
const snapshotIsStale = computed(() => {
  const updatedAt = readExtraString(`${props.account.platform}_usage_updated_at`)
  if (!updatedAt) return true
  const ts = new Date(updatedAt).getTime()
  return Number.isNaN(ts) || Date.now() - ts > SNAPSHOT_STALE_MS
})

// 挂载时：先用持久化快照渲染；快照缺失或过期再自动探测一次（失败显示错误，
// 避免静默失败导致单元格空白无提示）。
onMounted(() => {
  if (!visible.value || stepFunApiKey.value) return
  if (!snapshotIsStale.value) return
  // 模块级去抖：列表页每行一个实例，翻页/筛选/刷新会重复挂载；同一账号
  // 短时间内已自动探测过则跳过，避免对上游形成探测风暴。
  const last = lastAutoProbeAt.get(props.account.id) ?? 0
  if (Date.now() - last < AUTO_PROBE_DEBOUNCE_MS) return
  lastAutoProbeAt.set(props.account.id, Date.now())
  handleProbe()
})

const extractErrorMessage = (e: unknown): string => {
  const err = e as {
    message?: string
    reason?: string
    response?: { data?: { message?: string; error?: string } }
  }
  return (
    err?.message ||
    err?.reason ||
    err?.response?.data?.message ||
    err?.response?.data?.error ||
    t('common.error')
  )
}

const truncatedError = computed(() => {
  if (!error.value) return ''
  return error.value.length > 80 ? `${error.value.slice(0, 80)}...` : error.value
})

const windowLabel = (window: string) => {
  if (window === 'weekly') return t('admin.accounts.cnProviders.windowWeekly')
  if (window === 'monthly_code') return t('admin.accounts.cnProviders.windowMonthlyCode')
  if (window === 'monthly' && props.account.platform === 'kimi') return t('admin.accounts.cnProviders.windowMonthlyTotal')
  if (window === 'monthly') return t('admin.accounts.cnProviders.windowMonthly')
  return t('admin.accounts.cnProviders.window5h')
}

const handleProbe = async () => {
  if (loading.value) return
  const generation = ++probeGeneration
  const accountID = props.account.id
  loading.value = true
  error.value = null
  try {
    const result = await adminAPI.cnProviders.queryQuota(accountID)
    if (generation !== probeGeneration) return
    // 失败时保留已渲染的快照条形图（仅显示错误行），成功才覆盖。
    if (result.success) {
      probeData.value = result
    } else {
      error.value = result.error || t('common.error')
    }
  } catch (e) {
    if (generation === probeGeneration) error.value = extractErrorMessage(e)
  } finally {
    if (generation === probeGeneration) loading.value = false
  }
}

watch(
  [
    () => props.account.id,
    () => props.account.platform,
    () => props.account.platform === 'stepfun' ? props.account.oauth_credential_owner : undefined,
    () => stepFunApiKey.value ? props.account.updated_at : undefined,
  ],
  () => {
    probeGeneration++
    probeData.value = null
    error.value = null
    loading.value = false
  }
)
</script>
