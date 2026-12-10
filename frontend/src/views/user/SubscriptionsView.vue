<template>
  <AppLayout appearance="user" workspace>
    <div class="workspace-page subscriptions-page">
      <header class="card workspace-fixed subscriptions-heading flex flex-wrap items-center justify-between gap-3 p-4" data-testid="subscriptions-heading">
        <div>
          <h2 class="text-[15px] font-semibold">{{ t('userSubscriptions.title') }}</h2>
          <p class="mt-0.5 text-xs surface-muted">{{ t('userSubscriptions.description') }}</p>
        </div>
      </header>
      <UserCardScroll :label="t('userSubscriptions.title')" :reset-key="currentPage" data-testid="subscriptions-activity">
      <header v-if="!loading" class="flex flex-wrap items-baseline justify-between gap-2 px-1">
        <h3 id="current-subscriptions-title" class="text-sm font-semibold">{{ t('userSubscriptions.currentTitle') }}</h3>
        <span v-if="currentSubscriptions.length" class="text-xs tabular-nums surface-muted">
          {{ t('userSubscriptions.count', { count: currentSubscriptions.length }) }} · {{ t('userSubscriptions.pageSize', { count: PAGE_SIZE }) }}
        </span>
      </header>

      <!-- Loading State -->
      <div v-if="loading" class="flex justify-center py-10">
        <div
          class="h-7 w-7 animate-spin rounded-full border-2 border-primary-500 border-t-transparent"
        ></div>
      </div>

      <!-- Empty State -->
      <div v-else-if="currentSubscriptions.length === 0" class="card workspace-shell p-8 text-center">
        <div
          class="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full surface-inset"
        >
          <Icon name="creditCard" size="lg" class="text-gray-400" />
        </div>
        <h4 class="mb-1.5 text-base font-semibold text-gray-900 dark:text-white">
          {{ t('userSubscriptions.noActiveSubscriptions') }}
        </h4>
        <p class="text-[13px] surface-muted">
          {{ t('userSubscriptions.noActiveSubscriptionsDesc') }}
        </p>
      </div>

      <!-- Subscriptions Grid -->
      <section v-else aria-labelledby="current-subscriptions-title" class="subscriptions-grid grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        <div
          v-for="subscription in pagedCurrentSubscriptions"
          :key="subscription.id"
          data-testid="subscription-card"
          class="glass-surface overflow-hidden border"
          :class="platformBorderClass(subscription.group?.platform || '')"
        >
          <!-- Header -->
          <div
            class="flex flex-col items-stretch gap-2.5 border-b border-[var(--surface-edge)] p-3.5"
          >
            <div class="flex min-w-0 flex-1 items-start gap-2.5">
              <div :class="['console-data-mark h-1.5 w-1.5 shrink-0 rounded-full', platformAccentDotClass(subscription.group?.platform || '')]" />
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-1.5">
                  <h3 class="break-words text-[13px] font-semibold text-gray-900 dark:text-white [overflow-wrap:anywhere]">
                    {{ subscription.group?.name || `Group #${subscription.group_id}` }}
                  </h3>
                  <span :class="['rounded-md border px-1.5 py-0.5 text-[11px] font-medium', platformBadgeClass(subscription.group?.platform || '')]">
                    {{ platformLabel(subscription.group?.platform || '') }}
                  </span>
                </div>
                <p v-if="subscription.group?.description" class="mt-0.5 break-words text-xs surface-muted [overflow-wrap:anywhere]">
                  {{ subscription.group.description }}
                </p>
                <div class="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] tabular-nums surface-muted">
                  <span>{{ t('payment.planCard.rate') }}: ×{{ subscription.group?.rate_multiplier ?? 1 }}</span>
                  <span v-if="subscriptionHasPeakRate(subscription)" class="text-amber-700 dark:text-amber-300">
                    {{ t('payment.planCard.peakRate') }}: {{ subscriptionPeakRateLabel(subscription) }}
                  </span>
                </div>
              </div>
            </div>
            <div class="flex shrink-0 flex-wrap items-center justify-between gap-2">
              <span
                :class="[
                  'rounded-md px-1.5 py-0.5 text-[11px] font-medium',
                  subscription.status === 'active'
                    ? 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                    : 'bg-red-100/[0.15] text-red-700 dark:bg-red-900/40 dark:text-red-300'
                ]"
              >
                {{ t(`userSubscriptions.status.${subscription.status}`) }}
              </span>
              <button
                v-if="subscription.status === 'active'"
                :class="['rounded-lg px-2.5 py-1 text-xs font-semibold text-white transition-colors', platformButtonClass(subscription.group?.platform || '')]"
                @click="router.push({ path: '/purchase', query: { tab: 'subscription', group: String(subscription.group_id) } })"
              >
                {{ t('payment.renewNow') }}
              </button>
            </div>
          </div>

          <!-- Usage Progress -->
          <div class="space-y-3 p-3.5">
            <!-- Expiration Info -->
            <div v-if="subscription.expires_at" class="flex items-start justify-between gap-2.5 text-xs">
              <span class="shrink-0 whitespace-nowrap surface-muted">{{
                t('userSubscriptions.expires')
              }}</span>
              <span class="min-w-0 text-right" :class="getExpirationClass(subscription.expires_at)">
                {{ formatExpirationDate(subscription.expires_at) }}
              </span>
            </div>
            <div v-else class="flex items-start justify-between gap-2.5 text-xs">
              <span class="shrink-0 whitespace-nowrap surface-muted">{{
                t('userSubscriptions.expires')
              }}</span>
              <span class="surface-muted">{{
                t('userSubscriptions.noExpiration')
              }}</span>
            </div>

            <!-- 5-hour rolling usage -->
            <div v-if="subscription.group?.five_hour_limit_usd" class="space-y-1.5">
              <div class="flex items-center justify-between">
                <span class="text-xs font-medium surface-muted">
                  {{ t('userSubscriptions.fiveHour') }}
                </span>
                <span class="text-xs tabular-nums surface-muted">
                  &#36;{{ (subscription.five_hour_usage_usd || 0).toFixed(2) }} / &#36;{{
                    subscription.group.five_hour_limit_usd.toFixed(2)
                  }}
                </span>
              </div>
              <div class="relative h-1.5 overflow-hidden rounded-full bg-gray-200 dark:bg-dark-600">
                <div
                  class="console-data-mark absolute inset-y-0 left-0 rounded-full transition-all duration-300"
                  :class="getProgressBarClass(subscription.five_hour_usage_usd, subscription.group.five_hour_limit_usd)"
                  :style="{ width: getProgressWidth(subscription.five_hour_usage_usd, subscription.group.five_hour_limit_usd) }"
                ></div>
              </div>
              <p v-if="subscription.five_hour_window_start" class="text-[11px] surface-muted">
                {{ t('userSubscriptions.resetIn', { time: formatResetTime(subscription.five_hour_window_start, 5) }) }}
              </p>
              <p v-else class="text-[11px] surface-muted">
                {{ t('userSubscriptions.windowNotActive') }}
              </p>
            </div>

            <!-- Daily Usage -->
            <div v-if="subscription.group?.daily_limit_usd" class="space-y-1.5">
              <div class="flex items-center justify-between">
                <span class="text-xs font-medium surface-muted">
                  {{ t('userSubscriptions.daily') }}
                </span>
                <span class="text-xs tabular-nums surface-muted">
                  ${{ (subscription.daily_usage_usd || 0).toFixed(2) }} / ${{
                    subscription.group.daily_limit_usd.toFixed(2)
                  }}
                </span>
              </div>
              <div class="relative h-1.5 overflow-hidden rounded-full bg-gray-200 dark:bg-dark-600">
                <div
                  class="console-data-mark absolute inset-y-0 left-0 rounded-full transition-all duration-300"
                  :class="
                    getProgressBarClass(
                      subscription.daily_usage_usd,
                      subscription.group.daily_limit_usd
                    )
                  "
                  :style="{
                    width: getProgressWidth(
                      subscription.daily_usage_usd,
                      subscription.group.daily_limit_usd
                    )
                  }"
                ></div>
              </div>
              <p
                v-if="subscription.daily_window_start"
                class="text-[11px] surface-muted"
              >
                {{ formatDailyUsageWindow(subscription) }}
              </p>
            </div>

            <!-- Weekly Usage -->
            <div v-if="subscription.group?.weekly_limit_usd" class="space-y-1.5">
              <div class="flex items-center justify-between">
                <span class="text-xs font-medium surface-muted">
                  {{ t('userSubscriptions.weekly') }}
                </span>
                <span class="text-xs tabular-nums surface-muted">
                  ${{ (subscription.weekly_usage_usd || 0).toFixed(2) }} / ${{
                    subscription.group.weekly_limit_usd.toFixed(2)
                  }}
                </span>
              </div>
              <div class="relative h-1.5 overflow-hidden rounded-full bg-gray-200 dark:bg-dark-600">
                <div
                  class="console-data-mark absolute inset-y-0 left-0 rounded-full transition-all duration-300"
                  :class="
                    getProgressBarClass(
                      subscription.weekly_usage_usd,
                      subscription.group.weekly_limit_usd
                    )
                  "
                  :style="{
                    width: getProgressWidth(
                      subscription.weekly_usage_usd,
                      subscription.group.weekly_limit_usd
                    )
                  }"
                ></div>
              </div>
              <p
                v-if="subscription.weekly_window_start"
                class="text-[11px] surface-muted"
              >
                {{
                  t('userSubscriptions.resetIn', {
                    time: formatResetTime(subscription.weekly_window_start, 168)
                  })
                }}
              </p>
            </div>

            <!-- Monthly Usage -->
            <div v-if="subscription.group?.monthly_limit_usd" class="space-y-1.5">
              <div class="flex items-center justify-between">
                <span class="text-xs font-medium surface-muted">
                  {{ t('userSubscriptions.monthly') }}
                </span>
                <span class="text-xs tabular-nums surface-muted">
                  ${{ (subscription.monthly_usage_usd || 0).toFixed(2) }} / ${{
                    subscription.group.monthly_limit_usd.toFixed(2)
                  }}
                </span>
              </div>
              <div class="relative h-1.5 overflow-hidden rounded-full bg-gray-200 dark:bg-dark-600">
                <div
                  class="console-data-mark absolute inset-y-0 left-0 rounded-full transition-all duration-300"
                  :class="
                    getProgressBarClass(
                      subscription.monthly_usage_usd,
                      subscription.group.monthly_limit_usd
                    )
                  "
                  :style="{
                    width: getProgressWidth(
                      subscription.monthly_usage_usd,
                      subscription.group.monthly_limit_usd
                    )
                  }"
                ></div>
              </div>
              <p
                v-if="subscription.monthly_window_start"
                class="text-[11px] surface-muted"
              >
                {{
                  t('userSubscriptions.resetIn', {
                    time: formatResetTime(subscription.monthly_window_start, 720)
                  })
                }}
              </p>
            </div>

            <!-- No limits configured - Unlimited badge -->
            <div
              v-if="
                !subscription.group?.daily_limit_usd &&
                !subscription.group?.weekly_limit_usd &&
                !subscription.group?.monthly_limit_usd &&
                !subscription.group?.five_hour_limit_usd
              "
              class="surface-subcard flex items-center justify-center bg-gradient-to-r from-emerald-50/70 to-teal-50/70 py-4 dark:from-emerald-900/20 dark:to-teal-900/20"
            >
              <div class="flex items-center gap-2.5">
                <span class="text-3xl text-emerald-600 dark:text-emerald-400">∞</span>
                <div>
                  <p class="text-[13px] font-medium text-emerald-700 dark:text-emerald-300">
                    {{ t('userSubscriptions.unlimited') }}
                  </p>
                  <p class="text-[11px] text-emerald-600/70 dark:text-emerald-400/70">
                    {{ t('userSubscriptions.unlimitedDesc') }}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section
        v-if="!loading && historicalSubscriptions.length"
        class="card workspace-shell space-y-2 p-3"
        aria-labelledby="subscription-history-title"
        data-testid="subscription-history"
      >
        <header class="flex flex-wrap items-baseline justify-between gap-2 px-1">
          <h3 id="subscription-history-title" class="text-sm font-semibold">{{ t('userSubscriptions.historyTitle') }}</h3>
          <span class="text-xs tabular-nums surface-muted">
            {{ t('userSubscriptions.count', { count: historicalSubscriptions.length }) }}
          </span>
        </header>
        <DataTable :columns="historyColumns" :data="pagedHistoricalSubscriptions" :sticky-first-column="false">
          <template #cell-name="{ row }">
            <span class="font-medium [overflow-wrap:anywhere]">{{ row.group?.name || `Group #${row.group_id}` }}</span>
          </template>
          <template #cell-platform="{ row }">
            <span class="badge border" :class="platformBadgeClass(row.group?.platform || '')">
              {{ platformLabel(row.group?.platform || '') }}
            </span>
          </template>
          <template #cell-status>
            <span class="badge badge-gray">{{ t('userSubscriptions.status.expired') }}</span>
          </template>
          <template #cell-expires_at="{ row }">
            <time v-if="row.expires_at" class="tabular-nums surface-muted" :datetime="row.expires_at">
              {{ formatDateTimeToMinute(row.expires_at) }}
            </time>
            <span v-else class="surface-muted">–</span>
          </template>
        </DataTable>
        <Pagination
          v-if="historicalSubscriptions.length > PAGE_SIZE"
          :total="historicalSubscriptions.length"
          :page="historyPage"
          :page-size="PAGE_SIZE"
          :show-page-size-selector="false"
          embedded
          @update:page="historyPage = $event"
        />
      </section>
      </UserCardScroll>
      <Pagination
        v-if="!loading && currentSubscriptions.length"
        class="subscriptions-pagination workspace-fixed"
        :total="currentSubscriptions.length"
        :page="currentPage"
        :page-size="PAGE_SIZE"
        :show-page-size-selector="false"
        @update:page="currentPage = $event"
      />
      <footer v-else-if="loading || !historicalSubscriptions.length" class="card workspace-fixed subscriptions-pagination p-3.5 text-xs surface-muted">
        {{ loading ? t('common.loading') : t('userSubscriptions.count', { count: 0 }) }}
      </footer>
    </div>
  </AppLayout>
