/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cls, sty } from '@/utils/classNames'
import { Portal } from '@/components/common/overlay'
import { useClipboard } from '@/hooks/useClipboard'
import { getPersistedPageSize, setPersistedPageSize } from '@/hooks/usePersistedPageSize'
import { useAppStore } from '@/stores/app'
import { adminSupportContext } from '@/utils/adminSupportContext'
import { useSignal } from '@/lib/useSignal'
import { keysAPI } from '@/api'
import {
  cancelBatchImageJob,
  deleteBatchImageJobRecord,
  downloadBatchImageZip,
  getBatchImageItemContent,
  getBatchImageJob,
  listBatchImageJobs,
  listBatchImageItems,
  listBatchImageModels,
  saveBlob,
  submitBatchImageJob,
  type BatchImageItem,
  type BatchImageJob,
  type BatchImageJobsListOptions,
  type BatchImageReferenceImage,
  type BatchImageStatus,
  type BatchImageSubmitItem,
} from '@/api/batchImage'
import type { ApiKey } from '@/types'
import type { DataColumn } from '@/components/common/DataTable'
import { TablePageLayout } from '@/components/layout/TablePageLayout'
import { SearchInput } from '@/components/common/SearchInput'
import { Select, type SelectOption } from '@/components/common/Select'
import { Icon } from '@/components/common/Icon'
import { I18nT } from '@/components/common/I18nT'
import { DataTable } from '@/components/common/DataTable'
import { Pagination } from '@/components/common/Pagination'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import './batchImageGuideView.css'

type BatchImageJobRow = Pick<BatchImageJob, 'id' | 'task_name' | 'parent_batch_id' | 'status' | 'model' | 'provider' | 'item_count' | 'success_count' | 'fail_count' | 'estimated_cost' | 'hold_amount' | 'actual_cost' | 'created_at' | 'downloaded_at'> & {
  api_key_id: number
  api_key_name: string
  child_count: number
  is_child?: boolean
}

type BatchImageDetailItem = BatchImageItem & {
  batch_id: string
  source_task_name: string
}

type PromptRow = {
  localId: string
  custom_id: string
  prompt: string
  output_count: number
  reference_images: BatchImageReferenceImage[]
}

type ReferenceImageDraft = BatchImageReferenceImage & {
  name: string
  size: number
}

type PreviewCacheRecord = {
  key: string
  blob: Blob
  size: number
  createdAt: number
  lastAccessedAt: number
}

type PreviewImageSource = ImageBitmap | HTMLImageElement

type BatchImageTextKey =
  | 'loadKeysFailed'
  | 'loadModelsFailed'
  | 'loadJobsFailed'
  | 'selectApiKey'
  | 'noModelsForKey'
  | 'selectModel'
  | 'promptRequired'
  | 'submitted'
  | 'submitFailed'
  | 'refreshFailed'
  | 'cancelConfirm'
  | 'cancelled'
  | 'cancelFailed'
  | 'batchDownloadStarted'
    | 'downloadFailed'
    | 'retrySubmitted'
    | 'retryFailed'
    | 'retryMissingPrompts'
  | 'deleteConfirm'
  | 'deleteSelectedConfirm'
  | 'deleted'
  | 'deleteFailed'
    | 'loadItemsFailed'
    | 'loadPreviewFailed'
  | 'copiedInstruction'
  | 'loadingModels'
  | 'noModels'
  | 'noModelsHint'
  | 'noCompatibleAccount'
  | 'unsupportedProvider'
  | 'providerSubmitFailed'
  | 'vertexGcsBucketMissing'
  | 'queueFailed'
  | 'billingHoldFailed'
  | 'groupDisabled'
  | 'pricingMissing'
  | 'insufficientBalance'
  | 'invalidModel'
  | 'invalidItems'
  | 'duplicateCustomId'
  | 'promptTooLong'
  | 'invalidReferenceImage'
  | 'tooManyReferenceImages'
  | 'referenceImagesTooLarge'
  | 'tooManyOutputImages'
  | 'idempotencyConflict'
  | 'notReady'
  | 'outputDeleted'
  | 'resultMissing'
  | 'itemFailed'
  | 'itemImageIndexOutOfRange'
  | 'downloadLimited'
  | 'downloadTooLarge'
  | 'deleteNotReady'
  | 'disabled'
  | 'authRequired'
  | 'adminReference'
  | 'errorReference'

interface Props { embedded?: boolean; canSubmit?: boolean
  embeddedHeader?: ReactNode
  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

const TERMINAL_STATUSES = new Set(['completed', 'failed', 'cancelled', 'output_deleted'])
const PREVIEW_CACHE_DB_NAME = 'sub2api-batch-image-preview-cache'
const PREVIEW_CACHE_STORE_NAME = 'thumbnails'
const PREVIEW_THUMBNAIL_MAX_EDGE = 360
const PREVIEW_THUMBNAIL_QUALITY = 0.72
const PREVIEW_CACHE_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000
const PREVIEW_CACHE_MAX_ENTRIES = 120
const PREVIEW_CACHE_MAX_BYTES = 48 * 1024 * 1024
const BATCH_IMAGE_MAX_OUTPUTS_PER_ITEM = 4
const BATCH_IMAGE_MAX_OUTPUTS_PER_JOB = 200
const outputCountOptions = Array.from({ length: BATCH_IMAGE_MAX_OUTPUTS_PER_ITEM }, (_, index) => index + 1)

interface BatchImageGuideState {
  apiKeys: ApiKey[]
  loadingKeys: boolean
  loadingJobs: boolean
  submitting: boolean
  refreshing: boolean
  cancelling: boolean
  downloading: boolean
  downloadingBatchId: string
  retryingBatchId: string
  bulkDownloading: boolean
  bulkDeleting: boolean
  deletingBatchId: string
  loadingItems: boolean
  loadingModels: boolean
  showCreateModal: boolean
  showGuideModal: boolean
  currentJob: BatchImageJob | null
  selectedBatchId: string
  selectedBatchApiKeyId: number
  items: BatchImageDetailItem[]
  batchJobs: BatchImageJobRow[]
  selectedJobIds: Set<string>
  expandedParentIds: Set<string>
  promptRows: PromptRow[]
  promptDraft: string
  customIdDraft: string
  outputCountDraft: number
  referenceImageDrafts: ReferenceImageDraft[]
  itemPreviewUrls: Record<string, string>
  previewLoadingIds: Set<string>
  previewErrorIds: Set<string>
  previewImageItem: BatchImageItem | null
  availableBatchImageModels: Array<{ value: string; label: string }>
  modelLoadError: string
  openMoreJobId: string
  moreMenuStyle: Record<string, string>
  promptPopover: { visible: boolean; text: string; style: Record<string, string> }
  form: { apiKeyId: number; taskName: string; model: string; responseMimeType: string }
  filters: { taskName: string; apiKeyId: string; status: string; downloaded: string }
  pagination: { page: number; page_size: number; has_more: boolean }
}

function createInitialState(): BatchImageGuideState {
  return {
    apiKeys: [],
    loadingKeys: false,
    loadingJobs: false,
    submitting: false,
    refreshing: false,
    cancelling: false,
    downloading: false,
    downloadingBatchId: '',
    retryingBatchId: '',
    bulkDownloading: false,
    bulkDeleting: false,
    deletingBatchId: '',
    loadingItems: false,
    loadingModels: false,
    showCreateModal: false,
    showGuideModal: false,
    currentJob: null,
    selectedBatchId: '',
    selectedBatchApiKeyId: 0,
    items: [],
    batchJobs: [],
    selectedJobIds: new Set(),
    expandedParentIds: new Set(),
    promptRows: [],
    promptDraft: '',
    customIdDraft: '',
    outputCountDraft: 1,
    referenceImageDrafts: [],
    itemPreviewUrls: {},
    previewLoadingIds: new Set(),
    previewErrorIds: new Set(),
    previewImageItem: null,
    availableBatchImageModels: [],
    modelLoadError: '',
    openMoreJobId: '',
    moreMenuStyle: {},
    promptPopover: { visible: false, text: '', style: {} },
    form: { apiKeyId: 0, taskName: '', model: '', responseMimeType: 'image/png' },
    filters: { taskName: '', apiKeyId: '', status: '', downloaded: '' },
    pagination: { page: 1, page_size: Math.min(getPersistedPageSize(20), 100), has_more: false },
  }
}

export default function BatchImageGuideView(rawProps: Props) {
  const props = { ...rawProps, canSubmit: rawProps.canSubmit ?? false }
  const { t, i18n } = useTranslation()
  const locale = i18n?.resolvedLanguage || i18n?.language || 'zh'
  const support = useSignal(adminSupportContext)
  const supportMode = support !== null
  const [state, setState] = useState<BatchImageGuideState>(createInitialState)
  const stateRef = useRef(state)
  stateRef.current = state
  const update = (patch: Partial<BatchImageGuideState>) => {
    const next = { ...stateRef.current, ...patch }
    stateRef.current = next
    setState(next)
  }
  const updateForm = (patch: Partial<BatchImageGuideState['form']>) => {
    update({ form: { ...stateRef.current.form, ...patch } })
  }
  const updateFilters = (patch: Partial<BatchImageGuideState['filters']>) => {
    update({ filters: { ...stateRef.current.filters, ...patch } })
  }
  const updatePagination = (patch: Partial<BatchImageGuideState['pagination']>) => {
    update({ pagination: { ...stateRef.current.pagination, ...patch } })
  }
  const setItemPreviewUrl = (key: string, url: string) => {
    update({ itemPreviewUrls: { ...stateRef.current.itemPreviewUrls, [key]: url } })
  }
  const removeItemPreviewUrl = (key: string) => {
    const next = { ...stateRef.current.itemPreviewUrls }
    delete next[key]
    update({ itemPreviewUrls: next })
  }
  const { copyToClipboard } = useClipboard()
  const {
    loadingKeys,
    loadingJobs,
    submitting,
    refreshing,
    cancelling,
    downloading,
    retryingBatchId,
    bulkDownloading,
    bulkDeleting,
    deletingBatchId,
    loadingItems,
    loadingModels,
    showCreateModal,
    showGuideModal,
    currentJob,
    items,
    batchJobs,
    selectedJobIds,
    expandedParentIds,
    promptRows,
    promptDraft,
    customIdDraft,
    outputCountDraft,
    referenceImageDrafts,
    itemPreviewUrls,
    previewLoadingIds,
    previewErrorIds,
    previewImageItem,
    availableBatchImageModels,
    modelLoadError,
    openMoreJobId,
    moreMenuStyle,
    promptPopover,
    form,
    filters,
    pagination,
  } = state

  const modelRequestSeq = useRef(0)
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const previewCacheDBPromise = useRef<Promise<IDBDatabase | null> | null>(null)
  const previewCacheCleanupTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const promptPopoverCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const promptPopoverOpenTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const activePromptPopoverTarget = useRef<HTMLElement | null>(null)

  function referenceImageLimitForModel(model: string) {
    const normalized = String(model || '').toLowerCase()
    if (normalized.includes('pro-image')) return 14
    if (normalized.includes('flash-image')) return 3
    return 0
  }

  const columns: DataColumn<BatchImageJobRow>[] = [
    { key: 'select', label: '', sortable: false, className: 'w-12 text-center' },
    { key: 'id', label: t('batchImage.columns.taskName'), sortable: false, className: 'w-[240px] max-w-[240px]' },
    { key: 'model', label: t('batchImage.columns.model'), sortable: false, className: 'w-[180px] max-w-[180px] text-center' },
    { key: 'api_key_name', label: t('batchImage.columns.apiKey'), sortable: false, className: 'w-40 max-w-40 text-center' },
    { key: 'status', label: t('common.status'), sortable: false, className: 'w-28 text-center' },
    { key: 'counts', label: t('batchImage.columns.result'), sortable: false, className: 'w-32 text-center' },
    { key: 'cost', label: t('batchImage.columns.cost'), sortable: false, className: 'w-36 text-center' },
    { key: 'downloaded', label: t('batchImage.columns.downloadStatus'), sortable: false, className: 'w-40 text-center' },
    { key: 'actions', label: t('common.actions'), sortable: false, className: 'w-40 text-center' },
  ]
  const statusFilterOptions: SelectOption[] = [
    { value: '', label: t('batchImage.filters.allStatuses') },
    { value: 'queued', label: t('batchImage.status.queued') },
    { value: 'running', label: t('batchImage.status.running') },
    { value: 'processing_results', label: t('batchImage.status.processingResults') },
    { value: 'settling', label: t('batchImage.status.settling') },
    { value: 'completed', label: t('batchImage.status.completed') },
    { value: 'failed', label: t('batchImage.status.failed') },
    { value: 'cancelled', label: t('batchImage.status.cancelled') },
    { value: 'output_deleted', label: t('batchImage.status.outputDeleted') },
  ]
  const downloadFilterOptions: SelectOption[] = [
    { value: '', label: t('batchImage.filters.allDownloadStates') },
    { value: 'true', label: t('batchImage.filters.downloaded') },
    { value: 'false', label: t('batchImage.filters.notDownloaded') },
  ]

  const geminiApiKeysFor = (snapshot: BatchImageGuideState) => snapshot.apiKeys.filter((key) =>
    key.status === 'active' &&
    key.group?.platform === 'gemini' &&
    key.group?.allow_batch_image_generation === true,
  )
  const selectedApiKeyFor = (snapshot: BatchImageGuideState) =>
    geminiApiKeysFor(snapshot).find((key) => key.id === Number(snapshot.form.apiKeyId)) || null
  const filteredApiKeysFor = (snapshot: BatchImageGuideState) => {
    const selectedFilterID = Number(snapshot.filters.apiKeyId || 0)
    const keys = geminiApiKeysFor(snapshot)
    if (!selectedFilterID) return keys
    return keys.filter(key => key.id === selectedFilterID)
  }
  const geminiApiKeys = geminiApiKeysFor(state)
  const selectedApiKey = selectedApiKeyFor(state)
  const apiKeyFilterOptions: SelectOption[] = [
    { value: '', label: t('batchImage.filters.allApiKeys') },
    ...geminiApiKeys.map(key => ({
      value: String(key.id),
      label: key.name || `API Key #${key.id}`,
    })),
  ]
  const selectedRowsFor = (snapshot: BatchImageGuideState) => snapshot.batchJobs.filter(job => snapshot.selectedJobIds.has(job.id))
  const childrenByParentFor = (rows: BatchImageJobRow[]) => {
    const groups = new Map<string, BatchImageJobRow[]>()
    for (const job of rows) {
      if (!job.parent_batch_id) continue
      const groupRows = groups.get(job.parent_batch_id) || []
      groupRows.push(job)
      groups.set(job.parent_batch_id, groupRows)
    }
    for (const groupRows of groups.values()) {
      groupRows.sort((a, b) => a.created_at - b.created_at)
    }
    return groups
  }
  const visibleBatchJobsFor = (rows: BatchImageJobRow[], expanded: Set<string>) => {
    const childMap = childrenByParentFor(rows)
    const result: BatchImageJobRow[] = []
    for (const job of rows.filter(item => !item.parent_batch_id)) {
      result.push(job)
      if (expanded.has(job.id)) {
        result.push(...(childMap.get(job.id) || []).map(child => ({ ...child, is_child: true })))
      }
    }
    return result
  }
  const selectedRows = selectedRowsFor(state)
  const visibleBatchJobs = visibleBatchJobsFor(batchJobs, expandedParentIds)
  const selectedDownloadableRows = selectedRows.filter(job => canDownload(job))
  const selectedDownloadableRowsFor = (snapshot: BatchImageGuideState) => selectedRowsFor(snapshot).filter(job => canDownload(job))
  const allVisibleSelected = visibleBatchJobs.length > 0 && visibleBatchJobs.every(job => selectedJobIds.has(job.id))
  const someVisibleSelected = visibleBatchJobs.some(job => selectedJobIds.has(job.id)) && !allVisibleSelected
  const previewImageUrl = (() => {
    const item = previewImageItem
    if (!item) return ''
    return itemPreviewUrls[itemPreviewKey(item)] || ''
  })()
  const recoveredOriginalCustomIdsFor = (snapshot: BatchImageGuideState) => {
    const rootBatchId = snapshot.currentJob?.parent_batch_id || snapshot.selectedBatchId || snapshot.currentJob?.id || ''
    if (!rootBatchId) return new Set<string>()
    const ids = new Set<string>()
    for (const item of snapshot.items) {
      if (item.batch_id === rootBatchId || !isSuccessfulImageItem(item)) continue
      const sourceCustomID = retrySourceCustomID(item.custom_id)
      if (sourceCustomID) ids.add(sourceCustomID)
    }
    return ids
  }
  const currentDisplayJob = currentJob ? displayJob(currentJob) : null
  const endpointBase = (() => {
    if (typeof window !== 'undefined') return window.location.origin.replace(/\/+$/, '')
    return '<你的 Sub2API Plus API 端点>'
  })()
  const selectedModelReferenceLimit = referenceImageLimitForModel(form.model)
  const estimatedOutputCountFor = (snapshot: BatchImageGuideState) =>
    snapshot.promptRows.reduce((sum, row) => sum + normalizeOutputCount(row.output_count), 0)
  const parsedItemsFor = (snapshot: BatchImageGuideState): BatchImageSubmitItem[] => {
    const used = new Set<string>()
    return snapshot.promptRows
      .map((row, index) => {
        const customID = uniqueCustomID(row.custom_id || `img_${String(index + 1).padStart(3, '0')}`, used, index)
        const item: BatchImageSubmitItem = { custom_id: customID, prompt: row.prompt.trim() }
        const outputCount = normalizeOutputCount(row.output_count)
        if (outputCount > 1) {
          item.output_count = outputCount
        }
        if (row.reference_images.length) {
          item.reference_images = row.reference_images
        }
        return item
      })
      .filter(item => item.prompt)
  }
  const estimatedOutputCount = estimatedOutputCountFor(state)
  const parsedItems = parsedItemsFor(state)
  const agentInstruction = (() => {
    const base = endpointBase
    return `---
name: sub2api-batch-image
description: 当用户希望用 Gemini/Vertex 批量生成图片、批量跑提示词、下载批量生图结果、重试失败图片时使用。
---

你是 Codex 中的批量生图执行 Agent。用户不需要手动填写页面表单；你应从当前聊天、用户给的文件、目录或上下文中整理任务名称、prompt 列表和输出目录，只有缺少关键决策时才向用户提问。

默认端点：
${base}

你需要自己完成：
1. 从用户聊天或附件中提取 prompt。每条 prompt 保留完整文本，按顺序生成稳定 custom_id，例如 img_001、img_002。
2. 从用户要求或上下文推断任务名称；没有明确名称时用当前时间生成任务名。
3. 从用户要求或上下文推断输出目录；如果用户没有说保存到哪里，才询问用户。
4. 提交前必须先计算 expected_output_count = 所有 item 的 output_count 之和。单个批量任务硬性最多 200 张输出图；超过 200 张必须拆成多组任务，不能提交一个超大任务，也不能把参考图附件上限当成生成张数上限。
5. 如果用户提供参考图，把参考图按用途绑定到具体 item。参考图只是输入附件，不是输出图数量。模型单条限制必须按模型执行：Gemini 2.5 Flash Image 每条最多 3 张参考图；Gemini 3 Pro Image 每条最多 14 张参考图。不要把后端附件风控理解成 Pro 单条能力：按 output_count 展开后，所有 item 的参考图附件总数还有内部保护阈值 1000 个，inline base64 参考图解码后总量最多 128MB。这个 1000 只是服务器拒绝异常请求的保护阈值，不是推荐规模；参考图很多或总请求体较大时应主动拆分任务。
6. 参考图会按 output_count 重复消耗输入 token；大量任务、重复复用同一张参考图或参考图总体积较大时，优先使用 gs:// file_uri 或拆分成多组任务。
7. 选择 API Key 和模型：先获取当前可用的批量生图 Key/模型；如果用户指定模型且该 Key 支持，则使用用户指定模型；否则使用该 Key 可用模型中的默认/第一个。不要展示或询问内部 provider 名称。
8. 调用批量生图 API 提交、轮询、下载，不要求用户去页面里手填。

API 调用规范：
- 模型：GET ${joinEndpointPath(base, '/v1/images/batches/models')}
- 提交：POST ${joinEndpointPath(base, '/v1/images/batches')}
- 查询：GET ${joinEndpointPath(base, '/v1/images/batches/{id}')}
- 明细：GET ${joinEndpointPath(base, '/v1/images/batches/{id}/items')}
- 下载：GET ${joinEndpointPath(base, '/v1/images/batches/{id}/download')}
- 取消：POST ${joinEndpointPath(base, '/v1/images/batches/{id}/cancel')}

提交请求体：
{
  "model": "<按所选 Key 可用模型填写>",
  "task_name": "<从聊天推断；为空则用当前时间>",
  "image_size": "1K",
  "response_mime_type": "image/png",
  "items": [
    {
      "custom_id": "img_001",
      "prompt": "<第一条完整 prompt>",
      "output_count": 1,
      "reference_images": [
        {
          "id": "face",
          "type": "subject",
          "mime_type": "image/png",
          "data": "<base64，不含 data:image/png;base64, 前缀>"
        }
      ]
    }
  ]
}

必须遵守：
- 不要把 API Key 写入仓库、日志、提交记录或最终回复。
- 不要把参考图 base64 写入最终回复、日志或公开文件。恢复记录中只保存参考图文件名、用途、数量和请求 JSON 文件路径；若请求 JSON 文件包含 base64，应保存在用户指定输出目录且不要提交到仓库。
- output_count 表示同一 prompt 和参考图重复生成几张，默认 1，每条最多 4；这不是依赖 Gemini 单次请求返回多图，而是系统展开成多个真实任务项。提交前必须确认预计输出图总数不超过 200，超过就拆分成多组任务。绝不能因为参考图附件有更高的内部保护阈值，就提交会生成超过 200 张图的任务。
- 当前对用户的批量生图计费仍按成功输出图片数量结算，不单独对参考图加价。可以向用户说明：参考图会产生少量上游输入 token 和临时存储成本，且会随 output_count 重复计算；页面显示的冻结/结算金额按输出图片数量计算。
- 提交成功后，必须立刻在输出目录写入本地恢复记录，例如 batch-image-resume.json。不要在恢复记录里保存 API Key。
- 恢复记录至少包含：endpoint、task_name、batch_id、model、output_dir、request_file、submitted_at、last_status、status_url、items_url、download_url、prompt_count、expected_output_count，以及可用于失败重试的 custom_id 到 prompt 映射或请求 JSON 文件路径。
- 每次查询状态后更新恢复记录，写入 last_checked_at、last_status、成功数、失败数、实际扣费和失败摘要。会话中断或暂停后，下次必须能凭该文件继续查询、下载或重试。
- 不要高频轮询。首次查询等待约 20 到 30 秒；queued 状态每 60 到 120 秒查询一次；如果连续 3 次仍是 queued，就先停止主动查询，告诉用户任务仍在排队，并保留恢复记录，之后可继续其他任务或等待用户稍后让你恢复。
- running 状态每约 60 秒查询一次，服务器压力大或大批量任务时可以更久；processing_results 等接近完成的状态可每 20 到 45 秒查询一次。
- 任务完成后报告任务名、任务 id、成功数、失败数、实际扣费和保存路径。
- 只下载成功图片。部分失败时，先展示失败 custom_id、错误码、错误来源和简要原因。
- 重试只能重试失败项，不能重复提交已成功项。若历史任务没有保存失败项 prompt，必须告诉用户无法自动重试，并询问用户是否提供原 prompt。
- 取消任务前必须提醒：已被系统索引为成功的图片仍会按成功项结算扣费，其余冻结金额会释放。
- 图片预览按需加载；不要为了查看列表自动批量加载图片内容。`
  })()

    function joinEndpointPath(base: string, path: string): string {
      return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
    }

    function uniqueCustomID(raw: string, used: Set<string>, index: number): string {
      const base = raw.replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '') || `img_${String(index + 1).padStart(3, '0')}`
      let candidate = base
      let suffix = 2
      while (used.has(candidate)) {
        candidate = `${base}_${suffix}`
        suffix += 1
      }
      used.add(candidate)
      return candidate
    }

