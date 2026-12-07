<template>
  <component :is="embedded ? 'div' : AppLayout" v-bind="shellProps">
    <TablePageLayout>
      <template #filters>
        <div class="card flex flex-col gap-2.5 p-3 sm:px-4 sm:py-3">
          <div class="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
            <div class="filter-bar w-full xl:w-auto">
              <div class="filter-field">
                <Select
                  v-model="filters.platform"
                  :options="platformFilterOptions"
                  :disabled="loadingTasks"
                  :searchable="false"
                  data-testid="async-image-platform-filter"
                  :aria-label="t('asyncImage.filters.allPlatforms')"
                  @change="applyFilters"
                />
              </div>
              <div class="filter-field">
                <Select
                  v-model="filters.model"
                  :options="modelFilterOptions"
                  :aria-label="t('asyncImage.filters.modelPlaceholder')"
                  data-testid="async-image-model-filter"
                  @change="applyFilters"
                />
              </div>
              <div class="filter-field">
                <Select
                  v-model="filters.status"
                  :options="statusFilterOptions"
                  :disabled="loadingTasks"
                  :searchable="false"
                  data-testid="async-image-status-filter"
                  :aria-label="t('asyncImage.filters.allStatuses')"
                  @change="applyFilters"
                />
              </div>
              <div class="filter-field filter-field--date">
                <DateTimePicker v-model="filters.since" :max="filters.until || undefined" :aria-label="t('asyncImage.filters.since')" :placeholder="t('asyncImage.filters.since')" data-testid="async-image-since-filter" @change="applyFilters" />
              </div>
              <div class="filter-field filter-field--date">
                <DateTimePicker v-model="filters.until" :min="filters.since || undefined" :aria-label="t('asyncImage.filters.until')" :placeholder="t('asyncImage.filters.until')" data-testid="async-image-until-filter" @change="applyFilters" />
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-2 xl:flex-shrink-0">
              <button type="button" class="btn btn-secondary h-[var(--control-height)]" :disabled="loadingTasks" :title="t('asyncImage.actions.refresh')" @click="refreshHistory">
                <Icon name="refresh" size="sm" :class="loadingTasks ? 'animate-spin' : ''" />
              </button>
              <button v-support-readonly type="button" class="btn btn-primary h-[var(--control-height)]" :disabled="!canSubmit || supportMode" @click="openCreateDialog">
                <Icon name="plus" size="sm" class="mr-1.5" />
                {{ t('asyncImage.actions.create') }}
              </button>
            </div>
          </div>
          <p v-if="!embedded" class="text-xs surface-muted">{{ t('asyncImage.list.historyHint') }}</p>
        </div>
      </template>

      <template #table>
        <DataTable class="workspace-table-viewport" :columns="columns" :data="tasks" :loading="loadingTasks" row-key="task_id">
          <template #cell-prompt_preview="{ row }">
            <!-- One row per record: the task id used to sit on a second line and
                 stretched every row, so it moved into the cell tooltip. -->
            <p class="task-cell-prompt text-sm text-gray-800 dark:text-gray-100" :title="promptTitle(row)">
              {{ row.prompt_preview || '-' }}
            </p>
          </template>

          <template #cell-model="{ row }">
            <span class="block max-w-[140px] truncate text-sm surface-muted" :title="row.model || ''">
              {{ row.model || '-' }}
            </span>
          </template>

          <template #cell-request_type="{ row }">
            <span class="badge" :class="requestTypeClass(row.request_type)">{{ requestTypeLabel(row.request_type) }}</span>
          </template>

          <template #cell-status="{ row }">
            <span class="badge" :class="statusClass(row.status)">{{ statusLabel(row.status) }}</span>
            <p v-if="row.api_key_deleted" class="mt-1 text-xs surface-muted">{{ t('asyncImage.detail.deletedKey') }}</p>
            <p v-if="row.execution_status === 'unconfirmed'" class="mt-1 text-xs surface-muted">{{ t('asyncImage.detail.unconfirmed') }}</p>
            <!-- Only a finished task can have a real read problem: while it runs,
                 and for a failed task, "unarchived" is the expected state. -->
            <p v-if="row.status === 'completed' && row.read_status && row.read_status !== 'readable' && row.read_status !== 'thumbnail_unavailable'" class="task-cell-note mt-1 text-xs surface-muted" :title="t('asyncImage.readStatus.' + row.read_status)">{{ t('asyncImage.readStatus.' + row.read_status) }}</p>
          </template>

          <template #cell-result="{ row }">
            <div
              v-if="row.status === 'completed'"
              class="inline-grid justify-items-center gap-1 align-middle"
              :class="row.thumbnail_urls.length > 1 ? 'grid-cols-2' : 'grid-cols-1'"
            >
              <div v-for="(url, index) in taskThumbnails(row)" :key="index">
                <ImageTaskThumbnail
                  :src="url"
                  :placeholder="thumbnailPlaceholder(row)"
                  compact
                  class="max-h-12 max-w-16 rounded"
                />
              </div>
            </div>
            <span v-else-if="row.status === 'failed'" class="task-cell-error block text-xs text-red-600 dark:text-red-300" :title="row.error?.message || ''">{{ row.error?.message || '-' }}</span>
            <span v-else class="text-xs surface-muted">-</span>
          </template>

          <template #cell-duration="{ row }">
            <span
              class="task-cell-time text-sm tabular-nums surface-muted"
              :data-testid="`task-duration-${row.task_id}`"
            >{{ formatTaskDuration(row) }}</span>
          </template>

          <template #cell-created_at="{ row }">
            <span class="task-cell-time text-sm surface-muted">{{ formatDate(row.created_at) }}</span>
          </template>

          <template #cell-actions="{ row }">
            <div class="flex justify-center gap-1">
              <button type="button" class="icon-button" :title="t('asyncImage.actions.view')" :data-testid="`view-task-${row.task_id}`" @click="openTask(row)">
                <Icon name="eye" size="sm" />
              </button>
              <button v-support-readonly
                v-if="canDeleteTask(row)"
                type="button"
                class="icon-button icon-button-danger"
                :disabled="deletingTaskId === row.task_id"
                :title="t('asyncImage.actions.delete')"
                :data-testid="`delete-task-${row.task_id}`"
                @click="deleteTarget = row"
              >
                <Icon :name="deletingTaskId === row.task_id ? 'refresh' : 'trash'" size="sm" :class="deletingTaskId === row.task_id ? 'animate-spin' : ''" />
              </button>
            </div>
          </template>

          <template #empty>
            <div class="flex min-h-[260px] flex-col items-center justify-center px-6 py-10 text-center">
              <Icon name="sparkles" size="xl" class="mb-4 h-12 w-12 surface-muted" />
              <p class="text-lg font-medium text-gray-900 dark:text-gray-100">{{ t('asyncImage.list.empty') }}</p>
              <p class="mt-1 max-w-md text-sm surface-muted">{{ t('asyncImage.list.emptyHint') }}</p>
            </div>
          </template>
        </DataTable>
      </template>

      <template #pagination>
        <Pagination
          v-if="tasks.length || offset > 0"
          :total="null"
          :has-more="hasMore"
          :page="currentPage"
          :page-size="PAGE_SIZE"
          :show-page-size-selector="false"
          :disabled="loadingTasks"
          @update:page="handlePageChange"
        />
      </template>
    </TablePageLayout>

    <BaseDialog :show="showCreateDialog" :title="t('asyncImage.create.title')" width="wide" @close="closeCreateDialog">
      <form v-support-readonly class="space-y-5" @submit.prevent="submitTask">
        <div v-if="eligibleKeys.length === 0" class="rounded border border-amber-200 bg-amber-50/[0.15] px-3 py-2 text-sm text-amber-800 dark:border-amber-800/60 dark:bg-amber-900/20 dark:text-amber-200">
          {{ t('asyncImage.create.noKeys') }}
        </div>
        <div v-else class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div class="sm:col-span-2">
            <span class="input-label">{{ t('asyncImage.create.mode') }}</span>
            <div class="segmented-control mt-2">
              <button
                type="button"
                class="segmented-option"
                :class="{ 'is-active': form.mode === 'generation' }"
                :disabled="submitting"
                @click="form.mode = 'generation'"
              >
                {{ t('asyncImage.create.generation') }}
              </button>
              <button
                type="button"
                class="segmented-option"
                :class="{ 'is-active': form.mode === 'edit' }"
                :disabled="submitting"
                @click="form.mode = 'edit'"
              >
                {{ t('asyncImage.create.edit') }}
              </button>
            </div>
          </div>
          <label class="block">
            <span class="input-label">{{ t('asyncImage.create.apiKey') }}</span>
            <Select
              v-model="form.apiKeyId"
              class="w-full"
              :disabled="submitting"
              @change="loadFormModels"
              :searchable="false"
              :options="eligibleKeys.map(key => ({ value: key.id, label: key.name }))"
            />
          </label>
          <label class="block">
            <span class="input-label">{{ t('asyncImage.create.model') }}</span>
            <Select
              v-model="form.model"
              class="w-full"
              :disabled="loadingModels || availableModels.length === 0 || submitting"
              @change="onModelChanged"
              :searchable="false"
              :options="[...(loadingModels ? [{ value: '', label: t('asyncImage.create.modelsLoading'), disabled: true }] : []), ...(!(loadingModels) && (availableModels.length === 0) ? [{ value: '', label: t('asyncImage.create.noModels'), disabled: true }] : []), ...availableModels.map(model => ({ value: model, label: model }))]"
            />
          </label>
          <label class="block sm:col-span-2">
            <span class="input-label">{{ t('asyncImage.create.prompt') }}</span>
            <textarea v-model="form.prompt" class="input min-h-32 w-full resize-y" :placeholder="t('asyncImage.create.promptPlaceholder')" />
          </label>
          <div v-if="form.mode === 'edit'" class="space-y-4 sm:col-span-2">
            <div>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span class="input-label">{{ t('asyncImage.create.referenceImages') }}</span>
                  <p class="mt-1 text-xs surface-muted">{{ t('asyncImage.create.referenceImagesHint') }}</p>
                </div>
                <label class="btn btn-secondary btn-sm cursor-pointer" :class="editImages.length >= MAX_EDIT_INPUT_IMAGES ? 'pointer-events-none opacity-60' : ''">
                  <Icon name="upload" size="sm" class="mr-1.5" />
                  {{ t('asyncImage.create.addReferenceImages') }}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    class="hidden"
                    :disabled="submitting || editImages.length >= MAX_EDIT_INPUT_IMAGES"
                    @change="handleReferenceImageFiles"
                  />
                </label>
              </div>
              <div v-if="editImages.length" class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div v-for="(image, index) in editImages" :key="image.url" class="relative overflow-hidden rounded border border-[var(--surface-edge)] surface-inset">
                  <img :src="image.url" :alt="image.file.name" class="aspect-square h-full w-full object-cover" />
                  <button type="button" class="absolute right-1 top-1 inline-flex h-6 w-6 items-center justify-center rounded bg-black/60 text-white hover:bg-red-600" :title="t('asyncImage.create.removeReferenceImage')" :disabled="submitting" @click="removeReferenceImage(index)">
                    <Icon name="x" size="xs" />
                  </button>
                  <p class="truncate px-2 py-1.5 text-xs surface-muted" :title="image.file.name">{{ image.file.name }}</p>
                </div>
              </div>
              <p v-else class="mt-3 text-sm text-amber-700 dark:text-amber-300">{{ t('asyncImage.create.referenceImageRequired') }}</p>
            </div>
            <div class="border-t border-[var(--surface-edge)] pt-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span class="input-label">{{ t('asyncImage.create.maskImage') }}</span>
                  <p class="mt-1 text-xs surface-muted">{{ t('asyncImage.create.maskImageHint') }}</p>
                </div>
                <label class="btn btn-secondary btn-sm cursor-pointer" :class="!editImages.length || editMask ? 'pointer-events-none opacity-60' : ''">
                  <Icon name="upload" size="sm" class="mr-1.5" />
                  {{ t('asyncImage.create.addMaskImage') }}
                  <input
                    type="file"
                    accept="image/png,image/webp"
                    class="hidden"
                    :disabled="submitting || !editImages.length || !!editMask"
                    @change="handleMaskImageFile"
                  />
                </label>
              </div>
              <div v-if="editMask" class="mt-3 flex max-w-sm items-center gap-3 rounded border border-[var(--surface-edge)] surface-inset p-2">
                <img :src="editMask.url" :alt="editMask.file.name" class="h-14 w-14 rounded object-cover" />
                <p class="min-w-0 flex-1 truncate text-sm surface-muted" :title="editMask.file.name">{{ editMask.file.name }}</p>
                <button type="button" class="icon-button" :title="t('asyncImage.create.removeMaskImage')" :disabled="submitting" @click="removeMaskImage">
                  <Icon name="x" size="xs" />
                </button>
              </div>
            </div>
          </div>
          <label class="block">
            <span class="input-label">{{ t('asyncImage.create.size') }}</span>
            <Select
              v-model="form.size"
              class="w-full"
              :searchable="false"
              :options="sizeOptions.map(option => ({ value: option.value, label: option.label }))"
            />
          </label>
          <label v-if="selectedModelUsesAspectRatio" class="block">
            <span class="input-label">{{ t('asyncImage.create.aspectRatio') }}</span>
            <Select
              v-model="form.aspectRatio"
              class="w-full"
              :searchable="false"
              :options="aspectRatioOptions"
            />
          </label>
          <div v-if="usingCustomSize" class="grid grid-cols-1 gap-4 sm:col-span-2 sm:grid-cols-2">
            <label class="block">
              <span class="input-label">{{ t('asyncImage.create.width') }}</span>
              <input v-model.number="form.customWidth" type="number" min="16" max="3840" step="16" class="input w-full" />
            </label>
            <label class="block">
              <span class="input-label">{{ t('asyncImage.create.height') }}</span>
              <input v-model.number="form.customHeight" type="number" min="16" max="3840" step="16" class="input w-full" />
            </label>
            <p v-if="customSizeError" class="sm:col-span-2 text-xs text-red-600 dark:text-red-300">{{ customSizeError }}</p>
            <p v-else-if="customSizeExperimental" class="sm:col-span-2 text-xs text-amber-700 dark:text-amber-300">{{ t('asyncImage.create.experimentalSizeHint') }}</p>
          </div>
          <label v-if="selectedModelUsesQuality" class="block">
            <span class="input-label">{{ t('asyncImage.create.quality') }}</span>
            <Select
              v-model="form.quality"
              class="w-full"
              :searchable="false"
              :options="[{ value: 'auto', label: t('asyncImage.create.qualityAuto') }, { value: 'low', label: t('asyncImage.create.qualityLow') }, { value: 'medium', label: t('asyncImage.create.qualityMedium') }, { value: 'high', label: t('asyncImage.create.qualityHigh') }]"
            />
          </label>
          <label class="block">
            <span class="input-label">{{ t('asyncImage.create.count') }}</span>
            <Select
              v-model="form.n"
              class="w-full"
              :searchable="false"
              :options="[{ value: 1, label: '1' }, { value: 2, label: '2' }, { value: 3, label: '3' }, { value: 4, label: '4' }]"
            />
          </label>
        </div>
        <div class="flex justify-end gap-2 border-t border-[var(--surface-edge)] pt-4">
          <button type="button" class="btn btn-secondary" @click="closeCreateDialog">{{ t('common.cancel') }}</button>
          <button type="submit" class="btn btn-primary" :disabled="!canSubmit || submitting || eligibleKeys.length === 0 || loadingModels || !form.model || (form.mode === 'edit' && editImages.length === 0)">
            <Icon v-if="submitting" name="refresh" size="sm" class="mr-2 animate-spin" />
            {{ submitting ? t('common.submitting') : t('asyncImage.actions.submit') }}
          </button>
        </div>
      </form>
    </BaseDialog>

    <BaseDialog :show="!!selectedTask" :title="t('asyncImage.detail.title')" width="extra-wide" @close="selectedTask = null">
      <div v-if="selectedTask" class="space-y-5">
        <div class="surface-subcard grid grid-cols-1 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-6">
          <div>
            <p class="text-xs surface-muted">{{ t('asyncImage.columns.status') }}</p>
            <span class="mt-1 inline-flex badge" :class="statusClass(selectedTask.status)">{{ statusLabel(selectedTask.status) }}</span>
            <p v-if="selectedTask.api_key_deleted" class="mt-1 text-sm surface-muted">{{ t('asyncImage.detail.deletedKey') }}</p>
            <p v-if="selectedTask.execution_status === 'unconfirmed'" class="mt-1 text-sm surface-muted">{{ t('asyncImage.detail.unconfirmed') }}</p>
            <p v-if="selectedTask.archive_status" class="mt-1 text-sm surface-muted">{{ t('asyncImage.archiveStatus.' + selectedTask.archive_status) }}</p>
            <p v-if="selectedTask.read_status && selectedTask.read_status !== 'readable' && selectedTask.read_status !== 'thumbnail_unavailable'" class="mt-1 text-sm surface-muted">{{ t('asyncImage.readStatus.' + selectedTask.read_status) }}</p>
          </div>
          <div>
            <p class="text-xs surface-muted">{{ t('asyncImage.create.model') }}</p>
            <p class="mt-1 truncate text-sm font-medium text-gray-900 dark:text-white">{{ selectedTask.model || '-' }}</p>
          </div>
          <div>
            <p class="text-xs surface-muted">{{ t('asyncImage.columns.type') }}</p>
            <span class="mt-1 inline-flex badge" :class="requestTypeClass(selectedTask.request_type)">{{ requestTypeLabel(selectedTask.request_type) }}</span>
          </div>
          <div>
            <p class="text-xs surface-muted">{{ t('asyncImage.detail.taskId') }}</p>
            <p class="mt-1 truncate font-mono text-xs surface-muted" :title="selectedTask.task_id">{{ selectedTask.task_id }}</p>
          </div>
          <div>
            <p class="text-xs surface-muted">{{ t('asyncImage.detail.requestedImages') }}</p>
            <p class="mt-1 text-sm font-medium tabular-nums text-gray-900 dark:text-white">{{ selectedTask.requested_images || 1 }}</p>
          </div>
          <div>
            <p class="text-xs surface-muted">{{ t('asyncImage.detail.actualImages') }}</p>
            <p class="mt-1 text-sm font-medium tabular-nums text-gray-900 dark:text-white">{{ selectedTask.actual_images ?? 0 }}</p>
          </div>
        </div>
        <div class="surface-subcard p-4">
          <p class="text-xs surface-muted">{{ t('asyncImage.detail.prompt') }}</p>
          <p class="mt-1 whitespace-pre-wrap text-sm text-gray-800 dark:text-gray-100">{{ selectedTask.prompt_preview || '-' }}</p>
        </div>
        <div v-if="selectedTask.status === 'failed'" class="rounded border border-red-200 bg-red-50/[0.15] px-3 py-2 text-sm text-red-800 dark:border-red-900/70 dark:bg-red-950/30 dark:text-red-200">
          <span class="font-medium">{{ t('asyncImage.detail.error') }}: </span>{{ selectedTask.error?.message || '-' }}
        </div>
        <div v-else-if="selectedTask.status === 'processing'" class="rounded border border-blue-200 bg-blue-50/[0.15] px-3 py-2 text-sm text-blue-800 dark:border-blue-900/70 dark:bg-blue-950/30 dark:text-blue-200">
          {{ t(selectedTask.execution_status === 'unconfirmed' ? 'asyncImage.detail.unconfirmed' : 'asyncImage.detail.pending') }}
        </div>
        <div v-else-if="!loadingDetail" class="space-y-3">
          <div v-if="imageCountMismatch(selectedTask)" class="rounded border border-amber-200 bg-amber-50/[0.15] px-3 py-2 text-sm text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200">
            {{ t('asyncImage.detail.countMismatch', { requested: selectedTask.requested_images || 1, actual: selectedTask.actual_images ?? 0 }) }}
          </div>
          <div v-if="selectedTask.download_available" class="flex justify-end">
            <button type="button" class="btn btn-secondary btn-sm" :disabled="downloading" @click="downloadSelectedTask">
              <Icon :name="downloading ? 'refresh' : 'download'" size="sm" class="mr-1.5" :class="downloading ? 'animate-spin' : ''" />
              {{ downloading ? t('common.submitting') : t('asyncImage.actions.downloadAll') }}
            </button>
          </div>
          <div class="grid items-start justify-items-center gap-4" :class="selectedTask.thumbnail_urls.length > 1 ? 'sm:grid-cols-2' : ''">
            <ImageTaskThumbnail
              v-for="(url, index) in taskThumbnails(selectedTask)"
              :key="index"
              :src="url"
              :placeholder="thumbnailPlaceholder(selectedTask)"
              class="max-h-[65dvh] max-w-full rounded text-sm"
            />
          </div>
        </div>
        <p v-else class="text-sm surface-muted">{{ t('common.loading') }}</p>
      </div>
    </BaseDialog>

    <ConfirmDialog
      :show="!!deleteTarget"
      :title="t('asyncImage.delete.title')"
      :message="deleteConfirmMessage"
      :confirm-text="t('common.delete')"
      :cancel-text="t('common.cancel')"
      :loading="!!deletingTaskId"
      danger
      @confirm="confirmDeleteTask"
      @cancel="deleteTarget = null"
    />
  </component>
