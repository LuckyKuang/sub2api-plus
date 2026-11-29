<template>
  <div
    v-if="showWhenEmpty || uniqueIps.length > 0"
    class="flex min-w-0 flex-wrap items-center justify-end gap-2"
    :class="{ 'shrink-0 border-b border-[var(--surface-edge)] px-4 py-2': !inline }"
    data-testid="ip-geo-batch-toolbar"
  >
    <span v-if="pendingCount > 0" class="text-xs surface-muted">
      {{ t('usage.ipGeo.pending', { count: pendingCount }) }}
    </span>
    <button
      type="button"
      :class="inline
        ? 'btn btn-secondary h-[var(--control-height)] text-xs'
        : 'inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-primary-600 transition-colors hover:bg-primary-50/25 disabled:cursor-not-allowed disabled:opacity-50 dark:text-primary-400 dark:hover:bg-primary-900/30 surface-control'"
      :disabled="loading || pendingCount === 0"
      @click="run"
    >
      {{ loading ? t('usage.ipGeo.batchFetching') : t('usage.ipGeo.batchFetch') }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { fetchBatch, getEntry } from '@/utils/ipGeoLookup'

const props = defineProps<{
  ips: Array<string | null | undefined>
  inline?: boolean
  showWhenEmpty?: boolean
}>()

const emit = defineEmits<{
  (e: 'failed'): void
}>()

const { t } = useI18n()

const uniqueIps = computed(() =>
  Array.from(new Set(props.ips.filter((ip): ip is string => Boolean(ip))))
)

const pendingCount = computed(() =>
  uniqueIps.value.filter((ip) => {
    const status = getEntry(ip).status
    return status === 'idle' || status === 'error'
  }).length
)

const loading = ref(false)

const run = async () => {
  loading.value = true
  try {
    const ok = await fetchBatch(uniqueIps.value)
    if (!ok) emit('failed')
  } finally {
    loading.value = false
  }
}
</script>
