<template>
  <BaseDialog
    :show="show"
    :title="t('admin.users.groupBalances.title')"
    width="extra-wide"
    :close-on-click-outside="true"
    @close="$emit('close')"
  >
    <div v-if="user" class="space-y-4">
      <!-- 用户信息栏 -->
      <div class="flex items-center gap-3 rounded-lg surface-inset px-4 py-3">
        <div class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-primary-100/15 text-base font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">
          {{ user.email.charAt(0).toUpperCase() }}
        </div>
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <p class="truncate font-medium text-gray-900 dark:text-white">{{ user.email }}</p>
            <span v-if="user.username" class="rounded bg-primary-500/10 px-1.5 py-0.5 text-xs text-primary-600 dark:text-primary-400">{{ user.username }}</span>
          </div>
          <p class="text-xs surface-muted">{{ t('admin.users.groupBalances.subtitle') }}</p>
        </div>
      </div>

      <!-- 筛选与工具行 -->
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="filter-bar">
          <div class="filter-field">
            <Select
              v-model="statusFilter"
              :options="statusOptions"
              :searchable="false"
              :aria-label="t('admin.users.groupBalances.statusFilterLabel')"
            />
          </div>
          <div class="filter-field">
            <Select
              v-model="groupFilter"
              :options="groupOptions"
              :searchable="false"
              :aria-label="t('admin.users.groupBalances.groupFilterLabel')"
            />
          </div>
        </div>
        <div class="flex items-center gap-3">
          <span class="text-xs tabular-nums surface-muted">
            {{ t('admin.users.groupBalances.showingBatches', { shown: filteredBatches.length, total: data?.batches.length ?? 0 }) }}
          </span>
          <button type="button" class="table-action table-action-neutral" :disabled="loading" @click="load">
            <Icon name="refresh" size="sm" />
            <span class="text-xs">{{ t('common.refresh') }}</span>
          </button>
        </div>
      </div>

      <div
        v-if="errorMessage"
        class="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-4 text-center text-xs text-rose-600 dark:text-rose-400"
      >
        <p>{{ t('admin.users.groupBalances.loadFailed') }}: {{ errorMessage }}</p>
        <button type="button" class="btn btn-secondary mt-2 text-xs" @click="load">{{ t('common.retry') }}</button>
      </div>
      <div v-else-if="loading" class="flex justify-center py-10" data-testid="group-balances-loading">
        <svg class="h-7 w-7 animate-spin text-primary-500" fill="none" viewBox="0 0 24 24">
          <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
          <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
      </div>
      <div
        v-else-if="filteredBatches.length === 0"
        class="rounded-lg border border-dashed border-[var(--surface-edge)] py-10 text-center text-sm surface-muted"
        data-testid="group-balances-empty"
      >
        {{ t('admin.users.groupBalances.empty') }}
      </div>
      <div
        v-else
        class="record-table-scroll max-h-[28rem] overflow-auto rounded-lg border border-[var(--surface-edge)]"
      >
        <table class="record-table record-table-compact w-full text-left text-xs">
          <thead>
            <tr>
              <th :style="thCellStyle">{{ t('admin.users.groupBalances.colPlatform') }}</th>
              <th :style="thCellStyle">{{ t('admin.users.groupBalances.colGroup') }}</th>
              <th :style="thCellStyle">{{ t('admin.users.groupBalances.colSourceCode') }}</th>
              <th :style="thNumStyle">{{ t('admin.users.groupBalances.colAmount') }}</th>
              <th :style="thNumStyle">{{ t('admin.users.groupBalances.colAvailable') }}</th>
              <th :style="thCellStyle">{{ t('admin.users.groupBalances.colExpiresAt') }}</th>
              <th :style="thCellStyle">{{ t('admin.users.groupBalances.colStatus') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="b in filteredBatches" :key="b.id" data-testid="group-balance-row">
              <td :style="tdCellStyle" class="whitespace-nowrap">
                <span
                  v-if="b.platform"
                  :class="['inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs font-medium ring-1 ring-inset', platformBadgeClass(b.platform)]"
                >
                  <PlatformIcon :platform="b.platform" size="xs" />
                  <span>{{ platformLabel(b.platform) }}</span>
                </span>
                <span v-else class="surface-muted">—</span>
              </td>
              <td :style="tdCellStyle" class="whitespace-nowrap">
                <div class="flex items-center gap-1.5 font-medium text-gray-900 dark:text-white">
                  <span>{{ b.group_name }}</span>
                  <span
                    v-if="noticeText(b)"
                    class="inline-flex shrink-0 cursor-help text-amber-500 dark:text-amber-400"
                    data-testid="group-notice"
                    :aria-label="noticeText(b)"
                  >
                    <Icon name="exclamationTriangle" size="xs" />
                  </span>
                </div>
              </td>
              <td :style="tdCellStyle" class="whitespace-nowrap">
                <span v-if="b.source_code" class="font-mono text-xs" :title="b.source_redeem_code_id ? `ID: ${b.source_redeem_code_id}` : undefined">{{ b.source_code }}</span>
                <span v-else class="surface-muted">{{ t('admin.users.groupBalances.manualGrant') }}</span>
              </td>
              <td :style="tdNumStyle" class="whitespace-nowrap tabular-nums">${{ formatAmount(b.amount) }}</td>
              <td
                :style="tdNumStyle"
                :class="isSpendable(b) && b.available > 0 ? 'whitespace-nowrap tabular-nums font-semibold text-emerald-600 dark:text-emerald-400' : 'whitespace-nowrap tabular-nums surface-muted'"
              >
                ${{ formatAmount(isSpendable(b) ? b.available : 0) }}
              </td>
              <td :style="tdCellStyle" class="whitespace-nowrap tabular-nums">
                <span
                  v-if="b.expires_at"
                  :class="batchStatus(b) === 'expired' ? 'text-rose-500 line-through' : isExpiringSoon(b) ? 'font-medium text-amber-600 dark:text-amber-400' : ''"
                  :title="batchStatus(b) === 'expired' ? t('admin.users.groupBalances.expiredHint') : undefined"
                >
                  {{ formatDateTime(b.expires_at) }}
                </span>
                <span v-else class="surface-muted">{{ t('admin.users.groupBalances.permanent') }}</span>
              </td>
              <td :style="tdCellStyle" class="whitespace-nowrap">
                <span :class="['inline-flex whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset', STATUS_BADGE_CLASS[batchStatus(b)]]">
                  {{ statusLabel(batchStatus(b)) }}
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <template v-if="user" #footer>
      <div class="flex justify-end">
        <button type="button" class="btn btn-primary" @click="$emit('close')">{{ t('common.close') }}</button>
      </div>
    </template>
  </BaseDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AdminUser } from '@/types'
import { adminAPI } from '@/api/admin'
import type { AdminGroupBalanceBatch, AdminUserGroupBalancesResponse } from '@/api/admin/users'
import { formatDateTime } from '@/utils/format'
import { platformLabel } from '@/utils/platformColors'
import BaseDialog from '@/components/common/BaseDialog.vue'
import Select from '@/components/common/Select.vue'
import PlatformIcon from '@/components/common/PlatformIcon.vue'
import Icon from '@/components/icons/Icon.vue'

interface Props {
  show: boolean
  user: AdminUser | null
}

const props = defineProps<Props>()
defineEmits<{ close: [] }>()

const { t } = useI18n()

type BatchStatus = 'available' | 'partially_reserved' | 'fully_reserved' | 'exhausted' | 'expired' | 'group_unavailable'

// 弹窗 Teleport 到 body，脱离布局表格样式作用域，显式内边距保证各列间距清晰
const thCellStyle = { padding: '8px 12px', textAlign: 'left' } as const
const tdCellStyle = { padding: '8px 12px' } as const
const thNumStyle = { padding: '8px 12px', textAlign: 'right' } as const
const tdNumStyle = { padding: '8px 12px', textAlign: 'right' } as const

const STATUS_BADGE_CLASS: Record<BatchStatus, string> = {
  available: 'bg-emerald-500/10 text-emerald-600 ring-emerald-500/20 dark:text-emerald-400',
  partially_reserved: 'bg-sky-500/10 text-sky-600 ring-sky-500/20 dark:text-sky-400',
  fully_reserved: 'bg-amber-500/10 text-amber-600 ring-amber-500/20 dark:text-amber-400',
  exhausted: 'bg-gray-500/10 text-gray-500 ring-gray-500/20 dark:text-gray-400',
  expired: 'bg-rose-500/10 text-rose-600 ring-rose-500/20 dark:text-rose-400',
  group_unavailable: 'bg-orange-500/10 text-orange-600 ring-orange-500/20 dark:text-orange-400'
}

const PLATFORM_BADGE_CLASS: Record<string, string> = {
  anthropic: 'bg-orange-500/10 text-orange-700 ring-orange-500/20 dark:text-orange-400',
  openai: 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/20 dark:text-emerald-400',
  gemini: 'bg-blue-500/10 text-blue-700 ring-blue-500/20 dark:text-blue-400',
  antigravity: 'bg-purple-500/10 text-purple-700 ring-purple-500/20 dark:text-purple-400',
  grok: 'bg-zinc-500/10 text-zinc-700 ring-zinc-500/20 dark:text-zinc-300',
  kimi: 'bg-pink-500/10 text-pink-700 ring-pink-500/20 dark:text-pink-400',
  zhipu: 'bg-indigo-500/10 text-indigo-700 ring-indigo-500/20 dark:text-indigo-400',
  deepseek: 'bg-teal-500/10 text-teal-700 ring-teal-500/20 dark:text-teal-400',
  stepfun: 'bg-cyan-500/10 text-cyan-700 ring-cyan-500/20 dark:text-cyan-400',
  minimax: 'bg-rose-500/10 text-rose-700 ring-rose-500/20 dark:text-rose-400',
  composite: 'bg-violet-500/10 text-violet-700 ring-violet-500/20 dark:text-violet-400'
}
const PLATFORM_BADGE_FALLBACK = 'bg-blue-500/10 text-blue-700 ring-blue-500/20 dark:text-blue-400'

function platformBadgeClass(platform: string): string {
  return PLATFORM_BADGE_CLASS[platform] ?? PLATFORM_BADGE_FALLBACK
}

function formatAmount(value: number): string {
  return (Number.isFinite(value) ? value : 0).toFixed(2)
}

function isSpendable(b: AdminGroupBalanceBatch): boolean {
  return b.group_available && (!b.expires_at || new Date(b.expires_at).getTime() > Date.now())
}

function isExpiringSoon(b: AdminGroupBalanceBatch): boolean {
  return Boolean(b.expires_at && batchStatus(b) !== 'expired' && new Date(b.expires_at!).getTime() - Date.now() < 7 * 86400 * 1000)
}

function batchStatus(b: AdminGroupBalanceBatch): BatchStatus {
  if (b.expires_at && new Date(b.expires_at).getTime() <= Date.now()) return 'expired'
  if (!b.group_available) return 'group_unavailable'
  if (b.available > 0) return b.reserved > 0 ? 'partially_reserved' : 'available'
  if (b.remaining <= 1e-8) return 'exhausted'
  return 'fully_reserved'
}

const data = ref<AdminUserGroupBalancesResponse | null>(null)
const loading = ref(false)
const errorMessage = ref('')
const statusFilter = ref('')
const groupFilter = ref('')

const statusOptions = computed(() => [
  { value: '', label: t('admin.users.groupBalances.statusAll') },
  { value: 'available', label: t('admin.users.groupBalances.statusAvailable') },
  { value: 'partially_reserved', label: t('admin.users.groupBalances.statusPartiallyReserved') },
  { value: 'fully_reserved', label: t('admin.users.groupBalances.statusFullyReserved') },
  { value: 'exhausted', label: t('admin.users.groupBalances.statusExhausted') },
  { value: 'expired', label: t('admin.users.groupBalances.statusExpired') },
  { value: 'group_unavailable', label: t('admin.users.groupBalances.statusGroupUnavailable') }
])

const groupOptions = computed(() => [
  { value: '', label: t('admin.users.groupBalances.allGroups') },
  ...(data.value?.groups ?? []).map((g) => ({
    value: String(g.group_id),
    label: g.platform ? `${g.group_name} · ${platformLabel(g.platform)}` : g.group_name
  }))
])

const filteredBatches = computed(() =>
  (data.value?.batches ?? []).filter((b) => {
    if (statusFilter.value && batchStatus(b) !== statusFilter.value) return false
    if (groupFilter.value && String(b.group_id) !== groupFilter.value) return false
    return true
  })
)

function statusLabel(status: BatchStatus): string {
  const keys: Record<BatchStatus, string> = {
    available: 'statusAvailable',
    partially_reserved: 'statusPartiallyReserved',
    fully_reserved: 'statusFullyReserved',
    exhausted: 'statusExhausted',
    expired: 'statusExpired',
    group_unavailable: 'statusGroupUnavailable'
  }
  return t(`admin.users.groupBalances.${keys[status]}`)
}

function noticeText(b: AdminGroupBalanceBatch): string {
  if (b.group_available) return ''
  return b.group_billing_type === 'subscription'
    ? t('admin.users.groupBalances.billingSubscription')
    : t('admin.users.groupBalances.groupDisabled')
}

let loadSeq = 0
async function load() {
  if (!props.user) return
  const seq = ++loadSeq
  loading.value = true
  errorMessage.value = ''
  try {
    const res = await adminAPI.users.getUserGroupBalances(props.user.id)
    if (seq === loadSeq) data.value = res
  } catch (error) {
    if (seq !== loadSeq) return
    console.error('Failed to load user group balances:', error)
    data.value = null
    errorMessage.value = (error as { message?: string })?.message || t('common.error')
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

watch(
  () => [props.show, props.user?.id] as const,
  ([show]) => {
    if (show && props.user) {
      statusFilter.value = ''
      groupFilter.value = ''
      data.value = null
      void load()
    }
  },
  { immediate: true }
)
</script>
