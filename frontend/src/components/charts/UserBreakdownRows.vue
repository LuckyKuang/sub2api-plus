<template>
  <div class="dist-children" data-testid="distribution-breakdown">
    <div v-if="loading" class="dist-leaf-empty" data-testid="distribution-breakdown-loading">
      <div class="flex justify-center py-1"><LoadingSpinner size="sm" /></div>
    </div>
    <div v-else-if="items.length === 0" class="dist-leaf-empty" data-testid="distribution-breakdown-empty">
      {{ t('admin.dashboard.noDataAvailable') }}
    </div>
    <template v-else>
      <div class="dist-children-head">
        <span>{{ t('admin.dashboard.userBreakdownCount', { count: items.length }) }}</span>
      </div>
      <div
        v-for="user in items"
        :key="user.user_id"
        class="dist-leaf"
        data-testid="distribution-breakdown-item"
      >
        <div class="dist-leaf-top">
          <div class="dist-leaf-user">
            <span class="dist-leaf-avatar" aria-hidden="true">{{ userInitial(user) }}</span>
            <span class="dist-leaf-email" :title="userLabel(user)">{{ userLabel(user) }}</span>
          </div>
          <div class="dist-card-primary">
            <span class="dist-primary-val dist-primary-val-sm">{{ formatTokens(user.total_tokens) }}</span>
            <span v-if="tokenShare(user.total_tokens)" class="dist-share-pill">{{ tokenShare(user.total_tokens) }}</span>
          </div>
        </div>
        <div class="dist-card-meta">
          <span class="dist-metric">
            <span class="dist-metric-label">{{ t('admin.dashboard.requests') }}</span>
            <span class="dist-metric-val">{{ user.requests.toLocaleString() }}</span>
          </span>
          <div class="dist-meta-group">
            <span class="dist-metric">
              <span class="dist-metric-label">{{ t('admin.dashboard.actual') }}</span>
              <span class="dist-metric-val is-actual">${{ formatCost(user.actual_cost) }}</span>
            </span>
            <template v-if="showAccountCost">
              <span class="dist-meta-sep" aria-hidden="true">·</span>
              <span class="dist-metric">
                <span class="dist-metric-label">{{ t('admin.dashboard.accountCost') }}</span>
                <span class="dist-metric-val is-account">${{ formatCost(user.account_cost) }}</span>
              </span>
            </template>
            <span class="dist-meta-sep" aria-hidden="true">·</span>
            <span class="dist-metric">
              <span class="dist-metric-label">{{ t('admin.dashboard.standard') }}</span>
              <span class="dist-metric-val is-standard">${{ formatCost(user.cost) }}</span>
            </span>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import type { UserBreakdownItem } from '@/types'
import { formatTokenShare } from '@/utils/tokenShare'

const { t } = useI18n()

const props = withDefaults(defineProps<{
  items: UserBreakdownItem[]
  loading?: boolean
  showAccountCost?: boolean
  totalTokens?: number
}>(), {
  loading: false,
  showAccountCost: true,
  totalTokens: 0,
})

const showAccountCost = computed(() => props.showAccountCost)
const tokenShare = (tokens: number | null | undefined): string | null =>
  formatTokenShare(tokens, props.totalTokens)

const userLabel = (user: UserBreakdownItem): string =>
  user.email || `User #${user.user_id}`

const userInitial = (user: UserBreakdownItem): string => {
  const label = userLabel(user).trim()
  return label ? label.charAt(0) : 'U'
}

const formatTokens = (value: number): string => {
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`
  if (value >= 1_000) return `${(value / 1_000).toFixed(2)}K`
  return value.toLocaleString()
}

const formatCost = (value: number | undefined | null): string => {
  if (value == null) return '0.0000'
  if (value >= 1000) return (value / 1000).toFixed(2) + 'K'
  if (value >= 1) return value.toFixed(2)
  if (value >= 0.01) return value.toFixed(3)
  return value.toFixed(4)
}
</script>
