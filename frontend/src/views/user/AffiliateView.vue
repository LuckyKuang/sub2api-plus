<template>
  <AppLayout appearance="user" workspace>
    <div class="workspace-page affiliate-workspace">
      <div v-if="loading" class="flex justify-center py-12">
        <div class="h-8 w-8 animate-spin rounded-full border-2 border-primary-500 border-t-transparent"></div>
      </div>

      <template v-else-if="detail">
        <div class="affiliate-stats workspace-fixed grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div class="card p-5">
            <p class="flex items-center gap-1.5 text-sm surface-muted">
              <Icon name="dollar" size="sm" class="text-primary-500" />
              {{ t('affiliate.stats.rebateRate') }}
            </p>
            <p class="mt-2 text-2xl font-semibold tabular-nums text-primary-600 dark:text-primary-400">
              {{ formattedRebateRate }}<span class="ml-0.5 text-base font-medium">%</span>
            </p>
            <p class="mt-1 text-xs surface-muted">{{ t('affiliate.stats.rebateRateHint') }}</p>
          </div>
          <div class="card affiliate-counts flex flex-wrap content-start gap-3 p-5">
            <div class="flex flex-1 flex-col justify-between">
              <p class="text-sm surface-muted">{{ t('affiliate.stats.invitedUsers') }}</p>
              <p class="mt-2 text-2xl font-semibold tabular-nums">{{ formatCount(detail.aff_count) }}</p>
            </div>
            <div v-if="detail.order_required" class="flex flex-1 flex-col justify-between">
              <p class="text-sm surface-muted">{{ t('affiliate.stats.successfulInvites') }}</p>
              <p class="mt-2 text-2xl font-semibold tabular-nums">{{ formatCount(detail.successful_invitee_count ?? 0) }}</p>
            </div>
          </div>
          <div class="card p-5">
            <p class="text-sm surface-muted">{{ t('affiliate.stats.availableQuota') }}</p>
            <p class="mt-2 text-2xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{{ formatCurrency(detail.aff_quota) }}</p>
          </div>
          <div class="card p-5">
            <p class="text-sm surface-muted">{{ t('affiliate.stats.totalQuota') }}</p>
            <p class="mt-2 text-2xl font-semibold tabular-nums">{{ formatCurrency(detail.aff_history_quota) }}</p>
            <p v-if="detail.aff_frozen_quota > 0" class="mt-1 text-xs tabular-nums text-amber-600 dark:text-amber-400">
              {{ t('affiliate.stats.frozenQuota') }}: {{ formatCurrency(detail.aff_frozen_quota) }}
            </p>
          </div>
        </div>

        <div class="affiliate-top-row workspace-fixed">
          <section class="card affiliate-invitation">
            <h3 class="text-base font-semibold">{{ t('affiliate.title') }}</h3>
            <p class="mt-1 text-sm surface-muted">{{ t('affiliate.description') }}</p>
            <div class="mt-4 grid gap-4 md:grid-cols-2">
              <div class="min-w-0 space-y-2">
                <p class="text-sm font-medium surface-muted">{{ t('affiliate.yourCode') }}</p>
                <div class="surface-subcard flex flex-col items-stretch gap-2 px-3 py-2 sm:flex-row sm:items-center">
                  <code class="min-w-0 break-all text-xs font-semibold sm:flex-1 sm:truncate">{{ detail.aff_code }}</code>
                  <button class="btn btn-secondary btn-sm w-full sm:w-auto sm:shrink-0" @click="copyCode">
                    <Icon name="copy" size="sm" /><span>{{ t('affiliate.copyCode') }}</span>
                  </button>
                </div>
              </div>
              <div class="min-w-0 space-y-2">
                <p class="text-sm font-medium surface-muted">{{ t('affiliate.inviteLink') }}</p>
                <div class="surface-subcard flex flex-col items-stretch gap-2 px-3 py-2 sm:flex-row sm:items-center">
                  <code class="min-w-0 break-all text-xs sm:flex-1 sm:truncate surface-muted">{{ inviteLink }}</code>
                  <button class="btn btn-secondary btn-sm w-full sm:w-auto sm:shrink-0" @click="copyInviteLink">
                    <Icon name="copy" size="sm" /><span>{{ t('affiliate.copyLink') }}</span>
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section class="card affiliate-transfer">
            <div class="flex flex-wrap items-center justify-between gap-5">
              <div class="min-w-0 flex-1">
                <h3 class="text-base font-semibold">{{ t('affiliate.transfer.title') }}</h3>
                <p class="mt-1 text-sm surface-muted">{{ t('affiliate.transfer.description') }}</p>
                <div class="affiliate-transfer-value">
                  <strong>{{ formatCurrency(detail.aff_quota) }}</strong>
                  <span>{{ t('affiliate.stats.availableQuota') }}</span>
                </div>
              </div>
              <button v-support-readonly class="btn btn-primary" :disabled="transferring || detail.aff_quota <= 0" @click="transferQuota">
                <Icon v-if="transferring" name="refresh" size="sm" class="animate-spin" />
                <Icon v-else name="dollar" size="sm" />
                <span>{{ transferring ? t('affiliate.transfer.transferring') : t('affiliate.transfer.button') }}</span>
              </button>
            </div>
            <p v-if="detail.aff_quota <= 0" class="mt-3 text-sm text-amber-600 dark:text-amber-400">{{ t('affiliate.transfer.empty') }}</p>
          </section>
        </div>

        <section class="workspace-fixed affiliate-guide" :aria-label="t('affiliate.tips.title')">
          <h3 class="mb-3 text-sm font-semibold">{{ t('affiliate.tips.title') }}</h3>
          <ul class="affiliate-guide-grid">
            <li v-for="(tip, index) in affiliateTips" :key="tip.body" class="card affiliate-guide-card">
              <div class="affiliate-guide-top">
                <span class="affiliate-guide-icon"><Icon :name="tip.icon" size="md" /></span>
                <span class="affiliate-guide-step">{{ String(index + 1).padStart(2, '0') }}</span>
              </div>
              <h4 class="text-sm font-semibold">{{ t(tip.title) }}</h4>
              <p class="text-[13px] leading-relaxed surface-muted">{{ t(tip.body, { rate: `${formattedRebateRate}%` }) }}</p>
            </li>
          </ul>
        </section>

        <section class="card workspace-table-card affiliate-invitees">
          <header class="affiliate-invitees-heading workspace-fixed">
            <h3 class="text-[15px] font-semibold">{{ t('affiliate.invitees.title') }}</h3>
            <span class="text-xs tabular-nums surface-muted">{{ t('common.total') }}: {{ detail.invitees.length }}</span>
          </header>
          <div
            v-if="detail.invitees.length === 0"
            class="affiliate-invitees-empty flex flex-1 flex-col items-center justify-center gap-2 px-6 py-10 text-center"
            data-testid="affiliate-invitees-empty"
          >
            <div class="flex h-12 w-12 items-center justify-center rounded-lg surface-inset">
              <Icon name="users" size="lg" class="surface-muted" />
            </div>
            <p class="text-sm surface-muted">{{ t('affiliate.invitees.empty') }}</p>
          </div>
          <div v-else ref="inviteeViewport" class="record-table-scroll workspace-table-viewport affiliate-invitees-viewport">
            <table class="record-table w-full min-w-[560px] text-left text-sm">
              <thead>
                <tr class="border-b border-[var(--surface-edge)] surface-muted">
                  <th class="px-3 py-2 font-medium">{{ t('affiliate.invitees.columns.email') }}</th>
                  <th class="px-3 py-2 font-medium">{{ t('affiliate.invitees.columns.username') }}</th>
                  <th v-if="detail.order_required" class="px-3 py-2 font-medium">{{ t('common.status') }}</th>
                  <th class="px-3 py-2 font-medium text-right">{{ t('affiliate.invitees.columns.rebate') }}</th>
                  <th class="px-3 py-2 font-medium">{{ t('affiliate.invitees.columns.joinedAt') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in pagedInvitees" :key="item.user_id" class="border-b border-[var(--surface-edge)] last:border-b-0">
                  <td class="px-3 py-3">{{ item.email || '-' }}</td>
                  <td class="px-3 py-3 surface-muted">{{ item.username || '-' }}</td>
                  <td v-if="detail.order_required" class="px-3 py-3">{{ t(item.successful ? 'affiliate.invitees.successful' : 'affiliate.invitees.pendingOrder') }}</td>
                  <td class="px-3 py-3 text-right font-medium tabular-nums text-emerald-600 dark:text-emerald-400">{{ formatCurrency(item.total_rebate) }}</td>
                  <td class="px-3 py-3 tabular-nums surface-muted">{{ formatDateTime(item.created_at) || '-' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <Pagination
          class="workspace-fixed affiliate-pagination"
          :total="detail.invitees.length"
          :page="inviteePage"
          :page-size="inviteePageSize"
          :show-page-size-selector="false"
          @update:page="changeInviteePage"
        />
      </template>
    </div>
  </AppLayout>
</template>

<script setup lang="ts">
import { supportReadonly as vSupportReadonly } from '@/directives/supportReadonly'
import { computed, onMounted, ref, watch, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import AppLayout from '@/components/layout/AppLayout.vue'
import Icon from '@/components/icons/Icon.vue'
import Pagination from '@/components/common/Pagination.vue'
import userAPI from '@/api/user'
import type { UserAffiliateDetail } from '@/types'
import { useAppStore } from '@/stores/app'
import { useUserView as useAuthStore } from '@/composables/useUserView'
import { useClipboard } from '@/composables/useClipboard'
import { formatCurrency, formatDateTime } from '@/utils/format'
import { extractApiErrorMessage } from '@/utils/apiError'

const { t } = useI18n()
const appStore = useAppStore()
const authStore = useAuthStore()
const { copyToClipboard } = useClipboard()

const loading = ref(true)
const transferring = ref(false)
const detail = ref<UserAffiliateDetail | null>(null)
const inviteePageSize = 10
const inviteePage = ref(1)
const inviteeViewport = ref<HTMLElement | null>(null)
const inviteePageCount = computed(() => Math.max(1, Math.ceil((detail.value?.invitees.length || 0) / inviteePageSize)))
const pagedInvitees = computed(() => (detail.value?.invitees || []).slice((inviteePage.value - 1) * inviteePageSize, inviteePage.value * inviteePageSize))
const affiliateTips = [
  { title: 'affiliate.tips.shareTitle', body: 'affiliate.tips.line1', icon: 'link' },
  { title: 'affiliate.tips.earnTitle', body: 'affiliate.tips.line2', icon: 'dollar' },
  { title: 'affiliate.tips.transferTitle', body: 'affiliate.tips.line3', icon: 'arrowRight' },
  { title: 'affiliate.tips.frozenTitle', body: 'affiliate.tips.line4', icon: 'lock' },
] as const

async function changeInviteePage(page: number): Promise<void> {
  inviteePage.value = Math.max(1, Math.min(inviteePageCount.value, page))
  await nextTick()
  if (inviteeViewport.value) inviteeViewport.value.scrollTop = 0
}
watch(inviteePageCount, count => {
  if (inviteePage.value > count) void changeInviteePage(count)
})


const inviteLink = computed(() => {
  if (!detail.value) return ''
  if (typeof window === 'undefined') return `/register?aff=${encodeURIComponent(detail.value.aff_code)}`
  return `${window.location.origin}/register?aff=${encodeURIComponent(detail.value.aff_code)}`
})

// Rebate rate is a percentage in the range [0, 100]; backend already clamps it.
// We trim trailing zeros (e.g. 20.00 → "20", 12.50 → "12.5") for a cleaner UI.
const formattedRebateRate = computed(() => {
  const v = detail.value?.effective_rebate_rate_percent ?? 0
  const rounded = Math.round(v * 100) / 100
  return Number.isInteger(rounded) ? String(rounded) : rounded.toString()
})

function formatCount(value: number): string {
  return value.toLocaleString()
}

async function loadAffiliateDetail(silent = false): Promise<void> {
  if (!silent) {
    loading.value = true
  }
  try {
    detail.value = await userAPI.getAffiliateDetail()
  } catch (error) {
    appStore.showError(extractApiErrorMessage(error, t('affiliate.loadFailed')))
  } finally {
    if (!silent) {
      loading.value = false
    }
  }
}

async function copyCode(): Promise<void> {
  if (!detail.value?.aff_code) return
  await copyToClipboard(detail.value.aff_code, t('affiliate.codeCopied'))
}

async function copyInviteLink(): Promise<void> {
  if (!inviteLink.value) return
  await copyToClipboard(inviteLink.value, t('affiliate.linkCopied'))
}

async function transferQuota(): Promise<void> {
  if (!detail.value || detail.value.aff_quota <= 0 || transferring.value) return
  transferring.value = true
  try {
    const resp = await userAPI.transferAffiliateQuota()
    appStore.showSuccess(t('affiliate.transfer.success', { amount: formatCurrency(resp.transferred_quota) }))
    await Promise.all([
      loadAffiliateDetail(true),
      authStore.refreshUser().catch(() => undefined),
    ])
  } catch (error) {
    appStore.showError(extractApiErrorMessage(error, t('affiliate.transferFailed')))
  } finally {
    transferring.value = false
  }
}

onMounted(() => {
  void loadAffiliateDetail()
})
</script>

<style scoped>
.affiliate-top-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: stretch; }
.affiliate-top-row > .card { min-width: 0; min-height: 190px; padding: 20px 24px; border-radius: var(--surface-radius); }
.affiliate-transfer { display: flex; flex-direction: column; justify-content: center; }
.affiliate-transfer-value { display: flex; flex-wrap: wrap; align-items: baseline; gap: 12px; margin-top: 14px; }
.affiliate-transfer-value strong { font-size: 30px; line-height: 1.3; font-weight: 600; letter-spacing: -.03em; font-variant-numeric: tabular-nums; }
.affiliate-transfer-value span { color: var(--surface-muted); font-size: 12px; }
.affiliate-guide-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.affiliate-guide-card { display: flex; flex-direction: column; gap: 8px; min-width: 0; padding: 14px 16px; }
.affiliate-guide-top { display: flex; align-items: center; justify-content: space-between; }
.affiliate-guide-icon { display: inline-flex; align-items: center; justify-content: center; width: 38px; height: 38px; border-radius: var(--surface-radius-control); background: var(--surface-soft); color: var(--console-accent-readable); }
.affiliate-guide-step { color: var(--surface-muted); opacity: .65; font: 500 12px/1.5 ui-monospace, monospace; }
.affiliate-invitees { border-radius: var(--surface-radius); overflow: hidden; }
.affiliate-invitees-heading { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 20px; }
.affiliate-invitees-empty { min-height: 220px; }
.affiliate-invitees-viewport { padding: 0 16px 12px; }
@media (min-width: 1024px) {
  .affiliate-invitees :deep(.static-table-frame) { flex: 1 1 0; min-height: 0; height: 0; overflow: hidden; }
  .affiliate-invitees :deep([data-static-table-body-viewport]) { flex: 1 1 0; min-height: 0; height: 0 !important; overflow: auto; }
}
/* Keep actual record rows visible when the fixed panels share a laptop screen. */
@media (min-width: 1024px) and (max-height: 1000px) {
  .affiliate-invitees :deep(.static-table-frame) { padding-top: 0 !important; }
  .affiliate-stats > .card { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-content: start; align-items: center; gap: 6px 12px; padding: 12px 16px; }
  .affiliate-counts > div { grid-column: 1 / -1; flex-direction: row; flex-wrap: wrap; align-items: center; column-gap: 12px; }
  .affiliate-stats > .card p:nth-child(2) { margin-top: 0; font-size: 22px; }
  .affiliate-stats > .card > p:nth-child(n + 3) { grid-column: 1 / -1; margin-top: 0; }
  .affiliate-top-row > .card { min-height: 170px; padding: 16px 20px; }
  .affiliate-guide-card { display: grid; grid-template-columns: 32px minmax(0, 1fr) auto; gap: 8px; padding: 12px 16px; }
  .affiliate-guide-top { display: contents; }
  .affiliate-guide-icon { grid-column: 1; grid-row: 1; width: 32px; height: 32px; border-radius: var(--surface-radius-control); }
  .affiliate-guide-step { grid-column: 3; grid-row: 1; align-self: center; }
  .affiliate-guide-card > h4 { grid-column: 2; grid-row: 1; align-self: center; }
  .affiliate-guide-card > p { grid-column: 1 / -1; grid-row: 2; }
}
@media (min-width: 1920px) {
  .affiliate-workspace { display: grid; grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.6fr); grid-template-rows: auto auto minmax(0, 1fr) auto; gap: 16px; }
  .affiliate-stats { grid-column: 1 / -1; }
  .affiliate-top-row { grid-column: 1; grid-row: 2; }
  .affiliate-guide { grid-column: 1; grid-row: 3; }
  .affiliate-invitees { grid-column: 2; grid-row: 2 / span 2; min-height: 0; }
  .affiliate-pagination { grid-column: 1 / -1; grid-row: 4; align-self: end; }
  .affiliate-stats > .card { padding: 10px 14px; }
  .affiliate-top-row > .card { min-height: 130px; padding: 12px 16px; }
  .affiliate-transfer-value { margin-top: 8px; }
  .affiliate-transfer-value strong { font-size: 24px; }
  .affiliate-guide-card { gap: 6px; padding: 10px 12px; }
  .affiliate-guide-icon { width: 28px; height: 28px; }
  .affiliate-guide-card > h4 { font-size: 13px; }
  .affiliate-guide-card > p { font-size: 12px; line-height: 1.4; }
}
@media (max-width: 1023px) {
  .affiliate-top-row { grid-template-columns: 1fr; }
  .affiliate-guide-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .affiliate-invitees-viewport { max-height: 420px; overflow: auto; }
}
@media (max-width: 639px) {
  .affiliate-guide-grid { grid-template-columns: 1fr; }
}
</style>
