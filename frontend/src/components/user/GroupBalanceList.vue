<template>
  <section
    class="group-balance-list"
    data-testid="group-balance-list"
    :aria-label="t('redeem.groupBalances')"
  >
    <p class="text-sm font-medium surface-muted">{{ t('redeem.groupBalances') }}</p>
    <div class="group-balance-grid" :class="{ 'group-balance-grid--compact': compact }">
      <article
        v-for="summary in balances"
        :key="summary.group_id"
        class="group-balance-item surface-subcard"
        data-testid="group-balance-item"
      >
        <div class="flex items-start justify-between gap-3">
          <p class="min-w-0 truncate text-sm font-medium" :title="summary.group_name">
            {{ summary.group_name }}
          </p>
          <p class="shrink-0 text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
            ${{ formatAmount(summary.available_balance) }}
          </p>
        </div>
        <div class="mt-2 flex flex-wrap gap-1.5">
          <span
            v-for="(batch, index) in summary.grants"
            :key="index"
            class="group-balance-batch"
          >
            <span class="font-medium tabular-nums">${{ formatAmount(batch.available_balance) }}</span>
            <span class="surface-muted"> · </span>
            <span>{{ batch.expires_at ? formatDateTime(batch.expires_at) : t('redeem.permanentBalance') }}</span>
          </span>
        </div>
      </article>
    </div>
  </section>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { GroupBalanceSummary } from '@/api/redeem'
import { formatDateTime } from '@/utils/format'

withDefaults(defineProps<{
  balances: GroupBalanceSummary[]
  compact?: boolean
}>(), {
  compact: false,
})

const { t } = useI18n()
const usdFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const formatAmount = (value: number) => usdFormatter.format(Number.isFinite(value) ? value : 0)
</script>

<style scoped>
.group-balance-list { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.group-balance-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }
.group-balance-grid--compact { grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); }
.group-balance-item { min-width: 0; padding: 12px 14px; }
.group-balance-batch {
  display: inline-flex;
  align-items: center;
  gap: 0;
  border: 1px solid var(--surface-edge);
  border-radius: var(--surface-radius-tag);
  padding: 2px 7px;
  font-size: 11px;
  line-height: 1.5;
  color: var(--surface-text);
  background-color: var(--surface-field);
}
@media (max-width: 639px) {
  .group-balance-grid,
  .group-balance-grid--compact { grid-template-columns: 1fr; }
}
</style>