    function normalizeOutputCount(value: unknown): number {
      const parsed = Math.floor(Number(value || 1))
      if (!Number.isFinite(parsed)) return 1
      return Math.min(BATCH_IMAGE_MAX_OUTPUTS_PER_ITEM, Math.max(1, parsed))
    }

    function addPromptRow() {
      const prompt = promptDraft.trim()
      if (!prompt) return
      const outputCount = normalizeOutputCount(outputCountDraft)
      const used = new Set(promptRows.map(row => row.custom_id))
      const customID = uniqueCustomID(customIdDraft || `img_${String(promptRows.length + 1).padStart(3, '0')}`, used, promptRows.length)
      update({
        promptRows: [
          ...stateRef.current.promptRows,
          {
            localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            custom_id: customID,
            prompt,
            output_count: outputCount,
            reference_images: stateRef.current.referenceImageDrafts.map(({ name: _name, size: _size, ...ref }) => ref),
          },
        ],
        promptDraft: '',
        customIdDraft: '',
        outputCountDraft: 1,
        referenceImageDrafts: [],
      })
    }

    function removePromptRow(index: number) {
      update({ promptRows: promptRows.filter((_, currentIndex) => currentIndex !== index) })
    }

    function removeReferenceImageDraft(index: number) {
      update({ referenceImageDrafts: referenceImageDrafts.filter((_, currentIndex) => currentIndex !== index) })
    }

