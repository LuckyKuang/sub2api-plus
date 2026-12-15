// @ts-nocheck
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from ../../../../../../parity/tmp/AsyncImageView.vue
import { useSetup, ref, reactive, computed, onMounted, onBeforeUnmount, useI18n, cls, vFor, toNumber, withDefaults } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { keysAPI } from '@/api'
import { AsyncImageDownloadValidationError, listAsyncImageModels, preferredAsyncImageModel, saveAsyncImageBlob, submitAsyncImageEdit, submitAsyncImageGeneration } from '@/api/asyncImage'
import { deleteUserImageTask, downloadUserImageTaskZip, getUserImageTask, getUserImageTaskFilters, listUserImageTasks, type ConsoleImageTask, type ImageTaskHistoryFilters } from '@/api/imageTasks'
import { keyAllowsAsyncImage } from '@/lib/vueAsyncImageAccess'
import { adminSupportContext } from '@/utils/adminSupportContext'
import { useAppStore } from '@/lib/vueCompatServices'
import { DEFAULT_GEMINI_ASPECT_RATIO, GEMINI_ASPECT_RATIOS, GEMINI_IMAGE_SIZES, imageModelFamily, isGPTImage2, isGPTImage2ExperimentalSize, validateGPTImage2CustomSize } from '@/utils/asyncImageSize'
import type { Column } from '@/components/common/types'
import type { ApiKey } from '@/types'
import { TablePageLayout } from '@/components/layout/TablePageLayout'
import { Select } from '@/components/common/Select'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { Icon } from '@/components/common/Icon'
import { DataTable } from '@/components/common/DataTable'
import { ImageTaskThumbnail } from '@/features/user/imageTasks/ImageTaskThumbnail'
import { Pagination } from '@/components/common/Pagination'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { ConfirmDialog } from '@/components/common/overlay'
import './asyncImageView.css'

type AsyncImageMode = 'generation' | 'edit'

interface EditImageUpload {
  file: File
  url: string
}

