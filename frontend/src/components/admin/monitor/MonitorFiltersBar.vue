<template>
  <div class="monitor-filters-bar flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
    <!-- Left: Search + Filters -->
    <div class="filter-bar flex-1">
      <div class="filter-field filter-field--search relative">
        <Icon
          name="search"
          size="md"
          class="absolute left-3 top-1/2 -translate-y-1/2 surface-muted"
        />
        <input
          v-model="search"
          type="text"
          :placeholder="t('admin.channelMonitor.searchPlaceholder')"
          class="input pl-10"
          @input="$emit('search-input')"
        />
      </div>

      <div class="filter-field">
        <Select
          v-model="provider"
          :options="providerFilterOptions"
          :placeholder="t('admin.channelMonitor.allProviders')"
          @change="$emit('reload')"
        />
      </div>

      <div class="filter-field">
        <Select
          v-model="enabled"
          :options="enabledFilterOptions"
          :placeholder="t('admin.channelMonitor.enabledFilter')"
          @change="$emit('reload')"
        />
      </div>
    </div>

    <!-- Right: Actions -->
    <div class="monitor-filter-actions flex w-full flex-shrink-0 flex-wrap items-center justify-end gap-3 lg:w-auto">
      <button
        @click="$emit('reload')"
        :disabled="loading"
        class="btn btn-secondary"
        :title="t('common.refresh')"
      >
        <Icon name="refresh" size="md" :class="loading ? 'animate-spin' : ''" />
      </button>
      <button
        @click="$emit('manage-templates')"
        class="btn btn-secondary"
        :title="t('admin.channelMonitor.template.manageButton')"
      >
        <Icon name="cog" size="md" class="mr-2" />
        {{ t('admin.channelMonitor.template.manageButton') }}
      </button>
      <button @click="$emit('create')" class="btn btn-primary">
        <Icon name="plus" size="md" class="mr-2" />
        {{ t('admin.channelMonitor.createButton') }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Provider } from '@/api/admin/channelMonitor'
import Select from '@/components/common/Select.vue'
import Icon from '@/components/icons/Icon.vue'
import {
  PROVIDER_OPENAI,
  PROVIDER_ANTHROPIC,
  PROVIDER_GEMINI,
  PROVIDER_GROK,
  PROVIDER_ANTIGRAVITY,
  PROVIDER_KIMI,
  PROVIDER_ZHIPU,
  PROVIDER_DEEPSEEK,
  PROVIDER_MINIMAX,
  PROVIDER_STEPFUN,
  PROVIDER_OPENCODE_GO,
  PROVIDER_OLLAMA_CLOUD,
} from '@/constants/channelMonitor'

defineProps<{
  loading: boolean
}>()

defineEmits<{
  (e: 'reload'): void
  (e: 'create'): void
  (e: 'manage-templates'): void
  (e: 'search-input'): void
}>()

const search = defineModel<string>('search', { required: true })
const provider = defineModel<Provider | ''>('provider', { required: true })
const enabled = defineModel<'' | 'true' | 'false'>('enabled', { required: true })

const { t } = useI18n()

const providerFilterOptions = computed(() => [
  { value: '', label: t('admin.channelMonitor.allProviders') },
  { value: PROVIDER_OPENAI, label: t('monitorCommon.providers.openai') },
  { value: PROVIDER_ANTHROPIC, label: t('monitorCommon.providers.anthropic') },
  { value: PROVIDER_GEMINI, label: t('monitorCommon.providers.gemini') },
  { value: PROVIDER_GROK, label: t('monitorCommon.providers.grok') },
  { value: PROVIDER_ANTIGRAVITY, label: t('monitorCommon.providers.antigravity') },
  { value: PROVIDER_KIMI, label: t('monitorCommon.providers.kimi') },
  { value: PROVIDER_ZHIPU, label: t('monitorCommon.providers.zhipu') },
  { value: PROVIDER_DEEPSEEK, label: t('monitorCommon.providers.deepseek') },
  { value: PROVIDER_MINIMAX, label: t('monitorCommon.providers.minimax') },
  { value: PROVIDER_STEPFUN, label: t('monitorCommon.providers.stepfun') },
  { value: PROVIDER_OPENCODE_GO, label: t('monitorCommon.providers.opencode_go') },
  { value: PROVIDER_OLLAMA_CLOUD, label: t('monitorCommon.providers.ollama_cloud') },
])

const enabledFilterOptions = computed(() => [
  { value: '', label: t('admin.channelMonitor.allStatus') },
  { value: 'true', label: t('admin.channelMonitor.onlyEnabled') },
  { value: 'false', label: t('admin.channelMonitor.onlyDisabled') },
])
</script>

<style scoped>
/* Control widths come from the shared filter tokens; only this bar stays compact. */
@media (min-width: 1024px) {
  .monitor-filters-bar :deep(.input), .monitor-filters-bar :deep(.select-trigger) { height: 32px; min-height: 32px; padding: 6px 10px; font-size: 12px; line-height: 18px; }
  .monitor-filters-bar .input { padding-left: 34px; }
  .monitor-filter-actions .btn { min-height: 32px; padding: 6px 10px; font-size: 12px; line-height: 18px; }
  .monitor-filter-actions .btn > :deep(svg) { margin-right: 0; }
}
</style>
