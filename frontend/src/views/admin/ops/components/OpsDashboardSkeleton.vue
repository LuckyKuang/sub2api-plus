<script setup lang="ts">
interface Props {
  fullscreen?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  fullscreen: false
})
</script>

<template>
  <div class="space-y-6">
    <!-- Header (matches OpsDashboardHeader + overview blocks) -->
    <div :class="['card', props.fullscreen ? 'p-8' : 'p-6']">
      <div class="flex flex-col gap-3 border-b border-[var(--surface-edge)] pb-4">
        <div class="flex flex-wrap items-baseline gap-3">
          <div class="h-6 w-44 animate-pulse rounded bg-gray-200 dark:bg-dark-700"></div>
          <div class="h-3 w-64 max-w-full animate-pulse rounded bg-gray-100 dark:bg-dark-700/70"></div>
        </div>
        <div v-if="!props.fullscreen" class="flex flex-wrap items-center justify-between gap-3">
          <div class="h-8 w-56 animate-pulse rounded-lg bg-gray-100 dark:bg-dark-700/70"></div>
          <div class="flex flex-wrap items-center gap-2.5 lg:ml-auto">
            <div class="h-8 w-[140px] animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
            <div class="h-8 w-[160px] animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
            <div class="h-8 w-[150px] animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
            <div class="h-8 w-8 animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
            <div class="h-8 w-24 animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
            <div class="h-8 w-24 animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
            <div class="h-8 w-8 animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
          </div>
        </div>
      </div>

      <div class="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div class="flex flex-col gap-3 lg:col-span-5">
          <div class="surface-subcard flex-1 p-4">
            <div class="grid h-full grid-cols-1 gap-4 md:grid-cols-[190px_1fr] md:items-center">
              <div class="h-28 animate-pulse rounded-lg bg-gray-100 dark:bg-dark-700/70"></div>
              <div class="space-y-3">
                <div class="h-4 w-32 animate-pulse rounded bg-gray-200 dark:bg-dark-700"></div>
                <div class="grid grid-cols-2 gap-3">
                  <div v-for="i in 4" :key="i" class="h-12 animate-pulse rounded-lg bg-gray-100 dark:bg-dark-700/70"></div>
                </div>
              </div>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <div v-for="i in 6" :key="i" class="h-16 animate-pulse rounded-lg bg-gray-100 dark:bg-dark-700/70"></div>
          </div>
        </div>

        <div class="lg:col-span-7">
          <div class="grid h-full grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div v-for="i in 7" :key="i" class="h-24 animate-pulse rounded-lg bg-gray-100 dark:bg-dark-700/70"></div>
          </div>
        </div>
      </div>
    </div>

    <!-- Row: Concurrency + Throughput (matches OpsDashboard.vue) -->
    <div class="grid grid-cols-1 gap-6 lg:grid-cols-4">
      <div :class="['h-[360px] card lg:col-span-1', props.fullscreen ? 'p-8' : 'p-6']">
        <div class="h-4 w-44 animate-pulse rounded bg-gray-200 dark:bg-dark-700"></div>
        <div class="mt-6 h-64 animate-pulse rounded-lg bg-gray-100 dark:bg-dark-700/70"></div>
      </div>
      <div :class="['h-[360px] card lg:col-span-1', props.fullscreen ? 'p-8' : 'p-6']">
        <div class="h-4 w-44 animate-pulse rounded bg-gray-200 dark:bg-dark-700"></div>
        <div class="mt-6 h-64 animate-pulse rounded-lg bg-gray-100 dark:bg-dark-700/70"></div>
      </div>
      <div :class="['h-[360px] card lg:col-span-2', props.fullscreen ? 'p-8' : 'p-6']">
        <div class="h-4 w-56 animate-pulse rounded bg-gray-200 dark:bg-dark-700"></div>
        <div class="mt-6 h-64 animate-pulse rounded-lg bg-gray-100 dark:bg-dark-700/70"></div>
      </div>
    </div>

    <!-- Row: Visual Analysis (baseline 3-up grid) -->
    <div class="grid grid-cols-1 gap-6 md:grid-cols-3">
      <div
        v-for="i in 3"
        :key="i"
        :class="['card', props.fullscreen ? 'p-8' : 'p-6']"
      >
        <div class="h-4 w-44 animate-pulse rounded bg-gray-200 dark:bg-dark-700"></div>
        <div class="mt-6 h-56 animate-pulse rounded-lg bg-gray-100 dark:bg-dark-700/70"></div>
      </div>
    </div>

    <!-- Alert Events -->
    <div :class="['card', props.fullscreen ? 'p-8' : 'p-6']">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div class="h-4 w-48 animate-pulse rounded bg-gray-200 dark:bg-dark-700"></div>
        <div v-if="!props.fullscreen" class="flex flex-wrap items-center gap-2">
          <div class="h-9 w-[140px] animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
          <div class="h-9 w-[120px] animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
          <div class="h-9 w-[120px] animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
        </div>
      </div>

      <div class="mt-6 space-y-3">
        <div v-for="i in 6" :key="i" class="surface-subcard flex items-center justify-between gap-4 p-4">
          <div class="flex-1 space-y-2">
            <div class="h-3 w-56 animate-pulse rounded bg-gray-200 dark:bg-dark-700"></div>
            <div class="h-3 w-80 max-w-full animate-pulse rounded bg-gray-100 dark:bg-dark-700/70"></div>
          </div>
          <div class="h-7 w-20 animate-pulse rounded-lg bg-gray-200 dark:bg-dark-700"></div>
        </div>
      </div>
    </div>
  </div>
</template>