interface Props { embedded?: boolean; canSubmit?: boolean 
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function AsyncImageView(rawProps: Props) {
  const props = withDefaults(rawProps, { canSubmit: false })
  const $s = useSetup((props: Props) => {


    const POLL_INTERVAL_MS = 3000
    const THUMBNAIL_POLL_WINDOW_MS = 120_000
    const PAGE_SIZE = 20
    const MAX_EDIT_INPUT_IMAGES = 4
    const MAX_EDIT_UPLOAD_FILE_BYTES = 20 * 1024 * 1024
    const MAX_EDIT_UPLOAD_TOTAL_BYTES = 40 * 1024 * 1024
    const supportedEditImageTypes = new Set(['image/png', 'image/jpeg', 'image/webp'])
    const supportedMaskImageTypes = new Set(['image/png', 'image/webp'])

    // One table row per task at every desktop width: the user console's per-record
    // card fallback stacked a task into several rows inside the mode shell.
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

    return { t, applyFilters, filters, refreshHistory, openCreateDialog, promptTitle, requestTypeClass, requestTypeLabel, statusClass, statusLabel, taskThumbnails, thumbnailPlaceholder, formatTaskDuration, formatDate, openTask, canDeleteTask, PAGE_SIZE, handlePageChange, closeCreateDialog, submitTask, form, loadFormModels, onModelChanged, MAX_EDIT_INPUT_IMAGES, handleReferenceImageFiles, removeReferenceImage, handleMaskImageFile, removeMaskImage, imageCountMismatch, downloadSelectedTask, confirmDeleteTask, platformFilterOptions, loadingTasks, modelFilterOptions, statusFilterOptions, supportMode, columns, tasks, deletingTaskId, deleteTarget, hasMore, currentPage, offset, showCreateDialog, eligibleKeys, submitting, loadingModels, availableModels, editImages, editMask, sizeOptions, aspectRatioOptions, selectedModelUsesAspectRatio, customSizeError, customSizeExperimental, usingCustomSize, selectedModelUsesQuality, selectedTask, downloading, loadingDetail, deleteConfirmMessage }
  }, props)
  const { t, applyFilters, filters, refreshHistory, openCreateDialog, promptTitle, requestTypeClass, requestTypeLabel, statusClass, statusLabel, taskThumbnails, thumbnailPlaceholder, formatTaskDuration, formatDate, openTask, canDeleteTask, PAGE_SIZE, handlePageChange, closeCreateDialog, submitTask, form, loadFormModels, onModelChanged, MAX_EDIT_INPUT_IMAGES, handleReferenceImageFiles, removeReferenceImage, handleMaskImageFile, removeMaskImage, imageCountMismatch, downloadSelectedTask, confirmDeleteTask, platformFilterOptions, loadingTasks, modelFilterOptions, statusFilterOptions, supportMode, columns, tasks, deletingTaskId, deleteTarget, hasMore, currentPage, offset, showCreateDialog, eligibleKeys, submitting, loadingModels, availableModels, editImages, editMask, sizeOptions, aspectRatioOptions, selectedModelUsesAspectRatio, customSizeError, customSizeExperimental, usingCustomSize, selectedModelUsesQuality, selectedTask, downloading, loadingDetail, deleteConfirmMessage } = $s
  return (
    <>
      <div className={cls("image-task-embedded", props.className)}>
              <TablePageLayout filters={<Fragment><div className="card flex flex-col gap-2.5 p-3 sm:px-4 sm:py-3">
                    <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
                      <div className="filter-bar w-full xl:w-auto">
                        <div className="filter-field">
                          <Select options={platformFilterOptions.value}
                            disabled={loadingTasks.value}
                            searchable={false}
                            data-testid="async-image-platform-filter"
                            aria-label={t('asyncImage.filters.allPlatforms')}
                            onChange={applyFilters}
                            value={filters.platform}
                            onChange={(v: any) => { filters.platform = v }} />
                        </div>
                        <div className="filter-field">
                          <Select options={modelFilterOptions.value}
                            aria-label={t('asyncImage.filters.modelPlaceholder')}
                            data-testid="async-image-model-filter"
                            onChange={applyFilters}
                            value={filters.model}
                            onChange={(v: any) => { filters.model = v }} />
                        </div>
                        <div className="filter-field">
                          <Select options={statusFilterOptions.value}
                            disabled={loadingTasks.value}
                            searchable={false}
                            data-testid="async-image-status-filter"
                            aria-label={t('asyncImage.filters.allStatuses')}
                            onChange={applyFilters}
                            value={filters.status}
                            onChange={(v: any) => { filters.status = v }} />
                        </div>
                        <div className="filter-field filter-field--date">
                          <DateTimePicker max={filters.until || undefined}
                            aria-label={t('asyncImage.filters.since')}
                            placeholder={t('asyncImage.filters.since')}
                            data-testid="async-image-since-filter"
                            onChange={applyFilters}
                            value={filters.since}
                            onChange={(v: any) => { filters.since = v }} />
                        </div>
                        <div className="filter-field filter-field--date">
                          <DateTimePicker min={filters.since || undefined}
                            aria-label={t('asyncImage.filters.until')}
                            placeholder={t('asyncImage.filters.until')}
                            data-testid="async-image-until-filter"
                            onChange={applyFilters}
                            value={filters.until}
                            onChange={(v: any) => { filters.until = v }} />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 xl:flex-shrink-0">
                        <button className="btn btn-secondary h-[var(--control-height)]"
                          type="button"
                          disabled={loadingTasks.value}
                          title={t('asyncImage.actions.refresh')}
                          onClick={refreshHistory}>
                          <Icon className={cls(loadingTasks.value ? 'animate-spin' : '')} name="refresh" size="sm" />
                        </button>
                        <button className="btn btn-primary h-[var(--control-height)]"
                          type="button"
                          disabled={!props.canSubmit || supportMode.value}
                          onClick={openCreateDialog}><Icon className="mr-1.5" name="plus" size="sm" />{" "}{t('asyncImage.actions.create')}</button>
                      </div>
                    </div>
                    {!props.embedded ? <p className="text-xs surface-muted">{t('asyncImage.list.historyHint')}</p> : null}
                  </div></Fragment>}
                table={<Fragment><DataTable userTableLayout={false} className="workspace-table-viewport"
                    columns={columns.value}
                    data={tasks.value}
                    loading={loadingTasks.value}
                    rowKey="task_id"
                    slots={{ "cell-prompt_preview": ({ row }: any) => (<Fragment><p className="task-cell-prompt text-sm text-gray-800 dark:text-gray-100" title={promptTitle(row)}>{row.prompt_preview || '-'}</p></Fragment>), "cell-model": ({ row }: any) => (<Fragment><span className="block max-w-[140px] truncate text-sm surface-muted" title={row.model || ''}>{row.model || '-'}</span></Fragment>), "cell-request_type": ({ row }: any) => (<Fragment><span className={cls("badge", requestTypeClass(row.request_type))}>{requestTypeLabel(row.request_type)}</span></Fragment>), "cell-status": ({ row }: any) => (<Fragment><span className={cls("badge", statusClass(row.status))}>{statusLabel(row.status)}</span>{row.api_key_deleted ? <p className="mt-1 text-xs surface-muted">{t('asyncImage.detail.deletedKey')}</p> : null}{row.execution_status === 'unconfirmed' ? <p className="mt-1 text-xs surface-muted">{t('asyncImage.detail.unconfirmed')}</p> : null}{row.status === 'completed' && row.read_status && row.read_status !== 'readable' && row.read_status !== 'thumbnail_unavailable' ? <p className="task-cell-note mt-1 text-xs surface-muted" title={t('asyncImage.readStatus.' + row.read_status)}>{t('asyncImage.readStatus.' + row.read_status)}</p> : null}</Fragment>), "cell-result": ({ row }: any) => (<Fragment>{row.status === 'completed' ? <div className={cls("inline-grid justify-items-center gap-1 align-middle", row.thumbnail_urls.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
                          {vFor(taskThumbnails(row), (url, index) => (<div key={index}>
                              <ImageTaskThumbnail className="max-h-12 max-w-16 rounded" src={url} placeholder={thumbnailPlaceholder(row)} compact />
                            </div>))}
                        </div> : row.status === 'failed' ? <span className="task-cell-error block text-xs text-red-600 dark:text-red-300" title={row.error?.message || ''}>{row.error?.message || '-'}</span> : <span className="text-xs surface-muted">-</span>}</Fragment>), "cell-duration": ({ row }: any) => (<Fragment><span className="task-cell-time text-sm tabular-nums surface-muted" data-testid={`task-duration-${row.task_id}`}>{formatTaskDuration(row)}</span></Fragment>), "cell-created_at": ({ row }: any) => (<Fragment><span className="task-cell-time text-sm surface-muted">{formatDate(row.created_at)}</span></Fragment>), "cell-actions": ({ row }: any) => (<Fragment><div className="flex justify-center gap-1">
                        <button className="icon-button"
                          type="button"
                          title={t('asyncImage.actions.view')}
                          data-testid={`view-task-${row.task_id}`}
                          onClick={($event: any) => openTask(row)}><Icon name="eye" size="sm" /></button>
                        {canDeleteTask(row) ? <button className="icon-button icon-button-danger"
                            type="button"
                            disabled={deletingTaskId.value === row.task_id}
                            title={t('asyncImage.actions.delete')}
                            data-testid={`delete-task-${row.task_id}`}
                            onClick={($event: any) => deleteTarget.value = row}>
                            <Icon className={cls(deletingTaskId.value === row.task_id ? 'animate-spin' : '')}
                              name={deletingTaskId.value === row.task_id ? 'refresh' : 'trash'}
                              size="sm" />
                          </button> : null}
                      </div></Fragment>), "empty": () => (<Fragment><div className="flex min-h-[260px] flex-col items-center justify-center px-6 py-10 text-center">
                        <Icon className="mb-4 h-12 w-12 surface-muted" name="sparkles" size="xl" />
                        <p className="text-lg font-medium text-gray-900 dark:text-gray-100">{t('asyncImage.list.empty')}</p>
                        <p className="mt-1 max-w-md text-sm surface-muted">{t('asyncImage.list.emptyHint')}</p>
                      </div></Fragment>) }} /></Fragment>}
                pagination={<Fragment>{tasks.value.length || offset.value > 0 ? <Pagination total={null}
                      hasMore={hasMore.value}
                      page={currentPage.value}
                      pageSize={PAGE_SIZE}
                      showPageSizeSelector={false}
                      disabled={loadingTasks.value}
                      onPageChange={handlePageChange} /> : null}</Fragment>} />
              <BaseDialog open={showCreateDialog.value} title={t('asyncImage.create.title')} width="wide" onClose={closeCreateDialog}>
                <form className="space-y-5" onSubmit={($event: any) => { $event.preventDefault(); submitTask($event) }}>
                  {eligibleKeys.value.length === 0 ? <div className="rounded border border-amber-200 bg-amber-50/[0.15] px-3 py-2 text-sm text-amber-800 dark:border-amber-800/60 dark:bg-amber-900/20 dark:text-amber-200">{t('asyncImage.create.noKeys')}</div> : <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <span className="input-label">{t('asyncImage.create.mode')}</span>
                        <div className="segmented-control mt-2">
                          <button className={cls("segmented-option", { 'is-active': form.mode === 'generation' })}
                            type="button"
                            disabled={submitting.value}
                            onClick={($event: any) => form.mode = 'generation'}>{t('asyncImage.create.generation')}</button>
                          <button className={cls("segmented-option", { 'is-active': form.mode === 'edit' })}
                            type="button"
                            disabled={submitting.value}
                            onClick={($event: any) => form.mode = 'edit'}>{t('asyncImage.create.edit')}</button>
                        </div>
                      </div>
                      <label className="block">
                        <span className="input-label">{t('asyncImage.create.apiKey')}</span>
                        <Select className="w-full"
                          disabled={submitting.value}
                          onChange={loadFormModels}
                          searchable={false}
                          options={eligibleKeys.value.map(key => ({ value: key.id, label: key.name }))}
                          value={form.apiKeyId}
                          onChange={(v: any) => { form.apiKeyId = v }} />
                      </label>
                      <label className="block">
                        <span className="input-label">{t('asyncImage.create.model')}</span>
                        <Select className="w-full"
                          disabled={loadingModels.value || availableModels.value.length === 0 || submitting.value}
                          onChange={onModelChanged}
                          searchable={false}
                          options={[...(loadingModels.value ? [{ value: '', label: t('asyncImage.create.modelsLoading'), disabled: true }] : []), ...(!(loadingModels.value) && (availableModels.value.length === 0) ? [{ value: '', label: t('asyncImage.create.noModels'), disabled: true }] : []), ...availableModels.value.map(model => ({ value: model, label: model }))]}
                          value={form.model}
                          onChange={(v: any) => { form.model = v }} />
                      </label>
                      <label className="block sm:col-span-2">
                        <span className="input-label">{t('asyncImage.create.prompt')}</span>
                        <textarea className="input min-h-32 w-full resize-y"
                          placeholder={t('asyncImage.create.promptPlaceholder')}
                          value={form.prompt ?? ''}
                          onChange={($event: any) => { form.prompt = $event.target.value }}></textarea>
                      </label>
                      {form.mode === 'edit' ? <div className="space-y-4 sm:col-span-2">
                          <div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="input-label">{t('asyncImage.create.referenceImages')}</span>
                                <p className="mt-1 text-xs surface-muted">{t('asyncImage.create.referenceImagesHint')}</p>
                              </div>
                              <label className={cls("btn btn-secondary btn-sm cursor-pointer", editImages.value.length >= MAX_EDIT_INPUT_IMAGES ? 'pointer-events-none opacity-60' : '')}>
                                <Icon className="mr-1.5" name="upload" size="sm" />
                                {" "}
                                {t('asyncImage.create.addReferenceImages')}
                                {" "}
                                <input className="hidden"
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp"
                                  multiple
                                  disabled={submitting.value || editImages.value.length >= MAX_EDIT_INPUT_IMAGES}
                                  onChange={handleReferenceImageFiles} />
                              </label>
                            </div>
                            {editImages.value.length ? <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                                {vFor(editImages.value, (image, index) => (<div className="relative overflow-hidden rounded border border-[var(--surface-edge)] surface-inset" key={image.url}>
                                    <img className="aspect-square h-full w-full object-cover" src={image.url} alt={image.file.name} />
                                    <button className="absolute right-1 top-1 inline-flex h-6 w-6 items-center justify-center rounded bg-black/60 text-white hover:bg-red-600"
                                      type="button"
                                      title={t('asyncImage.create.removeReferenceImage')}
                                      disabled={submitting.value}
                                      onClick={($event: any) => removeReferenceImage(index)}><Icon name="x" size="xs" /></button>
                                    <p className="truncate px-2 py-1.5 text-xs surface-muted" title={image.file.name}>{image.file.name}</p>
                                  </div>))}
                              </div> : <p className="mt-3 text-sm text-amber-700 dark:text-amber-300">{t('asyncImage.create.referenceImageRequired')}</p>}
                          </div>
                          <div className="border-t border-[var(--surface-edge)] pt-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="input-label">{t('asyncImage.create.maskImage')}</span>
                                <p className="mt-1 text-xs surface-muted">{t('asyncImage.create.maskImageHint')}</p>
                              </div>
                              <label className={cls("btn btn-secondary btn-sm cursor-pointer", !editImages.value.length || editMask.value ? 'pointer-events-none opacity-60' : '')}>
                                <Icon className="mr-1.5" name="upload" size="sm" />
                                {" "}
                                {t('asyncImage.create.addMaskImage')}
                                {" "}
                                <input className="hidden"
                                  type="file"
                                  accept="image/png,image/webp"
                                  disabled={submitting.value || !editImages.value.length || !!editMask.value}
                                  onChange={handleMaskImageFile} />
                              </label>
                            </div>
                            {editMask.value ? <div className="mt-3 flex max-w-sm items-center gap-3 rounded border border-[var(--surface-edge)] surface-inset p-2">
                                <img className="h-14 w-14 rounded object-cover" src={editMask.value.url} alt={editMask.value.file.name} />
                                <p className="min-w-0 flex-1 truncate text-sm surface-muted" title={editMask.value.file.name}>{editMask.value.file.name}</p>
                                <button className="icon-button"
                                  type="button"
                                  title={t('asyncImage.create.removeMaskImage')}
                                  disabled={submitting.value}
                                  onClick={removeMaskImage}><Icon name="x" size="xs" /></button>
                              </div> : null}
                          </div>
                        </div> : null}
                      <label className="block">
                        <span className="input-label">{t('asyncImage.create.size')}</span>
                        <Select className="w-full"
                          searchable={false}
                          options={sizeOptions.value.map(option => ({ value: option.value, label: option.label }))}
                          value={form.size}
                          onChange={(v: any) => { form.size = v }} />
                      </label>
                      {selectedModelUsesAspectRatio.value ? <label className="block">
                          <span className="input-label">{t('asyncImage.create.aspectRatio')}</span>
                          <Select className="w-full"
                            searchable={false}
                            options={aspectRatioOptions.value}
                            value={form.aspectRatio}
                            onChange={(v: any) => { form.aspectRatio = v }} />
                        </label> : null}
                      {usingCustomSize.value ? <div className="grid grid-cols-1 gap-4 sm:col-span-2 sm:grid-cols-2">
                          <label className="block">
                            <span className="input-label">{t('asyncImage.create.width')}</span>
                            <input className="input w-full"
                              type="number"
                              min="16"
                              max="3840"
                              step="16"
                              value={form.customWidth ?? ''}
                              onChange={($event: any) => { form.customWidth = toNumber($event.target.value) }} />
                          </label>
                          <label className="block">
                            <span className="input-label">{t('asyncImage.create.height')}</span>
                            <input className="input w-full"
                              type="number"
                              min="16"
                              max="3840"
                              step="16"
                              value={form.customHeight ?? ''}
                              onChange={($event: any) => { form.customHeight = toNumber($event.target.value) }} />
                          </label>
                          {customSizeError.value ? <p className="sm:col-span-2 text-xs text-red-600 dark:text-red-300">{customSizeError.value}</p> : customSizeExperimental.value ? <p className="sm:col-span-2 text-xs text-amber-700 dark:text-amber-300">{t('asyncImage.create.experimentalSizeHint')}</p> : null}
                        </div> : null}
                      {selectedModelUsesQuality.value ? <label className="block">
                          <span className="input-label">{t('asyncImage.create.quality')}</span>
                          <Select className="w-full"
                            searchable={false}
                            options={[{ value: 'auto', label: t('asyncImage.create.qualityAuto') }, { value: 'low', label: t('asyncImage.create.qualityLow') }, { value: 'medium', label: t('asyncImage.create.qualityMedium') }, { value: 'high', label: t('asyncImage.create.qualityHigh') }]}
                            value={form.quality}
                            onChange={(v: any) => { form.quality = v }} />
                        </label> : null}
                      <label className="block">
                        <span className="input-label">{t('asyncImage.create.count')}</span>
                        <Select className="w-full"
                          searchable={false}
                          options={[{ value: 1, label: '1' }, { value: 2, label: '2' }, { value: 3, label: '3' }, { value: 4, label: '4' }]}
                          value={form.n}
                          onChange={(v: any) => { form.n = v }} />
                      </label>
                    </div>}
                  <div className="flex justify-end gap-2 border-t border-[var(--surface-edge)] pt-4">
                    <button className="btn btn-secondary" type="button" onClick={closeCreateDialog}>{t('common.cancel')}</button>
                    <button className="btn btn-primary"
                      type="submit"
                      disabled={!props.canSubmit || submitting.value || eligibleKeys.value.length === 0 || loadingModels.value || !form.model || (form.mode === 'edit' && editImages.value.length === 0)}>
                      {submitting.value ? <Icon className="mr-2 animate-spin" name="refresh" size="sm" /> : null}
                      {submitting.value ? t('common.submitting') : t('asyncImage.actions.submit')}
                    </button>
                  </div>
                </form>
              </BaseDialog>
              <BaseDialog open={!!selectedTask.value}
                title={t('asyncImage.detail.title')}
                width="extra-wide"
                onClose={($event: any) => selectedTask.value = null}>
                {selectedTask.value ? <div className="space-y-5">
                    <div className="surface-subcard grid grid-cols-1 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-6">
                      <div>
                        <p className="text-xs surface-muted">{t('asyncImage.columns.status')}</p>
                        <span className={cls("mt-1 inline-flex badge", statusClass(selectedTask.value.status))}>{statusLabel(selectedTask.value.status)}</span>
                        {selectedTask.value.api_key_deleted ? <p className="mt-1 text-sm surface-muted">{t('asyncImage.detail.deletedKey')}</p> : null}
                        {selectedTask.value.execution_status === 'unconfirmed' ? <p className="mt-1 text-sm surface-muted">{t('asyncImage.detail.unconfirmed')}</p> : null}
                        {selectedTask.value.archive_status ? <p className="mt-1 text-sm surface-muted">{t('asyncImage.archiveStatus.' + selectedTask.value.archive_status)}</p> : null}
                        {selectedTask.value.read_status && selectedTask.value.read_status !== 'readable' && selectedTask.value.read_status !== 'thumbnail_unavailable' ? <p className="mt-1 text-sm surface-muted">{t('asyncImage.readStatus.' + selectedTask.value.read_status)}</p> : null}
                      </div>
                      <div>
                        <p className="text-xs surface-muted">{t('asyncImage.create.model')}</p>
                        <p className="mt-1 truncate text-sm font-medium text-gray-900 dark:text-white">{selectedTask.value.model || '-'}</p>
                      </div>
                      <div>
                        <p className="text-xs surface-muted">{t('asyncImage.columns.type')}</p>
                        <span className={cls("mt-1 inline-flex badge", requestTypeClass(selectedTask.value.request_type))}>{requestTypeLabel(selectedTask.value.request_type)}</span>
                      </div>
                      <div>
                        <p className="text-xs surface-muted">{t('asyncImage.detail.taskId')}</p>
                        <p className="mt-1 truncate font-mono text-xs surface-muted" title={selectedTask.value.task_id}>{selectedTask.value.task_id}</p>
                      </div>
                      <div>
                        <p className="text-xs surface-muted">{t('asyncImage.detail.requestedImages')}</p>
                        <p className="mt-1 text-sm font-medium tabular-nums text-gray-900 dark:text-white">{selectedTask.value.requested_images || 1}</p>
                      </div>
                      <div>
                        <p className="text-xs surface-muted">{t('asyncImage.detail.actualImages')}</p>
                        <p className="mt-1 text-sm font-medium tabular-nums text-gray-900 dark:text-white">{selectedTask.value.actual_images ?? 0}</p>
                      </div>
                    </div>
                    <div className="surface-subcard p-4">
                      <p className="text-xs surface-muted">{t('asyncImage.detail.prompt')}</p>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-gray-800 dark:text-gray-100">{selectedTask.value.prompt_preview || '-'}</p>
                    </div>
                    {selectedTask.value.status === 'failed' ? <div className="rounded border border-red-200 bg-red-50/[0.15] px-3 py-2 text-sm text-red-800 dark:border-red-900/70 dark:bg-red-950/30 dark:text-red-200">
                        <span className="font-medium">{t('asyncImage.detail.error')}{": "}</span>
                        {selectedTask.value.error?.message || '-'}
                      </div> : selectedTask.value.status === 'processing' ? <div className="rounded border border-blue-200 bg-blue-50/[0.15] px-3 py-2 text-sm text-blue-800 dark:border-blue-900/70 dark:bg-blue-950/30 dark:text-blue-200">
                        {t(selectedTask.value.execution_status === 'unconfirmed' ? 'asyncImage.detail.unconfirmed' : 'asyncImage.detail.pending')}
                      </div> : !loadingDetail.value ? <div className="space-y-3">
                        {imageCountMismatch(selectedTask.value) ? <div className="rounded border border-amber-200 bg-amber-50/[0.15] px-3 py-2 text-sm text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200">
                            {t('asyncImage.detail.countMismatch', { requested: selectedTask.value.requested_images || 1, actual: selectedTask.value.actual_images ?? 0 })}
                          </div> : null}
                        {selectedTask.value.download_available ? <div className="flex justify-end">
                            <button className="btn btn-secondary btn-sm" type="button" disabled={downloading.value} onClick={downloadSelectedTask}>
                              <Icon className={cls("mr-1.5", downloading.value ? 'animate-spin' : '')}
                                name={downloading.value ? 'refresh' : 'download'}
                                size="sm" />
                              {" "}
                              {downloading.value ? t('common.submitting') : t('asyncImage.actions.downloadAll')}
                            </button>
                          </div> : null}
                        <div className={cls("grid items-start justify-items-center gap-4", selectedTask.value.thumbnail_urls.length > 1 ? 'sm:grid-cols-2' : '')}>
                          {vFor(taskThumbnails(selectedTask.value), (url, index) => (<ImageTaskThumbnail className="max-h-[65dvh] max-w-full rounded text-sm"
                              src={url}
                              placeholder={thumbnailPlaceholder(selectedTask.value)}
                              key={index} />))}
                        </div>
                      </div> : <p className="text-sm surface-muted">{t('common.loading')}</p>}
                  </div> : null}
              </BaseDialog>
              <ConfirmDialog open={!!deleteTarget.value}
                title={t('asyncImage.delete.title')}
                message={deleteConfirmMessage.value}
                confirmText={t('common.delete')}
                cancelText={t('common.cancel')}
                loading={!!deletingTaskId.value}
                danger
                onConfirm={confirmDeleteTask}
                onClose={($event: any) => deleteTarget.value = null} />
            </div>
    </>
  )
}