</template>

<script setup lang="ts">
import { supportReadonly as vSupportReadonly } from '@/directives/supportReadonly'
import { computed, onBeforeUnmount, onMounted, provide, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import AppLayout from '@/components/layout/AppLayout.vue'
import TablePageLayout from '@/components/layout/TablePageLayout.vue'
import DataTable from '@/components/common/DataTable.vue'
import Pagination from '@/components/common/Pagination.vue'
import BaseDialog from '@/components/common/BaseDialog.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import Select, { type SelectOption } from '@/components/common/Select.vue'
import ImageTaskThumbnail from './ImageTaskThumbnail.vue'
import Icon from '@/components/icons/Icon.vue'
import { keysAPI } from '@/api'
import { AsyncImageDownloadValidationError, listAsyncImageModels, preferredAsyncImageModel, saveAsyncImageBlob, submitAsyncImageEdit, submitAsyncImageGeneration } from '@/api/asyncImage'
import { deleteUserImageTask, downloadUserImageTaskZip, getUserImageTask, getUserImageTaskFilters, listUserImageTasks, type ConsoleImageTask, type ImageTaskHistoryFilters } from '@/api/imageTasks'
import { keyAllowsAsyncImage } from '@/composables/useAsyncImageAccess'
import { USER_TABLE_LAYOUT_KEY } from '@/composables/useUserTableLayout'
import { adminSupportContext } from '@/utils/adminSupportContext'
import DateTimePicker from '@/components/common/DateTimePicker.vue'
import { useAppStore } from '@/stores/app'
import { DEFAULT_GEMINI_ASPECT_RATIO, GEMINI_ASPECT_RATIOS, GEMINI_IMAGE_SIZES, imageModelFamily, isGPTImage2, isGPTImage2ExperimentalSize, validateGPTImage2CustomSize } from '@/utils/asyncImageSize'
import type { Column } from '@/components/common/types'
import type { ApiKey } from '@/types'

const POLL_INTERVAL_MS = 3000
const THUMBNAIL_POLL_WINDOW_MS = 120_000
const PAGE_SIZE = 20
const MAX_EDIT_INPUT_IMAGES = 4
const MAX_EDIT_UPLOAD_FILE_BYTES = 20 * 1024 * 1024
const MAX_EDIT_UPLOAD_TOTAL_BYTES = 40 * 1024 * 1024
const supportedEditImageTypes = new Set(['image/png', 'image/jpeg', 'image/webp'])
const supportedMaskImageTypes = new Set(['image/png', 'image/webp'])

type AsyncImageMode = 'generation' | 'edit'

interface EditImageUpload {
  file: File
  url: string
}

const props = withDefaults(defineProps<{ embedded?: boolean; canSubmit?: boolean }>(), { canSubmit: false })

// One table row per task at every desktop width: the user console's per-record
// card fallback stacked a task into several rows inside the mode shell.
provide(USER_TABLE_LAYOUT_KEY, computed(() => false))
const shellProps = computed(() => props.embedded ? { class: 'image-task-embedded' } : { appearance: 'user', workspace: true })

const { t } = useI18n()
const appStore = useAppStore()
const apiKeys = ref<ApiKey[]>([])
const loadingModels = ref(false)
const loadingTasks = ref(false)
const submitting = ref(false)
const downloading = ref(false)
const tasks = ref<ConsoleImageTask[]>([])
const availableModels = ref<string[]>([])
const historyFilters = ref<ImageTaskHistoryFilters>({ platforms: [], models: [] })
const hasMore = ref(false)
const offset = ref(0)
const showCreateDialog = ref(false)
const selectedTask = ref<ConsoleImageTask | null>(null)
const loadingDetail = ref(false)
const deleteTarget = ref<ConsoleImageTask | null>(null)
const deletingTaskId = ref('')
let pollTimer: ReturnType<typeof setTimeout> | null = null
let modelRequestID = 0
let taskListRequestID = 0
let detailRequestID = 0
let historyFilterRequestID = 0
let pollGeneration = 0
let disposed = false

const filters = reactive({ status: '', platform: '', model: '', since: '', until: '' })
const form = reactive({ apiKeyId: 0, mode: 'generation' as AsyncImageMode, model: '', prompt: '', size: '1024x1024', customWidth: 1024, customHeight: 1024, quality: 'auto', aspectRatio: DEFAULT_GEMINI_ASPECT_RATIO, n: 1 })
const editImages = ref<EditImageUpload[]>([])
const editMask = ref<EditImageUpload | null>(null)

// Support history reads are scoped to the validated target by the API client.
// Mutations remain unavailable throughout an administrator assistance session.
const supportMode = computed(() => adminSupportContext.value !== null)
const eligibleKeys = computed(() => apiKeys.value.filter(keyAllowsAsyncImage))
const platformFilterOptions = computed<SelectOption[]>(() => [
  { value: '', label: t('asyncImage.filters.allPlatforms') },
  ...historyFilters.value.platforms.map(platform => ({ value: platform, label: platform === 'unknown' ? t('asyncImage.filters.unknownPlatform') : platform === 'openai' ? 'OpenAI' : platform === 'grok' ? 'Grok' : platform })),
])
const modelFilterOptions = computed<SelectOption[]>(() => [
  { value: '', label: t('asyncImage.filters.allModels') },
  ...historyFilters.value.models.map(model => ({ value: model, label: model })),
])
const statusFilterOptions = computed<SelectOption[]>(() => [
  { value: '', label: t('asyncImage.filters.allStatuses') },
  { value: 'processing', label: t('asyncImage.status.processing') },
  { value: 'completed', label: t('asyncImage.status.completed') },
  { value: 'failed', label: t('asyncImage.status.failed') },
])
const formApiKey = computed(() => eligibleKeys.value.find(key => key.id === form.apiKeyId) || null)
const selectedModelFamily = computed(() => imageModelFamily(form.model))
const selectedModelIsGPTImage2 = computed(() => isGPTImage2(form.model))
const selectedModelUsesQuality = computed(() => selectedModelFamily.value === 'gpt')
const selectedModelUsesAspectRatio = computed(() => selectedModelFamily.value === 'gemini')
const aspectRatioOptions = computed(() => GEMINI_ASPECT_RATIOS.map(value => ({ value, label: value })))
const usingCustomSize = computed(() => selectedModelIsGPTImage2.value && form.size === 'custom')
const customSizeValidationCode = computed(() => usingCustomSize.value ? validateGPTImage2CustomSize(form.customWidth, form.customHeight) : null)
const customSizeError = computed(() => customSizeValidationCode.value ? t(`asyncImage.create.customSizeErrors.${customSizeValidationCode.value}`) : '')
const customSizeExperimental = computed(() => usingCustomSize.value && !customSizeValidationCode.value && isGPTImage2ExperimentalSize(form.customWidth, form.customHeight))
const currentPage = computed(() => Math.floor(offset.value / PAGE_SIZE) + 1)
const deleteConfirmMessage = computed(() => t('asyncImage.delete.confirm', { taskId: deleteTarget.value?.task_id || '' }))
const sizeOptions = computed(() => {
  if (selectedModelFamily.value === 'gemini') {
    // Gemini-compatible models (including the nano-banana aliases) reject
    // explicit non-square sizes; they take a resolution tier plus aspect_ratio.
    return GEMINI_IMAGE_SIZES.map(value => ({ value, label: value }))
  }
  if (!selectedModelIsGPTImage2.value) {
    return [
      { value: '1024x1024', label: '1024 x 1024' },
      { value: '1536x1024', label: '1536 x 1024' },
      { value: '1024x1536', label: '1024 x 1536' },
    ]
  }
  return [
    { value: 'auto', label: t('asyncImage.create.sizeAuto') },
    { value: '1024x1024', label: t('asyncImage.create.size1K') },
    { value: '1536x1024', label: t('asyncImage.create.sizeLandscape15K') },
    { value: '1024x1536', label: t('asyncImage.create.sizePortrait15K') },
    { value: '2048x2048', label: t('asyncImage.create.size2KSquare') },
    { value: '2048x1152', label: t('asyncImage.create.size2KWide') },
    { value: '2560x1440', label: t('asyncImage.create.sizeQHD') },
    { value: '3840x2160', label: t('asyncImage.create.size4KWide') },
    { value: '2160x3840', label: t('asyncImage.create.size4KPortrait') },
    { value: 'custom', label: t('asyncImage.create.sizeCustom') },
  ]
})
const columns = computed<Column[]>(() => [
  { key: 'prompt_preview', label: t('asyncImage.columns.prompt'), sortable: false, class: 'min-w-[240px] max-w-[320px]' },
  { key: 'model', label: t('asyncImage.columns.model'), sortable: false, class: 'w-40' },
  { key: 'request_type', label: t('asyncImage.columns.type'), sortable: false, class: 'w-24 text-center' },
  { key: 'status', label: t('asyncImage.columns.status'), sortable: false, class: 'w-28 text-center' },
  { key: 'result', label: t('asyncImage.columns.result'), sortable: false, class: 'w-[120px] text-center' },
  { key: 'duration', label: t('asyncImage.columns.duration'), sortable: false, class: 'w-28 text-right' },
  { key: 'created_at', label: t('asyncImage.columns.createdAt'), sortable: false, class: 'w-44' },
  { key: 'actions', label: t('asyncImage.columns.actions'), sortable: false, class: 'w-24 text-center' },
])

function formatDate(timestamp: number) {
  return timestamp ? new Date(timestamp * 1000).toLocaleString() : '-'
}

function formatTaskDuration(task: ConsoleImageTask): string {
  if (task.completed_at == null || !Number.isFinite(task.completed_at) || !Number.isFinite(task.created_at)) return '-'
  const seconds = task.completed_at - task.created_at
  if (!Number.isFinite(seconds) || seconds < 0) return '-'
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  return remainder ? `${minutes}m ${remainder}s` : `${minutes}m`
}

function canDeleteTask(task: ConsoleImageTask): boolean {
  return task.status === 'failed' ||
    (task.status === 'completed' && task.read_status === 'unarchived' && !task.download_available)
}

function statusLabel(status: string) {
  const key = `asyncImage.status.${status}`
  const translated = t(key)
  return translated === key ? status : translated
}

function statusClass(status: string) {
  if (status === 'completed') return 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
  if (status === 'failed') return 'bg-red-100/[0.15] text-red-700 dark:bg-red-900/30 dark:text-red-300'
  return 'bg-blue-100/[0.15] text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
}

function requestTypeLabel(requestType?: string) {
  return requestType === 'edit' ? t('asyncImage.requestTypes.edit') : t('asyncImage.requestTypes.generation')
}

function requestTypeClass(requestType?: string) {
  return requestType === 'edit'
    ? 'bg-violet-100/[0.15] text-violet-700 dark:bg-violet-900/30 dark:text-violet-300'
    : 'bg-cyan-100/[0.15] text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-300'
}

function taskThumbnails(task: ConsoleImageTask): string[] {
  return task.thumbnail_urls.length ? task.thumbnail_urls : ['']
}

function thumbnailPlaceholder(task: ConsoleImageTask): string {
  return t(task.thumbnail_pending ? 'asyncImage.detail.thumbnailPending' : 'asyncImage.detail.noImage')
}

function promptTitle(task: ConsoleImageTask): string {
  return [task.prompt_preview, task.task_id].filter(Boolean).join('\n')
}

async function loadHistoryFilters() {
  if (disposed) return
  const requestID = ++historyFilterRequestID
  try {
    const loaded = await getUserImageTaskFilters()
    if (!disposed && requestID === historyFilterRequestID) historyFilters.value = loaded
  } catch (error) {
    if (disposed || requestID !== historyFilterRequestID) return
    appStore.showError(errorMessage(error, t('asyncImage.errors.loadFilters')))
  }
}

async function refreshHistory() {
  await Promise.all([loadHistoryFilters(), loadTasks()])
}

async function openTask(task: ConsoleImageTask) {
  if (disposed) return
  const requestID = ++detailRequestID
  selectedTask.value = task
  loadingDetail.value = true
  try {
    const detail = await getUserImageTask(task.task_id)
    if (requestID === detailRequestID && selectedTask.value?.task_id === task.task_id) selectedTask.value = detail
  } catch (error) {
    if (requestID !== detailRequestID || selectedTask.value?.task_id !== task.task_id) return
    selectedTask.value = null
    appStore.showError(errorMessage(error, t('asyncImage.errors.refresh')))
  } finally {
    if (requestID === detailRequestID) {
      loadingDetail.value = false
      if (!pollTimer && !loadingTasks.value && needsTaskPoll(selectedTask.value)) schedulePolling()
    }
  }
}

function imageCountMismatch(task: ConsoleImageTask): boolean {
  if (task.status !== 'completed') return false
  const requested = task.requested_images || 1
  const actual = task.actual_images ?? 0
  return actual < requested
}

function errorMessage(error: unknown, fallback: string) {
  return (error as { message?: string })?.message || fallback
}

async function loadApiKeys() {
  if (disposed || supportMode.value) return
  try {
    const loadedKeys = [] as ApiKey[]
    let page = 1
    while (true) {
      const response = await keysAPI.list(page, 100, { sort_by: 'created_at', sort_order: 'desc' })
      if (disposed) return
      loadedKeys.push(...(response.items || []))
      const pages = Number.isFinite(response.pages) && response.pages > 0 ? response.pages : 1
      if (page >= pages || (response.items || []).length === 0) break
      page += 1
    }
    apiKeys.value = loadedKeys
  } catch (error) {
    if (disposed) return
    appStore.showError(errorMessage(error, t('asyncImage.errors.loadKeys')))
  }
}

async function loadFormModels() {
  if (disposed) return
  const key = formApiKey.value
  const requestID = ++modelRequestID
  availableModels.value = []
  form.model = ''
  if (!key) return

  loadingModels.value = true
  try {
    const models = await listAsyncImageModels(key.key)
    if (requestID !== modelRequestID) return
    availableModels.value = models
    form.model = preferredAsyncImageModel(models)
    onModelChanged()
  } catch (error) {
    if (requestID !== modelRequestID) return
    appStore.showError(errorMessage(error, t('asyncImage.errors.loadModels')))
  } finally {
    if (requestID === modelRequestID) loadingModels.value = false
  }
}

// Switching model switches the parameter profile: a size the new family does not
// offer falls back to the shared square default, and quality resets when the
// selected model does not accept it.
function onModelChanged() {
  if (!sizeOptions.value.some(option => option.value === form.size)) {
    form.size = selectedModelFamily.value === 'gemini' ? GEMINI_IMAGE_SIZES[0] : '1024x1024'
  }
  if (!selectedModelUsesQuality.value) form.quality = 'auto'
  if (!selectedModelUsesAspectRatio.value) form.aspectRatio = DEFAULT_GEMINI_ASPECT_RATIO
}

function totalEditUploadBytes() {
  return editImages.value.reduce((total, image) => total + image.file.size, editMask.value?.file.size || 0)
}

function revokeEditUpload(upload: EditImageUpload | null) {
  if (upload) URL.revokeObjectURL(upload.url)
}

function clearEditUploads() {
  editImages.value.forEach(revokeEditUpload)
  editImages.value = []
  revokeEditUpload(editMask.value)
  editMask.value = null
}

function uploadErrorFor(file: File, allowedTypes: Set<string>) {
  if (!allowedTypes.has(file.type)) return t('asyncImage.create.invalidUploadType')
  if (file.size > MAX_EDIT_UPLOAD_FILE_BYTES) return t('asyncImage.create.uploadFileTooLarge')
  return ''
}

function handleReferenceImageFiles(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || [])
  input.value = ''
  if (!files.length) return
  if (editImages.value.length + files.length > MAX_EDIT_INPUT_IMAGES) {
    appStore.showError(t('asyncImage.create.referenceImageLimit', { count: MAX_EDIT_INPUT_IMAGES }))
    return
  }
  const invalid = files.find(file => uploadErrorFor(file, supportedEditImageTypes))
  if (invalid) {
    appStore.showError(uploadErrorFor(invalid, supportedEditImageTypes))
    return
  }
  if (totalEditUploadBytes() + files.reduce((total, file) => total + file.size, 0) > MAX_EDIT_UPLOAD_TOTAL_BYTES) {
    appStore.showError(t('asyncImage.create.uploadTotalTooLarge'))
    return
  }
  editImages.value.push(...files.map(file => ({ file, url: URL.createObjectURL(file) })))
}

function handleMaskImageFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const error = uploadErrorFor(file, supportedMaskImageTypes)
  if (error) {
    appStore.showError(error)
    return
  }
  if (totalEditUploadBytes() + file.size > MAX_EDIT_UPLOAD_TOTAL_BYTES) {
    appStore.showError(t('asyncImage.create.uploadTotalTooLarge'))
    return
  }
  revokeEditUpload(editMask.value)
  editMask.value = { file, url: URL.createObjectURL(file) }
}

function removeReferenceImage(index: number) {
  const [removed] = editImages.value.splice(index, 1)
  revokeEditUpload(removed || null)
  if (index === 0 && editMask.value) removeMaskImage()
}

function removeMaskImage() {
  revokeEditUpload(editMask.value)
  editMask.value = null
}

function stopPolling() {
  pollGeneration++
  if (pollTimer) {
    clearTimeout(pollTimer)
    pollTimer = null
  }
}

function schedulePolling() {
  stopPolling()
  if (disposed || (!tasks.value.some(needsTaskPoll) && !needsTaskPoll(selectedTask.value))) return
  const generation = pollGeneration
  pollTimer = setTimeout(async () => {
    pollTimer = null
    await refreshActiveTasks(generation)
    if (!disposed && generation === pollGeneration) schedulePolling()
  }, POLL_INTERVAL_MS)
}

