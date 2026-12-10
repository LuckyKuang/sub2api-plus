<template>
  <AppLayout appearance="user" workspace>
    <div class="workspace-page redeem-workspace">
      <div class="redeem-top-row workspace-fixed">
        <!-- Current Balance Card -->
        <div class="card redeem-balance-card overflow-hidden">
          <div class="redeem-balance">
            <div
              class="mb-4 inline-flex h-16 w-16 items-center justify-center rounded-lg surface-inset"
            >
              <Icon name="creditCard" size="xl" class="text-primary-600 dark:text-primary-400" />
            </div>
            <p class="text-sm font-medium surface-muted">{{ t('redeem.currentBalance') }}</p>
            <p class="mt-2 text-4xl font-bold tabular-nums">
              ${{ user?.balance?.toFixed(2) || '0.00' }}
            </p>
            <p class="mt-2 text-sm tabular-nums surface-muted">
              {{ t('redeem.concurrency') }}: {{ user?.concurrency || 0 }} {{ t('redeem.requests') }}
            </p>
            <!-- 分组余额：按分组汇总的可用金额与各批次期限 -->
            <div v-if="groupBalances.length > 0" class="redeem-group-balances space-y-2 text-left">
              <p class="text-sm font-medium surface-muted">{{ t('redeem.groupBalances') }}</p>
              <div
                v-for="summary in groupBalances"
                :key="summary.group_id"
                class="rounded-lg surface-inset p-3"
              >
                <div class="flex items-baseline justify-between gap-3">
                  <span class="text-sm font-medium">{{ summary.group_name }}</span>
                  <span class="text-sm font-semibold tabular-nums"
                    >${{ summary.available_balance.toFixed(2) }}</span
                  >
                </div>
                <p
                  v-for="(batch, index) in summary.grants"
                  :key="index"
                  class="mt-1 text-xs tabular-nums surface-muted"
                >
                  ${{ batch.available_balance.toFixed(2) }} ·
                  {{
                    batch.expires_at
                      ? formatDateTime(batch.expires_at)
                      : t('redeem.permanentBalance')
                  }}
                </p>
              </div>
            </div>
          </div>
        </div>

        <!-- Redeem Form -->
        <div class="card redeem-form-card">
          <div class="p-6">
            <form v-support-readonly @submit.prevent="handleRedeem" class="space-y-5">
              <div>
                <label for="code" class="input-label">
                  {{ t('redeem.redeemCodeLabel') }}
                </label>
                <div class="relative mt-1">
                  <div class="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4">
                    <Icon name="gift" size="md" class="surface-muted" />
                  </div>
                  <input
                    id="code"
                    v-model="redeemCode"
                    type="text"
                    required
                    :placeholder="t('redeem.redeemCodePlaceholder')"
                    :disabled="submitting"
                    class="input w-full py-3 pl-12 text-lg"
                  />
                </div>
                <p class="input-hint">
                  {{ t('redeem.redeemCodeHint') }}
                </p>
              </div>

              <button
                type="submit"
                :disabled="!redeemCode || submitting"
                class="btn btn-primary w-full py-3"
              >
                <svg
                  v-if="submitting"
                  class="-ml-1 mr-2 h-5 w-5 animate-spin"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <circle
                    class="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    stroke-width="4"
                  ></circle>
                  <path
                    class="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  ></path>
                </svg>
                <Icon v-else name="checkCircle" size="md" class="mr-2" />
                {{ submitting ? t('redeem.redeeming') : t('redeem.redeemButton') }}
              </button>
            </form>
          </div>
        </div>

      </div>

      <!-- Success Message -->
      <transition name="fade">
        <div
          v-if="redeemResult"
          class="card workspace-fixed redeem-feedback border-emerald-200 bg-emerald-50/[0.15] dark:border-emerald-800/50 dark:bg-emerald-900/20"
        >
          <div class="p-6">
            <div class="flex items-start gap-4">
              <div
                class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-emerald-100/[0.15] dark:bg-emerald-900/30"
              >
                <Icon name="checkCircle" size="md" class="text-emerald-600 dark:text-emerald-400" />
              </div>
              <div class="flex-1">
                <h3 class="text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                  {{ t('redeem.redeemSuccess') }}
                </h3>
                <div class="mt-2 text-sm text-emerald-700 dark:text-emerald-400">
                  <p>{{ redeemResult.message }}</p>
                  <div class="mt-3 space-y-1">
                    <p v-if="redeemResult.type === 'balance'" class="font-medium">
                      {{ t('redeem.added') }}: ${{ redeemResult.value.toFixed(2) }}
                    </p>
                    <p v-else-if="redeemResult.type === 'concurrency'" class="font-medium">
                      {{ t('redeem.added') }}: {{ redeemResult.value }}
                      {{ t('redeem.concurrentRequests') }}
                    </p>
                    <p v-else-if="redeemResult.type === 'group_balance'" class="font-medium">
                      {{ t('redeem.groupBalanceAdded') }}: ${{ redeemResult.value.toFixed(2) }}
                      <span v-if="redeemResult.group"> - {{ redeemResult.group.name }}</span>
                      <span class="block">
                        {{ t('redeem.balanceExpiresAt') }}:
                        {{
                          redeemResult.balance_expires_at
                            ? formatDateTime(redeemResult.balance_expires_at)
                            : t('redeem.permanentBalance')
                        }}
                      </span>
                    </p>
                    <p v-else-if="redeemResult.type === 'subscription'" class="font-medium">
                      {{ t('redeem.subscriptionAssigned') }}
                      <span v-if="redeemResult.group_name"> - {{ redeemResult.group_name }}</span>
                      <span v-if="redeemResult.validity_days">
                        ({{
                          t('redeem.subscriptionDays', { days: redeemResult.validity_days })
                        }})</span
                      >
                    </p>
                    <p v-if="redeemResult.new_balance !== undefined">
                      {{ t('redeem.newBalance') }}:
                      <span class="font-semibold">${{ redeemResult.new_balance.toFixed(2) }}</span>
                    </p>
                    <p v-if="redeemResult.new_concurrency !== undefined">
                      {{ t('redeem.newConcurrency') }}:
                      <span class="font-semibold"
                        >{{ redeemResult.new_concurrency }} {{ t('redeem.requests') }}</span
                      >
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </transition>

      <!-- Error Message -->
      <transition name="fade">
        <div
          v-if="errorMessage"
          class="card workspace-fixed redeem-feedback border-red-200 bg-red-50/[0.15] dark:border-red-800/50 dark:bg-red-900/20"
        >
          <div class="p-6">
            <div class="flex items-start gap-4">
              <div
                class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-red-100/[0.15] dark:bg-red-900/30"
              >
                <Icon
                  name="exclamationCircle"
                  size="md"
                  class="text-red-600 dark:text-red-400"
                />
              </div>
              <div class="flex-1">
                <h3 class="text-sm font-semibold text-red-800 dark:text-red-300">
                  {{ t('redeem.redeemFailed') }}
                </h3>
                <p class="mt-2 text-sm text-red-700 dark:text-red-400">
                  {{ errorMessage }}
                </p>
              </div>
            </div>
          </div>
        </div>
      </transition>

      <section class="workspace-fixed redeem-guidance" :aria-label="t('redeem.aboutCodes')">
        <h3 class="mb-3 text-sm font-semibold">{{ t('redeem.aboutCodes') }}</h3>
        <ul class="redeem-guide-grid">
          <li v-for="(rule, index) in redeemRules" :key="rule.body" class="card redeem-guide-card">
            <div class="redeem-guide-top">
              <span class="redeem-guide-icon"><Icon :name="rule.icon" size="md" /></span>
              <span class="redeem-guide-step">{{ String(index + 1).padStart(2, '0') }}</span>
            </div>
            <h4 class="text-sm font-semibold">{{ t(rule.title) }}</h4>
            <p class="text-[13px] leading-relaxed surface-muted">
              {{ t(rule.body) }}
              <span v-if="index === 2 && contactInfo" class="ml-1.5 inline-flex rounded-md surface-inset px-2 py-0.5 text-xs font-medium">{{ contactInfo }}</span>
            </p>
          </li>
        </ul>
      </section>

      <!-- Recent Activity -->
      <div class="card workspace-table-card redeem-history-card">
        <div class="border-b border-[var(--surface-edge)] px-6 py-4">
          <h2 class="text-lg font-semibold text-gray-900 dark:text-white">
            {{ t('redeem.recentActivity') }}
          </h2>
        </div>
        <div ref="historyViewport" class="redeem-history workspace-table-viewport p-6">
          <!-- Loading State -->
          <div v-if="loadingHistory" class="flex items-center justify-center py-8">
            <svg class="h-6 w-6 animate-spin text-primary-500" fill="none" viewBox="0 0 24 24">
              <circle
                class="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                stroke-width="4"
              ></circle>
              <path
                class="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
              ></path>
            </svg>
          </div>

          <!-- History List -->
          <div v-else-if="history.length > 0" class="space-y-3">
            <div
              v-for="item in history"
              :key="item.id"
              class="surface-subcard flex flex-wrap items-center justify-between gap-3 p-4"
            >
              <div class="flex items-center gap-4">
                <div
                  :class="[
                    'flex h-10 w-10 items-center justify-center rounded-lg',
                    isBalanceType(item.type)
                      ? item.value >= 0
                        ? 'bg-emerald-100/[0.15] dark:bg-emerald-900/30'
                        : 'bg-red-100/[0.15] dark:bg-red-900/30'
                      : isSubscriptionType(item.type)
                        ? 'bg-purple-100/[0.15] dark:bg-purple-900/30'
                        : item.value >= 0
                          ? 'bg-blue-100/[0.15] dark:bg-blue-900/30'
                          : 'bg-orange-100/[0.15] dark:bg-orange-900/30'
                  ]"
                >
                  <!-- 余额类型图标 -->
                  <Icon
                    v-if="isBalanceType(item.type)"
                    name="dollar"
                    size="md"
                    :class="
                      item.value >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    "
                  />
                  <!-- 订阅类型图标 -->
                  <Icon
                    v-else-if="isSubscriptionType(item.type)"
                    name="badge"
                    size="md"
                    class="text-purple-600 dark:text-purple-400"
                  />
                  <!-- 并发类型图标 -->
                  <Icon
                    v-else
                    name="bolt"
                    size="md"
                    :class="
                      item.value >= 0
                        ? 'text-blue-600 dark:text-blue-400'
                        : 'text-orange-600 dark:text-orange-400'
                    "
                  />
                </div>
                <div>
                  <p class="text-sm font-medium text-gray-900 dark:text-white">
                    {{ getHistoryItemTitle(item) }}
                  </p>
                  <p class="text-xs surface-muted">
                    {{ formatDateTime(item.used_at) }}
                  </p>
                  <p v-if="item.type === 'group_balance'" class="text-xs surface-muted">
                    <span v-if="item.group"> {{ item.group.name }} · </span>
                    {{ t('redeem.balanceExpiresAt') }}:
                    {{
                      item.balance_expires_at
                        ? formatDateTime(item.balance_expires_at)
                        : t('redeem.permanentBalance')
                    }}
                  </p>
                </div>
              </div>
              <div class="text-right">
                <p
                  :class="[
                    'text-sm font-semibold tabular-nums',
                    isBalanceType(item.type)
                      ? item.value >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                      : isSubscriptionType(item.type)
                        ? 'text-purple-600 dark:text-purple-400'
                        : item.value >= 0
                          ? 'text-blue-600 dark:text-blue-400'
                          : 'text-orange-600 dark:text-orange-400'
                  ]"
                >
                  {{ formatHistoryValue(item) }}
                </p>
                <p
                  v-if="!isAdminAdjustment(item.type)"
                  class="font-mono text-xs surface-muted"
                >
                  {{ item.code.slice(0, 8) }}...
                </p>
                <p v-else class="text-xs surface-muted">
                  {{ t('redeem.adminAdjustment') }}
                </p>
                <!-- Display notes for admin adjustments -->
                <p
                  v-if="item.notes"
                  class="mt-1 text-xs italic max-w-[200px] truncate surface-muted"
                  :title="item.notes"
                >
                  {{ item.notes }}
                </p>
              </div>
            </div>
          </div>

          <!-- Empty State -->
          <div v-else class="empty-state py-8">
            <div
              class="mb-4 flex h-16 w-16 items-center justify-center rounded-lg surface-inset"
            >
              <Icon name="clock" size="xl" class="surface-muted" />
            </div>
            <p class="text-sm surface-muted">
              {{ t('redeem.historyWillAppear') }}
            </p>
          </div>
        </div>
      </div>

      <Pagination
        class="workspace-fixed redeem-history-pagination"
        :total="historyTotal"
        :page="historyPage"
        :page-size="historyPageSize"
        :disabled="loadingHistory || submitting"
        @update:page="fetchHistory"
        @update:page-size="changeHistoryPageSize"
      />
    </div>
  </AppLayout>
