/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cls } from '@/utils/classNames'
import { keysAPI } from '@/api'
import { AsyncImageDownloadValidationError, listAsyncImageModels, preferredAsyncImageModel, saveAsyncImageBlob, submitAsyncImageEdit, submitAsyncImageGeneration } from '@/api/asyncImage'
import { deleteUserImageTask, downloadUserImageTaskZip, getUserImageTask, getUserImageTaskFilters, listUserImageTasks, type ConsoleImageTask, type ImageTaskHistoryFilters } from '@/api/imageTasks'
import { keyAllowsAsyncImage } from '@/lib/asyncImageAccess'
import { adminSupportContext } from '@/utils/adminSupportContext'
import { useSignal } from '@/lib/useSignal'
import { useAppStore } from '@/stores/app'
import { DEFAULT_GEMINI_ASPECT_RATIO, GEMINI_ASPECT_RATIOS, GEMINI_IMAGE_SIZES, imageModelFamily, isGPTImage2, isGPTImage2ExperimentalSize, validateGPTImage2CustomSize } from '@/utils/asyncImageSize'
import type { DataColumn } from '@/components/common/DataTable'
import { Select, type SelectOption } from '@/components/common/Select'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import type { ApiKey } from '@/types'
import { TablePageLayout } from '@/components/layout/TablePageLayout'
import { DataTable } from '@/components/common/DataTable'
import { Icon } from '@/components/common/Icon'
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
  embeddedHeader?: ReactNode
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

const POLL_INTERVAL_MS = 3000
const THUMBNAIL_POLL_WINDOW_MS = 120_000
const PAGE_SIZE = 20
const MAX_EDIT_INPUT_IMAGES = 4
const MAX_EDIT_UPLOAD_FILE_BYTES = 20 * 1024 * 1024
const MAX_EDIT_UPLOAD_TOTAL_BYTES = 40 * 1024 * 1024
const supportedEditImageTypes = new Set(['image/png', 'image/jpeg', 'image/webp'])
const supportedMaskImageTypes = new Set(['image/png', 'image/webp'])

function errorMessage(error: unknown, fallback: string) {
  return (error as { message?: string })?.message || fallback
}

function needsTaskPoll(task: ConsoleImageTask | null): boolean {
  if (!task) return false
  if (task.status === 'processing') return true
  return task.thumbnail_pending === true && task.completed_at !== undefined
    && Date.now() - task.completed_at * 1000 < THUMBNAIL_POLL_WINDOW_MS
}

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

function taskThumbnails(task: ConsoleImageTask): string[] {
  return task.thumbnail_urls.length ? task.thumbnail_urls : ['']
}

function promptTitle(task: ConsoleImageTask): string {
  return [task.prompt_preview, task.task_id].filter(Boolean).join('\n')
}

function imageCountMismatch(task: ConsoleImageTask): boolean {
  if (task.status !== 'completed') return false
  const requested = task.requested_images || 1
  const actual = task.actual_images ?? 0
  return actual < requested
}