function needsTaskPoll(task: ConsoleImageTask | null): boolean {
  if (!task) return false
  if (task.status === 'processing') return true
  return task.thumbnail_pending === true && task.completed_at !== undefined
    && Date.now() - task.completed_at * 1000 < THUMBNAIL_POLL_WINDOW_MS
}

async function refreshActiveTasks(generation: number) {
  if (disposed || generation !== pollGeneration) return
  const active = tasks.value.filter(needsTaskPoll)
  const selection = selectedTask.value
  const selectionRequest = detailRequestID
  const detailRequest = selection && !loadingDetail.value && needsTaskPoll(selection)
    ? getUserImageTask(selection.task_id)
    : Promise.resolve(null)
  const [refreshed, detail] = await Promise.all([
    Promise.allSettled(active.map(task => getUserImageTask(task.task_id, 'small'))),
    detailRequest.catch(() => null),
  ])
  if (disposed || generation !== pollGeneration) return
  refreshed.forEach((result, index) => {
    if (result.status !== 'fulfilled') return
    const taskIndex = tasks.value.findIndex(task => task.task_id === active[index].task_id)
    if (taskIndex !== -1) tasks.value.splice(taskIndex, 1, result.value)
  })
  if (detail && selectionRequest === detailRequestID && selectedTask.value === selection) {
    selectedTask.value = detail
  }
}

