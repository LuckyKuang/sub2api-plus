<template>
  <div>
    <label class="input-label">{{ t('admin.accounts.cnProviders.stepfun.usageQuery') }}</label>
    <Select
      :model-value="model"
      :options="options"
      :searchable="false"
      :aria-label="t('admin.accounts.cnProviders.stepfun.usageQuery')"
      data-test="stepfun-usage-query"
      @update:model-value="model = stepFunUsageQueryMode($event)"
    />
    <p class="input-hint break-all">GET {{ STEP_FUN_PLAN_CN_BASE }}/usage</p>
    <p v-if="model === 'auto'" class="input-hint">{{ t('admin.accounts.cnProviders.stepfun.usageAutoHint') }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import Select from '@/components/common/Select.vue'
import { STEP_FUN_PLAN_CN_BASE, stepFunUsageQueryMode } from './credentialsBuilder'

const model = defineModel<ReturnType<typeof stepFunUsageQueryMode>>({ required: true })
const { t } = useI18n()
const options = computed(() => [
  { value: '', label: t('admin.accounts.cnProviders.stepfun.usageNotConfigured') },
  { value: 'manual', label: t('admin.accounts.cnProviders.stepfun.usageManual') },
  { value: 'auto', label: t('admin.accounts.cnProviders.stepfun.usageAuto') }
])
</script>