</template>

<script setup lang="ts">
import Pagination from '@/components/common/Pagination.vue'
import { useLocaleRefresh } from '@/utils/localeRefresh'
import { supportReadonly as vSupportReadonly } from '@/directives/supportReadonly'
import { ref, computed, onMounted, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import { useUserView as useAuthStore } from '@/composables/useUserView'
import { useAppStore } from '@/stores/app'
import { useSubscriptionStore } from '@/stores/subscriptions'
import { redeemAPI, authAPI, type RedeemHistoryItem, type GroupBalanceSummary } from '@/api'
import AppLayout from '@/components/layout/AppLayout.vue'
import Icon from '@/components/icons/Icon.vue'
import { formatDateTime } from '@/utils/format'
import { extractI18nErrorMessage } from '@/utils/apiError'

const { t } = useI18n()
const authStore = useAuthStore()
const appStore = useAppStore()
const subscriptionStore = useSubscriptionStore()

const user = computed(() => authStore.user)

const redeemCode = ref('')
const submitting = ref(false)
const redeemResult = ref<{
  message: string
  type: string
  value: number
  new_balance?: number
  new_concurrency?: number
  group_name?: string
  validity_days?: number
  balance_expires_at?: string | null
  group?: {
    id: number
    name: string
  }
} | null>(null)

// 分组余额：按分组汇总的可用金额与各批次期限
const groupBalances = ref<GroupBalanceSummary[]>([])
const errorMessage = ref('')

// History data
const history = ref<RedeemHistoryItem[]>([])
const loadingHistory = ref(false)
const historyPage = ref(1)
const historyPageSize = ref(20)
const historyTotal = ref(0)
let historyRequest = 0
let loadedHistoryPageSize = 20
const contactInfo = ref('')
const historyViewport = ref<HTMLElement | null>(null)
const redeemRules = [
  { title: 'redeem.ruleTitles.once', body: 'redeem.codeRule1', icon: 'shield' },
  { title: 'redeem.ruleTitles.benefits', body: 'redeem.codeRule2', icon: 'gift' },
  { title: 'redeem.ruleTitles.support', body: 'redeem.codeRule3', icon: 'chat' },
  { title: 'redeem.ruleTitles.instant', body: 'redeem.codeRule4', icon: 'checkCircle' },
] as const

// Helper functions for history display
const isBalanceType = (type: string) => {
  return type === 'balance' || type === 'admin_balance' || type === 'group_balance'
}

const isSubscriptionType = (type: string) => {
  return type === 'subscription'
}

const isAdminAdjustment = (type: string) => {
  return type === 'admin_balance' || type === 'admin_concurrency'
}

const getHistoryItemTitle = (item: RedeemHistoryItem) => {
  if (item.type === 'balance') {
    return t('redeem.balanceAddedRedeem')
  } else if (item.type === 'group_balance') {
    return t('redeem.groupBalanceAdded')
  } else if (item.type === 'admin_balance') {
    return item.value >= 0 ? t('redeem.balanceAddedAdmin') : t('redeem.balanceDeductedAdmin')
  } else if (item.type === 'concurrency') {
    return t('redeem.concurrencyAddedRedeem')
  } else if (item.type === 'admin_concurrency') {
    return item.value >= 0 ? t('redeem.concurrencyAddedAdmin') : t('redeem.concurrencyReducedAdmin')
  } else if (item.type === 'subscription') {
    return t('redeem.subscriptionAssigned')
  }
  return t('common.unknown')
}

const formatHistoryValue = (item: RedeemHistoryItem) => {
  if (isBalanceType(item.type)) {
    const sign = item.value >= 0 ? '+' : ''
    return `${sign}$${item.value.toFixed(2)}`
  } else if (isSubscriptionType(item.type)) {
    // 订阅类型显示有效天数和分组名称
    const days = item.validity_days || Math.round(item.value)
    const groupName = item.group?.name || ''
    return groupName ? `${days}${t('redeem.days')} - ${groupName}` : `${days}${t('redeem.days')}`
  } else {
    const sign = item.value >= 0 ? '+' : ''
    return `${sign}${item.value} ${t('redeem.requests')}`
  }
}

const fetchHistory = async (page = 1) => {
  const request = ++historyRequest
  const pageSize = historyPageSize.value
  loadingHistory.value = true
  try {
    const result = await redeemAPI.getHistory(page, pageSize)
    if (request !== historyRequest) return
    history.value = result.items
    historyTotal.value = result.total
    historyPage.value = page
    historyPageSize.value = pageSize
    loadedHistoryPageSize = pageSize
    await nextTick()
    if (request === historyRequest && historyViewport.value) historyViewport.value.scrollTop = 0
  } catch (error) {
    if (request !== historyRequest) return
    historyPageSize.value = loadedHistoryPageSize
    appStore.showError(t('redeem.historyLoadFailed'))
    console.error('Failed to fetch history:', error)
  } finally {
    if (request === historyRequest) loadingHistory.value = false
  }
}

const changeHistoryPageSize = (pageSize: number) => {
  historyPageSize.value = pageSize
  void fetchHistory(1)
}

// 兑换成功后刷新分组余额视图，失败不影响兑换结果展示。
const fetchGroupBalances = async () => {
  try {
    groupBalances.value = await redeemAPI.getGroupBalances()
  } catch (error) {
    console.error('Failed to load group balances:', error)
  }
}

const handleRedeem = async () => {
  if (!redeemCode.value.trim()) {
    appStore.showError(t('redeem.pleaseEnterCode'))
    return
  }

  submitting.value = true
  errorMessage.value = ''
  redeemResult.value = null

  try {
    const result = await redeemAPI.redeem(redeemCode.value.trim())

    redeemResult.value = result

    // Refresh user data to get updated balance/concurrency
    try {
      await authStore.refreshUser()
    } catch (error) {
      console.error('Failed to refresh user after redeem:', error)
      appStore.showWarning(t('redeem.userRefreshFailed'))
    }

    // If subscription type, immediately refresh subscription status
    if (result.type === 'subscription') {
      try {
        await subscriptionStore.fetchActiveSubscriptions(true) // force refresh
      } catch (error) {
        console.error('Failed to refresh subscriptions after redeem:', error)
        appStore.showWarning(t('redeem.subscriptionRefreshFailed'))
      }
    }

    // Clear the input
    redeemCode.value = ''

    // Refresh history and group balances
    await fetchHistory()
    await fetchGroupBalances()

    // Show success toast
    appStore.showSuccess(t('redeem.codeRedeemSuccess'))
  } catch (error: any) {
    // A network failure or timeout cannot tell us whether the server committed
    // the redemption, so never claim it failed outright.
    if (error?.status === 0) {
      errorMessage.value = t('redeem.uncertainResult')
      // An unknown outcome is not a confirmed failure. Do not claim it failed.
      appStore.showWarning(t('redeem.uncertainResult'))
    } else {
      errorMessage.value = extractI18nErrorMessage(error, t, 'redeem.errors', t('redeem.failedToRedeem'))
      appStore.showError(t('redeem.redeemFailed'))
    }
  } finally {
    submitting.value = false
  }
}

onMounted(async () => {
  fetchHistory()
  fetchGroupBalances()
  try {
    const settings = await authAPI.getPublicSettings()
    contactInfo.value = settings.contact_info || ''
  } catch (error) {
    console.error('Failed to load contact info:', error)
  }
})
useLocaleRefresh(() => fetchHistory(historyPage.value))
</script>

<style scoped>
@media (min-width: 1024px) {
  .redeem-workspace {
    width: 100%;
    max-width: 1120px;
    margin-inline: auto;
  }
}
.redeem-top-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: stretch; }
.redeem-top-row > .card { min-width: 0; border-radius: var(--surface-radius); }
.redeem-balance { display: grid; grid-template-columns: 64px minmax(0, 1fr); column-gap: 20px; align-content: center; height: 100%; min-height: 200px; padding: 22px 24px; color: var(--surface-text); }
.redeem-balance > div { grid-row: 1 / 4; align-self: center; margin: 0; }
.redeem-balance > p { grid-column: 2; margin: 4px 0; }
.redeem-group-balances { grid-column: 1 / -1; margin-top: 12px; }
.redeem-form-card { display: flex; align-items: center; }
.redeem-form-card > div { width: 100%; padding: 24px 28px; }
.redeem-guide-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.redeem-guide-card { display: flex; flex-direction: column; gap: 10px; min-width: 0; padding: 16px 18px; }
.redeem-guide-top { display: flex; align-items: center; justify-content: space-between; }
.redeem-guide-icon { display: inline-flex; align-items: center; justify-content: center; width: 38px; height: 38px; border-radius: var(--surface-radius-control); background: var(--surface-soft); color: var(--console-accent-readable); }
.redeem-guide-step { color: var(--surface-muted); opacity: .65; font: 500 12px/1.5 ui-monospace, monospace; }
.redeem-history-card { min-height: 0; border-radius: var(--surface-radius); overflow: hidden; }
.redeem-history { padding: 16px 20px; border-radius: 0 0 var(--surface-radius) var(--surface-radius); }
.redeem-feedback { max-height: 200px; overflow: auto; }
@media (max-width: 1023px) {
  .redeem-top-row { grid-template-columns: 1fr; }
  .redeem-guide-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 639px) {
  .redeem-guide-grid { grid-template-columns: 1fr; }
}
.fade-enter-active, .fade-leave-active { transition: all .3s ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; transform: translateY(-8px); }
</style>