async function loadTasks(showError = true): Promise<boolean> {
  if (disposed) return false
  const requestID = ++taskListRequestID
  stopPolling()
  loadingTasks.value = true
  try {
    const response = await listUserImageTasks({
      status: filters.status,
      platform: filters.platform,
      model: filters.model.trim(),
      since: filters.since ? Math.floor(new Date(filters.since).getTime() / 1000) : undefined,
      until: filters.until ? Math.floor(new Date(filters.until).getTime() / 1000) : undefined,
      limit: PAGE_SIZE,
      offset: offset.value,
    })
    if (requestID !== taskListRequestID) return false
    tasks.value = response.data || []
    hasMore.value = response.has_more === true
    return true
  } catch (error) {
    if (requestID !== taskListRequestID) return false
    tasks.value = []
    hasMore.value = false
    if (showError) appStore.showError(errorMessage(error, t('asyncImage.errors.loadTasks')))
    return false
  } finally {
    if (requestID === taskListRequestID) {
      loadingTasks.value = false
      schedulePolling()
    }
  }
}

function applyFilters() {
  if (filters.since && filters.until && new Date(filters.since).getTime() >= new Date(filters.until).getTime()) {
    appStore.showError(t('asyncImage.errors.invalidTimeRange'))
    return
  }
  offset.value = 0
  void loadTasks()
}

