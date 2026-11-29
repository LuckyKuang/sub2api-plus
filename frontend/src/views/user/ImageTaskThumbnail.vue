<template>
  <img
    v-if="src && failedSrc !== src"
    :src="src"
    alt=""
    class="block h-auto w-auto object-contain"
    loading="lazy"
    decoding="async"
    referrerpolicy="no-referrer"
    @error="failedSrc = src"
  />
  <span v-else class="inline-flex items-center justify-center surface-muted" :role="compact ? 'img' : undefined" :aria-label="compact ? placeholder : undefined" :title="compact ? placeholder : undefined">
    <Icon v-if="compact" name="exclamationCircle" size="sm" aria-hidden="true" />
    <template v-else>{{ placeholder }}</template>
  </span>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import Icon from '@/components/icons/Icon.vue'

defineProps<{ src: string; placeholder: string; compact?: boolean }>()
const failedSrc = ref('')
</script>