export default function AsyncImageView(rawProps: Props) {
  const props = rawProps
  const canSubmit = props.canSubmit ?? false
  const { t } = useTranslation()
  const tRef = useRef(t)
  tRef.current = t
  const supportContext = useSignal(adminSupportContext)
  const supportMode = supportContext !== null
  const supportModeRef = useRef(supportMode)
  supportModeRef.current = supportMode

  const [apiKeys, setApiKeys] = useState<ApiKey[]>([])
  const apiKeysRef = useRef<ApiKey[]>([])
  const [loadingModels, setLoadingModels] = useState(false)
  const loadingModelsRef = useRef(false)
  const [loadingTasks, setLoadingTasks] = useState(false)
  const loadingTasksRef = useRef(false)
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false)
  const [downloading, setDownloading] = useState(false)
  const downloadingRef = useRef(false)
  const [tasks, setTasks] = useState<ConsoleImageTask[]>([])
  const tasksRef = useRef<ConsoleImageTask[]>([])
  const [availableModels, setAvailableModels] = useState<string[]>([])
  const availableModelsRef = useRef<string[]>([])
  const [historyFilters, setHistoryFilters] = useState<ImageTaskHistoryFilters>({ platforms: [], models: [] })
  const [hasMore, setHasMore] = useState(false)
  const hasMoreRef = useRef(false)
  function updateHasMore(value: boolean) {
    hasMoreRef.current = value
    setHasMore(value)
  }
  const [offset, setOffset] = useState(0)
  const offsetRef = useRef(0)
  function updateOffset(value: number) {
    offsetRef.current = value
    setOffset(value)
  }
  const [showCreateDialog, setShowCreateDialog] = useState(false)
  const [selectedTask, setSelectedTask] = useState<ConsoleImageTask | null>(null)
  const selectedTaskRef = useRef<ConsoleImageTask | null>(null)
  function applySelectedTask(task: ConsoleImageTask | null) {
    selectedTaskRef.current = task
    setSelectedTask(task)
  }
  const [loadingDetail, setLoadingDetail] = useState(false)
  const loadingDetailRef = useRef(false)
  const [deleteTarget, setDeleteTarget] = useState<ConsoleImageTask | null>(null)
  const [deletingTaskId, setDeletingTaskId] = useState('')
  const deletingTaskIdRef = useRef('')
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const modelRequestID = useRef(0)
  const taskListRequestID = useRef(0)
  const detailRequestID = useRef(0)
  const historyFilterRequestID = useRef(0)
  const pollGeneration = useRef(0)
  const disposed = useRef(false)

  const [filters, setFilters] = useState({ status: '', platform: '', model: '', since: '', until: '' })
  const filtersRef = useRef(filters)
  filtersRef.current = filters
  function updateFilters(patch: Partial<typeof filters>) {
    const next = { ...filtersRef.current, ...patch }
    filtersRef.current = next
    setFilters(next)
  }
  const [form, setForm] = useState({ apiKeyId: 0, mode: 'generation' as AsyncImageMode, model: '', prompt: '', size: '1024x1024', customWidth: 1024, customHeight: 1024, quality: 'auto', aspectRatio: DEFAULT_GEMINI_ASPECT_RATIO, n: 1 })
  const formRef = useRef(form)
  formRef.current = form
  function updateForm(patch: Partial<typeof form>) {
    const next = { ...formRef.current, ...patch }
    formRef.current = next
    setForm(next)
  }
  const [editImages, setEditImages] = useState<EditImageUpload[]>([])
  const editImagesRef = useRef<EditImageUpload[]>([])
  function applyEditImages(value: EditImageUpload[]) {
    editImagesRef.current = value
    setEditImages(value)
  }
  const [editMask, setEditMask] = useState<EditImageUpload | null>(null)
  const editMaskRef = useRef<EditImageUpload | null>(null)
  function applyEditMask(value: EditImageUpload | null) {
    editMaskRef.current = value
    setEditMask(value)
  }

  const eligibleKeys = apiKeys.filter(keyAllowsAsyncImage)
  const platformFilterOptions: SelectOption[] = [
    { value: '', label: t('asyncImage.filters.allPlatforms') },
    ...historyFilters.platforms.map(platform => ({ value: platform, label: platform === 'unknown' ? t('asyncImage.filters.unknownPlatform') : platform === 'openai' ? 'OpenAI' : platform === 'grok' ? 'Grok' : platform })),
  ]
  const modelFilterOptions: SelectOption[] = [
    { value: '', label: t('asyncImage.filters.allModels') },
    ...historyFilters.models.map(model => ({ value: model, label: model })),
  ]
  const statusFilterOptions: SelectOption[] = [
    { value: '', label: t('asyncImage.filters.allStatuses') },
    { value: 'processing', label: t('asyncImage.status.processing') },
    { value: 'completed', label: t('asyncImage.status.completed') },
    { value: 'failed', label: t('asyncImage.status.failed') },
  ]
  const selectedModelFamily = imageModelFamily(form.model)
  const selectedModelIsGPTImage2 = isGPTImage2(form.model)
  const selectedModelUsesQuality = selectedModelFamily === 'gpt'
  const selectedModelUsesAspectRatio = selectedModelFamily === 'gemini'
  const aspectRatioOptions = GEMINI_ASPECT_RATIOS.map(value => ({ value, label: value }))
  const usingCustomSize = selectedModelIsGPTImage2 && form.size === 'custom'
  const customSizeValidationCode = usingCustomSize ? validateGPTImage2CustomSize(form.customWidth, form.customHeight) : null
  const customSizeError = customSizeValidationCode ? t(`asyncImage.create.customSizeErrors.${customSizeValidationCode}`) : ''
  const customSizeExperimental = usingCustomSize && !customSizeValidationCode && isGPTImage2ExperimentalSize(form.customWidth, form.customHeight)
  const currentPage = Math.floor(offset / PAGE_SIZE) + 1
  const deleteConfirmMessage = t('asyncImage.delete.confirm', { taskId: deleteTarget?.task_id || '' })
  const sizeOptions = sizeOptionsFor(form.model)
  const columns: DataColumn<ConsoleImageTask>[] = [
    { key: 'prompt_preview', label: t('asyncImage.columns.prompt'), sortable: false, className: 'min-w-[240px] max-w-[320px]' },
    { key: 'model', label: t('asyncImage.columns.model'), sortable: false, className: 'w-40' },
    { key: 'request_type', label: t('asyncImage.columns.type'), sortable: false, className: 'w-24 text-center' },
    { key: 'status', label: t('asyncImage.columns.status'), sortable: false, className: 'w-28 text-center' },
    { key: 'result', label: t('asyncImage.columns.result'), sortable: false, className: 'w-[120px] text-center' },
    { key: 'duration', label: t('asyncImage.columns.duration'), sortable: false, className: 'w-28 text-right' },
    { key: 'created_at', label: t('asyncImage.columns.createdAt'), sortable: false, className: 'w-44' },
    { key: 'actions', label: t('asyncImage.columns.actions'), sortable: false, className: 'w-24 text-center' },
  ]

  function sizeOptionsFor(model: string): { value: string; label: string }[] {
    const family = imageModelFamily(model)
    const isGpt2 = isGPTImage2(model)
    if (family === 'gemini') {
      // Gemini-compatible models (including the nano-banana aliases) reject
      // explicit non-square sizes; they take a resolution tier plus aspect_ratio.
      return GEMINI_IMAGE_SIZES.map(value => ({ value, label: value }))
    }
    if (!isGpt2) {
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

  function thumbnailPlaceholder(task: ConsoleImageTask): string {
    return t(task.thumbnail_pending ? 'asyncImage.detail.thumbnailPending' : 'asyncImage.detail.noImage')
  }

  async function loadHistoryFilters() {
    if (disposed.current) return
    const requestID = ++historyFilterRequestID.current
    try {
      const loaded = await getUserImageTaskFilters()
      if (!disposed.current && requestID === historyFilterRequestID.current) setHistoryFilters(loaded)
    } catch (error) {
      if (disposed.current || requestID !== historyFilterRequestID.current) return
      useAppStore.getState().showError(errorMessage(error, tRef.current('asyncImage.errors.loadFilters')))
    }
  }

  async function refreshHistory() {
    await Promise.all([loadHistoryFilters(), loadTasks()])
  }

  async function openTask(task: ConsoleImageTask) {
    if (disposed.current) return
    const requestID = ++detailRequestID.current
    applySelectedTask(task)
    loadingDetailRef.current = true
    setLoadingDetail(true)
    try {
      const detail = await getUserImageTask(task.task_id)
      if (requestID === detailRequestID.current && selectedTaskRef.current?.task_id === task.task_id) applySelectedTask(detail)
    } catch (error) {
      if (requestID !== detailRequestID.current || selectedTaskRef.current?.task_id !== task.task_id) return
      applySelectedTask(null)
      useAppStore.getState().showError(errorMessage(error, tRef.current('asyncImage.errors.refresh')))
    } finally {
      if (requestID === detailRequestID.current) {
        loadingDetailRef.current = false
        setLoadingDetail(false)
        if (!pollTimer.current && !loadingTasksRef.current && needsTaskPoll(selectedTaskRef.current)) schedulePolling()
      }
    }
  }

  async function loadApiKeys() {
    if (disposed.current || supportModeRef.current) return
    try {
      const loadedKeys = [] as ApiKey[]
      let page = 1
      for (;;) {
        const response = await keysAPI.list(page, 100, { sort_by: 'created_at', sort_order: 'desc' })
        if (disposed.current) return
        loadedKeys.push(...(response.items || []))
        const pages = Number.isFinite(response.pages) && response.pages > 0 ? response.pages : 1
        if (page >= pages || (response.items || []).length === 0) break
        page += 1
      }
      apiKeysRef.current = loadedKeys
      setApiKeys(loadedKeys)
    } catch (error) {
      if (disposed.current) return
      useAppStore.getState().showError(errorMessage(error, tRef.current('asyncImage.errors.loadKeys')))
    }
  }

  async function loadFormModels() {
    if (disposed.current) return
    const key = apiKeysRef.current.filter(keyAllowsAsyncImage).find(k => k.id === formRef.current.apiKeyId) || null
    const requestID = ++modelRequestID.current
    availableModelsRef.current = []
    setAvailableModels([])
    updateForm({ model: '' })
    if (!key) return

    loadingModelsRef.current = true
    setLoadingModels(true)
    try {
      const models = await listAsyncImageModels(key.key)
      if (requestID !== modelRequestID.current) return
      availableModelsRef.current = models
      setAvailableModels(models)
      updateForm({ model: preferredAsyncImageModel(models) })
      onModelChanged()
    } catch (error) {
      if (requestID !== modelRequestID.current) return
      useAppStore.getState().showError(errorMessage(error, tRef.current('asyncImage.errors.loadModels')))
    } finally {
      if (requestID === modelRequestID.current) {
        loadingModelsRef.current = false
        setLoadingModels(false)
      }
    }
  }

  // Switching model switches the parameter profile: a size the new family does not
  // offer falls back to the shared square default, and quality resets when the
  // selected model does not accept it.
  function onModelChanged() {
    const current = formRef.current
    const family = imageModelFamily(current.model)
    const options = sizeOptionsFor(current.model)
    const patch: Partial<typeof form> = {}
    if (!options.some(option => option.value === current.size)) {
      patch.size = family === 'gemini' ? GEMINI_IMAGE_SIZES[0] : '1024x1024'
    }
    if (family !== 'gpt') patch.quality = 'auto'
    if (family !== 'gemini') patch.aspectRatio = DEFAULT_GEMINI_ASPECT_RATIO
    if (Object.keys(patch).length) updateForm(patch)
  }

  function totalEditUploadBytes() {
    return editImagesRef.current.reduce((total, image) => total + image.file.size, editMaskRef.current?.file.size || 0)
  }

  function revokeEditUpload(upload: EditImageUpload | null) {
    if (upload) URL.revokeObjectURL(upload.url)
  }

  function clearEditUploads() {
    editImagesRef.current.forEach(revokeEditUpload)
    applyEditImages([])
    revokeEditUpload(editMaskRef.current)
    applyEditMask(null)
  }

  function uploadErrorFor(file: File, allowedTypes: Set<string>) {
    if (!allowedTypes.has(file.type)) return tRef.current('asyncImage.create.invalidUploadType')
    if (file.size > MAX_EDIT_UPLOAD_FILE_BYTES) return tRef.current('asyncImage.create.uploadFileTooLarge')
    return ''
  }

  function handleReferenceImageFiles(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target as HTMLInputElement
    const files = Array.from(input.files || [])
    input.value = ''
    if (!files.length) return
    if (editImagesRef.current.length + files.length > MAX_EDIT_INPUT_IMAGES) {
      useAppStore.getState().showError(t('asyncImage.create.referenceImageLimit', { count: MAX_EDIT_INPUT_IMAGES }))
      return
    }
    const invalid = files.find(file => uploadErrorFor(file, supportedEditImageTypes))
    if (invalid) {
      useAppStore.getState().showError(uploadErrorFor(invalid, supportedEditImageTypes))
      return
    }
    if (totalEditUploadBytes() + files.reduce((total, file) => total + file.size, 0) > MAX_EDIT_UPLOAD_TOTAL_BYTES) {
      useAppStore.getState().showError(t('asyncImage.create.uploadTotalTooLarge'))
      return
    }
    applyEditImages([...editImagesRef.current, ...files.map(file => ({ file, url: URL.createObjectURL(file) }))])
  }

  function handleMaskImageFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    const error = uploadErrorFor(file, supportedMaskImageTypes)
    if (error) {
      useAppStore.getState().showError(error)
      return
    }
    if (totalEditUploadBytes() + file.size > MAX_EDIT_UPLOAD_TOTAL_BYTES) {
      useAppStore.getState().showError(t('asyncImage.create.uploadTotalTooLarge'))
      return
    }
    revokeEditUpload(editMaskRef.current)
    applyEditMask({ file, url: URL.createObjectURL(file) })
  }

  function removeReferenceImage(index: number) {
    const current = editImagesRef.current
    const removed = current[index]
    applyEditImages(current.filter((_, i) => i !== index))
    revokeEditUpload(removed || null)
    if (index === 0 && editMaskRef.current) removeMaskImage()
  }

  function removeMaskImage() {
    revokeEditUpload(editMaskRef.current)
    applyEditMask(null)
  }

  function stopPolling() {
    pollGeneration.current++
    if (pollTimer.current) {
      clearTimeout(pollTimer.current)
      pollTimer.current = null
    }
  }

  function schedulePolling() {
    stopPolling()
    if (disposed.current || (!tasksRef.current.some(needsTaskPoll) && !needsTaskPoll(selectedTaskRef.current))) return
    const generation = pollGeneration.current
    pollTimer.current = setTimeout(async () => {
      pollTimer.current = null
      await refreshActiveTasks(generation)
      if (!disposed.current && generation === pollGeneration.current) schedulePolling()
    }, POLL_INTERVAL_MS)
  }

  async function refreshActiveTasks(generation: number) {
    if (disposed.current || generation !== pollGeneration.current) return
    const active = tasksRef.current.filter(needsTaskPoll)
    const selection = selectedTaskRef.current
    const selectionRequest = detailRequestID.current
    const detailRequest = selection && !loadingDetailRef.current && needsTaskPoll(selection)
      ? getUserImageTask(selection.task_id)
      : Promise.resolve(null)
    const [refreshed, detail] = await Promise.all([
      Promise.allSettled(active.map(task => getUserImageTask(task.task_id, 'small'))),
      detailRequest.catch(() => null),
    ])
    if (disposed.current || generation !== pollGeneration.current) return
    const nextTasks = [...tasksRef.current]
    refreshed.forEach((result, index) => {
      if (result.status !== 'fulfilled') return
      const taskIndex = nextTasks.findIndex(task => task.task_id === active[index].task_id)
      if (taskIndex !== -1) nextTasks[taskIndex] = result.value
    })
    tasksRef.current = nextTasks
    setTasks(nextTasks)
    if (detail && selectionRequest === detailRequestID.current && selectedTaskRef.current === selection) {
      applySelectedTask(detail)
    }
  }

  async function loadTasks(showError = true): Promise<boolean> {
    if (disposed.current) return false
    const requestID = ++taskListRequestID.current
    stopPolling()
    loadingTasksRef.current = true
    setLoadingTasks(true)
    const f = filtersRef.current
    try {
      const response = await listUserImageTasks({
        status: f.status,
        platform: f.platform,
        model: f.model.trim(),
        since: f.since ? Math.floor(new Date(f.since).getTime() / 1000) : undefined,
        until: f.until ? Math.floor(new Date(f.until).getTime() / 1000) : undefined,
        limit: PAGE_SIZE,
        offset: offsetRef.current,
      })
      if (requestID !== taskListRequestID.current) return false
      const list = response.data || []
      tasksRef.current = list
      setTasks(list)
      updateHasMore(response.has_more === true)
      return true
    } catch (error) {
      if (requestID !== taskListRequestID.current) return false
      tasksRef.current = []
      setTasks([])
      updateHasMore(false)
      if (showError) useAppStore.getState().showError(errorMessage(error, tRef.current('asyncImage.errors.loadTasks')))
      return false
    } finally {
      if (requestID === taskListRequestID.current) {
        loadingTasksRef.current = false
        setLoadingTasks(false)
        schedulePolling()
      }
    }
  }

  function applyFilters() {
    const f = filtersRef.current
    if (f.since && f.until && new Date(f.since).getTime() >= new Date(f.until).getTime()) {
      useAppStore.getState().showError(t('asyncImage.errors.invalidTimeRange'))
      return
    }
    updateOffset(0)
    void loadTasks()
  }

  async function confirmDeleteTask() {
    const target = deleteTarget
    if (disposed.current || !target || deletingTaskIdRef.current || supportModeRef.current) return

    deletingTaskIdRef.current = target.task_id
    setDeletingTaskId(target.task_id)
    try {
      await deleteUserImageTask(target.task_id)
      if (disposed.current) return
      if (selectedTaskRef.current?.task_id === target.task_id) applySelectedTask(null)
      setDeleteTarget(null)
      useAppStore.getState().showSuccess(tRef.current('asyncImage.delete.success'))
      const loaded = await loadTasks()
      if (loaded && tasksRef.current.length === 0 && offsetRef.current > 0) {
        updateOffset(Math.max(0, offsetRef.current - PAGE_SIZE))
        await loadTasks()
      }
    } catch (error) {
      if (disposed.current) return
      const code = (error as { code?: string })?.code
      useAppStore.getState().showError(tRef.current(code === 'IMAGE_TASK_DELETE_NOT_ALLOWED'
        ? 'asyncImage.errors.deleteNotAllowed'
        : 'asyncImage.errors.delete'))
    } finally {
      if (!disposed.current) {
        deletingTaskIdRef.current = ''
        setDeletingTaskId('')
      }
    }
  }

  // The list is cursor-paged by offset, so the shared pager translates its page
  // number into the offset and keeps the forward limit honest.
  function handlePageChange(page: number) {
    const next = Math.max(0, (page - 1) * PAGE_SIZE)
    if (next === offsetRef.current) return
    if (next > offsetRef.current && !hasMoreRef.current) return
    updateOffset(next)
    void loadTasks()
  }

  function openCreateDialog() {
    if (!canSubmit || supportMode) return
    updateForm({
      apiKeyId: eligibleKeys[0]?.id || 0,
      mode: 'generation',
      size: '1024x1024',
      customWidth: 1024,
      customHeight: 1024,
      quality: 'auto',
    })
    clearEditUploads()
    setShowCreateDialog(true)
    void loadFormModels()
  }

  function closeCreateDialog() {
    if (submittingRef.current) return
    setShowCreateDialog(false)
    clearEditUploads()
  }

  async function downloadSelectedTask() {
    const task = selectedTaskRef.current
    if (disposed.current || !task || downloadingRef.current || !task.download_available) return
    downloadingRef.current = true
    setDownloading(true)
    try {
      const blob = await downloadUserImageTaskZip(task.task_id)
      if (disposed.current) return
      saveAsyncImageBlob(blob, `${task.task_id}.zip`)
    } catch (error) {
      if (disposed.current) return
      useAppStore.getState().showError(error instanceof AsyncImageDownloadValidationError
        ? tRef.current('asyncImage.errors.invalidArchive')
        : errorMessage(error, tRef.current('asyncImage.errors.download')))
    } finally {
      if (!disposed.current) {
        downloadingRef.current = false
        setDownloading(false)
      }
    }
  }

  async function submitTask() {
    if (disposed.current || !canSubmit || supportModeRef.current) return
    const current = formRef.current
    const key = apiKeysRef.current.filter(keyAllowsAsyncImage).find(k => k.id === current.apiKeyId) || null
    if (!key) {
      useAppStore.getState().showError(t('asyncImage.create.noKeys'))
      return
    }
    if (!current.model.trim()) {
      useAppStore.getState().showError(t('asyncImage.create.modelRequired'))
      return
    }
    if (!current.prompt.trim()) {
      useAppStore.getState().showError(t('asyncImage.create.promptRequired'))
      return
    }
    if (current.mode === 'edit' && editImagesRef.current.length === 0) {
      useAppStore.getState().showError(t('asyncImage.create.referenceImageRequired'))
      return
    }
    const family = imageModelFamily(current.model)
    const isGpt2 = isGPTImage2(current.model)
    const usesCustom = isGpt2 && current.size === 'custom'
    const customErrorCode = usesCustom ? validateGPTImage2CustomSize(current.customWidth, current.customHeight) : null
    const customError = customErrorCode ? t(`asyncImage.create.customSizeErrors.${customErrorCode}`) : ''
    if (customError) {
      useAppStore.getState().showError(customError)
      return
    }
    const size = usesCustom ? `${current.customWidth}x${current.customHeight}` : current.size
    submittingRef.current = true
    setSubmitting(true)
    try {
      const payload = {
        model: current.model.trim(),
        prompt: current.prompt.trim(),
        size,
        n: current.n,
        ...(family === 'gpt' ? { quality: current.quality } : {}),
        ...(family === 'gemini' ? { aspect_ratio: current.aspectRatio } : {}),
      }
      const created = current.mode === 'edit'
        ? await submitAsyncImageEdit(key.key, {
          ...payload,
          images: editImagesRef.current.map(image => image.file),
          ...(editMaskRef.current ? { mask: editMaskRef.current.file } : {}),
        })
        : await submitAsyncImageGeneration(key.key, payload)
      if (disposed.current) return
      updateFilters({ status: '', platform: '', model: '', since: '', until: '' })
      updateOffset(0)
      const { image_url: _original, result: _result, ...createdMetadata } = created
      const nextTasks = [{ ...createdMetadata, thumbnail_urls: [], download_available: false }, ...tasksRef.current.filter(task => task.task_id !== created.task_id)].slice(0, PAGE_SIZE)
      tasksRef.current = nextTasks
      setTasks(nextTasks)
      setShowCreateDialog(false)
      updateForm({ prompt: '' })
      clearEditUploads()
      useAppStore.getState().showSuccess(tRef.current('asyncImage.create.submitted'))
      schedulePolling()
      void loadHistoryFilters()
    } catch (error) {
      if (disposed.current) return
      useAppStore.getState().showError(errorMessage(error, tRef.current('asyncImage.errors.submit')))
    } finally {
      if (!disposed.current) {
        submittingRef.current = false
        setSubmitting(false)
      }
    }
  }

  useEffect(() => {
    disposed.current = false
    void (async () => {
      await Promise.all([loadApiKeys(), loadHistoryFilters()])
      if (disposed.current) return
      await loadTasks()
    })()
    return () => {
      disposed.current = true
      taskListRequestID.current++
      detailRequestID.current++
      modelRequestID.current++
      historyFilterRequestID.current++
      stopPolling()
      clearEditUploads()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      <div className={cls("image-task-embedded", props.className)}>
              <TablePageLayout header={props.embeddedHeader} filters={<Fragment><div className="flex flex-col gap-2.5">
                    <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
                      <div className="filter-bar w-full xl:w-auto">
                        <div className="filter-field">
                          <span className="input-label">{t('common.platform')}</span>
                          <Select options={platformFilterOptions}
                            disabled={loadingTasks}
                            searchable={false}
                            data-testid="async-image-platform-filter"
                            ariaLabel={t('asyncImage.filters.allPlatforms')}
                            value={filters.platform}
                            onChange={(v: any) => { updateFilters({ platform: v }); applyFilters() }} />
                        </div>
                        <div className="filter-field">
                          <span className="input-label">{t('common.model')}</span>
                          <Select options={modelFilterOptions}
                            ariaLabel={t('asyncImage.filters.modelPlaceholder')}
                            data-testid="async-image-model-filter"
                            value={filters.model}
                            onChange={(v: any) => { updateFilters({ model: v }); applyFilters() }} />
                        </div>
                        <div className="filter-field">
                          <span className="input-label">{t('common.status')}</span>
                          <Select options={statusFilterOptions}
                            disabled={loadingTasks}
                            searchable={false}
                            data-testid="async-image-status-filter"
                            ariaLabel={t('asyncImage.filters.allStatuses')}
                            value={filters.status}
                            onChange={(v: any) => { updateFilters({ status: v }); applyFilters() }} />
                        </div>
                        <div className="filter-field filter-field--date">
                          <span className="input-label">{t('asyncImage.filters.since')}</span>
                          <DateTimePicker max={filters.until || undefined}
                            aria-label={t('asyncImage.filters.since')}
                            placeholder={t('asyncImage.filters.since')}
                            data-testid="async-image-since-filter"
                            value={filters.since}
                            onChange={(v: any) => { updateFilters({ since: v }); applyFilters() }} />
                        </div>
                        <div className="filter-field filter-field--date">
                          <span className="input-label">{t('asyncImage.filters.until')}</span>
                          <DateTimePicker min={filters.since || undefined}
                            aria-label={t('asyncImage.filters.until')}
                            placeholder={t('asyncImage.filters.until')}
                            data-testid="async-image-until-filter"
                            value={filters.until}
                            onChange={(v: any) => { updateFilters({ until: v }); applyFilters() }} />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 xl:shrink-0">
                        <button className="btn btn-secondary h-[var(--control-height)]"
                          type="button"
                          disabled={loadingTasks}
                          title={t('asyncImage.actions.refresh')}
                          onClick={refreshHistory}>
                          <Icon className={cls(loadingTasks ? 'animate-spin' : '')} name="refresh" size="sm" />
                        </button>
                        <button className="btn btn-primary h-[var(--control-height)]"
                          type="button"
                          disabled={!canSubmit || supportMode}
                          onClick={openCreateDialog}><Icon className="mr-1.5" name="plus" size="sm" />{" "}{t('asyncImage.actions.create')}</button>
                      </div>
                    </div>
                    {!props.embedded ? <p className="text-xs surface-muted">{t('asyncImage.list.historyHint')}</p> : null}
                  </div></Fragment>}
                table={<Fragment><DataTable userTableLayout={false} className="workspace-table-viewport"
                    columns={columns}
                    data={tasks}
                    loading={loadingTasks}
                    rowKey="task_id"
                    slots={{ "cell-prompt_preview": ({ row }: any) => (<Fragment><p className="task-cell-prompt text-sm text-gray-800 dark:text-gray-100" title={promptTitle(row)}>{row.prompt_preview || '-'}</p></Fragment>), "cell-model": ({ row }: any) => (<Fragment><span className="block max-w-[140px] truncate text-sm surface-muted" title={row.model || ''}>{row.model || '-'}</span></Fragment>), "cell-request_type": ({ row }: any) => (<Fragment><span className={cls("badge", requestTypeClass(row.request_type))}>{requestTypeLabel(row.request_type)}</span></Fragment>), "cell-status": ({ row }: any) => (<Fragment><span className={cls("badge", statusClass(row.status))}>{statusLabel(row.status)}</span>{row.api_key_deleted ? <p className="mt-1 text-xs surface-muted">{t('asyncImage.detail.deletedKey')}</p> : null}{row.execution_status === 'unconfirmed' ? <p className="mt-1 text-xs surface-muted">{t('asyncImage.detail.unconfirmed')}</p> : null}{row.status === 'completed' && row.read_status && row.read_status !== 'readable' && row.read_status !== 'thumbnail_unavailable' ? <p className="task-cell-note mt-1 text-xs surface-muted" title={t('asyncImage.readStatus.' + row.read_status)}>{t('asyncImage.readStatus.' + row.read_status)}</p> : null}</Fragment>), "cell-result": ({ row }: any) => (<Fragment>{row.status === 'completed' ? <div className={cls("inline-grid justify-items-center gap-1 align-middle", row.thumbnail_urls.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
                          {taskThumbnails(row).map((url, index) => (<div key={index}>
                              <ImageTaskThumbnail className="max-h-12 max-w-16 rounded" src={url} placeholder={thumbnailPlaceholder(row)} compact />
                            </div>))}
                        </div> : row.status === 'failed' ? <span className="task-cell-error block text-xs text-red-600 dark:text-red-300" title={row.error?.message || ''}>{row.error?.message || '-'}</span> : <span className="text-xs surface-muted">-</span>}</Fragment>), "cell-duration": ({ row }: any) => (<Fragment><span className="task-cell-time text-sm tabular-nums surface-muted" data-testid={`task-duration-${row.task_id}`}>{formatTaskDuration(row)}</span></Fragment>), "cell-created_at": ({ row }: any) => (<Fragment><span className="task-cell-time text-sm surface-muted">{formatDate(row.created_at)}</span></Fragment>), "cell-actions": ({ row }: any) => (<Fragment><div className="flex justify-center gap-1">
                        <button className="icon-button"
                          type="button"
                          title={t('asyncImage.actions.view')}
                          data-testid={`view-task-${row.task_id}`}
                          onClick={() => openTask(row)}><Icon name="eye" size="sm" /></button>
                        {canDeleteTask(row) ? <button className="icon-button icon-button-danger"
                            type="button"
                            disabled={deletingTaskId === row.task_id || supportMode}
                            title={t('asyncImage.actions.delete')}
                            data-testid={`delete-task-${row.task_id}`}
                            onClick={() => { if (!supportMode) setDeleteTarget(row) }}>
                            <Icon className={cls(deletingTaskId === row.task_id ? 'animate-spin' : '')}
                              name={deletingTaskId === row.task_id ? 'refresh' : 'trash'}
                              size="sm" />
                          </button> : null}
                      </div></Fragment>), "empty": () => (<Fragment><div className="state-card min-h-[260px]">
                        <Icon className="surface-muted" name="sparkles" size="xl" />
                        <p className="text-lg font-medium text-gray-900 dark:text-gray-100">{t('asyncImage.list.empty')}</p>
                        <p className="max-w-md text-sm surface-muted">{t('asyncImage.list.emptyHint')}</p>
                      </div></Fragment>) }} /></Fragment>}
                pagination={<Fragment>{tasks.length || offset > 0 ? <Pagination total={null}
                      hasMore={hasMore}
                      page={currentPage}
                      pageSize={PAGE_SIZE}
                      showPageSizeSelector={false}
                      disabled={loadingTasks}
                      onPageChange={handlePageChange} /> : null}</Fragment>} />
              <BaseDialog open={showCreateDialog} title={t('asyncImage.create.title')} width="wide" onClose={closeCreateDialog}>
                <form className="space-y-5" onSubmit={event => { event.preventDefault(); submitTask() }}>
                  {eligibleKeys.length === 0 ? <div className="rounded border border-amber-200 bg-amber-50/[0.15] px-3 py-2 text-sm text-amber-800 dark:border-amber-800/60 dark:bg-amber-900/20 dark:text-amber-200">{t('asyncImage.create.noKeys')}</div> : <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <span className="input-label">{t('asyncImage.create.mode')}</span>
                        <div className="segmented-control mt-2">
                          <button className={cls("segmented-option", { 'is-active': form.mode === 'generation' })}
                            type="button"
                            disabled={submitting}
                            onClick={() => updateForm({ mode: 'generation' })}>{t('asyncImage.create.generation')}</button>
                          <button className={cls("segmented-option", { 'is-active': form.mode === 'edit' })}
                            type="button"
                            disabled={submitting}
                            onClick={() => updateForm({ mode: 'edit' })}>{t('asyncImage.create.edit')}</button>
                        </div>
                      </div>
                      <label className="block">
                        <span className="input-label">{t('asyncImage.create.apiKey')}</span>
                        <Select className="w-full"
                          disabled={submitting}
                          searchable={false}
                          options={eligibleKeys.map(key => ({ value: key.id, label: key.name }))}
                          value={form.apiKeyId}
                          onChange={(v: any) => { updateForm({ apiKeyId: v }); void loadFormModels() }} />
                      </label>
                      <label className="block">
                        <span className="input-label">{t('asyncImage.create.model')}</span>
                        <Select className="w-full"
                          disabled={loadingModels || availableModels.length === 0 || submitting}
                          searchable={false}
                          options={[...(loadingModels ? [{ value: '', label: t('asyncImage.create.modelsLoading'), disabled: true }] : []), ...(!(loadingModels) && (availableModels.length === 0) ? [{ value: '', label: t('asyncImage.create.noModels'), disabled: true }] : []), ...availableModels.map(model => ({ value: model, label: model }))]}
                          value={form.model}
                          onChange={(v: any) => { updateForm({ model: v }); onModelChanged() }} />
                      </label>
                      <label className="block sm:col-span-2">
                        <span className="input-label">{t('asyncImage.create.prompt')}</span>
                        <textarea className="input min-h-32 w-full resize-y"
                          placeholder={t('asyncImage.create.promptPlaceholder')}
                          value={form.prompt ?? ''}
                          onChange={($event: any) => { updateForm({ prompt: $event.target.value }) }}></textarea>
                      </label>
                      {form.mode === 'edit' ? <div className="space-y-4 sm:col-span-2">
                          <div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="input-label">{t('asyncImage.create.referenceImages')}</span>
                                <p className="mt-1 text-xs surface-muted">{t('asyncImage.create.referenceImagesHint')}</p>
                              </div>
                              <label className={cls("btn btn-secondary btn-sm cursor-pointer", editImages.length >= MAX_EDIT_INPUT_IMAGES ? 'pointer-events-none opacity-60' : '')}>
                                <Icon className="mr-1.5" name="upload" size="sm" />
                                {" "}
                                {t('asyncImage.create.addReferenceImages')}
                                {" "}
                                <input className="hidden"
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp"
                                  multiple
                                  disabled={submitting || editImages.length >= MAX_EDIT_INPUT_IMAGES}
                                  onChange={handleReferenceImageFiles} />
                              </label>
                            </div>
                            {editImages.length ? <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                                {editImages.map((image, index) => (<div className="relative overflow-hidden rounded border border-[var(--surface-edge)] surface-inset" key={image.url}>
                                    <img className="aspect-square h-full w-full object-cover" src={image.url} alt={image.file.name} />
                                    <button className="absolute right-1 top-1 inline-flex h-6 w-6 items-center justify-center rounded bg-black/60 text-white hover:bg-red-600"
                                      type="button"
                                      title={t('asyncImage.create.removeReferenceImage')}
                                      disabled={submitting}
                                      onClick={() => removeReferenceImage(index)}><Icon name="x" size="xs" /></button>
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
                              <label className={cls("btn btn-secondary btn-sm cursor-pointer", !editImages.length || editMask ? 'pointer-events-none opacity-60' : '')}>
                                <Icon className="mr-1.5" name="upload" size="sm" />
                                {" "}
                                {t('asyncImage.create.addMaskImage')}
                                {" "}
                                <input className="hidden"
                                  type="file"
                                  accept="image/png,image/webp"
                                  disabled={submitting || !editImages.length || !!editMask}
                                  onChange={handleMaskImageFile} />
                              </label>
                            </div>
                            {editMask ? <div className="mt-3 flex max-w-sm items-center gap-3 rounded border border-[var(--surface-edge)] surface-inset p-2">
                                <img className="h-14 w-14 rounded object-cover" src={editMask.url} alt={editMask.file.name} />
                                <p className="min-w-0 flex-1 truncate text-sm surface-muted" title={editMask.file.name}>{editMask.file.name}</p>
                                <button className="icon-button"
                                  type="button"
                                  title={t('asyncImage.create.removeMaskImage')}
                                  disabled={submitting}
                                  onClick={removeMaskImage}><Icon name="x" size="xs" /></button>
                              </div> : null}
                          </div>
                        </div> : null}
                      <label className="block">
                        <span className="input-label">{t('asyncImage.create.size')}</span>
                        <Select className="w-full"
                          searchable={false}
                          options={sizeOptions.map(option => ({ value: option.value, label: option.label }))}
                          value={form.size}
                          onChange={(v: any) => { updateForm({ size: v }) }} />
                      </label>
                      {selectedModelUsesAspectRatio ? <label className="block">
                          <span className="input-label">{t('asyncImage.create.aspectRatio')}</span>
                          <Select className="w-full"
                            searchable={false}
                            options={aspectRatioOptions}
                            value={form.aspectRatio}
                            onChange={(v: any) => { updateForm({ aspectRatio: v }) }} />
                        </label> : null}
                      {usingCustomSize ? <div className="grid grid-cols-1 gap-4 sm:col-span-2 sm:grid-cols-2">
                          <label className="block">
                            <span className="input-label">{t('asyncImage.create.width')}</span>
                            <input className="input w-full"
                              type="number"
                              min="16"
                              max="3840"
                              step="16"
                              value={form.customWidth ?? ''}
                              onChange={($event: any) => { updateForm({ customWidth: Number($event.target.value) }) }} />
                          </label>
                          <label className="block">
                            <span className="input-label">{t('asyncImage.create.height')}</span>
                            <input className="input w-full"
                              type="number"
                              min="16"
                              max="3840"
                              step="16"
                              value={form.customHeight ?? ''}
                              onChange={($event: any) => { updateForm({ customHeight: Number($event.target.value) }) }} />
                          </label>
                          {customSizeError ? <p className="sm:col-span-2 text-xs text-red-600 dark:text-red-300">{customSizeError}</p> : customSizeExperimental ? <p className="sm:col-span-2 text-xs text-amber-700 dark:text-amber-300">{t('asyncImage.create.experimentalSizeHint')}</p> : null}
                        </div> : null}
                      {selectedModelUsesQuality ? <label className="block">
                          <span className="input-label">{t('asyncImage.create.quality')}</span>
                          <Select className="w-full"
                            searchable={false}
                            options={[{ value: 'auto', label: t('asyncImage.create.qualityAuto') }, { value: 'low', label: t('asyncImage.create.qualityLow') }, { value: 'medium', label: t('asyncImage.create.qualityMedium') }, { value: 'high', label: t('asyncImage.create.qualityHigh') }]}
                            value={form.quality}
                            onChange={(v: any) => { updateForm({ quality: v }) }} />
                        </label> : null}
                      <label className="block">
                        <span className="input-label">{t('asyncImage.create.count')}</span>
                        <Select className="w-full"
                          searchable={false}
                          options={[{ value: 1, label: '1' }, { value: 2, label: '2' }, { value: 3, label: '3' }, { value: 4, label: '4' }]}
                          value={form.n}
                          onChange={(v: any) => { updateForm({ n: v }) }} />
                      </label>
                    </div>}
                  <div className="flex justify-end gap-2 border-t border-[var(--surface-edge)] pt-4">
                    <button className="btn btn-secondary" type="button" onClick={closeCreateDialog}>{t('common.cancel')}</button>
                    <button className="btn btn-primary"
                      type="submit"
                      disabled={!canSubmit || submitting || eligibleKeys.length === 0 || loadingModels || !form.model || (form.mode === 'edit' && editImages.length === 0)}>
                      {submitting ? <Icon className="mr-2 animate-spin" name="refresh" size="sm" /> : null}
                      {submitting ? t('common.submitting') : t('asyncImage.actions.submit')}
                    </button>
                  </div>
                </form>
              </BaseDialog>
              <BaseDialog open={!!selectedTask}
                title={t('asyncImage.detail.title')}
                width="extra-wide"
                onClose={() => applySelectedTask(null)}>
                {selectedTask ? <div className="space-y-5">
                    <div className="modal-section grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                      <div>
                        <p className="text-xs surface-muted">{t('asyncImage.columns.status')}</p>
                        <span className={cls("mt-1 inline-flex badge", statusClass(selectedTask.status))}>{statusLabel(selectedTask.status)}</span>
                        {selectedTask.api_key_deleted ? <p className="mt-1 text-sm surface-muted">{t('asyncImage.detail.deletedKey')}</p> : null}
                        {selectedTask.execution_status === 'unconfirmed' ? <p className="mt-1 text-sm surface-muted">{t('asyncImage.detail.unconfirmed')}</p> : null}
                        {selectedTask.archive_status ? <p className="mt-1 text-sm surface-muted">{t('asyncImage.archiveStatus.' + selectedTask.archive_status)}</p> : null}
                        {selectedTask.read_status && selectedTask.read_status !== 'readable' && selectedTask.read_status !== 'thumbnail_unavailable' ? <p className="mt-1 text-sm surface-muted">{t('asyncImage.readStatus.' + selectedTask.read_status)}</p> : null}
                      </div>
                      <div>
                        <p className="text-xs surface-muted">{t('asyncImage.create.model')}</p>
                        <p className="mt-1 truncate text-sm font-medium text-gray-900 dark:text-white">{selectedTask.model || '-'}</p>
                      </div>
                      <div>
                        <p className="text-xs surface-muted">{t('asyncImage.columns.type')}</p>
                        <span className={cls("mt-1 inline-flex badge", requestTypeClass(selectedTask.request_type))}>{requestTypeLabel(selectedTask.request_type)}</span>
                      </div>
                      <div>
                        <p className="text-xs surface-muted">{t('asyncImage.detail.taskId')}</p>
                        <p className="mt-1 truncate font-mono text-xs surface-muted" title={selectedTask.task_id}>{selectedTask.task_id}</p>
                      </div>
                      <div>
                        <p className="text-xs surface-muted">{t('asyncImage.detail.requestedImages')}</p>
                        <p className="mt-1 text-sm font-medium tabular-nums text-gray-900 dark:text-white">{selectedTask.requested_images || 1}</p>
                      </div>
                      <div>
                        <p className="text-xs surface-muted">{t('asyncImage.detail.actualImages')}</p>
                        <p className="mt-1 text-sm font-medium tabular-nums text-gray-900 dark:text-white">{selectedTask.actual_images ?? 0}</p>
                      </div>
                    </div>
                    <div className="modal-section">
                      <p className="text-xs surface-muted">{t('asyncImage.detail.prompt')}</p>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-gray-800 dark:text-gray-100">{selectedTask.prompt_preview || '-'}</p>
                    </div>
                    {selectedTask.status === 'failed' ? <div className="rounded border border-red-200 bg-red-50/[0.15] px-3 py-2 text-sm text-red-800 dark:border-red-900/70 dark:bg-red-950/30 dark:text-red-200">
                        <span className="font-medium">{t('asyncImage.detail.error')}{": "}</span>
                        {selectedTask.error?.message || '-'}
                      </div> : selectedTask.status === 'processing' ? <div className="rounded border border-blue-200 bg-blue-50/[0.15] px-3 py-2 text-sm text-blue-800 dark:border-blue-900/70 dark:bg-blue-950/30 dark:text-blue-200">
                        {t(selectedTask.execution_status === 'unconfirmed' ? 'asyncImage.detail.unconfirmed' : 'asyncImage.detail.pending')}
                      </div> : !loadingDetail ? <div className="space-y-3">
                        {imageCountMismatch(selectedTask) ? <div className="rounded border border-amber-200 bg-amber-50/[0.15] px-3 py-2 text-sm text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200">
                            {t('asyncImage.detail.countMismatch', { requested: selectedTask.requested_images || 1, actual: selectedTask.actual_images ?? 0 })}
                          </div> : null}
                        {selectedTask.download_available ? <div className="flex justify-end">
                            <button className="btn btn-secondary btn-sm" type="button" disabled={downloading} onClick={downloadSelectedTask}>
                              <Icon className={cls("mr-1.5", downloading ? 'animate-spin' : '')}
                                name={downloading ? 'refresh' : 'download'}
                                size="sm" />
                              {" "}
                              {downloading ? t('common.submitting') : t('asyncImage.actions.downloadAll')}
                            </button>
                          </div> : null}
                        <div className={cls("grid items-start justify-items-center gap-4", selectedTask.thumbnail_urls.length > 1 ? 'sm:grid-cols-2' : '')}>
                          {taskThumbnails(selectedTask).map((url, index) => (<ImageTaskThumbnail className="max-h-[65dvh] max-w-full rounded text-sm"
                              src={url}
                              placeholder={thumbnailPlaceholder(selectedTask)}
                              key={index} />))}
                        </div>
                      </div> : <p className="text-sm surface-muted">{t('common.loading')}</p>}
                  </div> : null}
              </BaseDialog>
              <ConfirmDialog open={!!deleteTarget}
                title={t('asyncImage.delete.title')}
                message={deleteConfirmMessage}
                confirmText={t('common.delete')}
                cancelText={t('common.cancel')}
                loading={!!deletingTaskId}
                danger
                onConfirm={confirmDeleteTask}
                onClose={() => setDeleteTarget(null)} />
            </div>
    </>
  )
}