async function confirmDeleteTask() {
  const target = deleteTarget.value
  if (disposed || !target || deletingTaskId.value || supportMode.value) return

  deletingTaskId.value = target.task_id
  try {
    await deleteUserImageTask(target.task_id)
    if (disposed) return
    if (selectedTask.value?.task_id === target.task_id) selectedTask.value = null
    deleteTarget.value = null
    appStore.showSuccess(t('asyncImage.delete.success'))
    const loaded = await loadTasks()
    if (loaded && tasks.value.length === 0 && offset.value > 0) {
      offset.value = Math.max(0, offset.value - PAGE_SIZE)
      await loadTasks()
    }
  } catch (error) {
    if (disposed) return
    const code = (error as { code?: string })?.code
    appStore.showError(t(code === 'IMAGE_TASK_DELETE_NOT_ALLOWED'
      ? 'asyncImage.errors.deleteNotAllowed'
      : 'asyncImage.errors.delete'))
  } finally {
    if (!disposed) deletingTaskId.value = ''
  }
}

// The list is cursor-paged by offset, so the shared pager translates its page
// number into the offset and keeps the forward limit honest.
function handlePageChange(page: number) {
  const next = Math.max(0, (page - 1) * PAGE_SIZE)
  if (next === offset.value) return
  if (next > offset.value && !hasMore.value) return
  offset.value = next
  void loadTasks()
}

