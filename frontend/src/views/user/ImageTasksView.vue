<template>
  <AppLayout appearance="user" workspace>
    <div class="image-tasks-shell">
      <p v-if="loading" role="status" class="card p-6 text-center text-sm surface-muted" data-testid="image-tasks-loading">{{ t('common.loading') }}</p>
      <p v-else-if="requestedUnavailable" role="status" class="card p-4 surface-muted" data-testid="image-tasks-requested-unavailable">
        {{ t('imageTasks.requestedUnavailable', { mode: t('imageTasks.modes.' + requestedMode + '.title'), reason: reasonLabel(requestedReason) }) }}
      </p>
      <div
        v-if="!loading && anyAvailable"
        class="card flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 px-3.5 py-2.5"
        data-testid="image-tasks-header"
      >
        <div class="flex flex-wrap items-center gap-3">
          <div v-if="showSwitcher" class="mode-switcher" data-testid="image-task-mode-switcher">
            <div class="mode-switcher-track">
              <button
                v-for="card in modeCards"
                :key="card.key"
                type="button"
                class="mode-card"
                :class="{ 'mode-card-active': mode === card.key }"
                :aria-pressed="mode === card.key"
                :data-testid="'image-task-mode-' + card.key"
                @click="selectMode(card.key)"
              >
                <span class="mode-card-icon"><Icon :name="card.icon" size="sm" /></span>
                <span class="mode-card-title">{{ card.title }}</span>
              </button>
            </div>
          </div>
          <h2 v-else class="text-sm font-semibold text-gray-900 dark:text-white">{{ t('imageTasks.modes.' + mode + '.title') }}</h2>
        </div>
        <div class="flex flex-wrap items-center gap-2.5">
          <p class="text-xs surface-muted">{{ t('imageTasks.ownership.' + mode) }}</p>
          <span
            v-if="!canSubmit"
            role="status"
            class="inline-flex items-center rounded-md bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-600 dark:text-amber-400"
            data-testid="image-tasks-readonly"
          >
            {{ t('imageTasks.readOnly', { reason: reasonLabel(modes?.[mode]?.reason) }) }}
          </span>
        </div>
      </div>

      <div v-if="!loading && !anyAvailable" class="card workspace-shell p-8" data-testid="image-tasks-unavailable">
        <div class="mx-auto max-w-lg text-center">
          <Icon name="sparkles" size="xl" class="mx-auto mb-4 h-12 w-12 surface-muted" />
          <p class="text-lg font-medium text-gray-900 dark:text-gray-100">{{ t('imageTasks.unavailable.title') }}</p>
          <p class="mt-2 text-sm surface-muted">{{ t('imageTasks.unavailable.hint') }}</p>
          <ul class="mt-4 space-y-1 text-sm surface-muted">
            <li>{{ t('imageTasks.unavailable.ordinary', { reason: reasonLabel(modes?.ordinary?.reason) }) }}</li>
            <li>{{ t('imageTasks.unavailable.batch', { reason: reasonLabel(modes?.batch?.reason) }) }}</li>
          </ul>
        </div>
      </div>

      <KeepAlive :key="scopeKey">
        <component v-if="!loading && anyAvailable" :is="activePanel" :key="mode" embedded :can-submit="canSubmit" />
      </KeepAlive>
    </div>
  </AppLayout>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import AppLayout from '@/components/layout/AppLayout.vue'
import Icon from '@/components/icons/Icon.vue'
import { useImageTaskModes } from '@/composables/useImageTaskModes'

const AsyncImageView = defineAsyncComponent(() => import('@/views/user/AsyncImageView.vue'))
const BatchImageGuideView = defineAsyncComponent(() => import('@/views/user/BatchImageGuideView.vue'))

type Mode = 'ordinary' | 'batch'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const { modes, loading, scopeKey, ordinaryAvailable, batchAvailable, anyAvailable, refreshImageTaskModes } = useImageTaskModes()
const requestedMode = computed<Mode | null>(() => route.query.mode === 'batch' || route.query.mode === 'ordinary' ? route.query.mode : null)
const requestedUnavailable = computed(() => requestedMode.value !== null && modes.value?.[requestedMode.value]?.can_view === false)
const requestedReason = computed(() => requestedMode.value ? modes.value?.[requestedMode.value]?.reason : undefined)

const mode = computed<Mode>(() => {
  const requested = route.query.mode
  if (requested === 'batch' && batchAvailable.value) return 'batch'
  if (requested === 'ordinary' && ordinaryAvailable.value) return 'ordinary'
  if (ordinaryAvailable.value) return 'ordinary'
  return 'batch'
})

const showSwitcher = computed(() => ordinaryAvailable.value && batchAvailable.value)
const activePanel = computed(() => mode.value === 'ordinary' ? AsyncImageView : BatchImageGuideView)
const canSubmit = computed(() => modes.value?.[mode.value]?.can_submit === true)

const modeCards = computed(() => [
  {
    key: 'ordinary' as Mode,
    icon: 'sparkles' as const,
    title: t('imageTasks.modes.ordinary.title'),
  },
  {
    key: 'batch' as Mode,
    icon: 'grid' as const,
    title: t('imageTasks.modes.batch.title'),
  },
])

function reasonLabel(reason?: string) {
  if (!reason) return t(modes.value ? 'imageTasks.reasons.ready' : 'imageTasks.reasons.dependency_unavailable')
  const key = 'imageTasks.reasons.' + reason
  const translated = t(key)
  return translated === key ? reason : translated
}

function selectMode(next: Mode) {
  if (next === mode.value) return
  void router.replace({ path: '/image-tasks', query: { mode: next } })
}

onMounted(async () => {
  await refreshImageTaskModes(true)
})

</script>

<style scoped>
.image-tasks-shell {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: var(--shell-zone-gap, 16px);
  min-height: 0;
  min-width: 0;
}

.mode-switcher {
  display: inline-flex;
  flex-shrink: 0;
}

.mode-switcher-track {
  display: inline-flex;
  gap: 4px;
  padding: 3px;
  border: 1px solid var(--surface-edge, rgba(148, 163, 184, 0.25));
  border-radius: var(--surface-radius-control);
  background: var(--surface-field, rgba(148, 163, 184, 0.06));
  max-width: 100%;
}

.mode-card {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: var(--control-height, 32px);
  padding: 4px 12px;
  border: 1px solid transparent;
  border-radius: var(--surface-radius-tag);
  text-align: left;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.mode-card:hover {
  background: var(--surface-hover, rgba(148, 163, 184, 0.12));
}

.mode-card-active {
  /* Theme-aware selected tint; a hardcoded white surface turned the active
     card into a white block in dark mode. */
  background: var(--surface-selected);
  border-color: rgb(var(--console-accent-500, 20 184 166) / 45%);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
}

.mode-card-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: var(--surface-radius-tag);
  background: rgba(99, 102, 241, 0.12);
  color: rgb(99, 102, 241);
}

.mode-card-title {
  font-size: 0.8125rem;
  font-weight: 600;
  white-space: nowrap;
}

@media (max-width: 639px) {
  .mode-switcher,
  .mode-switcher-track {
    width: 100%;
  }

  .mode-card {
    flex: 1 1 0%;
    justify-content: center;
  }
}

@media (max-width: 359px) {
  .mode-switcher-track {
    flex-direction: column;
  }
}
</style>
