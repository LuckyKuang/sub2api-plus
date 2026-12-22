<template>
  <section data-testid="frontend-switcher" class="border-b border-[var(--surface-edge)] px-4 py-3">
    <div class="flex items-center justify-between gap-2">
      <h3 class="text-sm font-medium surface-muted">{{ t('version.frontend.title') }}</h3>
      <span v-if="selection" class="text-xs font-medium text-primary-600 dark:text-primary-400">
        {{ t(`version.frontend.${selection.effective_frontend}`) }}
      </span>
    </div>
    <p v-if="error" role="alert" class="mt-2 text-xs text-red-600 dark:text-red-400">{{ error }}</p>
    <p v-if="loading" class="mt-2 text-xs surface-muted">{{ t('version.frontend.loading') }}</p>
    <div v-if="selection" class="mt-3 space-y-3">
      <div>
        <p class="mb-1.5 text-[11px] surface-muted">{{ t('version.frontend.personal') }}</p>
        <div class="grid grid-cols-3 gap-1 rounded-lg surface-inset p-1" role="group" :aria-label="t('version.frontend.personal')">
          <button v-for="flavor in (['default', 'vue', 'react'] as const)" :key="flavor" type="button" :disabled="saving"
            :aria-pressed="(selection.override_frontend || 'default') === flavor"
            :class="(selection.override_frontend || 'default') === flavor
              ? 'rounded-md surface-field px-2 py-1.5 text-xs font-medium text-primary shadow-sm'
              : 'rounded-md px-2 py-1.5 text-xs surface-muted hover:surface-hover'"
            @click="requestPreference(flavor)">
            {{ t(flavor === 'default' ? 'version.frontend.followDefault' : `version.frontend.${flavor}`) }}
          </button>
        </div>
      </div>
      <div>
        <p class="mb-1.5 text-[11px] surface-muted">{{ t('version.frontend.globalDefault') }}</p>
        <div class="grid grid-cols-2 gap-1 rounded-lg surface-inset p-1" role="group" :aria-label="t('version.frontend.globalDefault')">
          <button v-for="flavor in (['vue', 'react'] as const)" :key="flavor" type="button" :disabled="saving"
            :aria-pressed="selection.default_frontend === flavor"
            :class="selection.default_frontend === flavor
              ? 'rounded-md surface-field px-2 py-1.5 text-xs font-medium text-primary shadow-sm'
              : 'rounded-md px-2 py-1.5 text-xs surface-muted hover:surface-hover'"
            @click="requestDefault(flavor)">
            {{ t(`version.frontend.${flavor}`) }}
          </button>
        </div>
      </div>
    </div>
    <ConfirmDialog :show="!!pending" :title="pending?.kind === 'default' ? t('version.frontend.globalConfirmTitle') : t('version.frontend.switchConfirmTitle')"
      :message="pending?.kind === 'default' ? t('version.frontend.globalConfirmMessage') : t('version.frontend.switchConfirmMessage')"
      :confirm-text="t('common.confirm')" :cancel-text="t('common.cancel')" :loading="saving"
      @confirm="confirm" @cancel="pending = null" />
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { getFrontendSelection, setFrontendDefault, setFrontendPreference, type FrontendFlavor, type FrontendSelection } from '@/api/admin/system'
import ConfirmDialog from './ConfirmDialog.vue'

type Pending = { kind: 'preference' | 'default'; flavor: FrontendFlavor | 'default' } | null

const { t } = useI18n()
const selection = ref<FrontendSelection | null>(null)
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const pending = ref<Pending>(null)
const currentPreference = computed(() => selection.value?.override_frontend || 'default')

function errorText(cause: unknown, fallback: string): string {
  const value = cause as { response?: { data?: { message?: string } }; message?: string }
  return value?.response?.data?.message || value?.message || fallback
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    selection.value = await getFrontendSelection()
  } catch (cause) {
    error.value = errorText(cause, t('version.frontend.loadFailed'))
  } finally {
    loading.value = false
  }
}

function requestPreference(flavor: FrontendFlavor | 'default') {
  if (!selection.value || saving.value || currentPreference.value === flavor) return
  pending.value = { kind: 'preference', flavor }
}

function requestDefault(flavor: FrontendFlavor) {
  if (!selection.value || saving.value || selection.value.default_frontend === flavor) return
  pending.value = { kind: 'default', flavor }
}

async function confirm() {
  if (!pending.value || !selection.value || saving.value) return
  saving.value = true
  error.value = ''
  try {
    const next = pending.value.kind === 'preference'
      ? await setFrontendPreference(pending.value.flavor)
      : await setFrontendDefault(pending.value.flavor as FrontendFlavor)
    const shouldReload = next.effective_frontend !== selection.value.effective_frontend
    selection.value = next
    pending.value = null
    if (shouldReload) window.location.reload()
  } catch (cause) {
    error.value = errorText(cause, t('version.frontend.saveFailed'))
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>