function openCreateDialog() {
  if (!props.canSubmit || supportMode.value) return
  form.apiKeyId = eligibleKeys.value[0]?.id || 0
  form.mode = 'generation'
  form.size = '1024x1024'
  form.customWidth = 1024
  form.customHeight = 1024
  form.quality = 'auto'
  clearEditUploads()
  showCreateDialog.value = true
  void loadFormModels()
}

function closeCreateDialog() {
  if (submitting.value) return
  showCreateDialog.value = false
  clearEditUploads()
}

async function downloadSelectedTask() {
  const task = selectedTask.value
  if (disposed || !task || downloading.value || !task.download_available) return
  downloading.value = true
  try {
    const blob = await downloadUserImageTaskZip(task.task_id)
    if (disposed) return
    saveAsyncImageBlob(blob, `${task.task_id}.zip`)
  } catch (error) {
    if (disposed) return
    appStore.showError(error instanceof AsyncImageDownloadValidationError
      ? t('asyncImage.errors.invalidArchive')
      : errorMessage(error, t('asyncImage.errors.download')))
  } finally {
    if (!disposed) downloading.value = false
  }
}

async function submitTask() {
  if (disposed || !props.canSubmit || supportMode.value) return
  const key = formApiKey.value
  if (!key) {
    appStore.showError(t('asyncImage.create.noKeys'))
    return
  }
  if (!form.model.trim()) {
    appStore.showError(t('asyncImage.create.modelRequired'))
    return
  }
  if (!form.prompt.trim()) {
    appStore.showError(t('asyncImage.create.promptRequired'))
    return
  }
  if (form.mode === 'edit' && editImages.value.length === 0) {
    appStore.showError(t('asyncImage.create.referenceImageRequired'))
    return
  }
  if (customSizeError.value) {
    appStore.showError(customSizeError.value)
    return
  }
  const size = usingCustomSize.value ? `${form.customWidth}x${form.customHeight}` : form.size
  submitting.value = true
  try {
    const payload = {
      model: form.model.trim(),
      prompt: form.prompt.trim(),
      size,
      n: form.n,
      ...(selectedModelUsesQuality.value ? { quality: form.quality } : {}),
      ...(selectedModelUsesAspectRatio.value ? { aspect_ratio: form.aspectRatio } : {}),
    }
    const created = form.mode === 'edit'
      ? await submitAsyncImageEdit(key.key, {
        ...payload,
        images: editImages.value.map(image => image.file),
        ...(editMask.value ? { mask: editMask.value.file } : {}),
      })
      : await submitAsyncImageGeneration(key.key, payload)
    if (disposed) return
    filters.status = ''
    filters.platform = ''
    filters.model = ''
    filters.since = ''
    filters.until = ''
    offset.value = 0
    const { image_url: _original, result: _result, ...createdMetadata } = created
    tasks.value = [{ ...createdMetadata, thumbnail_urls: [], download_available: false }, ...tasks.value.filter(task => task.task_id !== created.task_id)].slice(0, PAGE_SIZE)
    showCreateDialog.value = false
    form.prompt = ''
    clearEditUploads()
    appStore.showSuccess(t('asyncImage.create.submitted'))
    schedulePolling()
    void loadHistoryFilters()
  } catch (error) {
    if (disposed) return
    appStore.showError(errorMessage(error, t('asyncImage.errors.submit')))
  } finally {
    if (!disposed) submitting.value = false
  }
}