    async function handleReferenceImageFiles(event: ChangeEvent<HTMLInputElement>) {
      const input = event.target as HTMLInputElement
      const files = Array.from(input.files || [])
      input.value = ''
      if (files.length === 0) return
      const limit = selectedModelReferenceLimit
      if (limit <= 0) {
        useAppStore.getState().showError(t('batchImage.create.modelNoReferenceImages'))
        return
      }
      const slots = Math.max(0, limit - referenceImageDrafts.length)
      if (slots <= 0) {
        useAppStore.getState().showError(t('batchImage.create.refLimitReached', { limit }))
        return
      }
      const accepted = files.slice(0, slots)
      if (accepted.length < files.length) {
        useAppStore.getState().showError(t('batchImage.create.refLimitExceededIgnored', { limit }))
      }
      const next: ReferenceImageDraft[] = []
      for (const file of accepted) {
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
          useAppStore.getState().showError(t('batchImage.create.refFormatUnsupported'))
          continue
        }
        if (file.size > 10 * 1024 * 1024) {
          useAppStore.getState().showError(t('batchImage.create.refFileTooLarge', { name: file.name }))
          continue
        }
        const data = await readFileAsBase64(file)
        next.push({
          id: file.name,
          type: 'reference',
          mime_type: file.type,
          data,
          name: file.name,
          size: file.size,
        })
      }
      update({ referenceImageDrafts: [...referenceImageDrafts, ...next] })
    }

    function readFileAsBase64(file: File): Promise<string> {
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = () => reject(reader.error || new Error('Failed to read file'))
        reader.onload = () => {
          const result = String(reader.result || '')
          resolve(result.includes(',') ? result.slice(result.indexOf(',') + 1) : result)
        }
        reader.readAsDataURL(file)
      })
    }

    async function loadApiKeys() {
      update({ loadingKeys: true })
      try {
        const response = await keysAPI.list(1, 100, { status: 'active', sort_by: 'created_at', sort_order: 'desc' })
        update({ apiKeys: response.items || [] })
        const snapshot = stateRef.current
        const gemini = geminiApiKeysFor(snapshot)
        const selected = selectedApiKeyFor(snapshot)
        if (!selected && gemini.length > 0) {
          updateForm({ apiKeyId: gemini[0].id })
        }
        if (snapshot.filters.apiKeyId && !gemini.some(key => String(key.id) === snapshot.filters.apiKeyId)) {
          updateFilters({ apiKeyId: '' })
        }
        if (!selected && gemini.length === 0) {
          update({ availableBatchImageModels: [] })
          updateForm({ model: '' })
        }
      } catch (error: any) {
        useAppStore.getState().showError(batchImageErrorMessage(error, batchImageText('loadKeysFailed')))
      } finally {
        update({ loadingKeys: false })
      }
    }

    async function loadAvailableModels() {
      const key = selectedApiKeyFor(stateRef.current)
      const requestID = ++modelRequestSeq.current
      update({ modelLoadError: '' })
      update({ availableBatchImageModels: [] })
      updateForm({ model: '' })
      if (!key) return

      update({ loadingModels: true })
      try {
        const result = await listBatchImageModels(key.key)
        if (requestID !== modelRequestSeq.current) return
        const seen = new Set<string>()
        const models = (result.data || [])
          .map(model => String(model.id || '').trim())
          .filter((model) => {
            if (!model || seen.has(model)) return false
            seen.add(model)
            return true
          })
          .map(model => ({ value: model, label: model }))
        update({
          availableBatchImageModels: models,
          form: { ...stateRef.current.form, model: models[0]?.value || '' },
        })
      } catch (error: any) {
        if (requestID !== modelRequestSeq.current) return
        update({ modelLoadError: batchImageErrorMessage(error, batchImageText('loadModelsFailed')) })
      } finally {
        if (requestID === modelRequestSeq.current) {
          update({ loadingModels: false })
        }
      }
    }

    async function refreshPage() {
      await loadApiKeys()
      await loadBatchJobs()
    }

    function applyFilters() {
      update({ pagination: { ...stateRef.current.pagination, page: 1 }, selectedJobIds: new Set() })
      void loadBatchJobs()
    }

    function resetFilters() {
      update({ filters: { taskName: '', apiKeyId: '', status: '', downloaded: '' } })
      applyFilters()
    }

    function listOptions(): BatchImageJobsListOptions {
      const current = stateRef.current
      const options: BatchImageJobsListOptions = {
        limit: current.pagination.page_size,
        cursor: String((current.pagination.page - 1) * current.pagination.page_size),
      }
      if (current.filters.taskName.trim()) options.taskName = current.filters.taskName.trim()
      if (current.filters.status) options.status = current.filters.status
      if (current.filters.downloaded) options.downloaded = current.filters.downloaded
      return options
    }

    function toJobRow(job: BatchImageJob, key = selectedApiKeyFor(stateRef.current)): BatchImageJobRow {
      return {
        id: job.id,
        task_name: job.task_name || defaultTaskName(job.created_at),
        parent_batch_id: job.parent_batch_id || null,
        status: job.status,
        model: job.model,
        provider: job.provider,
        item_count: job.item_count,
        success_count: job.success_count,
        fail_count: job.fail_count,
        estimated_cost: job.estimated_cost,
        hold_amount: job.hold_amount,
        actual_cost: job.actual_cost,
        created_at: job.created_at,
        downloaded_at: job.downloaded_at,
        api_key_id: key?.id || 0,
        api_key_name: key?.name || '',
        child_count: 0,
      }
    }

    function applyChildCounts(rows: BatchImageJobRow[]) {
      const counts = new Map<string, number>()
      for (const row of rows) {
        if (!row.parent_batch_id) continue
        counts.set(row.parent_batch_id, (counts.get(row.parent_batch_id) || 0) + 1)
      }
      return rows.map(row => ({ ...row, child_count: counts.get(row.id) || 0 }))
    }

    function displayJob<T extends Pick<BatchImageJob, 'id' | 'parent_batch_id' | 'status' | 'item_count' | 'success_count' | 'fail_count' | 'estimated_cost' | 'hold_amount' | 'actual_cost'>>(job: T): T {
      if (job.parent_batch_id) return job
      const children = childrenByParentFor(stateRef.current.batchJobs).get(job.id) || []
      if (!children.length) return job

      const childSuccess = children.reduce((sum, child) => sum + child.success_count, 0)
      const childEstimated = children.reduce((sum, child) => sum + child.estimated_cost, 0)
      const childHold = children.reduce((sum, child) => sum + child.hold_amount, 0)
      const childActual = children.reduce((sum, child) => sum + (child.actual_cost || 0), 0)
      const childActualReady = children.every(child => child.actual_cost !== null)
      const successCount = Math.min(job.item_count, job.success_count + childSuccess)
      const failCount = Math.max(0, job.item_count - successCount)
      const actualCost = job.actual_cost === null
        ? (childActualReady ? childActual : null)
        : job.actual_cost + childActual

      return {
        ...job,
        success_count: successCount,
        fail_count: failCount,
        status: failCount === 0 && TERMINAL_STATUSES.has(job.status) ? 'completed' : job.status,
        estimated_cost: job.estimated_cost + childEstimated,
        hold_amount: job.hold_amount + childHold,
        actual_cost: actualCost,
      }
    }

    function hasChildJobs(batchId: string) {
      return (childrenByParentFor(stateRef.current.batchJobs).get(batchId) || []).length > 0
    }

    function toggleChildRows(batchId: string) {
      const next = new Set(stateRef.current.expandedParentIds)
      if (next.has(batchId)) next.delete(batchId)
      else next.add(batchId)
      update({ expandedParentIds: next })
    }

    function closeMoreMenu() {
      update({ openMoreJobId: '' })
    }

    function toggleMoreMenu(job: BatchImageJobRow, event: MouseEvent) {
      if (openMoreJobId === job.id) {
        closeMoreMenu()
        return
      }
      const trigger = event.currentTarget as HTMLElement | null
      const rect = trigger?.getBoundingClientRect()
      if (!rect) return
      const menuWidth = 176
      const margin = 8
      const left = Math.max(margin, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - margin))
      const top = Math.min(rect.bottom + margin, window.innerHeight - 96)
      update({
        moreMenuStyle: {
          left: `${left}px`,
          top: `${Math.max(margin, top)}px`,
        },
        openMoreJobId: job.id,
      })
    }

    function cancelPromptPopoverClose() {
      if (!promptPopoverCloseTimer.current) return
      clearTimeout(promptPopoverCloseTimer.current)
      promptPopoverCloseTimer.current = null
    }

    function cancelPromptPopoverOpen() {
      if (!promptPopoverOpenTimer.current) return
      clearTimeout(promptPopoverOpenTimer.current)
      promptPopoverOpenTimer.current = null
    }

    function closePromptPopover() {
      cancelPromptPopoverOpen()
      cancelPromptPopoverClose()
      update({ promptPopover: { visible: false, text: '', style: {} } })
      activePromptPopoverTarget.current = null
    }

    function schedulePromptPopoverClose() {
      cancelPromptPopoverOpen()
      cancelPromptPopoverClose()
      promptPopoverCloseTimer.current = setTimeout(() => {
        closePromptPopover()
      }, 180)
    }

    function schedulePromptPopoverOpen(event: { currentTarget: EventTarget | null }, text: string) {
      const target = event.currentTarget as HTMLElement | null
      if (!target) return
      const value = String(text || '').trim()
      if (!value || value === '-') return
      activePromptPopoverTarget.current = target
      cancelPromptPopoverOpen()
      cancelPromptPopoverClose()
      promptPopoverOpenTimer.current = setTimeout(() => {
        if (activePromptPopoverTarget.current !== target || !document.body.contains(target)) return
        openPromptPopover(target, value)
      }, 520)
    }

    function showPromptPopover(event: MouseEvent | FocusEvent, text: string) {
      const value = String(text || '').trim()
      if (!value || value === '-') return
      const target = event.currentTarget as HTMLElement | null
      cancelPromptPopoverClose()
      cancelPromptPopoverOpen()
      if (!target) return
      activePromptPopoverTarget.current = target
      openPromptPopover(target, value)
    }

    function openPromptPopover(target: HTMLElement, value: string) {
      const rect = target.getBoundingClientRect()
      if (!rect) return
      const viewportWidth = window.innerWidth || 1280
      const viewportHeight = window.innerHeight || 720
      const width = Math.min(440, Math.max(320, viewportWidth - 32))
      const left = Math.max(16, Math.min(rect.left, viewportWidth - width - 16))
      const estimatedHeight = 178
      const preferredTop = rect.bottom + 8
      const top = preferredTop + estimatedHeight > viewportHeight
        ? Math.max(16, rect.top - estimatedHeight - 8)
        : preferredTop
      update({
        promptPopover: {
          visible: true,
          text: value,
          style: {
            left: `${left}px`,
            top: `${top}px`,
            width: `${width}px`,
          },
        },
      })
    }

    function copyPromptPopover() {
      if (!promptPopover.text) return
      void copyToClipboard(promptPopover.text, t('batchImage.promptPopover.copied'))
    }

    async function loadBatchJobs() {
      const keys = filteredApiKeysFor(stateRef.current)
      if (!keys.length) {
        update({ batchJobs: [] })
        updatePagination({ has_more: false })
        return
      }
      update({ loadingJobs: true })
      closeMoreMenu()
      try {
        const options = listOptions()
        const results = await Promise.all(keys.map(async (key) => {
          const result = await listBatchImageJobs(key.key, options)
          return {
            hasMore: Boolean(result.has_more),
            rows: (result.data || []).map(job => toJobRow(job, key)),
          }
        }))
        const rows = applyChildCounts(results
          .flatMap(result => result.rows)
          .sort((a, b) => b.created_at - a.created_at)
          .slice(0, stateRef.current.pagination.page_size))
        update({
          batchJobs: rows,
          pagination: { ...stateRef.current.pagination, has_more: results.some(result => result.hasMore) },
          selectedJobIds: new Set([...stateRef.current.selectedJobIds].filter(id => visibleBatchJobsFor(rows, stateRef.current.expandedParentIds).some(job => job.id === id))),
        })
      } catch (error: any) {
        useAppStore.getState().showError(batchImageErrorMessage(error, batchImageText('loadJobsFailed')))
      } finally {
        update({ loadingJobs: false })
      }
    }

    function upsertJob(job: BatchImageJob) {
      const next = toJobRow(job)
      const current = stateRef.current
      const index = current.batchJobs.findIndex(item => item.id === job.id)
      if (index >= 0) {
        const rows = [...current.batchJobs]
        rows[index] = { ...next, is_child: rows[index].is_child }
        update({ batchJobs: applyChildCounts(rows) })
        return
      }
      update({ batchJobs: applyChildCounts([next, ...current.batchJobs].slice(0, current.pagination.page_size)) })
    }

    function handlePageChange(page: number) {
      if (page < 1 || page === stateRef.current.pagination.page) return
      update({ pagination: { ...stateRef.current.pagination, page }, selectedJobIds: new Set() })
      void loadBatchJobs()
    }

    function handlePageSizeChange(value: string | number | boolean | null) {
      if (value === null || typeof value === 'boolean') return
      const nextSize = Math.min(Math.max(Number(value) || 20, 1), 100)
      update({ pagination: { ...stateRef.current.pagination, page_size: nextSize, page: 1 }, selectedJobIds: new Set() })
      setPersistedPageSize(nextSize)
      void loadBatchJobs()
    }

    function openCreateModal() {
      if (!props.canSubmit || supportMode) return
      update({ showCreateModal: true })
      if (!stateRef.current.apiKeys.length) {
        void loadApiKeys()
      }
    }

    function closeCreateModal() {
      if (stateRef.current.submitting) return
      update({ showCreateModal: false })
      resetCreateDraft()
    }

    function resetCreateDraft() {
      update({
        form: { ...stateRef.current.form, taskName: '', responseMimeType: 'image/png' },
        promptRows: [],
        promptDraft: '',
        customIdDraft: '',
        outputCountDraft: 1,
        referenceImageDrafts: [],
      })
    }

    function closeDetail() {
      closePromptPopover()
      update({ currentJob: null, selectedBatchId: '', selectedBatchApiKeyId: 0, items: [] })
      clearItemPreviews()
    }

    function keyForSelectedBatch(): ApiKey | null {
      const snapshot = stateRef.current
      if (snapshot.selectedBatchApiKeyId) {
        const key = geminiApiKeysFor(snapshot).find(item => item.id === snapshot.selectedBatchApiKeyId)
        if (key) return key
      }
      return selectedApiKeyFor(snapshot)
    }

    function requireApiKey(): ApiKey | null {
      const key = selectedApiKeyFor(stateRef.current)
      if (!key) {
        useAppStore.getState().showError(batchImageText('selectApiKey'))
        return null
      }
      return key
    }

    function validateForm(): boolean {
      const snapshot = stateRef.current
      if (!requireApiKey()) return false
      if (!snapshot.form.model) {
        useAppStore.getState().showError(snapshot.availableBatchImageModels.length === 0 ? batchImageText('noModelsForKey') : batchImageText('selectModel'))
        return false
      }
      if (parsedItemsFor(snapshot).length === 0) {
        useAppStore.getState().showError(batchImageText('promptRequired'))
        return false
      }
      if (estimatedOutputCountFor(snapshot) > BATCH_IMAGE_MAX_OUTPUTS_PER_JOB) {
        useAppStore.getState().showError(batchImageText('tooManyOutputImages'))
        return false
      }
      const refLimit = referenceImageLimitForModel(snapshot.form.model)
      if (snapshot.promptRows.some(row => row.reference_images.length > refLimit)) {
        useAppStore.getState().showError(batchImageText('tooManyReferenceImages'))
        return false
      }
      return true
    }

    async function submitJob() {
      if (!props.canSubmit || stateRef.current.submitting || supportMode) return
      if (stateRef.current.promptDraft.trim()) addPromptRow()
      if (!validateForm()) return
      const key = requireApiKey()
      if (!key) return
      const snapshot = stateRef.current
        update({ submitting: true })
        try {
          const job = await submitBatchImageJob(
            key.key,
            {
              model: snapshot.form.model,
            task_name: snapshot.form.taskName.trim() || defaultTaskName(),
            image_size: '1K',
            response_mime_type: snapshot.form.responseMimeType,
            items: parsedItemsFor(snapshot),
            },
            `sub2api-ui-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
          )
          update({ currentJob: job })
          update({ selectedBatchId: job.id })
          update({ selectedBatchApiKeyId: key.id })
          update({ items: [] })
          upsertJob(job)
          update({ showCreateModal: false })
          resetCreateDraft()
          useAppStore.getState().showSuccess(batchImageText('submitted'))
          void loadItems()
          startPolling()
      } catch (error: any) {
        useAppStore.getState().showError(batchImageErrorMessage(error, batchImageText('submitFailed')))
      } finally {
        update({ submitting: false })
      }
    }

    async function refreshSelected() {
      const batchId = stateRef.current.selectedBatchId
      if (!batchId) return
      const key = keyForSelectedBatch() || requireApiKey()
      if (!key) return
      update({ refreshing: true })
      try {
        const job = await getBatchImageJob(key.key, batchId)
        update({ currentJob: job })
        upsertJob(job)
        if (TERMINAL_STATUSES.has(job.status)) stopPolling()
      } catch (error: any) {
        useAppStore.getState().showError(batchImageErrorMessage(error, batchImageText('refreshFailed')))
      } finally {
        update({ refreshing: false })
      }
    }

    async function refreshDetail() {
      await Promise.all([
        refreshSelected(),
        loadItems(),
      ])
    }

    function selectJob(batchId: string) {
      const snapshot = stateRef.current
      const row = snapshot.batchJobs.find(job => job.id === batchId)
      const keyId = row?.api_key_id && geminiApiKeysFor(snapshot).some(key => key.id === row.api_key_id) ? row.api_key_id : 0
      update({
        form: { ...snapshot.form, apiKeyId: keyId || snapshot.form.apiKeyId },
        selectedBatchApiKeyId: keyId,
        selectedBatchId: batchId,
        currentJob: null,
        items: [],
      })
      void refreshSelected()
      void loadItems()
    }

    function startPolling() {
      stopPolling()
      pollTimer.current = setInterval(() => {
        const job = stateRef.current.currentJob
        if (!job || TERMINAL_STATUSES.has(job.status)) {
          stopPolling()
          return
        }
        void refreshSelected()
      }, 8000)
    }

    function stopPolling() {
      if (pollTimer.current) {
        clearInterval(pollTimer.current)
        pollTimer.current = null
      }
    }

    function canCancel(job: Pick<BatchImageJob, 'status'>) {
      return !TERMINAL_STATUSES.has(job.status)
    }

    function canDownload(job: Pick<BatchImageJob, 'status' | 'success_count'>) {
      return job.status === 'completed' && job.success_count > 0
    }

    function canRetry(job: Pick<BatchImageJob, 'status' | 'fail_count'>) {
      const display = 'id' in job ? displayJob(job as BatchImageJob) : job
      return props.canSubmit && !supportMode && TERMINAL_STATUSES.has(display.status) && display.fail_count > 0
    }

    function isDownloadingJob(batchId: string) {
      return stateRef.current.downloading && stateRef.current.downloadingBatchId === batchId
    }

    function applyJobApiKey(job: BatchImageJobRow | Pick<BatchImageJob, 'id'>) {
      if ('api_key_id' in job && job.api_key_id && geminiApiKeysFor(stateRef.current).some(key => key.id === job.api_key_id)) {
        updateForm({ apiKeyId: job.api_key_id })
      }
    }

    function apiKeyForJob(job: BatchImageJobRow | Pick<BatchImageJob, 'id'>): ApiKey | null {
      const snapshot = stateRef.current
      if ('api_key_id' in job && job.api_key_id) {
        return geminiApiKeysFor(snapshot).find(key => key.id === job.api_key_id) || null
      }
      return selectedApiKeyFor(snapshot)
    }

    function toggleJobSelection(batchId: string, checked: boolean) {
      const next = new Set(stateRef.current.selectedJobIds)
      if (checked) next.add(batchId)
      else next.delete(batchId)
      update({ selectedJobIds: next })
    }

    function toggleAllVisible(checked: boolean) {
      const next = new Set(stateRef.current.selectedJobIds)
      for (const job of visibleBatchJobs) {
        if (checked) next.add(job.id)
        else next.delete(job.id)
      }
      update({ selectedJobIds: next })
    }

    function canDeleteRecord(job: Pick<BatchImageJob, 'status'>) {
      return TERMINAL_STATUSES.has(job.status) && !supportMode
    }

    async function cancelSelected() {
      const current = stateRef.current.currentJob
      if (!current || supportMode) return
      const key = keyForSelectedBatch() || requireApiKey()
      if (!key) return
      if (!window.confirm(batchImageText('cancelConfirm'))) return
      update({ cancelling: true })
      try {
        const job = await cancelBatchImageJob(key.key, current.id)
        update({ currentJob: job })
        upsertJob(job)
        useAppStore.getState().showSuccess(batchImageText('cancelled'))
      } catch (error: any) {
        useAppStore.getState().showError(batchImageErrorMessage(error, batchImageText('cancelFailed')))
      } finally {
        update({ cancelling: false })
      }
    }

    async function downloadSelected() {
      const job = stateRef.current.currentJob
      if (!job) return
      await downloadJob(job)
    }

    async function retrySelected() {
      const job = stateRef.current.currentJob
      if (!job) return
      await retryFailedJob(job)
    }

    async function retryFailedJob(job: BatchImageJobRow | BatchImageJob) {
      if (!canRetry(job) || stateRef.current.retryingBatchId) return
      closeMoreMenu()
      const key = apiKeyForJob(job) || keyForSelectedBatch() || requireApiKey()
      if (!key) return
      update({ retryingBatchId: job.id })
      try {
        const sourceItems = await ensureItemsForRetry(key.key, job.id)
        const failedItems = sourceItems
          .filter(item => item.status === 'failed')
          .map(item => ({ custom_id: retryCustomID(item.custom_id), prompt: String(item.prompt_preview || '').trim() }))
          .filter(item => item.prompt)
        if (failedItems.length === 0) {
          useAppStore.getState().showError(batchImageText('retryMissingPrompts'))
          return
        }
        const retryJob = await submitBatchImageJob(
          key.key,
          {
            model: job.model,
            task_name: `${job.task_name || defaultTaskName()} ${t('batchImage.messages.retryTaskNameSuffix')}`,
            parent_batch_id: rootBatchIdForRetry(job),
            provider: job.provider,
            image_size: '1K',
            response_mime_type: stateRef.current.form.responseMimeType,
            items: failedItems,
          },
          `sub2api-ui-retry-${job.id}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        )
        update({ currentJob: retryJob })
        update({ selectedBatchId: retryJob.id })
        update({ selectedBatchApiKeyId: key.id })
        update({ items: [] })
        upsertJob(retryJob)
        if (retryJob.parent_batch_id) {
          update({ expandedParentIds: new Set([...stateRef.current.expandedParentIds, retryJob.parent_batch_id]) })
        }
        useAppStore.getState().showSuccess(batchImageText('retrySubmitted'))
        void loadItems()
        startPolling()
      } catch (error: any) {
        useAppStore.getState().showError(batchImageErrorMessage(error, batchImageText('retryFailed')))
      } finally {
        update({ retryingBatchId: '' })
      }
    }

    async function ensureItemsForRetry(apiKey: string, batchId: string) {
      const snapshot = stateRef.current
      if (snapshot.selectedBatchId === batchId && snapshot.items.length > 0) {
        return snapshot.items
      }
      const result = await listBatchImageItems(apiKey, batchId)
      return result.data || []
    }

    function retryCustomID(customID: string) {
      const base = String(customID || 'item').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '') || 'item'
      return `${base}_retry_${Date.now().toString(36)}`
    }

    function rootBatchIdForRetry(job: BatchImageJobRow | BatchImageJob) {
      return job.parent_batch_id || job.id
    }

    async function downloadJob(job: (BatchImageJobRow | Pick<BatchImageJob, 'id'>)) {
      if (stateRef.current.downloading) return
      closeMoreMenu()
      applyJobApiKey(job)
      const key = apiKeyForJob(job) || requireApiKey()
      if (!key) return
      update({ downloading: true })
      update({ downloadingBatchId: job.id })
      try {
        const blob = await downloadBatchImageZip(key.key, job.id)
        saveBlob(blob, `${job.id}.zip`)
        markJobDownloaded(job.id)
      } catch (error: any) {
        useAppStore.getState().showError(batchImageErrorMessage(error, batchImageText('downloadFailed')))
      } finally {
        update({ downloading: false })
        update({ downloadingBatchId: '' })
      }
    }

    async function downloadSelectedJobs() {
      const downloadable = selectedDownloadableRowsFor(stateRef.current)
      if (stateRef.current.bulkDownloading || downloadable.length === 0) return
      update({ bulkDownloading: true })
      try {
        for (const row of downloadable) {
          const key = apiKeyForJob(row)
          if (!key) continue
          update({ downloading: true })
          update({ downloadingBatchId: row.id })
          const blob = await downloadBatchImageZip(key.key, row.id)
          saveBlob(blob, `${row.id}.zip`)
          markJobDownloaded(row.id)
        }
        useAppStore.getState().showSuccess(batchImageText('batchDownloadStarted'))
      } catch (error: any) {
        useAppStore.getState().showError(batchImageErrorMessage(error, batchImageText('downloadFailed')))
      } finally {
        update({ bulkDownloading: false })
        update({ downloading: false })
        update({ downloadingBatchId: '' })
      }
    }

    async function deleteJob(job: BatchImageJobRow) {
      if (!canDeleteRecord(job) || stateRef.current.deletingBatchId || supportMode) return
      closeMoreMenu()
      const key = apiKeyForJob(job)
      if (!key) return
      if (!window.confirm(batchImageText('deleteConfirm'))) return
      update({ deletingBatchId: job.id })
      try {
        await deleteBatchImageJobRecord(key.key, job.id)
        removeJobFromList(job.id)
        useAppStore.getState().showSuccess(batchImageText('deleted'))
      } catch (error: any) {
        useAppStore.getState().showError(batchImageErrorMessage(error, batchImageText('deleteFailed')))
      } finally {
        update({ deletingBatchId: '' })
      }
    }

    async function deleteSelectedJobs() {
      const rows = selectedRowsFor(stateRef.current).filter(job => canDeleteRecord(job))
      if (stateRef.current.bulkDeleting || rows.length === 0 || supportMode) return
      if (!window.confirm(batchImageText('deleteSelectedConfirm'))) return
      update({ bulkDeleting: true })
      try {
        for (const row of rows) {
          const key = apiKeyForJob(row)
          if (!key) continue
          update({ deletingBatchId: row.id })
          await deleteBatchImageJobRecord(key.key, row.id)
          removeJobFromList(row.id)
        }
        useAppStore.getState().showSuccess(batchImageText('deleted'))
      } catch (error: any) {
        useAppStore.getState().showError(batchImageErrorMessage(error, batchImageText('deleteFailed')))
      } finally {
        update({ bulkDeleting: false })
        update({ deletingBatchId: '' })
      }
    }

    function markJobDownloaded(batchId: string) {
      const downloadedAt = Math.floor(Date.now() / 1000)
      const current = stateRef.current
      update({
        batchJobs: current.batchJobs.map(job => job.id === batchId ? { ...job, downloaded_at: job.downloaded_at || downloadedAt } : job),
        ...(current.currentJob?.id === batchId && !current.currentJob.downloaded_at
          ? { currentJob: { ...current.currentJob, downloaded_at: downloadedAt } }
          : {}),
      })
    }

    function removeJobFromList(batchId: string) {
      update({ batchJobs: stateRef.current.batchJobs.filter(job => job.id !== batchId) })
      toggleJobSelection(batchId, false)
      if (stateRef.current.currentJob?.id === batchId) closeDetail()
    }

    function canLoadItemPreview(item: BatchImageItem) {
      return (item.status === 'succeeded' || item.status === 'success') && item.image_count > 0
    }

    function isSuccessfulImageItem(item: Pick<BatchImageItem, 'status' | 'image_count'>) {
      return (item.status === 'succeeded' || item.status === 'success') && item.image_count > 0
    }

    function detailRootBatchId() {
      const snapshot = stateRef.current
      return snapshot.currentJob?.parent_batch_id || snapshot.selectedBatchId || snapshot.currentJob?.id || ''
    }

    function retrySourceCustomID(customID: string) {
      return String(customID || '').replace(/(?:_retry_[a-z0-9]+)+$/i, '')
    }

    function isRecoveredOriginalFailure(item: BatchImageDetailItem) {
      const snapshot = stateRef.current
      const rootBatchId = detailRootBatchId()
      return Boolean(
        rootBatchId
        && item.batch_id === rootBatchId
        && item.status === 'failed'
        && recoveredOriginalCustomIdsFor(snapshot).has(item.custom_id),
      )
    }

    function detailItemRowClass(item: BatchImageDetailItem) {
      if (isRecoveredOriginalFailure(item)) {
        return 'surface-inset surface-muted hover:surface-hover dark:hover:surface-hover'
      }
      return 'hover:surface-hover dark:hover:surface-hover'
    }

    function previewCacheSupported() {
      return typeof window !== 'undefined' && 'indexedDB' in window
    }

    function previewCacheKey(batchId: string, customID: string, imageIndex = 0) {
      return [batchId, customID, imageIndex].map(part => encodeURIComponent(String(part))).join(':')
    }

    function itemPreviewKey(item: Pick<BatchImageItem, 'batch_id' | 'custom_id'>) {
      const snapshot = stateRef.current
      return previewCacheKey(item.batch_id || snapshot.selectedBatchId || snapshot.currentJob?.id || '', item.custom_id, 0)
    }

    function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
      return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    }

    function openPreviewCacheDB(): Promise<IDBDatabase | null> {
      if (!previewCacheSupported()) return Promise.resolve(null)
      if (previewCacheDBPromise.current) return previewCacheDBPromise.current

      previewCacheDBPromise.current = new Promise((resolve) => {
        const request = window.indexedDB.open(PREVIEW_CACHE_DB_NAME, 1)
        request.onupgradeneeded = () => {
          const db = request.result
          if (!db.objectStoreNames.contains(PREVIEW_CACHE_STORE_NAME)) {
            const store = db.createObjectStore(PREVIEW_CACHE_STORE_NAME, { keyPath: 'key' })
            store.createIndex('lastAccessedAt', 'lastAccessedAt', { unique: false })
          }
        }
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => resolve(null)
        request.onblocked = () => resolve(null)
      })
      return previewCacheDBPromise.current
    }

    async function getCachedPreviewBlob(cacheKey: string): Promise<Blob | null> {
      const db = await openPreviewCacheDB()
      if (!db) return null
      const record = await idbRequest<PreviewCacheRecord | undefined>(
        db.transaction(PREVIEW_CACHE_STORE_NAME, 'readonly').objectStore(PREVIEW_CACHE_STORE_NAME).get(cacheKey),
      ).catch(() => undefined)
      if (!record?.blob) return null

      const now = Date.now()
      if (now - record.createdAt > PREVIEW_CACHE_MAX_AGE_MS) {
        void deleteCachedPreview(cacheKey)
        return null
      }
      void touchCachedPreview(cacheKey, now)
      return record.blob
    }

    async function hydrateCachedItemPreviews(detailItems: BatchImageDetailItem[]) {
      const previewableItems = detailItems.filter(item => canLoadItemPreview(item))
      if (!previewableItems.length || !previewCacheSupported()) return

      await Promise.all(previewableItems.map(async (item) => {
        const snapshot = stateRef.current
        const batchId = item.batch_id || snapshot.selectedBatchId || snapshot.currentJob?.id || ''
        const previewKey = itemPreviewKey(item)
        if (!batchId || snapshot.itemPreviewUrls[previewKey] || snapshot.previewErrorIds.has(previewKey)) return
        const cached = await getCachedPreviewBlob(previewCacheKey(batchId, item.custom_id, 0)).catch(() => null)
        if (!cached || stateRef.current.itemPreviewUrls[previewKey]) return
        setItemPreviewUrl(previewKey, URL.createObjectURL(cached))
      }))
    }

    async function putCachedPreviewBlob(cacheKey: string, blob: Blob) {
      const db = await openPreviewCacheDB()
      if (!db) return
      const now = Date.now()
      const record: PreviewCacheRecord = {
        key: cacheKey,
        blob,
        size: blob.size,
        createdAt: now,
        lastAccessedAt: now,
      }
      await idbRequest(db.transaction(PREVIEW_CACHE_STORE_NAME, 'readwrite').objectStore(PREVIEW_CACHE_STORE_NAME).put(record)).catch(() => null)
      void cleanupPreviewCache()
    }

    async function touchCachedPreview(cacheKey: string, lastAccessedAt: number) {
      const db = await openPreviewCacheDB()
      if (!db) return
      const record = await idbRequest<PreviewCacheRecord | undefined>(
        db.transaction(PREVIEW_CACHE_STORE_NAME, 'readonly').objectStore(PREVIEW_CACHE_STORE_NAME).get(cacheKey),
      ).catch(() => undefined)
      if (!record) return
      record.lastAccessedAt = lastAccessedAt
      await idbRequest(db.transaction(PREVIEW_CACHE_STORE_NAME, 'readwrite').objectStore(PREVIEW_CACHE_STORE_NAME).put(record)).catch(() => null)
    }

    async function deleteCachedPreview(cacheKey: string) {
      const db = await openPreviewCacheDB()
      if (!db) return
      await idbRequest(db.transaction(PREVIEW_CACHE_STORE_NAME, 'readwrite').objectStore(PREVIEW_CACHE_STORE_NAME).delete(cacheKey)).catch(() => null)
    }

    async function cleanupPreviewCache() {
      const db = await openPreviewCacheDB()
      if (!db) return
      const records = await idbRequest<PreviewCacheRecord[]>(
        db.transaction(PREVIEW_CACHE_STORE_NAME, 'readonly').objectStore(PREVIEW_CACHE_STORE_NAME).getAll(),
      ).catch(() => [])
      if (!records.length) return

      const now = Date.now()
      const sorted = [...records].sort((a, b) => a.lastAccessedAt - b.lastAccessedAt)
      const deleteKeys = new Set<string>()
      let totalBytes = 0
      let keptCount = 0

      for (const record of sorted) {
        if (now - record.createdAt > PREVIEW_CACHE_MAX_AGE_MS) {
          deleteKeys.add(record.key)
          continue
        }
        totalBytes += record.size || record.blob?.size || 0
        keptCount += 1
      }

      for (const record of sorted) {
        if (deleteKeys.has(record.key)) continue
        if (keptCount <= PREVIEW_CACHE_MAX_ENTRIES && totalBytes <= PREVIEW_CACHE_MAX_BYTES) break
        deleteKeys.add(record.key)
        totalBytes -= record.size || record.blob?.size || 0
        keptCount -= 1
      }

      if (!deleteKeys.size) return
      const store = db.transaction(PREVIEW_CACHE_STORE_NAME, 'readwrite').objectStore(PREVIEW_CACHE_STORE_NAME)
      for (const key of deleteKeys) {
        store.delete(key)
      }
    }

    async function createThumbnailBlob(blob: Blob): Promise<Blob> {
      const source = await loadPreviewImageSource(blob)
      const width = source.width
      const height = source.height
      const scale = Math.min(1, PREVIEW_THUMBNAIL_MAX_EDGE / Math.max(width, height))
      const targetWidth = Math.max(1, Math.round(width * scale))
      const targetHeight = Math.max(1, Math.round(height * scale))
      const canvas = document.createElement('canvas')
      canvas.width = targetWidth
      canvas.height = targetHeight
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('canvas unavailable')
      ctx.drawImage(source.image, 0, 0, targetWidth, targetHeight)
      source.close()
      return await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((thumbnail) => {
          if (thumbnail) resolve(thumbnail)
          else reject(new Error('thumbnail unavailable'))
        }, 'image/webp', PREVIEW_THUMBNAIL_QUALITY)
      })
    }

    async function loadPreviewImageSource(blob: Blob): Promise<{ image: PreviewImageSource, width: number, height: number, close: () => void }> {
      if ('createImageBitmap' in window) {
        const bitmap = await window.createImageBitmap(blob)
        return {
          image: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          close: () => bitmap.close(),
        }
      }

      const url = URL.createObjectURL(blob)
      try {
        const image = await new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image()
          img.onload = () => resolve(img)
          img.onerror = () => reject(new Error('image unavailable'))
          img.src = url
        })
        return {
          image,
          width: image.naturalWidth || image.width,
          height: image.naturalHeight || image.height,
          close: () => URL.revokeObjectURL(url),
        }
      } catch (error) {
        URL.revokeObjectURL(url)
        throw error
      }
    }

    async function loadItems() {
      const snapshot = stateRef.current
      const batchId = snapshot.selectedBatchId || snapshot.currentJob?.id || ''
      if (!batchId) return
      const key = keyForSelectedBatch() || requireApiKey()
      if (!key) return
      update({ loadingItems: true })
      try {
        clearItemPreviews()
        const jobs = detailJobsForBatch(batchId)
        const results = await Promise.all(jobs.map(async (job) => {
          const result = await listBatchImageItems(key.key, job.id)
          return (result.data || []).map(item => ({
            ...item,
            batch_id: job.id,
            source_task_name: detailSourceName(job, batchId),
          }))
        }))
        const detailItems = results.flat()
        update({ items: detailItems })
        void hydrateCachedItemPreviews(detailItems)
      } catch (error: any) {
        useAppStore.getState().showError(batchImageErrorMessage(error, batchImageText('loadItemsFailed')))
      } finally {
        update({ loadingItems: false })
      }
    }

    function detailJobsForBatch(batchId: string): BatchImageJobRow[] {
      const snapshot = stateRef.current
      const row = snapshot.batchJobs.find(job => job.id === batchId)
      const base = row || (snapshot.currentJob && snapshot.currentJob.id === batchId ? toJobRow(snapshot.currentJob, keyForSelectedBatch() || selectedApiKeyFor(snapshot)) : null)
      if (!base) return []
      if (base.parent_batch_id) return [base]
      return [base, ...(childrenByParentFor(snapshot.batchJobs).get(base.id) || [])]
    }

    function detailSourceName(job: Pick<BatchImageJobRow, 'id' | 'task_name' | 'parent_batch_id'>, rootBatchId: string) {
      const name = job.task_name || job.id
      if (job.id === rootBatchId) return t('batchImage.detail.mainTask', { name })
      return t('batchImage.detail.childTask', { name })
    }

    async function loadItemPreview(item: BatchImageItem) {
      const snapshot = stateRef.current
      const batchId = item.batch_id || snapshot.selectedBatchId || snapshot.currentJob?.id || ''
      const previewKey = itemPreviewKey(item)
      if (!batchId || !canLoadItemPreview(item) || (snapshot.itemPreviewUrls[previewKey] && !snapshot.previewErrorIds.has(previewKey))) return
      const key = keyForSelectedBatch() || requireApiKey()
      if (!key) return
      const cacheKey = previewCacheKey(batchId, item.custom_id, 0)
      update({ previewLoadingIds: new Set([...stateRef.current.previewLoadingIds, previewKey]) })
      try {
        update({ previewErrorIds: new Set([...stateRef.current.previewErrorIds].filter(id => id !== previewKey)) })
        const existingUrl = stateRef.current.itemPreviewUrls[previewKey]
        if (existingUrl) {
          URL.revokeObjectURL(existingUrl)
          removeItemPreviewUrl(previewKey)
        }
        const cached = await getCachedPreviewBlob(cacheKey)
        if (cached) {
          setItemPreviewUrl(previewKey, URL.createObjectURL(cached))
          return
        }
        const blob = await getBatchImageItemContent(key.key, batchId, item.custom_id, 0)
        const thumbnail = await createThumbnailBlob(blob).catch(() => blob)
        setItemPreviewUrl(previewKey, URL.createObjectURL(thumbnail))
        if (thumbnail !== blob || thumbnail.size <= 1024 * 1024) {
          void putCachedPreviewBlob(cacheKey, thumbnail)
        }
      } catch (error: any) {
        update({ previewErrorIds: new Set([...stateRef.current.previewErrorIds, previewKey]) })
        useAppStore.getState().showError(batchImageErrorMessage(error, batchImageText('loadPreviewFailed')))
      } finally {
        const next = new Set(stateRef.current.previewLoadingIds)
        next.delete(previewKey)
        update({ previewLoadingIds: next })
      }
    }

    function openImagePreview(item: BatchImageItem) {
      const previewKey = itemPreviewKey(item)
      if (!stateRef.current.itemPreviewUrls[previewKey] || stateRef.current.previewErrorIds.has(previewKey)) return
      update({ previewImageItem: item })
    }

    function closeImagePreview() {
      update({ previewImageItem: null })
    }

    function handlePreviewError(customID: string) {
      const existing = stateRef.current.itemPreviewUrls[customID]
      if (existing) {
        URL.revokeObjectURL(existing)
        removeItemPreviewUrl(customID)
      }
      update({ previewErrorIds: new Set([...stateRef.current.previewErrorIds, customID]) })
    }

    function clearItemPreviews() {
      closePromptPopover()
      for (const url of Object.values(stateRef.current.itemPreviewUrls)) {
        if (url) URL.revokeObjectURL(url)
      }
      update({
        itemPreviewUrls: {},
        previewLoadingIds: new Set(),
        previewErrorIds: new Set(),
        previewImageItem: null,
      })
    }

    function copyInstruction() {
      void copyToClipboard(agentInstruction, batchImageText('copiedInstruction'))
    }

    function statusLabel(jobOrStatus: BatchImageStatus | Pick<BatchImageJob, 'status' | 'success_count' | 'fail_count'>) {
      const status = typeof jobOrStatus === 'string' ? jobOrStatus : jobOrStatus.status
      if (typeof jobOrStatus !== 'string' && status === 'completed' && jobOrStatus.fail_count > 0) {
        if (jobOrStatus.success_count > 0) return t('batchImage.status.partialSuccess')
        return t('batchImage.status.allFailed')
      }
      const statusKeys: Record<string, string> = {
        queued: 'queued',
        running: 'running',
        indexing: 'processingResults',
        processing_results: 'processingResults',
        settling: 'settling',
        completed: 'completed',
        failed: 'failed',
        cancelled: 'cancelled',
        output_deleted: 'outputDeleted',
      }
      const key = statusKeys[status]
      return key ? t(`batchImage.status.${key}`) : status
    }

    function statusBadgeClass(jobOrStatus: BatchImageStatus | Pick<BatchImageJob, 'status' | 'success_count' | 'fail_count'>) {
      const status = typeof jobOrStatus === 'string' ? jobOrStatus : jobOrStatus.status
      if (typeof jobOrStatus !== 'string' && status === 'completed' && jobOrStatus.fail_count > 0) {
        if (jobOrStatus.success_count > 0) return 'badge-warning'
        return 'badge-danger'
      }
      if (status === 'completed') return 'badge-success'
      if (status === 'failed' || status === 'cancelled') return 'badge-danger'
      if (status === 'output_deleted') return 'badge-gray'
      return 'badge-primary'
    }

    function itemStatusLabel(status: string) {
      const statusKeys: Record<string, string> = {
        pending: 'pending',
        succeeded: 'succeeded',
        success: 'succeeded',
        failed: 'failed',
        cancelled: 'cancelled',
      }
      const key = statusKeys[status]
      return key ? t(`batchImage.itemStatus.${key}`) : status
    }

    function itemDisplayStatusLabel(item: BatchImageDetailItem) {
      if (isRecoveredOriginalFailure(item)) return t('batchImage.itemStatus.recovered')
      return itemStatusLabel(item.status)
    }

    function itemStatusBadgeClass(status: string) {
      if (status === 'succeeded' || status === 'success') return 'badge-success'
      if (status === 'failed' || status === 'cancelled') return 'badge-danger'
      return 'badge-primary'
    }

    function itemDisplayStatusBadgeClass(item: BatchImageDetailItem) {
      if (isRecoveredOriginalFailure(item)) return 'badge-gray'
      return itemStatusBadgeClass(item.status)
    }

    function itemResultLabel(item: BatchImageDetailItem) {
      if (isRecoveredOriginalFailure(item)) return t('batchImage.itemResult.recoveredByRetry')
      if (item.error) return friendlyItemError(item.error)
      if (item.status === 'succeeded' || item.status === 'success') {
        return itemPreviewUrls[itemPreviewKey(item)] ? t('batchImage.itemResult.readyPreview') : t('batchImage.itemResult.readyDownload')
      }
      if (item.status === 'failed') return t('batchImage.itemResult.noUsableImage')
      if (item.status === 'cancelled') return t('batchImage.itemResult.cancelled')
      return t('batchImage.itemResult.waiting')
    }

    function itemResultClass(item: BatchImageDetailItem) {
      if (isRecoveredOriginalFailure(item)) return 'surface-inset surface-muted ring-gray-200 dark:ring-dark-700'
      if (item.error || item.status === 'failed' || item.status === 'cancelled') return 'bg-red-50/[0.15] text-red-700 ring-red-100 dark:bg-red-950/30 dark:text-red-300 dark:ring-red-900/50'
      if (item.status === 'succeeded' || item.status === 'success') return 'bg-emerald-50/[0.15] text-emerald-700 ring-emerald-100 dark:bg-emerald-950/30 dark:text-emerald-300 dark:ring-emerald-900/50'
      return 'surface-inset surface-muted ring-gray-200 dark:ring-dark-700'
    }

    function friendlyItemError(error: BatchImageItem['error']) {
      if (!error) return '-'
      if (error.code === 'EMPTY_IMAGE_OUTPUT') return t('batchImage.itemResult.emptyImageOutput')
      if (error.code === 'PROVIDER_ITEM_FAILED') return t('batchImage.itemResult.providerItemFailed')
      return error.message || error.code || '-'
    }

    function formatMoney(value: number | null | undefined) {
      if (value === null || value === undefined || Number.isNaN(Number(value))) return '$0.00'
      return `$${Number(value).toFixed(2)}`
    }

    function terminalZeroCost(job: Pick<BatchImageJob, 'status' | 'actual_cost'>) {
      return job.actual_cost === null && (job.status === 'failed' || job.status === 'cancelled')
    }

    function costLabel(job: Pick<BatchImageJob, 'status' | 'hold_amount' | 'actual_cost'>) {
      if (job.actual_cost !== null) return formatMoney(job.actual_cost)
      if (terminalZeroCost(job)) return formatMoney(0)
      return t('batchImage.detail.holdCost', { amount: formatMoney(job.hold_amount) })
    }

    function isZhLocale() {
      return String(locale || '').toLowerCase().startsWith('zh')
    }

    function batchImageText(key: BatchImageTextKey) {
      return t(`batchImage.messages.${key}`)
    }

    function batchImageErrorReference(error: any) {
      const parts: string[] = []
      const code = String(error?.code || '').trim()
      const requestId = String(error?.requestId || '').trim()
      const status = String(error?.status || '').trim()
      if (code) parts.push(t('batchImage.messages.errorCodeRef', { code }))
      if (requestId) parts.push(t('batchImage.messages.requestIdRef', { id: requestId }))
      if (!code && status) parts.push(t('batchImage.messages.httpStatusRef', { status }))
      return parts.length ? `（${parts.join(isZhLocale() ? '，' : ', ')}）` : ''
    }

    function batchImageAdminError(base: string, error: any) {
      const reference = batchImageErrorReference(error)
      return `${base}${reference ? ` ${reference}` : ''} ${batchImageText('adminReference')}`
    }

    function batchImagePlainError(base: string) {
      return base
    }

    function batchImageErrorMessage(error: any, fallback: string) {
      const code = String(error?.code || '').trim()
      const message = String(error?.message || '').trim()
      if (code === 'API_KEY_REQUIRED' || code === '401') {
        return batchImagePlainError(batchImageText('authRequired'))
      }
      if (code === 'BATCH_IMAGE_NO_ACCOUNT_AVAILABLE' || /no compatible batch image account/i.test(message)) {
        return batchImageAdminError(batchImageText('noCompatibleAccount'), error)
      }
      if (code === 'BATCH_IMAGE_UNSUPPORTED_PROVIDER' || /unsupported batch image provider/i.test(message)) {
        return batchImageAdminError(batchImageText('unsupportedProvider'), error)
      }
      if (code === 'BATCH_IMAGE_VERTEX_GCS_BUCKET_MISSING' || code === 'VERTEX_MANAGED_GCS_BUCKET_MISSING') {
        return batchImageAdminError(batchImageText('vertexGcsBucketMissing'), error)
      }
      if (
        code === 'BATCH_IMAGE_PROVIDER_SUBMIT_FAILED' ||
        code === 'BATCH_IMAGE_PROVIDER_MISSING_API_KEY' ||
        code === 'BATCH_IMAGE_PROVIDER_MISSING_SERVICE_ACCOUNT' ||
        code === 'BATCH_IMAGE_PROVIDER_UNSUPPORTED_ACCOUNT'
      ) {
        return batchImageAdminError(batchImageText('providerSubmitFailed'), error)
      }
      if (code === 'BATCH_IMAGE_QUEUE_FAILED' || code === 'BATCH_IMAGE_QUEUE_NOT_CONFIGURED') {
        return batchImageAdminError(batchImageText('queueFailed'), error)
      }
      if (code === 'BATCH_IMAGE_BILLING_HOLD_FAILED') {
        return batchImageAdminError(batchImageText('billingHoldFailed'), error)
      }
      if (code === 'BATCH_IMAGE_GROUP_DISABLED') {
        return batchImagePlainError(batchImageText('groupDisabled'))
      }
      if (code === 'BATCH_IMAGE_SETTLEMENT_PRICING_MISSING') {
        return batchImageAdminError(batchImageText('pricingMissing'), error)
      }
      if (code === 'BATCH_IMAGE_INSUFFICIENT_BALANCE') {
        return batchImagePlainError(batchImageText('insufficientBalance'))
      }
      if (code === 'BATCH_IMAGE_INVALID_MODEL') {
        return batchImageText('invalidModel')
      }
      if (code === 'BATCH_IMAGE_INVALID_ITEMS') {
        return batchImageText('invalidItems')
      }
      if (code === 'BATCH_IMAGE_DUPLICATE_CUSTOM_ID') {
        return batchImageText('duplicateCustomId')
      }
      if (code === 'BATCH_IMAGE_PROMPT_TOO_LONG') {
        return batchImageText('promptTooLong')
      }
      if (code === 'BATCH_IMAGE_INVALID_REFERENCE_IMAGE') {
        return batchImageText('invalidReferenceImage')
      }
      if (code === 'BATCH_IMAGE_TOO_MANY_REFERENCE_IMAGES') {
        return batchImageText('tooManyReferenceImages')
      }
      if (code === 'BATCH_IMAGE_REFERENCE_IMAGES_TOO_LARGE') {
        return batchImageText('referenceImagesTooLarge')
      }
      if (code === 'BATCH_IMAGE_TOO_MANY_OUTPUT_IMAGES') {
        return batchImageText('tooManyOutputImages')
      }
      if (code === 'BATCH_IMAGE_IDEMPOTENCY_CONFLICT') {
        return batchImagePlainError(batchImageText('idempotencyConflict'))
      }
      if (code === 'BATCH_IMAGE_NOT_READY') {
        return batchImageText('notReady')
      }
      if (code === 'BATCH_IMAGE_OUTPUT_DELETED') {
        return batchImageText('outputDeleted')
      }
      if (code === 'BATCH_IMAGE_RESULT_MISSING') {
        return batchImageAdminError(batchImageText('resultMissing'), error)
      }
      if (code === 'BATCH_IMAGE_ITEM_FAILED') {
        return batchImagePlainError(batchImageText('itemFailed'))
      }
      if (code === 'BATCH_IMAGE_ITEM_IMAGE_INDEX_OUT_OF_RANGE') {
        return batchImagePlainError(batchImageText('itemImageIndexOutOfRange'))
      }
      if (code === 'BATCH_IMAGE_DOWNLOAD_LIMITED') {
        return batchImageText('downloadLimited')
      }
      if (code === 'BATCH_IMAGE_DOWNLOAD_TOO_LARGE') {
        return batchImageText('downloadTooLarge')
      }
      if (code === 'BATCH_IMAGE_RECORD_DELETE_NOT_READY') {
        return batchImagePlainError(batchImageText('deleteNotReady'))
      }
      if (code === 'BATCH_IMAGE_DISABLED') {
        return batchImageAdminError(batchImageText('disabled'), error)
      }
      if (code === 'INTERNAL_ERROR' || code === '500') {
        return batchImageAdminError(fallback, error)
      }
      if (isZhLocale()) {
        const detail = message ? `${batchImageText('errorReference')}：${message}` : batchImageText('adminReference')
        return `${fallback}。${detail} ${batchImageErrorReference(error)}`
      }
      return message || fallback
    }

    function formatDate(timestamp: number) {
      if (!timestamp) return ''
      return new Date(timestamp * 1000).toLocaleString()
    }

    function defaultTaskName(timestamp?: number) {
      const date = timestamp ? new Date(timestamp * 1000) : new Date()
      return date.toLocaleString()
    }

  useEffect(() => {
    useAppStore.getState().fetchPublicSettings()
    void refreshPage()
    void cleanupPreviewCache()
    previewCacheCleanupTimer.current = setInterval(() => {
      void cleanupPreviewCache()
    }, 60 * 60 * 1000)
    document.addEventListener('click', closeMoreMenu)
    window.addEventListener('resize', closeMoreMenu)
    window.addEventListener('scroll', closeMoreMenu, true)
    window.addEventListener('resize', closePromptPopover)
    window.addEventListener('scroll', closePromptPopover, true)
    return () => {
      stopPolling()
      if (previewCacheCleanupTimer.current) {
        clearInterval(previewCacheCleanupTimer.current)
        previewCacheCleanupTimer.current = null
      }
      clearItemPreviews()
      document.removeEventListener('click', closeMoreMenu)
      window.removeEventListener('resize', closeMoreMenu)
      window.removeEventListener('scroll', closeMoreMenu, true)
      window.removeEventListener('resize', closePromptPopover)
      window.removeEventListener('scroll', closePromptPopover, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const previousApiKeyId = useRef(form.apiKeyId)
  useEffect(() => {
    const prev = previousApiKeyId.current
    previousApiKeyId.current = form.apiKeyId
    if (prev === form.apiKeyId) return
    void loadAvailableModels()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.apiKeyId])

  const previousModel = useRef(form.model)
  useEffect(() => {
    const prev = previousModel.current
    previousModel.current = form.model
    if (prev === form.model) return
    const limit = selectedModelReferenceLimit
    if (limit <= 0) {
      update({ referenceImageDrafts: [] })
      return
    }
    if (stateRef.current.referenceImageDrafts.length > limit) {
      update({ referenceImageDrafts: stateRef.current.referenceImageDrafts.slice(0, limit) })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.model])

  return (
    <>
      <div className={cls("image-task-embedded", props.className)}>
              <TablePageLayout header={props.embeddedHeader} filters={<Fragment><div className="flex flex-col gap-2.5">
                    <div className="flex flex-col gap-2.5 2xl:flex-row 2xl:items-center 2xl:justify-between">
                      <div className="filter-bar w-full 2xl:w-auto">
                        <div className="filter-field filter-field--search">
                          <span className="input-label">{t('common.search')}</span>
                          <SearchInput placeholder={t('batchImage.filters.searchTaskName')}
                            onSearch={applyFilters}
                            modelValue={filters.taskName}
                            onChange={(v: any) => updateFilters({ taskName: v })} />
                        </div>
                        <div className="filter-field">
                          <span className="input-label">{t('batchImage.columns.apiKey')}</span>
                          <Select options={apiKeyFilterOptions}
                                                        value={filters.apiKeyId}
                            onChange={v => { updateFilters({ apiKeyId: String(v) }); applyFilters() }} />
                        </div>
                        <div className="filter-field">
                          <span className="input-label">{t('common.status')}</span>
                          <Select options={statusFilterOptions}
                                                        value={filters.status}
                            onChange={v => { updateFilters({ status: String(v) }); applyFilters() }} />
                        </div>
                        <div className="filter-field">
                          <span className="input-label">{t('common.downloadStatus')}</span>
                          <Select options={downloadFilterOptions}
                                                        value={filters.downloaded}
                            onChange={v => { updateFilters({ downloaded: String(v) }); applyFilters() }} />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-start gap-2 sm:justify-end 2xl:shrink-0">
                        <button className="btn btn-secondary" type="button" disabled={loadingJobs} onClick={resetFilters}>{t('common.reset')}</button>
                        <button className="btn btn-secondary"
                          type="button"
                          disabled={loadingKeys || loadingJobs}
                          title={t('common.refresh')}
                          onClick={refreshPage}>
                          <Icon className={cls(loadingKeys || loadingJobs ? 'animate-spin' : '')} name="refresh" size="md" />
                        </button>
                        <button className="btn btn-secondary" type="button" onClick={() => update({ showGuideModal: true })}><Icon className="mr-2" name="book" size="md" />{" "}{t('batchImage.actions.usageGuide')}</button>
                        <button className="btn btn-primary" type="button" disabled={!props.canSubmit || supportMode} onClick={openCreateModal}><Icon className="mr-2" name="plus" size="md" />{" "}{t('batchImage.actions.createJob')}</button>
                      </div>
                    </div>
                  </div></Fragment>}
                bulkActions={selectedJobIds.size ? <div className="bulk-bar-card justify-between">
                    <div className="flex flex-wrap items-center gap-2">
                      <I18nT className="text-sm surface-muted"
                        keypath="batchImage.list.selectedJobs"
                        tag="span"
                        scope="global"
                        plural={selectedJobIds.size}
                        count={<Fragment><span className="font-medium text-gray-900 dark:text-white">{selectedJobIds.size}</span></Fragment>} />
                      <button type="button" className="bulk-bar-link" onClick={() => update({ selectedJobIds: new Set() })}>{t('batchImage.list.clearSelection')}</button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button className="btn btn-secondary btn-sm"
                        type="button"
                        disabled={bulkDownloading || selectedDownloadableRows.length === 0}
                        onClick={downloadSelectedJobs}>
                        <Icon className={cls("mr-1.5", bulkDownloading ? 'animate-spin' : '')}
                          name={bulkDownloading ? 'refresh' : 'download'}
                          size="sm" />
                        {" "}
                        {t('batchImage.actions.downloadSelected')}
                      </button>
                      <button className="btn btn-secondary btn-sm text-red-600 hover:text-red-700 dark:text-red-400"
                        type="button"
                        disabled={bulkDeleting || supportMode}
                        onClick={deleteSelectedJobs}>
                        <Icon className={cls("mr-1.5", bulkDeleting ? 'animate-spin' : '')}
                          name={bulkDeleting ? 'refresh' : 'trash'}
                          size="sm" />
                        {" "}
                        {t('batchImage.actions.deleteRecords')}
                      </button>
                    </div>
                  </div> : undefined}
                table={<Fragment><DataTable userTableLayout={false} className="workspace-table-viewport"
                    columns={columns}
                    data={visibleBatchJobs}
                    loading={loadingKeys || loadingJobs}
                    rowKey="id"
                    slots={{ "header-select": () => (<Fragment><input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        type="checkbox"
                        checked={allVisibleSelected}
                        ref={(el: any) => { if (el) el.indeterminate = someVisibleSelected }}
                        onChange={($event: any) => toggleAllVisible(($event.target as HTMLInputElement).checked)} /></Fragment>), "cell-select": ({ row }: any) => (<Fragment><input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        type="checkbox"
                        checked={selectedJobIds.has(row.id)}
                        onChange={($event: any) => toggleJobSelection(row.id, ($event.target as HTMLInputElement).checked)}
                        onClick={($event: any) => { $event.stopPropagation() }} /></Fragment>), "cell-id": ({ row }: any) => (<Fragment><div className={cls("flex w-full min-w-0 max-w-[220px] items-start gap-1", row.is_child ? 'pl-6' : '')}>
                        {row.child_count > 0 && !row.is_child ? <button className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors hover:surface-hover hover:text-gray-900 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500/30 dark:hover:text-white surface-muted"
                            type="button"
                            title={expandedParentIds.has(row.id) ? t('batchImage.list.collapseChildren') : t('batchImage.list.expandChildren', { n: row.child_count })}
                            onClick={($event: any) => { $event.stopPropagation(); toggleChildRows(row.id) }}>
                            <Icon name={expandedParentIds.has(row.id) ? 'chevronDown' : 'chevronRight'} size="xs" />
                          </button> : <span className="w-6 shrink-0"></span>}
                        <button className="min-w-0 flex-1 rounded-lg py-1 text-left transition-colors hover:surface-hover focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500/30"
                          type="button"
                          onClick={() => selectJob(row.id)}>
                          <span className={cls("flex min-w-0 items-center gap-2 text-sm font-medium", row.task_name ? 'text-gray-900 dark:text-white' : 'surface-muted')}>
                            <span className="min-w-0 truncate">{row.task_name || defaultTaskName(row.created_at)}</span>
                            {row.child_count > 0 && !row.is_child ? <span className="shrink-0 rounded-md surface-inset px-2 py-0.5 text-xs font-normal surface-muted">{t('batchImage.list.childCount', { n: row.child_count })}</span> : null}
                            {row.is_child ? <span className="shrink-0 rounded-md bg-amber-50/[0.15] px-2 py-0.5 text-xs font-normal text-amber-700 dark:bg-amber-900/20 dark:text-amber-300">{t('batchImage.list.childBadge')}</span> : null}
                          </span>
                          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs surface-muted"><span>{formatDate(row.created_at)}</span></span>
                        </button>
                      </div></Fragment>), "cell-model": ({ row }: any) => (<Fragment><div className="mx-auto max-w-[180px] text-center"><p className="truncate text-sm surface-muted" title={row.model}>{row.model}</p></div></Fragment>), "cell-api_key_name": ({ value }: any) => (<Fragment><span className="block truncate text-center text-sm surface-muted">{value || t('batchImage.list.keyNotRecorded')}</span></Fragment>), "cell-status": ({ row }: any) => (<Fragment><div className="flex justify-center">
                        <span className={cls("badge", statusBadgeClass(displayJob(row)))}>{statusLabel(displayJob(row))}</span>
                      </div></Fragment>), "cell-counts": ({ row }: any) => (<Fragment><div className="flex items-center justify-center gap-2 text-sm tabular-nums">
                        <span className="text-emerald-600 dark:text-emerald-300">{displayJob(row).success_count}</span>
                        <span className="text-gray-300 dark:text-dark-500">/</span>
                        <span className={cls(displayJob(row).fail_count > 0 ? 'text-red-600 dark:text-red-300' : 'surface-muted')}>{displayJob(row).fail_count}</span>
                        <span className="text-xs surface-muted">{t('batchImage.list.totalCount', { n: displayJob(row).item_count })}</span>
                      </div></Fragment>), "cell-cost": ({ row }: any) => (<Fragment><span className="block text-center text-sm surface-muted">{costLabel(displayJob(row))}</span></Fragment>), "cell-downloaded": ({ row }: any) => (<Fragment><span className={cls("block text-center text-sm", row.downloaded_at ? 'text-emerald-700 dark:text-emerald-300' : 'surface-muted')}>{row.downloaded_at ? formatDate(row.downloaded_at) : t('batchImage.list.notDownloaded')}</span></Fragment>), "cell-actions": ({ row }: any) => (<Fragment><div className="table-actions justify-center">
                        <button className="table-action"
                          type="button"
                          title={t('batchImage.actions.viewDetail')}
                          onClick={() => selectJob(row.id)}><Icon name="eye" size="sm" /><span className="text-xs">{t('common.view')}</span></button>
                        <button className="table-action"
                          type="button"
                          disabled={!canDownload(row) || downloading}
                          title={t('batchImage.actions.downloadZip')}
                          onClick={() => downloadJob(row)}>
                          <Icon className={cls(isDownloadingJob(row.id) ? 'animate-spin' : '')}
                            name={isDownloadingJob(row.id) ? 'refresh' : 'download'}
                            size="sm" />
                          <span className="text-xs">{t('batchImage.actions.download')}</span>
                        </button>
                        {canRetry(row) || canDeleteRecord(row) ? <div>
                            <button className={cls("table-action table-action-neutral", { 'table-action-active': openMoreJobId === row.id })}
                              type="button"
                              title={t('batchImage.actions.moreActions')}
                              onClick={($event: any) => { $event.stopPropagation(); toggleMoreMenu(row, $event) }}><Icon name="more" size="sm" /><span className="text-xs">{t('common.more')}</span></button>
                          </div> : null}
                      </div></Fragment>), "empty": () => (<Fragment><div className="state-card min-h-[260px] md:min-h-[300px]">
                        <Icon className="surface-muted" name="sparkles" size="xl" />
                        <p className="text-lg font-medium text-gray-900 dark:text-gray-100">{t('batchImage.list.empty')}</p>
                        <p className="text-sm surface-muted">{t('batchImage.list.emptyHint')}</p>
                      </div></Fragment>) }} /></Fragment>}
                pagination={<Fragment>{visibleBatchJobs.length > 0 || pagination.page > 1 ? <Pagination className="batch-pagination"
                      total={null}
                      hasMore={pagination.has_more}
                      page={pagination.page}
                      pageSize={pagination.page_size}
                      disabled={loadingJobs}
                      onPageChange={handlePageChange}
                      onPageSizeChange={handlePageSizeChange}
                      renderInfo={<Fragment><I18nT keypath="batchImage.pagination.pageNumber"
                          tag="span"
                          scope="global"
                          page={<Fragment><span className="font-medium">{pagination.page}</span></Fragment>} />{" · "}<I18nT keypath="batchImage.pagination.pageItems"
                          tag="span"
                          scope="global"
                          count={<Fragment><span className="font-medium">{visibleBatchJobs.length}</span></Fragment>} /></Fragment>} /> : null}</Fragment>} />
              <Portal>{openMoreJobId ? <div className="fixed z-[9999] w-44 overflow-hidden p-1 text-sm shadow-lg ring-1 ring-black/5 dark:ring-white/10 surface-panel"
                    onClick={($event: any) => { $event.stopPropagation() }}
                    style={sty(moreMenuStyle)}>
                    {batchJobs.map((job) => (<Fragment key={job.id}>{job.id === openMoreJobId ? <Fragment>{canRetry(job) ? <button className="flex w-full items-center gap-2 rounded-[var(--surface-radius-item)] px-3 py-2 text-left transition-colors hover:bg-amber-50/25 hover:text-amber-700 disabled:opacity-60 dark:hover:bg-amber-900/20 dark:hover:text-amber-300 surface-muted"
                              type="button"
                              disabled={retryingBatchId === job.id}
                              onClick={() => retryFailedJob(job)}>
                              <Icon className={cls(retryingBatchId === job.id ? 'animate-spin' : '')} name="refresh" size="sm" />
                              {" "}
                              {t('batchImage.actions.retryFailedItems')}
                            </button> : null}{canDeleteRecord(job) ? <button className="flex w-full items-center gap-2 rounded-[var(--surface-radius-item)] px-3 py-2 text-left text-red-600 transition-colors hover:bg-red-50/25 disabled:opacity-60 dark:text-red-400 dark:hover:bg-red-900/20"
                              type="button"
                              disabled={deletingBatchId === job.id}
                              onClick={() => deleteJob(job)}>
                              <Icon className={cls(deletingBatchId === job.id ? 'animate-spin' : '')}
                                name={deletingBatchId === job.id ? 'refresh' : 'trash'}
                                size="sm" />
                              {" "}
                              {t('batchImage.actions.deleteRecords')}
                            </button> : null}</Fragment> : null}</Fragment>))}
                  </div> : null}</Portal>
              <Portal>{promptPopover.visible ? <div className="batch-prompt-popover fixed z-[9999] rounded-lg border border-[var(--surface-edge)] p-3 text-sm text-gray-800 shadow-xl ring-1 ring-black/5 dark:text-gray-100 dark:ring-white/10 surface-panel"
                    onMouseEnter={cancelPromptPopoverClose}
                    onMouseLeave={schedulePromptPopoverClose}
                    style={sty(promptPopover.style)}>
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <span className="text-xs font-medium surface-muted">{t('batchImage.promptPopover.title')}</span>
                      <button className="rounded-md px-2 py-1 text-xs font-medium text-primary-600 transition-colors hover:bg-primary-50/25 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500/30 dark:text-primary-300 dark:hover:bg-primary-900/20"
                        type="button"
                        onClick={copyPromptPopover}>{t('common.copy')}</button>
                    </div>
                    <p className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words leading-6 selection:bg-primary-100 selection:text-primary-900 dark:selection:bg-primary-900/60 dark:selection:text-primary-100">{promptPopover.text}</p>
                  </div> : null}</Portal>
              <BaseDialog open={!!currentJob}
                title={t('batchImage.detail.title')}
                width="extra-wide"
                onClose={closeDetail}
                footer={<Fragment><div className="flex flex-wrap justify-end gap-3">
                    <button className="btn btn-secondary"
                      type="button"
                      disabled={!currentJob || !canCancel(currentJob) || cancelling || supportMode}
                      onClick={cancelSelected}>
                      {cancelling ? <Icon className="mr-2 animate-spin" name="refresh" size="sm" /> : null}
                      {t('batchImage.actions.cancelJob')}
                    </button>
                    {currentJob && currentDisplayJob && canRetry(currentDisplayJob) ? <button className="btn btn-secondary inline-flex min-w-[116px] items-center justify-center"
                        type="button"
                        disabled={retryingBatchId === currentJob.id}
                        onClick={retrySelected}>
                        <Icon className={cls("mr-2", currentJob && retryingBatchId === currentJob.id ? 'animate-spin' : '')}
                          name="refresh"
                          size="sm" />
                        {" "}
                        {t('batchImage.actions.retryFailedItems')}
                      </button> : null}
                    <button className="btn btn-primary inline-flex min-w-[112px] items-center justify-center"
                      type="button"
                      disabled={!currentJob || !canDownload(currentJob) || downloading}
                      onClick={downloadSelected}>
                      <Icon className={cls("mr-2", currentJob && isDownloadingJob(currentJob.id) ? 'animate-spin' : '')}
                        name={currentJob && isDownloadingJob(currentJob.id) ? 'refresh' : 'download'}
                        size="sm" />
                      {" "}
                      {t('batchImage.actions.downloadZip')}
                    </button>
                  </div></Fragment>}>
                {currentJob ? <div className="space-y-4">
                    <div className="modal-section">
                      <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="min-w-0 text-center">
                          <p className="text-xs surface-muted">{t('common.status')}</p>
                          <div className="mt-1 flex justify-center">
                            <span className={cls("badge whitespace-nowrap", statusBadgeClass(currentDisplayJob || currentJob))}>{statusLabel(currentDisplayJob || currentJob)}</span>
                          </div>
                        </div>
                        <div className="min-w-0 text-center">
                          <p className="text-xs surface-muted">
                            {hasChildJobs(currentJob.id) ? t('batchImage.detail.aggregatedResult') : t('batchImage.detail.result')}
                          </p>
                          <p className="mt-1 flex items-center justify-center gap-2 font-medium tabular-nums">
                            <span className="text-emerald-600 dark:text-emerald-300">{(currentDisplayJob || currentJob).success_count}</span>
                            <span className="text-gray-300 dark:text-dark-500">/</span>
                            <span className={cls((currentDisplayJob || currentJob).fail_count > 0 ? 'text-red-600 dark:text-red-300' : 'surface-muted')}>{(currentDisplayJob || currentJob).fail_count}</span>
                          </p>
                        </div>
                        <div className="min-w-0 text-center">
                          <p className="text-xs surface-muted">{t('batchImage.detail.cost')}</p>
                          <p className="mt-1 truncate font-medium text-gray-900 dark:text-white">{costLabel(currentDisplayJob || currentJob)}</p>
                        </div>
                        <div className="min-w-0 text-center">
                          <p className="text-xs surface-muted">{t('batchImage.detail.downloadStatus')}</p>
                          <p className="mt-1 truncate font-medium text-gray-900 dark:text-white">
                            {currentJob.downloaded_at ? formatDate(currentJob.downloaded_at) : t('batchImage.list.notDownloaded')}
                          </p>
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{t('batchImage.detail.items')}</h3>
                      <button className="btn btn-secondary btn-sm"
                        type="button"
                        disabled={refreshing || loadingItems}
                        onClick={refreshDetail}>
                        <Icon className={cls("mr-1.5", refreshing || loadingItems ? 'animate-spin' : '')} name="refresh" size="sm" />
                        {" "}
                        {t('common.refresh')}
                      </button>
                    </div>
                    {items.length ? <div className="record-table-scroll overflow-x-auto rounded-lg border border-[var(--surface-edge)] surface-inset">
                        <table className="record-table w-full min-w-[860px] table-fixed divide-y divide-[var(--surface-edge)] text-sm">
                          <colgroup>
                            <col className="w-[18%]" />
                            <col className="w-[34%]" />
                            <col className="w-[12%]" />
                            <col className="w-[10%]" />
                            <col className="w-[26%]" />
                          </colgroup>
                          <thead>
                            <tr>
                              <th className="px-3 py-3 text-center text-sm font-medium surface-muted">{t('batchImage.detail.customId')}</th>
                              <th className="px-3 py-3 text-left text-sm font-medium surface-muted">{t('batchImage.detail.prompt')}</th>
                              <th className="px-3 py-3 text-center text-sm font-medium surface-muted">{t('common.status')}</th>
                              <th className="px-3 py-3 text-center text-sm font-medium surface-muted">{t('batchImage.detail.preview')}</th>
                              <th className="px-3 py-3 text-center text-sm font-medium surface-muted">{t('batchImage.detail.result')}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--surface-edge)]">
                            {items.map((item) => (<tr className={cls("align-middle", detailItemRowClass(item))} key={itemPreviewKey(item)}>
                                <td className="px-3 py-2.5 text-center">
                                  <span className={cls("block min-w-0 truncate font-mono text-sm", isRecoveredOriginalFailure(item) ? 'surface-muted' : 'text-gray-900 dark:text-white')}
                                    title={item.custom_id}>{item.custom_id}</span>
                                </td>
                                <td className={cls("px-3 py-2.5 text-left", isRecoveredOriginalFailure(item) ? 'surface-muted' : 'surface-muted')}>
                                  <div className="batch-prompt-trigger cursor-default truncate rounded px-1 text-sm leading-6 focus:outline-hidden"
                                    tabIndex={0}
                                    onPointerEnter={($event: any) => schedulePromptPopoverOpen($event, item.prompt_preview || '-')}
                                    onPointerLeave={schedulePromptPopoverClose}
                                    onMouseEnter={event => schedulePromptPopoverOpen(event, item.prompt_preview || '-')}
                                    onMouseLeave={schedulePromptPopoverClose}
                                    onClick={($event: any) => showPromptPopover($event, item.prompt_preview || '-')}
                                    onFocus={($event: any) => showPromptPopover($event, item.prompt_preview || '-')}
                                    onBlur={schedulePromptPopoverClose}>{item.prompt_preview || '-'}</div>
                                </td>
                                <td className="px-3 py-2.5 text-center">
                                  <span className={cls("badge max-w-full truncate whitespace-nowrap", itemDisplayStatusBadgeClass(item))}
                                    title={itemDisplayStatusLabel(item)}>{itemDisplayStatusLabel(item)}</span>
                                </td>
                                <td className="px-3 py-2.5 text-center">
                                  <div className="mx-auto h-12 w-12 overflow-hidden rounded-md border border-[var(--surface-edge)] surface-inset">
                                    {itemPreviewUrls[itemPreviewKey(item)] && !previewErrorIds.has(itemPreviewKey(item)) ? <button className="block h-full w-full overflow-hidden"
                                        type="button"
                                        title={t('batchImage.detail.previewZoom', { id: item.custom_id })}
                                        onClick={() => openImagePreview(item)}>
                                        <img className="h-full w-full object-cover"
                                          src={itemPreviewUrls[itemPreviewKey(item)]}
                                          alt=""
                                          onError={() => handlePreviewError(itemPreviewKey(item))} />
                                      </button> : canLoadItemPreview(item) ? <button className="flex h-full w-full items-center justify-center transition-colors hover:surface-hover hover:text-primary-600 disabled:cursor-wait disabled:opacity-70 surface-muted"
                                        type="button"
                                        disabled={previewLoadingIds.has(itemPreviewKey(item))}
                                        title={previewErrorIds.has(itemPreviewKey(item)) ? t('batchImage.detail.previewReload') : t('batchImage.detail.previewLoad')}
                                        onClick={() => loadItemPreview(item)}>
                                        <Icon className={cls(previewLoadingIds.has(itemPreviewKey(item)) ? 'animate-spin' : '')}
                                          name={previewLoadingIds.has(itemPreviewKey(item)) ? 'refresh' : 'eye'}
                                          size="sm" />
                                      </button> : <div className="flex h-full w-full items-center justify-center surface-muted"
                                        title={item.image_count > 0 ? t('batchImage.detail.previewUnavailable') : t('batchImage.detail.noImage')}><Icon name="document" size="sm" /></div>}
                                  </div>
                                </td>
                                <td className="px-3 py-2.5 text-center">
                                  <span className={cls("inline-flex max-w-full items-center justify-center truncate rounded-md px-2.5 py-1 text-xs font-medium leading-5 ring-1 ring-inset", itemResultClass(item))}
                                    title={itemResultLabel(item)}>{itemResultLabel(item)}</span>
                                </td>
                              </tr>))}
                          </tbody>
                        </table>
                      </div> : <div className="rounded-lg border border-dashed border-[var(--surface-edge)] py-10 text-center">
                        <Icon className={cls("mx-auto mb-3 text-gray-400", loadingItems ? 'animate-spin' : '')} name="refresh" size="lg" />
                        <p className="text-sm font-medium surface-muted">
                          {loadingItems ? t('batchImage.detail.loadingItems') : t('batchImage.detail.noItems')}
                        </p>
                        {!loadingItems ? <p className="mt-1 text-sm surface-muted">{t('batchImage.detail.noItemsHint')}</p> : null}
                      </div>}
                  </div> : null}
              </BaseDialog>
              <BaseDialog open={!!previewImageItem}
                title={previewImageItem?.custom_id || t('batchImage.imagePreview.title')}
                width="extra-wide"
                zIndex={60}
                onClose={closeImagePreview}>
                <div className="space-y-3">
                  <div className="rounded-lg border border-amber-200 bg-amber-50/[0.15] px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">{t('batchImage.imagePreview.notice')}</div>
                  <div className="flex min-h-[420px] items-center justify-center rounded-lg surface-inset p-4">
                    {previewImageUrl ? <img className="max-h-[70vh] max-w-full rounded-md object-contain"
                        src={previewImageUrl}
                        alt={previewImageItem?.custom_id || ''} /> : null}
                  </div>
                </div>
              </BaseDialog>
              <BaseDialog open={showCreateModal}
                title={t('batchImage.create.title')}
                width="wide"
                onClose={closeCreateModal}
                footer={<Fragment><div className="flex flex-wrap justify-end gap-3">
                    <button className="btn btn-secondary" type="button" disabled={submitting} onClick={closeCreateModal}>{t('common.cancel')}</button>
                    <button className="btn btn-primary inline-flex min-w-[120px] justify-center"
                      type="button"
                      disabled={!props.canSubmit || supportMode || submitting || loadingModels || (parsedItems.length === 0 && !promptDraft.trim()) || !selectedApiKey || !form.model}
                      onClick={submitJob}>
                      {submitting ? <Icon className="mr-2 animate-spin" name="refresh" size="sm" /> : null}
                      {submitting ? t('common.submitting') : t('batchImage.actions.submitJob')}
                    </button>
                  </div></Fragment>}>
                <form className="space-y-5" onSubmit={event => { event.preventDefault(); submitJob() }}>
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="md:col-span-2">
                      <label className="input-label">{t('batchImage.create.taskName')}</label>
                      <input className="input"
                        type="text"
                        maxLength={255}
                        placeholder={t('batchImage.create.taskNamePlaceholder')}
                        value={form.taskName ?? ''}
                        onChange={($event: any) => updateForm({ taskName: $event.target.value })} />
                    </div>
                    <div className="md:col-span-2">
                      <label className="input-label">{t('batchImage.create.apiKey')}</label>
                      <Select disabled={loadingKeys}
                        searchable={false}
                        options={[{ value: 0, label: loadingKeys ? t('batchImage.create.loadingKeys') : t('batchImage.create.selectKeyPlaceholder') }, ...geminiApiKeys.map(key => ({ value: key.id, label: key.name + ' · ' + key.group?.name || 'Gemini' }))]}
                        value={form.apiKeyId}
                        onChange={v => updateForm({ apiKeyId: Number(v) })} />
                      {!loadingKeys && geminiApiKeys.length === 0 ? <p className="input-hint text-amber-600 dark:text-amber-400">{t('batchImage.create.noKeysHint')}</p> : null}
                    </div>
                    <div>
                      <label className="input-label">{t('batchImage.create.model')}</label>
                      <Select disabled={loadingModels || availableBatchImageModels.length === 0}
                        searchable={false}
                        options={[...(loadingModels ? [{ value: '', label: batchImageText('loadingModels') }] : []), ...(!(loadingModels) && (availableBatchImageModels.length === 0) ? [{ value: '', label: batchImageText('noModels') }] : []), ...availableBatchImageModels.map(model => ({ value: model.value, label: model.label }))]}
                        value={form.model}
                        onChange={v => updateForm({ model: String(v) })} />
                      {modelLoadError ? <p className="input-hint text-amber-600 dark:text-amber-400">{modelLoadError}</p> : selectedApiKey && !loadingModels && availableBatchImageModels.length === 0 ? <p className="input-hint text-amber-600 dark:text-amber-400">{batchImageText('noModelsHint')}</p> : null}
                    </div>
                    <div>
                      <label className="input-label">{t('batchImage.create.imageSize')}</label>
                      <div className="input flex items-center surface-inset surface-muted">{" 1K "}</div>
                      <p className="input-hint">{t('batchImage.create.imageSizeHint')}</p>
                    </div>
                    <div>
                      <label className="input-label">{t('batchImage.create.outputFormat')}</label>
                      <Select searchable={false}
                        options={[{ value: 'image/png', label: 'PNG' }, { value: 'image/jpeg', label: 'JPEG' }, { value: 'image/webp', label: 'WebP' }]}
                        value={form.responseMimeType}
                        onChange={v => updateForm({ responseMimeType: String(v) })} />
                    </div>
                    <div>
                      <label className="input-label">{t('batchImage.create.estimatedOutput')}</label>
                      <div className="input flex items-center surface-inset surface-muted">
                        {t('batchImage.create.estimatedOutputValue', { images: estimatedOutputCount, prompts: promptRows.length })}
                      </div>
                    </div>
                  </div>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <label className="input-label mb-0">{t('batchImage.detail.prompt')}</label>
                      <span className="text-xs surface-muted">{t('batchImage.create.promptAdded', { count: promptRows.length })}</span>
                    </div>
                    <div className="modal-section">
                      <textarea className="h-[76px] w-full resize-y rounded-lg border border-[var(--surface-edge)] surface-inset px-3 py-2 text-sm leading-5 outline-hidden focus:border-primary-500 focus:ring-2 focus:ring-primary-100 dark:text-gray-100 dark:focus:ring-primary-900/40"
                        rows={3}
                        placeholder={t('batchImage.create.promptPlaceholder')}
                        value={promptDraft ?? ''}
                        onChange={($event: any) => update({ promptDraft: $event.target.value })}></textarea>
                      <div className="mt-2 grid gap-2 md:grid-cols-[minmax(0,1fr)_132px_132px_112px] md:items-center">
                        <input className="input h-9 text-sm"
                          type="text"
                          maxLength={255}
                          placeholder={t('batchImage.create.customIdPlaceholder')}
                          value={customIdDraft ?? ''}
                          onChange={($event: any) => update({ customIdDraft: $event.target.value })} />
                        <Select triggerClass="h-9 py-0 text-sm"
                          title={t('batchImage.create.outputCountPerPrompt')}
                          aria-label={t('batchImage.create.outputCountPerPrompt')}
                          searchable={false}
                          options={outputCountOptions.map(count => ({ value: count, label: t('batchImage.create.outputCountOption', { n: count }) }))}
                          value={outputCountDraft}
                          onChange={v => update({ outputCountDraft: Number(v) })} />
                        <label className={cls("btn btn-secondary h-9 cursor-pointer justify-center text-sm", referenceImageDrafts.length >= selectedModelReferenceLimit ? 'pointer-events-none opacity-60' : '')}>
                          <Icon className="mr-1.5" name="upload" size="sm" />
                          {" "}
                          {t('batchImage.create.referenceImage')}
                          {" "}
                          <input className="hidden"
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            multiple
                            disabled={referenceImageDrafts.length >= selectedModelReferenceLimit}
                            onChange={handleReferenceImageFiles} />
                        </label>
                        <button className="btn btn-secondary h-9 justify-center whitespace-nowrap px-4 text-sm"
                          type="button"
                          disabled={!promptDraft.trim()}
                          onClick={addPromptRow}><Icon className="mr-1.5" name="plus" size="sm" />{" "}{t('common.add')}</button>
                      </div>
                      {referenceImageDrafts.length ? <div className="mt-3 flex flex-wrap gap-2">
                          {referenceImageDrafts.map((ref, refIndex) => (<span className="inline-flex max-w-full items-center gap-1 rounded-md border border-[var(--surface-edge)] surface-inset px-2 py-1 text-xs surface-muted"
                              key={`${ref.name}-${refIndex}`}>
                              <span className="max-w-[180px] truncate">{ref.name}</span>
                              <button className="hover:text-red-600 surface-muted"
                                type="button"
                                title={t('batchImage.create.removeReferenceImage')}
                                onClick={() => removeReferenceImageDraft(refIndex)}><Icon name="x" size="xs" /></button>
                            </span>))}
                        </div> : null}
                      <p className="mt-2 text-xs surface-muted">
                        {t('batchImage.create.limitsHint', { maxPerItem: BATCH_IMAGE_MAX_OUTPUTS_PER_ITEM, maxPerJob: BATCH_IMAGE_MAX_OUTPUTS_PER_JOB, refLimit: selectedModelReferenceLimit })}
                      </p>
                    </div>
                    {promptRows.length ? <div className="overflow-hidden rounded-lg border border-[var(--surface-edge)]">
                        {promptRows.map((row, index) => (<div className="flex items-center gap-3 border-b border-[var(--surface-edge)] px-3 py-2 last:border-b-0" key={row.localId}>
                            <span className="w-20 shrink-0 font-mono text-xs surface-muted">{row.custom_id}</span>
                            <p className="min-w-0 flex-1 truncate text-sm text-gray-800 dark:text-gray-100">{row.prompt}</p>
                            {row.output_count > 1 ? <span className="shrink-0 text-xs surface-muted">{" x"}{row.output_count}</span> : null}
                            {row.reference_images.length ? <span className="shrink-0 text-xs surface-muted">
                                {t('batchImage.create.referenceCount', { n: row.reference_images.length })}
                              </span> : null}
                            <button className="btn-ghost btn-icon shrink-0 text-red-600 hover:bg-red-50/25 dark:text-red-400 dark:hover:bg-red-900/20"
                              type="button"
                              title={t('common.delete')}
                              onClick={() => removePromptRow(index)}><Icon name="trash" size="sm" /></button>
                          </div>))}
                      </div> : <div className="rounded-lg border border-dashed border-[var(--surface-edge)] px-3 py-6 text-center text-sm surface-muted">{t('batchImage.create.noPrompts')}</div>}
                  </div>
                  <div className="rounded-lg border border-amber-200 bg-amber-50/[0.15] p-3 text-sm leading-6 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">{t('batchImage.create.cancelNotice')}</div>
                  {submitting ? <div className="rounded-lg border border-sky-200 bg-sky-50/[0.15] p-3 text-sm leading-6 text-sky-800 dark:border-sky-800 dark:bg-sky-950/30 dark:text-sky-100">{t('batchImage.create.submittingNotice')}</div> : null}
                </form>
              </BaseDialog>
              <BaseDialog open={showGuideModal}
                title={t('batchImage.guide.title')}
                width="wide"
                onClose={() => update({ showGuideModal: false })}
                footer={<Fragment><div className="flex flex-wrap justify-end gap-3">
                    <button className="btn btn-secondary" type="button" onClick={() => update({ showGuideModal: false })}>{t('common.close')}</button>
                    <button className="btn btn-primary" type="button" onClick={copyInstruction}>
                      <Icon className="mr-2" name="copy" size="sm" />
                      {" "}
                      {t('batchImage.actions.copyInstruction')}
                    </button>
                  </div></Fragment>}>
                <div className="space-y-5">
                  <section className="space-y-3">
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{t('batchImage.guide.uiTitle')}</h3>
                    <div className="modal-section text-sm leading-6 surface-muted">
                      <p>{t('batchImage.guide.step1')}</p>
                      <p>{t('batchImage.guide.step2')}</p>
                      <p>{t('batchImage.guide.step3')}</p>
                      <p>{t('batchImage.guide.step4')}</p>
                    </div>
                  </section>
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{t('batchImage.guide.skillTitle')}</h3>
                      <p className="text-xs surface-muted">{t('batchImage.guide.skillDesc')}</p>
                    </div>
                    <textarea className="min-h-[420px] w-full resize-y rounded-md border border-[var(--surface-edge)] surface-inset p-4 font-mono text-sm leading-6 text-gray-800 outline-hidden focus:border-primary-400 focus:ring-2 focus:ring-primary-100 dark:text-gray-100 dark:focus:border-primary-500 dark:focus:ring-primary-900/40"
                      value={agentInstruction}
                      readOnly></textarea>
                  </section>
                </div>
              </BaseDialog>
            </div>
    </>
  )
}