</template>

<script setup lang="ts">
import { useLocaleRefresh } from '@/utils/localeRefresh'
import { computed, ref, onMounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { useAppStore } from '@/stores/app'
import subscriptionsAPI from '@/api/subscriptions'
import type { UserSubscription } from '@/types'
import AppLayout from '@/components/layout/AppLayout.vue'
import DataTable from '@/components/common/DataTable.vue'
import Pagination from '@/components/common/Pagination.vue'
import UserCardScroll from '@/components/user/UserCardScroll.vue'
import Icon from '@/components/icons/Icon.vue'
import { formatDateTimeToMinute } from '@/utils/format'
import { hasPeakRate, formatPeakRateWindow, serverTimezoneLabel } from '@/utils/peak-rate'
import { platformBorderClass, platformBadgeClass, platformButtonClass, platformLabel } from '@/utils/platformColors'
import {
  getExpirationDateRelation,
  getRemainingDurationParts,
  isOneTimeDailyQuota,
  type RemainingDurationParts
} from '@/utils/subscriptionQuota'

function platformAccentDotClass(p: string): string {
  switch (p) {
    case 'anthropic': return 'bg-orange-500'
    case 'openai': return 'bg-emerald-500'
    case 'antigravity': return 'bg-purple-500'
    case 'gemini': return 'bg-blue-500'
    default: return 'bg-gray-400'
  }
}

const { t } = useI18n()
const router = useRouter()
const appStore = useAppStore()

const subscriptions = ref<UserSubscription[]>([])
const loading = ref(true)
const PAGE_SIZE = 9
const currentPage = ref(1)
const historyPage = ref(1)
const currentSubscriptions = computed(() => subscriptions.value.filter(subscription => subscription.status !== 'expired'))
const historicalSubscriptions = computed(() => subscriptions.value
  .filter(subscription => subscription.status === 'expired')
  .sort((a, b) => expirationTimestamp(b.expires_at) - expirationTimestamp(a.expires_at)))
const pagedCurrentSubscriptions = computed(() => currentSubscriptions.value.slice((currentPage.value - 1) * PAGE_SIZE, currentPage.value * PAGE_SIZE))
const pagedHistoricalSubscriptions = computed(() => historicalSubscriptions.value.slice((historyPage.value - 1) * PAGE_SIZE, historyPage.value * PAGE_SIZE))
const historyColumns = computed(() => [
  { key: 'name', label: t('userSubscriptions.subscriptionName') },
  { key: 'platform', label: t('userSubscriptions.platform') },
  { key: 'status', label: t('common.status') },
  { key: 'expires_at', label: t('userSubscriptions.expires') }
])
watch([() => currentSubscriptions.value.length, () => historicalSubscriptions.value.length], ([currentCount, historyCount]) => {
  currentPage.value = Math.min(currentPage.value, Math.max(1, Math.ceil(currentCount / PAGE_SIZE)))
  historyPage.value = Math.min(historyPage.value, Math.max(1, Math.ceil(historyCount / PAGE_SIZE)))
})

function expirationTimestamp(expiresAt: string | null): number {
  const timestamp = Date.parse(expiresAt ?? '')
  return Number.isNaN(timestamp) ? Number.MIN_SAFE_INTEGER : timestamp
}

function subscriptionHasPeakRate(subscription: UserSubscription): boolean {
  return hasPeakRate(subscription.group)
}

function subscriptionPeakRateLabel(subscription: UserSubscription): string {
  return formatPeakRateWindow(subscription.group, serverTimezoneLabel(appStore.cachedPublicSettings?.server_utc_offset))
}

let subscriptionRequest = 0
async function loadSubscriptions() {
  const request = ++subscriptionRequest
  try {
    loading.value = true
    const result = await subscriptionsAPI.getMySubscriptions()
    if (request === subscriptionRequest) subscriptions.value = result
  } catch (error) {
    console.error('Failed to load subscriptions:', error)
    appStore.showError(t('userSubscriptions.failedToLoad'))
  } finally {
    if (request === subscriptionRequest) loading.value = false
  }
}

function getProgressWidth(used: number | undefined, limit: number | null | undefined): string {
  if (!limit || limit === 0) return '0%'
  const percentage = Math.min(((used || 0) / limit) * 100, 100)
  return `${percentage}%`
}

function getProgressBarClass(used: number | undefined, limit: number | null | undefined): string {
  if (!limit || limit === 0) return 'bg-gray-400'
  const percentage = ((used || 0) / limit) * 100
  if (percentage >= 90) return 'bg-red-500'
  if (percentage >= 70) return 'bg-orange-500'
  return 'bg-green-500'
}

function formatExpirationDate(expiresAt: string): string {
  const now = new Date()
  const expires = new Date(expiresAt)
  const diff = expires.getTime() - now.getTime()
  const days = Math.ceil(diff / (1000 * 60 * 60 * 24))
  const relation = getExpirationDateRelation(expires, now)

  if (relation === null) return ''

  if (relation === 'expired') {
    return t('userSubscriptions.status.expired')
  }

  const dateStr = formatDateTimeToMinute(expires)

  if (relation === 'today') {
    return `${dateStr} (${t('common.today')})`
  }
  if (relation === 'tomorrow') {
    return `${dateStr} (${t('common.tomorrow')})`
  }

  return t('userSubscriptions.daysRemaining', { days }) + ` (${dateStr})`
}

function getExpirationClass(expiresAt: string): string {
  const now = new Date()
  const expires = new Date(expiresAt)
  const diff = expires.getTime() - now.getTime()
  const days = Math.ceil(diff / (1000 * 60 * 60 * 24))

  if (diff <= 0) return 'text-red-600 dark:text-red-400 font-medium'
  if (days <= 3) return 'text-red-600 dark:text-red-400'
  if (days <= 7) return 'text-orange-600 dark:text-orange-400'
  return 'surface-muted'
}

function formatDurationParts(parts: RemainingDurationParts): string {
  if (parts.days > 0) {
    return `${parts.days}d ${parts.hours}h`
  }

  if (parts.hours > 0) {
    return `${parts.hours}h ${parts.minutes}m`
  }

  return `${parts.minutes}m`
}

function formatDailyUsageWindow(subscription: UserSubscription): string {
  if (isOneTimeDailyQuota(subscription) && subscription.expires_at) {
    const parts = getRemainingDurationParts(subscription.expires_at)
    if (!parts) return t('userSubscriptions.windowNotActive')
    return t('userSubscriptions.quotaEndsIn', { time: formatDurationParts(parts) })
  }

  return t('userSubscriptions.resetIn', {
    time: formatResetTime(subscription.daily_window_start, 24)
  })
}

function formatResetTime(windowStart: string | null, windowHours: number): string {
  if (!windowStart) return t('userSubscriptions.windowNotActive')

  const start = new Date(windowStart)
  const end = new Date(start.getTime() + windowHours * 60 * 60 * 1000)
  const parts = getRemainingDurationParts(end)

  return parts ? formatDurationParts(parts) : t('userSubscriptions.windowNotActive')
}

onMounted(() => {
  loadSubscriptions()
})
useLocaleRefresh(loadSubscriptions)
</script>

<style scoped>
.subscriptions-page > :is(.subscriptions-heading, .subscriptions-pagination) {
  flex: none;
}
.subscriptions-grid { grid-auto-rows: max-content; align-content: start; }
.subscriptions-grid > .glass-surface { min-width: 0; border-radius: var(--surface-radius) !important; }
</style>