onMounted(async () => {
  await Promise.all([loadApiKeys(), loadHistoryFilters()])
  if (disposed) return
  await loadTasks()
})

onBeforeUnmount(() => {
  disposed = true
  taskListRequestID++
  detailRequestID++
  modelRequestID++
  historyFilterRequestID++
  stopPolling()
  clearEditUploads()
})
</script>

<style scoped>
.icon-button {
  @apply inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--surface-edge)] text-gray-600 transition-colors hover:border-primary-300 hover:bg-primary-50/25 hover:text-primary-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40 dark:text-dark-300 dark:hover:border-primary-700 dark:hover:bg-primary-900/20 dark:hover:text-primary-300;
}

.icon-button-danger {
  @apply text-red-600 hover:border-red-300 hover:bg-red-50/25 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-60 dark:text-red-400 dark:hover:border-red-800 dark:hover:bg-red-950/30 dark:hover:text-red-300;
}

/* The user console removes cell truncation so tables keep native content
   widths. These task cells still need a hard cap: without it the prompt and
   the failure message stretched one row across the viewport, and the timestamp
   inherited the console's two-line wrap. */
.task-cell-prompt,
.task-cell-error,
.task-cell-note {
  display: block;
  overflow: hidden !important;
  text-overflow: ellipsis !important;
  white-space: nowrap !important;
}

.task-cell-prompt { max-width: 320px !important; }
.task-cell-error { max-width: 200px !important; }
.task-cell-note { max-width: 160px !important; }
.task-cell-time { max-width: none !important; white-space: nowrap !important; }
</style>
