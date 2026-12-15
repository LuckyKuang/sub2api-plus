<template>
  <article class="surface-subcard flex min-h-0 min-w-0 flex-col overflow-hidden text-xs">
    <header class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--surface-edge)] px-3 py-2">
      <div class="flex min-w-0 flex-wrap items-center gap-2 surface-muted">
        <strong class="max-w-full truncate text-gray-900 dark:text-white" :title="title">{{ title }}</strong>
        <slot name="metadata" />
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <template v-if="result.has_artifact">
          <button v-if="size && !raw" type="button" class="table-action" @click="fit = !fit">
            {{ fit ? '100%' : copy.fitArtifact }}
          </button>
          <button v-if="result.response && !failed" type="button" class="table-action" @click="raw = !raw">
            {{ raw ? copy.showPreview : copy.rawResponse }}
          </button>
          <button type="button" class="table-action" @click="reload">
            <Icon name="refresh" size="sm" />
            {{ copy.reloadArtifact }}
          </button>
        </template>
        <slot name="actions" />
      </div>
    </header>
    <p v-if="failed" role="alert" class="p-3 text-red-600 dark:text-red-400">{{ copy.artifactFailed }}</p>
    <pre v-if="raw || failed || !result.has_artifact" class="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words p-3">{{ result.response || result.error_code || '—' }}</pre>
    <div v-show="result.has_artifact && !failed && !raw" ref="stage" class="relative min-h-0 flex-1 overflow-auto bg-white">
      <p v-if="!size" role="status" class="absolute inset-0 grid place-items-center text-gray-600">{{ copy.loading }}</p>
      <div class="mx-auto overflow-hidden" :style="bounds">
        <iframe
          v-if="url"
          ref="frame"
          :key="request"
          :title="copy.artifact + ' · ' + title"
          :src="url"
          sandbox="allow-scripts"
          class="block origin-top-left border-0"
          :class="{ invisible: !size }"
          :style="{ width: width + 'px', height: height + 'px', transform: 'scale(' + scale + ')' }"
          @load="onLoad"
          @error="fail"
        />
      </div>
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useElementSize, useEventListener } from '@vueuse/core'
import { useI18n } from 'vue-i18n'
import { getQualityArtifactUrl, type QualityResult } from '@/api/admin/qualityInspection'
import Icon from '@/components/icons/Icon.vue'

const props = defineProps<{ result: QualityResult; title: string }>()
const emit = defineEmits<{ close: [] }>()
const { tm } = useI18n()
const copy = computed(() => tm('admin.qualityInspection') as Record<string, string>)
const frame = ref<HTMLIFrameElement>()
const stage = ref<HTMLElement>()
const { width: availableWidth, height: availableHeight } = useElementSize(stage)
const url = ref('')
const size = ref<{ width: number; height: number }>()
const failed = ref(false)
const fit = ref(true)
const raw = ref(false)
let request = 0
let timeout: ReturnType<typeof setTimeout>

const width = computed(() => Math.max(size.value?.width ?? 0, availableWidth.value))
const height = computed(() => Math.max(size.value?.height ?? 0, availableHeight.value))
const scale = computed(() => fit.value && size.value
  ? Math.min(1, availableWidth.value / width.value, availableHeight.value / height.value)
  : 1)
const bounds = computed(() => ({
  width: width.value * scale.value + 'px',
  height: height.value * scale.value + 'px',
  marginTop: Math.max(0, (availableHeight.value - height.value * scale.value) / 2) + 'px',
}))

function fail() {
  clearTimeout(timeout)
  request++
  url.value = ''
  failed.value = true
}

function onLoad() {
  // A sandboxed HTTP error page fires load without the size message.
  if (size.value) return
  clearTimeout(timeout)
  timeout = setTimeout(fail, 1500)
}

async function reload() {
  const current = ++request
  clearTimeout(timeout)
  failed.value = false
  raw.value = false
  size.value = undefined
  url.value = ''
  timeout = setTimeout(fail, 15000)
  try {
    const data = await getQualityArtifactUrl(props.result.id)
    if (request !== current) return
    if (!data.url) return fail()
    url.value = data.url
  } catch {
    if (request === current) fail()
  }
}

useEventListener(window, 'message', (event: MessageEvent) => {
  if (!frame.value?.contentWindow || event.source !== frame.value.contentWindow || event.origin !== 'null') return
  const data = event.data
  if (data?.type === 'quality-preview-close') {
    emit('close')
    return
  }
  if (data?.type !== 'quality-preview-size' || size.value) return
  if (![data.width, data.height].every(n => Number.isInteger(n) && n > 0 && n <= 16384)) return
  clearTimeout(timeout)
  size.value = { width: data.width, height: data.height }
})

onMounted(() => {
  if (props.result.has_artifact) reload()
})
onBeforeUnmount(() => {
  request++
  clearTimeout(timeout)
})
</script>
