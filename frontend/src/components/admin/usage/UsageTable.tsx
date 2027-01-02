import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { DataTable, type DataColumn } from '@/components/common/DataTable'
import { EmptyState } from '@/components/common/primitives'
import { Icon } from '@/components/common/Icon'
import { IpGeoCell } from '@/components/common/IpGeoCell'
import { Portal } from '@/components/common/overlay'
import type { AdminUsageLog } from '@/types'
import { formatDateTime, formatReasoningEffort, reasoningEffortValuesEqual } from '@/utils/format'
import { formatCacheTokens, formatMultiplier } from '@/utils/formatters'
import { formatTokenShare, sumTokenBuckets } from '@/utils/tokenShare'
import { formatTokenPricePerMillion } from '@/utils/usagePricing'
import { formatRequestedServiceTier, formatResponseServiceTier, getUsageServiceTierLabel } from '@/utils/usageServiceTier'
import { resolveUsageRequestType } from '@/utils/usageRequestType'
import {
  LATENCY_BAR_CLASSES, LATENCY_TEXT_CLASSES,
  durationSeverity, firstByteSeverity,
} from '@/utils/latencyHealth'
import { BILLING_MODE_TOKEN, getBillingModeLabel, getBillingModeBadgeClass, isImageUsage, getDisplayBillingMode, imageUnitPrice } from '@/utils/billingMode'
import {
  formatImageBillingSize, formatImageInputSize, formatImageOutputSize, formatImageSizeBreakdown, formatImageSizeSource,
  hasImageOutputTokens, textOutputTokens, hasImageInputTokens, textInputTokens,
  hasImageInputCost, hasImageOutputCost,
} from '@/utils/imageUsage'
import { firstByteMs, formatTpsNumber, strictFirstTokenMs, averageTps, tpsNote, firstTokenUnavailableReason } from '@/utils/usageTiming'
import { usageMoney } from '@/utils/usageInspection'
import './usageTable.css'

export interface UsageColumn { key: string; label: string; sortable?: boolean; sticky?: 'left' | 'right' | false }

export interface UsageTableProps {
  data: AdminUsageLog[]
  loading?: boolean
  columns: UsageColumn[]
  serverSideSort?: boolean
  defaultSortKey?: string
  defaultSortOrder?: 'asc' | 'desc'
  showServiceTier?: boolean
  showAccountBilling?: boolean
  showUpstreamEndpoint?: boolean
  modelMetadata?: boolean
  workspace?: boolean
  onUserClick?: (userId: number, email?: string) => void
  onSort?: (key: string, order: 'asc' | 'desc') => void
}

function accountBilled(row: { total_cost?: number | null; account_stats_cost?: number | null; account_rate_multiplier?: number | null }): number {
  const base = row.account_stats_cost != null ? row.account_stats_cost : (row.total_cost ?? 0)
  const result = base * (row.account_rate_multiplier ?? 1)
  return Number.isNaN(result) ? 0 : result
}

function requestTokenTotal(row: Pick<AdminUsageLog, 'input_tokens' | 'output_tokens' | 'cache_creation_tokens' | 'cache_read_tokens'>): number {
  return sumTokenBuckets(row.input_tokens, row.output_tokens, row.cache_creation_tokens, row.cache_read_tokens)
}
function requestTokenShare(row: Pick<AdminUsageLog, 'input_tokens' | 'output_tokens' | 'cache_creation_tokens' | 'cache_read_tokens'>, tokens: number | null | undefined): string | null {
  return formatTokenShare(tokens, requestTokenTotal(row))
}

function hasReasoningEffortMapping(row: AdminUsageLog): boolean {
  const requested = row.reasoning_effort?.trim() || ''
  const forwarded = row.upstream_reasoning_effort?.trim() || ''
  return requested !== '' && forwarded !== '' && !reasoningEffortValuesEqual(requested, forwarded)
}
function sentUpstreamModel(row: AdminUsageLog): string { return row.upstream_model?.trim() || row.model?.trim() || '' }
function normalizeModelVariant(model: string): string {
  return model.trim().toLowerCase().replace(/-latest$/, '').replace(/-\d{4}-\d{2}-\d{2}$/, '').replace(/-\d{8}$/, '')
}
const GEMINI_THINKING_TIER_SUFFIX = /-(minimal|low|medium|high|xhigh|max|tiered)$/
function normalizeAuditModelName(model: string): string {
  return model.trim().toLowerCase().replace(/^models\//, '')
}
function isGeminiThinkingTierBaseResponse(sent: string, response: string): boolean {
  const sentName = normalizeAuditModelName(sent)
  if (!sentName.startsWith('gemini-') || !GEMINI_THINKING_TIER_SUFFIX.test(sentName)) return false
  const base = sentName.replace(GEMINI_THINKING_TIER_SUFFIX, '')
  return base !== 'gemini' && base === normalizeAuditModelName(response)
}
function isLikelyModelVariant(row: AdminUsageLog): boolean {
  const sent = sentUpstreamModel(row)
  const response = row.upstream_response_model?.trim() || ''
  if (sent === '' || response === '') return false
  return normalizeModelVariant(sent) === normalizeModelVariant(response) || isGeminiThinkingTierBaseResponse(sent, response)
}
function formatDuration(ms: number | null | undefined): string {
  if (ms == null) return '-'
  if (ms < 1000) return `${ms}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(2)}s`
  const totalSec = Math.round(ms / 1000)
  if (totalSec < 3600) return `${Math.floor(totalSec / 60)}m ${totalSec % 60}s`
  return `${Math.floor(totalSec / 3600)}h ${Math.floor((totalSec % 3600) / 60)}m`
}
function formatFirstByteDuration(ms: number | null | undefined): string {
  return ms != null && ms >= 1000 && ms <= 60_000 ? `${(ms / 1000).toFixed(2)}s` : formatDuration(ms)
}
function formatTpsDisplay(value: number | null): string {
  if (value == null) return '-'
  return `${formatTpsNumber(value)} tok/s`
}

export function UsageTable({
  data, loading = false, columns, serverSideSort = false, defaultSortKey = '', defaultSortOrder = 'asc',
  showServiceTier = false, showAccountBilling = true, showUpstreamEndpoint = true, modelMetadata = false,
  workspace = false, onUserClick, onSort,
}: UsageTableProps) {
  const { t } = useTranslation()
  const outboundEvidenceLines = (row: AdminUsageLog): string[] => {
    const meta = row.outbound_metadata
    const transport = row.outbound_transport ?? meta?.transport
    if (!meta || !transport || transport === 'unknown') {
      return [t('admin.usage.outboundNotRecorded')]
    }
    if (transport === 'codex_cli_task') {
      if (meta.evidence !== 'cli_process') return [t('admin.usage.outboundNotRecorded')]
      const lines = [t('admin.usage.outboundCLITaskEvidence')]
      if (meta.cli_version?.trim()) lines.push(`${t('admin.usage.outboundCliVersion')}: ${meta.cli_version.trim()}`)
      return lines
    }
    if (meta.evidence !== 'gateway_send' || (transport !== 'native' && transport !== 'codex_cli_bridge')) {
      return [t('admin.usage.outboundNotRecorded')]
    }
    const label = transport === 'native'
      ? t('admin.usage.outboundNativeEvidence')
      : t('admin.usage.outboundBridgeEvidence')
    const userAgent = meta.user_agent?.trim()
    const lines = [`${label}: ${userAgent || t('admin.usage.outboundUserAgentMissing')}`]
    if (meta.originator?.trim()) lines.push(`${t('admin.usage.outboundOriginator')}: ${meta.originator.trim()}`)
    if (meta.client_version?.trim()) lines.push(`${t('admin.usage.outboundClientVersion')}: ${meta.client_version.trim()}`)
    if (meta.cli_version?.trim()) lines.push(`${t('admin.usage.outboundCliVersion')}: ${meta.cli_version.trim()}`)
    const tier = !meta.tier_known
      ? t('admin.usage.outboundTierUnknown')
      : (meta.service_tier?.trim() || t('admin.usage.outboundTierUndeclared'))
    lines.push(`${t('admin.usage.outboundTier')}: ${tier}`)
    return lines
  }
  type TooltipAnchor = { left: number; top: number; right: number; bottom: number }
  const [tooltip, setTooltip] = useState<{ anchor: TooltipAnchor; row: AdminUsageLog; kind: 'cost' | 'token' | 'latency' } | null>(null)
  const [tooltipPosition, setTooltipPosition] = useState<{ left: number; top: number; placement: 'right' | 'left' | 'center'; mobile: boolean }>({ left: 0, top: 0, placement: 'right', mobile: false })
  const tooltipRef = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState<{ field: 'request_id' | 'user_agent'; value: string } | null>(null)
  const [copyError, setCopyError] = useState<{ field: 'request_id' | 'user_agent'; value: string } | null>(null)
  const copyTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(copyTimer.current), [])

  const copyValue = async (field: 'request_id' | 'user_agent', value: string) => {
    setCopyError(null)
    try {
      await navigator.clipboard.writeText(value)
      setCopied({ field, value })
      window.clearTimeout(copyTimer.current)
      copyTimer.current = window.setTimeout(() => {
        setCopied(current => current?.field === field && current.value === value ? null : current)
      }, 2000)
    } catch {
      setCopied(null)
      setCopyError({ field, value })
    }
  }

  const show = (event: React.SyntheticEvent<HTMLElement>, row: AdminUsageLog, kind: 'cost' | 'token' | 'latency') => {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    setTooltip({ anchor: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }, row, kind })
  }

  // Keep the details popover inside the viewport: flip it to the left of the
  // trigger when the right side overflows, and center it over the icon on
  // phones (where record cards put the trigger near the screen edge).
  useLayoutEffect(() => {
    const panel = tooltipRef.current
    if (!tooltip || !panel) return
    const bounds = panel.getBoundingClientRect()
    const gutter = 12
    const gap = 8
    const vw = window.innerWidth
    const vh = window.innerHeight
    const mobile = vw < 768
    const anchor = tooltip.anchor
    let left = anchor.right + gap
    let placement: 'right' | 'left' | 'center' = 'right'
    if (mobile) {
      const center = anchor.left + (anchor.right - anchor.left) / 2
      left = Math.max(gutter, Math.min(center - bounds.width / 2, vw - gutter - bounds.width))
      placement = 'center'
    } else if (left + bounds.width > vw - gutter) {
      const leftSide = anchor.left - gap - bounds.width
      if (leftSide >= gutter) {
        left = leftSide
        placement = 'left'
      } else {
        left = Math.max(gutter, vw - gutter - bounds.width)
        placement = 'center'
      }
    }
    const preferredTop = anchor.top + (anchor.bottom - anchor.top) / 2 - bounds.height / 2
    const top = Math.max(gutter, Math.min(preferredTop, vh - gutter - bounds.height))
    setTooltipPosition({ left, top, placement, mobile })
  }, [tooltip])

  useEffect(() => {
    if (!tooltip) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setTooltip(null) }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null
      if (!target?.closest('[data-testid$="-details-trigger"]')) setTooltip(null)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [tooltip])

  const getRequestTypeLabel = (row: AdminUsageLog): string => {
    const requestType = resolveUsageRequestType(row)
    if (requestType === 'cyber') return t('usage.cyber')
    if (requestType === 'live') return t('usage.live')
    if (requestType === 'ws_v2') return t('usage.ws')
    if (requestType === 'stream') return t('usage.stream')
    if (requestType === 'sync') return t('usage.sync')
    return t('usage.unknown')
  }
  const getRequestTypeBadgeClass = (row: AdminUsageLog): string => {
    const requestType = resolveUsageRequestType(row)
    if (requestType === 'cyber') return 'bg-red-100/[0.15] text-red-800 dark:bg-red-900/25 dark:text-red-200'
    if (requestType === 'live') return 'bg-emerald-100/[0.15] text-emerald-800 dark:bg-emerald-900/25 dark:text-emerald-200'
    if (requestType === 'ws_v2') return 'bg-violet-100/[0.15] text-violet-800 dark:bg-violet-900/25 dark:text-violet-200'
    if (requestType === 'stream') return 'bg-blue-100/[0.15] text-blue-800 dark:bg-blue-900/25 dark:text-blue-200'
    if (requestType === 'sync') return 'surface-inset text-gray-800 dark:text-gray-200'
    return 'bg-amber-100/[0.15] text-amber-800 dark:bg-amber-900/25 dark:text-amber-200'
  }

  const primaryFirstByteTextClass = (row: AdminUsageLog): string => {
    const first = firstByteMs(row)
    return first == null ? 'surface-muted' : LATENCY_TEXT_CLASSES[firstByteSeverity(first)]
  }
  const durationTextClass = (row: AdminUsageLog): string => {
    if (row.duration_ms == null) return 'surface-muted'
    return LATENCY_TEXT_CLASSES[durationSeverity(row.duration_ms)]
  }
  const latencyBarClasses = (row: AdminUsageLog): string => {
    if (row.duration_ms == null) return 'bg-gray-300 dark:bg-gray-600'
    const duration = durationSeverity(row.duration_ms)
    const first = firstByteMs(row)
    if (first == null) return LATENCY_BAR_CLASSES[duration]
    const firstSeverity = firstByteSeverity(first)
    const rank: Record<typeof duration, number> = { good: 0, warn: 1, slow: 2, critical: 3 }
    return LATENCY_BAR_CLASSES[rank[firstSeverity] > rank[duration] ? firstSeverity : duration]
  }
  const hasLatencyDetails = (row: AdminUsageLog): boolean =>
    row.first_byte_ms != null || row.first_token_ms != null || row.last_token_ms != null || row.duration_ms != null ||
    row.first_output_ms != null || !!row.first_output_kind || !!firstTokenUnavailableReason(row) || !!tpsNote(row)

  const firstOutputModalityLabel = (row: AdminUsageLog, role: 'kind' | 'timing'): string => {
    switch (row.first_output_kind) {
      case 'compaction': return t('usage.latencyCompaction')
      case 'image': return t('usage.latencyFirstImage')
      case 'audio': return t('usage.latencyFirstAudio')
      case 'reasoning': return t('usage.latencyFirstReasoning')
      case 'tool': return t('usage.latencyFirstTool')
      case 'text': return role === 'kind' ? t('usage.latencyOutputKindText') : t('usage.latencyFirstOutput')
      default: return role === 'kind' ? (row.first_output_kind ?? '-') : t('usage.latencyFirstOutput')
    }
  }

  const latencyDetailFirstOutputMs = (row: AdminUsageLog): number | null => row.first_output_ms ?? null

  const latencyTooltipNote = (row: AdminUsageLog): string | null => {
    const reason = firstTokenUnavailableReason(row)
    if (reason) return t(reason)
    if (row.first_output_kind === 'image' || row.first_output_kind === 'audio') {
      if (row.first_token_ms == null) return t('usage.latencyMediaOnlyHint')
      if (row.first_output_ms != null && row.first_output_ms !== row.first_token_ms) return t('usage.latencyMixedModalityHint')
    }
    if ((row.first_output_kind === 'tool' || row.first_output_kind === 'reasoning') && row.first_token_ms != null) {
      return t('usage.latencyNonTextFirstHint')
    }
    if (row.first_output_kind === 'text' && row.first_output_ms != null && row.first_token_ms != null && row.first_output_ms !== row.first_token_ms) {
      return t('usage.latencyMixedModalityHint')
    }
    return null
  }

  const infoIcon = (testId: string, kind: 'cost' | 'token' | 'latency', row: AdminUsageLog, latency = false): ReactNode =>
    <div className={latency ? 'group relative' : 'group relative'} data-testid={testId}
      onMouseEnter={event => show(event, row, kind)} onMouseLeave={() => setTooltip(null)}
      onClick={event => { event.stopPropagation(); show(event, row, kind) }}>
      <div className={'flex cursor-help items-center justify-center rounded-full transition-colors ' + (latency
        ? 'h-3.5 w-3.5 surface-inset group-hover:bg-blue-100/25 dark:group-hover:bg-blue-900/50'
        : 'h-4 w-4 bg-gray-100 group-hover:bg-blue-100/25 dark:bg-gray-700 dark:group-hover:bg-blue-900/50')}>
        <Icon name="infoCircle" size="xs" className="text-gray-400 group-hover:text-blue-500 dark:text-gray-500 dark:group-hover:text-blue-400" />
      </div>
    </div>

  const renderCell = (key: string, row: AdminUsageLog): ReactNode => {
    switch (key) {
      case 'user':
        return <div className="text-sm">
          {row.user?.email ? <button
            className="font-medium text-primary-600 underline decoration-dashed underline-offset-2 transition-colors hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300 surface-control"
            onClick={() => onUserClick?.(row.user_id, row.user?.email)} title={t('admin.usage.clickToViewBalance')}>
            {row.user.email}
          </button> : <span className="font-medium text-gray-900 dark:text-white">-</span>}
          {row.user?.deleted_at ? <span className="ml-1 inline-flex items-center rounded px-1 py-px text-[10px] font-medium leading-tight bg-rose-100/[0.15] text-rose-600 ring-1 ring-inset ring-rose-200 dark:bg-rose-500/20 dark:text-rose-400 dark:ring-rose-500/30">
            {t('admin.usage.userDeletedBadge')}
          </span> : null}
          <span className="ml-1 surface-muted">#{row.user_id}</span>
        </div>
      case 'api_key':
        return <span className="text-sm text-gray-900 dark:text-white">{row.api_key?.name || '-'}</span>
      case 'account':
        return <span className="text-sm text-gray-900 dark:text-white">{row.account?.name || '-'}</span>
      case 'model': {
        const chain = row.model_mapping_chain && row.model_mapping_chain.includes('→') ? row.model_mapping_chain.split('→') : null
        return <div className="space-y-0.5 text-xs">
          {chain ? <div className="space-y-0.5">{chain.map((step, index) => <div key={index}
            className={'break-all ' + (index === 0 ? 'font-medium text-gray-900 dark:text-white' : 'surface-muted')}
            style={index > 0 ? { paddingLeft: `${index * 0.75}rem` } : undefined}>
            {index > 0 ? <span className="mr-0.5">↳</span> : null}{step}
          </div>)}</div>
            : row.upstream_model && row.upstream_model !== row.model ? <div className="space-y-0.5">
              <div className="break-all font-medium text-gray-900 dark:text-white">{row.model}</div>
              <div className="break-all surface-muted"><span className="mr-0.5">↳</span>{row.upstream_model}</div>
            </div>
              : <span className="font-medium text-gray-900 dark:text-white">{row.model}</span>}
          {modelMetadata ? <div data-testid="usage-model-metadata" className="usage-model-metadata pt-1 text-[11px] surface-muted">
            <span>{formatReasoningEffort(row.reasoning_effort)}{hasReasoningEffortMapping(row) ? ` ↳ ${formatReasoningEffort(row.upstream_reasoning_effort)}` : ''}</span>
            {row.effective_platform === 'openai' && row.request_fast_enabled === true ? <span
              data-testid="usage-fast-badge"
              className="inline-flex items-center rounded border border-primary-200 bg-primary-50/40 px-1.5 py-px text-[10px] leading-tight text-primary-600 dark:border-primary-700 dark:bg-primary-900/30 dark:text-primary-400">
              {t('usage.fastStateLabel')}
            </span> : null}
          </div> : null}
          {row.completion_status === 'client_disconnected' || row.is_complete === false ? <span
            data-testid="usage-incomplete-badge"
            className="inline-flex w-fit items-center rounded bg-amber-50/[0.15] px-1.5 py-px text-[10px] font-medium text-amber-700 ring-1 ring-inset ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30">
            {row.completion_status === 'client_disconnected' ? t('usage.clientDisconnected') : t('usage.incomplete')}
          </span> : null}
          {row.upstream_model_mismatch === true && row.upstream_response_model ? <div
            className={'break-all pl-3 text-[11px] ' + (isLikelyModelVariant(row) ? 'text-amber-600 dark:text-amber-400' : 'text-orange-600 dark:text-orange-400')}>
            <span className="mr-1">↳ {t('usage.upstreamResponseModel')}:</span>{row.upstream_response_model}
            <span className={'ml-1 inline-flex rounded px-1 py-px text-[10px] font-medium ring-1 ring-inset ' + (isLikelyModelVariant(row)
              ? 'bg-amber-50/[0.15] text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30'
              : 'bg-orange-50/[0.15] text-orange-700 ring-orange-200 dark:bg-orange-500/10 dark:text-orange-300 dark:ring-orange-500/30')}>
              {isLikelyModelVariant(row) ? t('usage.modelVariant') : t('usage.modelMismatch')}
            </span>
          </div> : null}
        </div>
      }
      case 'service_tier':
        return showServiceTier ? <div data-testid="service-tier-cell" className="space-y-0.5 whitespace-nowrap text-xs">
          <div className="text-gray-900 dark:text-white">{t('admin.usage.serviceTierRequest')} {formatRequestedServiceTier(row.requested_service_tier, t)}</div>
          <div className="surface-muted">{t('admin.usage.serviceTierResponse')} {formatResponseServiceTier(row.response_service_tier, t)}</div>
        </div> : null
      case 'outbound':
        return <div data-testid="outbound-cell" className="max-w-[320px] space-y-0.5 break-all text-xs surface-muted">
          <div>{t('admin.usage.inboundEvidence')}: {row.user_agent || '—'}</div>
          {outboundEvidenceLines(row).map((line, index) => <div key={index}>{line}</div>)}
        </div>
      case 'endpoint':
        return <div className="max-w-[320px] space-y-1 text-xs">
          <div className="break-all surface-muted"><span className="font-medium">{t('usage.ingress')}:</span><span>{row.inbound_domain || '—'}</span></div>
          <div className="break-all surface-muted"><span className="font-medium surface-muted">{t('usage.inbound')}:</span><span>{row.inbound_endpoint?.trim() || '-'}</span></div>
          {showUpstreamEndpoint ? <div className="break-all surface-muted"><span className="font-medium surface-muted">{t('usage.upstream')}:</span><span>{row.upstream_endpoint?.trim() || '-'}</span></div> : null}
        </div>
      case 'group':
        return row.group
          ? <span className="inline-flex items-center rounded px-2 py-0.5 text-xs font-medium bg-indigo-100/[0.15] text-indigo-800 dark:bg-indigo-900/25 dark:text-indigo-200">{row.group.name}</span>
          : <span className="text-sm surface-muted">-</span>
      case 'stream':
        return <div className="flex flex-wrap items-center gap-1">
          <span data-testid="request-type-badge" className={'inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ' + getRequestTypeBadgeClass(row)}>
            {getRequestTypeLabel(row)}
          </span>
          {row.native_compaction_v2 ? <span data-testid="native-compaction-badge"
            className="inline-flex items-center rounded bg-teal-100/[0.15] px-2 py-0.5 text-xs font-medium text-teal-800 dark:bg-teal-900/25 dark:text-teal-200">
            {t('usage.nativeCompactionV2')}
          </span> : null}
        </div>
      case 'billing_mode':
        return <span className={'inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ' + getBillingModeBadgeClass(getDisplayBillingMode(row))}>
          {getBillingModeLabel(getDisplayBillingMode(row), t)}
        </span>
      case 'tokens':
        if (isImageUsage(row)) return <div className="flex items-center gap-1.5">
          <svg className="h-4 w-4 text-indigo-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
          <span className="font-medium text-gray-900 dark:text-white">{row.image_count}{t('usage.imageUnit')}</span>
          <span className="surface-muted">({formatImageBillingSize(row, t)})</span>
        </div>
        return <div className="flex items-center gap-1.5">
          <div className="space-y-1 text-sm">
            <div className="flex items-center gap-2">
              <div className="inline-flex items-center gap-1">
                <Icon name="arrowDown" size="sm" className="h-3.5 w-3.5 text-emerald-500" />
                <span className="font-medium text-gray-900 dark:text-white">{textInputTokens(row).toLocaleString()}</span>
                {requestTokenShare(row, textInputTokens(row)) ? <span className="text-[10px] surface-muted">{requestTokenShare(row, textInputTokens(row))}</span> : null}
              </div>
              <div className="inline-flex items-center gap-1">
                <Icon name="arrowUp" size="sm" className="h-3.5 w-3.5 text-violet-500" />
                <span className="font-medium text-gray-900 dark:text-white">{textOutputTokens(row).toLocaleString()}</span>
                {requestTokenShare(row, textOutputTokens(row)) ? <span className="text-[10px] surface-muted">{requestTokenShare(row, textOutputTokens(row))}</span> : null}
              </div>
            </div>
            {row.cache_read_tokens > 0 || row.cache_creation_tokens > 0 ? <div className="flex items-center gap-2">
              {row.cache_read_tokens > 0 ? <div className="inline-flex items-center gap-1">
                <svg className="h-3.5 w-3.5 text-sky-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4" /></svg>
                <span className="font-medium text-sky-600 dark:text-sky-400">{formatCacheTokens(row.cache_read_tokens)}</span>
                {requestTokenShare(row, row.cache_read_tokens) ? <span className="text-[10px] surface-muted">{requestTokenShare(row, row.cache_read_tokens)}</span> : null}
              </div> : null}
              {row.cache_creation_tokens > 0 ? <div className="inline-flex items-center gap-1">
                <svg className="h-3.5 w-3.5 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
                <span className="font-medium text-amber-600 dark:text-amber-400">{formatCacheTokens(row.cache_creation_tokens)}</span>
                {requestTokenShare(row, row.cache_creation_tokens) ? <span className="text-[10px] surface-muted">{requestTokenShare(row, row.cache_creation_tokens)}</span> : null}
                {row.cache_creation_1h_tokens > 0 ? <span className="inline-flex items-center rounded px-1 py-px text-[10px] font-medium leading-tight bg-orange-100/[0.15] text-orange-600 ring-1 ring-inset ring-orange-200 dark:bg-orange-500/20 dark:text-orange-400 dark:ring-orange-500/30">1h</span> : null}
                {(row.cache_creation_12h_tokens ?? 0) > 0 ? <span className="inline-flex items-center rounded px-1 py-px text-[10px] font-medium leading-tight bg-orange-100/[0.15] text-orange-600 ring-1 ring-inset ring-orange-200 dark:bg-orange-500/20 dark:text-orange-400 dark:ring-orange-500/30">12h</span> : null}
                {row.cache_ttl_overridden ? <span title={t('usage.cacheTtlOverriddenHint')} className="inline-flex cursor-help items-center rounded px-1 py-px text-[10px] font-medium leading-tight bg-rose-100/[0.15] text-rose-600 ring-1 ring-inset ring-rose-200 dark:bg-rose-500/20 dark:text-rose-400 dark:ring-rose-500/30">R</span> : null}
              </div> : null}
            </div> : null}
            {hasImageInputTokens(row) ? <div className="flex items-center gap-2"><div className="inline-flex items-center gap-1">
              <svg className="h-3.5 w-3.5 text-fuchsia-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
              <span className="font-medium text-fuchsia-600 dark:text-fuchsia-400">{row.image_input_tokens.toLocaleString()}</span>
              {requestTokenShare(row, row.image_input_tokens) ? <span className="text-[10px] surface-muted">{requestTokenShare(row, row.image_input_tokens)}</span> : null}
            </div></div> : null}
            {hasImageOutputTokens(row) ? <div className="flex items-center gap-2"><div className="inline-flex items-center gap-1">
              <svg className="h-3.5 w-3.5 text-pink-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
              <span className="font-medium text-pink-600 dark:text-pink-400">{row.image_output_tokens.toLocaleString()}</span>
              {requestTokenShare(row, row.image_output_tokens) ? <span className="text-[10px] surface-muted">{requestTokenShare(row, row.image_output_tokens)}</span> : null}
            </div></div> : null}
          </div>
          {infoIcon('token-details-trigger', 'token', row)}
        </div>
      case 'cost':
        return <div className="text-sm">
          <div className="flex items-center gap-1.5">
            <span className="font-medium text-green-600 dark:text-green-400">{usageMoney(row.actual_cost)}</span>
            {row.long_context_billing_applied ? <span data-testid="long-context-billing-marker" title={t('admin.usage.longContextPricingTooltip')}
              className="inline-flex items-center rounded px-1 py-px text-[10px] font-semibold leading-tight bg-amber-100/[0.15] text-amber-700 ring-1 ring-inset ring-amber-200 dark:bg-amber-500/20 dark:text-amber-300 dark:ring-amber-500/30">
              {t('admin.usage.longContext')}
            </span> : null}
            {infoIcon('cost-details-trigger', 'cost', row)}
          </div>
          {showAccountBilling && row.account_rate_multiplier != null ? <div className="mt-0.5 text-[11px] text-orange-500 dark:text-orange-400">
            A ${accountBilled(row).toFixed(6)}
          </div> : null}
        </div>
      case 'latency':
        return <div className="flex items-stretch gap-2">
          <span data-testid="latency-bar" className={'w-1 shrink-0 rounded-full ' + latencyBarClasses(row)} aria-hidden="true" />
          <div className="grid grid-cols-[max-content_max-content] items-baseline gap-x-2 gap-y-0.5 text-xs">
            <span className="inline-flex items-center gap-1 surface-muted">
              {t('usage.latencyFirstByte')}
              {hasLatencyDetails(row) ? <div data-testid="latency-details-trigger" className="group relative" tabIndex={0} role="button"
                aria-label={t('usage.latencyDetails')} onFocus={event => show(event, row, 'latency')} onBlur={() => setTooltip(null)}
                onKeyDown={event => {
                  if (event.key === 'Enter') { event.preventDefault(); show(event, row, 'latency') }
                  if (event.key === 'Escape') setTooltip(null)
                }}
                onClick={event => show(event, row, 'latency')} onMouseEnter={event => show(event, row, 'latency')} onMouseLeave={() => setTooltip(null)}>
                <div className="flex h-3.5 w-3.5 cursor-help items-center justify-center rounded-full surface-inset transition-colors group-hover:bg-blue-100/25 dark:group-hover:bg-blue-900/50">
                  <Icon name="infoCircle" size="xs" className="text-gray-400 group-hover:text-blue-500 dark:text-gray-500 dark:group-hover:text-blue-400" />
                </div>
              </div> : null}
            </span>
            {firstByteMs(row) != null ? <span data-testid="first-latency-value" className={'font-medium tabular-nums ' + primaryFirstByteTextClass(row)}>{formatFirstByteDuration(firstByteMs(row))}</span>
              : <span data-testid="first-latency-value" className="surface-muted">-</span>}
            <span className="surface-muted">{t('usage.latencyDuration')}</span>
            <span data-testid="latency-duration" className={'font-medium tabular-nums ' + durationTextClass(row)}>{formatDuration(row.duration_ms)}</span>
            <span className="cursor-help surface-muted">{t('usage.latencyTps')}</span>
            <span data-testid="latency-tps" className={'cursor-help whitespace-nowrap font-medium tabular-nums ' + (averageTps(row) == null ? 'surface-muted' : 'text-cyan-600 dark:text-cyan-400')}>{formatTpsDisplay(averageTps(row))}</span>
          </div>
        </div>
      case 'created_at':
        return <span className="text-sm surface-muted">{formatDateTime(row.created_at)}</span>
      case 'request_id': {
        const requestId = row.request_id
        return requestId ? <div className="space-y-1">
          <div className="flex max-w-[160px] items-center gap-1.5">
            <span className="truncate font-mono text-xs surface-muted" title={requestId}>{requestId}</span>
            <button type="button"
              className={'shrink-0 rounded p-0.5 transition-colors hover:surface-hover hover:text-gray-600 dark:hover:text-gray-300 surface-control surface-muted ' + (copied?.field === 'request_id' && copied.value === requestId ? 'text-green-500 hover:text-green-500' : '')}
              title={copied?.field === 'request_id' && copied.value === requestId ? t('keys.copied') : t('keys.copyToClipboard')}
              onClick={() => void copyValue('request_id', requestId)}>
              <Icon name={copied?.field === 'request_id' && copied.value === requestId ? 'check' : 'copy'} size="sm" className="h-3.5 w-3.5" />
            </button>
          </div>
          {copyError?.field === 'request_id' && copyError.value === requestId ? <span role="alert" className="block text-[11px] text-red-600 dark:text-red-400">{t('common.copyFailed')}</span> : null}
        </div> : <span className="text-sm surface-muted">-</span>
      }
      case 'session_id':
        return row.session_id ? <span data-testid="usage-session-id" className="block max-w-[320px] truncate font-mono text-sm surface-muted" title={row.session_id}>{row.session_id}</span>
          : <span className="text-sm surface-muted">-</span>
      case 'ip_address':
        return row.ip_address ? <div><span className="text-sm font-mono surface-muted">{row.ip_address}</span><IpGeoCell ip={row.ip_address} /></div>
          : <span className="text-sm surface-muted">-</span>
      case 'user_agent': {
        const userAgent = row.user_agent
        return userAgent ? <div className="space-y-1">
          <div className="flex max-w-[320px] items-center gap-1.5">
            <span className="truncate text-sm surface-muted" title={userAgent}>{userAgent}</span>
            <button type="button"
              className={'shrink-0 rounded p-0.5 transition-colors hover:surface-hover hover:text-gray-600 dark:hover:text-gray-300 surface-control surface-muted ' + (copied?.field === 'user_agent' && copied.value === userAgent ? 'text-green-500 hover:text-green-500' : '')}
              title={copied?.field === 'user_agent' && copied.value === userAgent ? t('keys.copied') : t('keys.copyToClipboard')}
              onClick={() => void copyValue('user_agent', userAgent)}>
              <Icon name={copied?.field === 'user_agent' && copied.value === userAgent ? 'check' : 'copy'} size="sm" className="h-3.5 w-3.5" />
            </button>
          </div>
          {copyError?.field === 'user_agent' && copyError.value === userAgent ? <span role="alert" className="block text-[11px] text-red-600 dark:text-red-400">{t('common.copyFailed')}</span> : null}
        </div> : <span className="text-sm surface-muted">-</span>
      }
      default:
        return <span className="text-sm surface-muted">-</span>
    }
  }

  const identityColumns = new Set(['user', 'api_key', 'account'])
  const availableColumns: DataColumn<AdminUsageLog>[] = columns.map((column, index) => ({
    key: column.key,
    label: column.label,
    sortable: column.sortable,
    sticky: column.sticky ?? (index === 0 || identityColumns.has(column.key) ? 'left' : false),
    render: (row) => renderCell(column.key, row),
  }))

  const tip = tooltip ? <Portal>
    <div ref={tooltipRef} className="pointer-events-none fixed z-[9999]" style={{ left: tooltipPosition.left, top: tooltipPosition.top }}>
      <div className="whitespace-nowrap rounded-lg border border-[var(--surface-edge)] surface-panel px-3 py-2.5 text-xs tabular-nums shadow-xl"
        style={tooltipPosition.mobile ? { whiteSpace: 'normal', maxWidth: 'calc(100vw - 24px)' } : undefined}>
        {tooltip.kind === 'cost' ? <div className="space-y-1.5">
          <div className="mb-2 border-b border-[var(--surface-edge)] pb-1.5">
            <div className="text-xs font-semibold surface-muted mb-1">{t('usage.costDetails')}</div>
            {tooltip.row.input_cost > 0 ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('admin.usage.inputCost')}</span><span className="font-medium text-[var(--surface-text)]">${tooltip.row.input_cost.toFixed(8)}</span></div> : null}
            {hasImageInputCost(tooltip.row) ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.imageInputCost')}</span><span className="font-medium text-fuchsia-300">${(tooltip.row.image_input_cost ?? 0).toFixed(8)}</span></div> : null}
            {tooltip.row.output_cost > 0 ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('admin.usage.outputCost')}</span><span className="font-medium text-[var(--surface-text)]">${tooltip.row.output_cost.toFixed(8)}</span></div> : null}
            {hasImageOutputCost(tooltip.row) ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.imageOutputCost')}</span><span className="font-medium text-pink-300">${(tooltip.row.image_output_cost ?? 0).toFixed(8)}</span></div> : null}
            {!isImageUsage(tooltip.row) && (!tooltip.row.billing_mode || tooltip.row.billing_mode === BILLING_MODE_TOKEN) ? <>
              {textInputTokens(tooltip.row) > 0 ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.inputTokenPrice')}</span><span className="font-medium text-sky-300">{formatTokenPricePerMillion(tooltip.row.input_cost, textInputTokens(tooltip.row))} {t('usage.perMillionTokens')}</span></div> : null}
              {hasImageInputTokens(tooltip.row) ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.imageInputTokenPrice')}</span><span className="font-medium text-fuchsia-300">{formatTokenPricePerMillion(tooltip.row.image_input_cost ?? 0, tooltip.row.image_input_tokens)} {t('usage.perMillionTokens')}</span></div> : null}
              {tooltip.row.output_cost > 0 && textOutputTokens(tooltip.row) > 0 ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.outputTokenPrice')}</span><span className="font-medium text-violet-300">{formatTokenPricePerMillion(tooltip.row.output_cost, textOutputTokens(tooltip.row))} {t('usage.perMillionTokens')}</span></div> : null}
              {hasImageOutputTokens(tooltip.row) ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.imageOutputTokenPrice')}</span><span className="font-medium text-pink-300">{formatTokenPricePerMillion(tooltip.row.image_output_cost ?? 0, tooltip.row.image_output_tokens)} {t('usage.perMillionTokens')}</span></div> : null}
            </> : isImageUsage(tooltip.row) ? <>
              <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.imageCount')}</span><span className="font-medium text-[var(--surface-text)]">{tooltip.row.image_count}{t('usage.imageUnit')}</span></div>
              <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.imageBillingSize')}</span><span className="font-medium text-[var(--surface-text)]">{formatImageBillingSize(tooltip.row, t)}</span></div>
              <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.imageSizeSource')}</span><span className="font-medium text-[var(--surface-text)]">{formatImageSizeSource(tooltip.row, t)}</span></div>
              <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.imageInputSize')}</span><span className="font-medium text-[var(--surface-text)]">{formatImageInputSize(tooltip.row, t)}</span></div>
              <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.imageOutputSize')}</span><span className="font-medium text-[var(--surface-text)]">{formatImageOutputSize(tooltip.row, t)}</span></div>
              {formatImageSizeBreakdown(tooltip.row) ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.imageSizeBreakdown')}</span><span className="font-medium text-[var(--surface-text)]">{formatImageSizeBreakdown(tooltip.row)}</span></div> : null}
              <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.imageUnitPrice')}</span><span className="font-medium text-sky-300">${imageUnitPrice(tooltip.row).toFixed(8)}</span></div>
              <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.imageTotalPrice')}</span><span className="font-medium text-[var(--surface-text)]">${tooltip.row.total_cost?.toFixed(8) || '0.00000000'}</span></div>
            </> : <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.unitPrice')}</span><span className="font-medium text-sky-300">${tooltip.row.total_cost?.toFixed(8) || '0.00000000'}</span></div>}
            {tooltip.row.cache_creation_cost > 0 ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('admin.usage.cacheCreationCost')}</span><span className="font-medium text-[var(--surface-text)]">${tooltip.row.cache_creation_cost.toFixed(8)}</span></div> : null}
            {tooltip.row.cache_read_cost > 0 ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('admin.usage.cacheReadCost')}</span><span className="font-medium text-[var(--surface-text)]">${tooltip.row.cache_read_cost.toFixed(8)}</span></div> : null}
          </div>
          <div data-testid="billing-service-tier" className="flex items-center justify-between gap-6"><span className="surface-muted">{t('usage.serviceTier')}</span><span className="font-semibold text-cyan-300">{getUsageServiceTierLabel(tooltip.row.service_tier, t)}</span></div>
          <div className="flex items-center justify-between gap-6"><span className="surface-muted">{t('usage.rate')}</span><span className="font-semibold text-blue-400">{formatMultiplier(tooltip.row.rate_multiplier ?? 1)}x</span></div>
          <div className="flex items-center justify-between gap-6"><span className="surface-muted">{t('usage.original')}</span><span className="font-medium text-[var(--surface-text)]">${tooltip.row.total_cost?.toFixed(8) || '0.00000000'}</span></div>
          <div className="flex items-center justify-between gap-6"><span className="surface-muted">{t('usage.userBilled')}</span><span className="font-semibold text-green-400">${tooltip.row.actual_cost?.toFixed(8) || '0.00000000'}</span></div>
          {showAccountBilling ? <>
            <div className="flex items-center justify-between gap-6 border-t border-[var(--surface-edge)] pt-1.5"><span className="surface-muted">{t('usage.accountMultiplier')}</span><span className="font-semibold text-blue-400">{formatMultiplier(tooltip.row.account_rate_multiplier ?? 1)}x</span></div>
            <div className="flex items-center justify-between gap-6"><span className="surface-muted">{t('usage.accountBilled')}</span><span className="font-semibold text-green-400">${accountBilled(tooltip.row).toFixed(8)}</span></div>
          </> : null}
        </div> : tooltip.kind === 'token' ? <div className="space-y-1.5">
          <div>
            <div className="text-xs font-semibold surface-muted mb-1">{t('usage.tokenDetails')}</div>
            {tooltip.row.input_tokens > 0 && !hasImageInputTokens(tooltip.row) ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('admin.usage.inputTokens')}</span><span className="font-medium text-[var(--surface-text)]">{tooltip.row.input_tokens.toLocaleString()} {requestTokenShare(tooltip.row, tooltip.row.input_tokens) ? <span className="surface-muted">({requestTokenShare(tooltip.row, tooltip.row.input_tokens)})</span> : null}</span></div> : null}
            {hasImageInputTokens(tooltip.row) && textInputTokens(tooltip.row) > 0 ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('admin.usage.inputTokens')}</span><span className="font-medium text-[var(--surface-text)]">{textInputTokens(tooltip.row).toLocaleString()} {requestTokenShare(tooltip.row, textInputTokens(tooltip.row)) ? <span className="surface-muted">({requestTokenShare(tooltip.row, textInputTokens(tooltip.row))})</span> : null}</span></div> : null}
            {hasImageInputTokens(tooltip.row) ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.imageInputTokens')}</span><span className="font-medium text-fuchsia-300">{tooltip.row.image_input_tokens.toLocaleString()} {requestTokenShare(tooltip.row, tooltip.row.image_input_tokens) ? <span className="surface-muted">({requestTokenShare(tooltip.row, tooltip.row.image_input_tokens)})</span> : null}</span></div> : null}
            {tooltip.row.output_tokens > 0 && !hasImageOutputTokens(tooltip.row) ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('admin.usage.outputTokens')}</span><span className="font-medium text-[var(--surface-text)]">{tooltip.row.output_tokens.toLocaleString()} {requestTokenShare(tooltip.row, tooltip.row.output_tokens) ? <span className="surface-muted">({requestTokenShare(tooltip.row, tooltip.row.output_tokens)})</span> : null}</span></div> : null}
            {hasImageOutputTokens(tooltip.row) && textOutputTokens(tooltip.row) > 0 ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('admin.usage.outputTokens')}</span><span className="font-medium text-[var(--surface-text)]">{textOutputTokens(tooltip.row).toLocaleString()} {requestTokenShare(tooltip.row, textOutputTokens(tooltip.row)) ? <span className="surface-muted">({requestTokenShare(tooltip.row, textOutputTokens(tooltip.row))})</span> : null}</span></div> : null}
            {hasImageOutputTokens(tooltip.row) ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.imageOutputTokens')}</span><span className="font-medium text-pink-300">{tooltip.row.output_tokens.toLocaleString()} {requestTokenShare(tooltip.row, tooltip.row.output_tokens) ? <span className="surface-muted">({requestTokenShare(tooltip.row, tooltip.row.output_tokens)})</span> : null}</span></div> : null}
            {tooltip.row.cache_creation_tokens > 0 ? tooltip.row.cache_creation_5m_tokens > 0 || tooltip.row.cache_creation_1h_tokens > 0 || (tooltip.row.cache_creation_30m_tokens ?? 0) > 0 || (tooltip.row.cache_creation_12h_tokens ?? 0) > 0 ? <>
              {tooltip.row.cache_creation_5m_tokens > 0 ? <div className="flex items-center justify-between gap-4">
                <span className="flex items-center gap-1.5 surface-muted">{t('admin.usage.cacheCreation5mTokens')}<span className="inline-flex items-center rounded px-1 py-px text-[10px] font-medium leading-tight bg-amber-500/20 text-amber-400 ring-1 ring-inset ring-amber-500/30">5m</span></span>
                <span className="font-medium text-[var(--surface-text)]">{tooltip.row.cache_creation_5m_tokens.toLocaleString()} {formatTokenShare(tooltip.row.cache_creation_5m_tokens, tooltip.row.cache_creation_tokens) ? <span className="surface-muted">({formatTokenShare(tooltip.row.cache_creation_5m_tokens, tooltip.row.cache_creation_tokens)})</span> : null}</span>
              </div> : null}
              {tooltip.row.cache_creation_1h_tokens > 0 ? <div className="flex items-center justify-between gap-4">
                <span className="flex items-center gap-1.5 surface-muted">{t('admin.usage.cacheCreation1hTokens')}<span className="inline-flex items-center rounded px-1 py-px text-[10px] font-medium leading-tight bg-orange-500/20 text-orange-400 ring-1 ring-inset ring-orange-500/30">1h</span></span>
                <span className="font-medium text-[var(--surface-text)]">{tooltip.row.cache_creation_1h_tokens.toLocaleString()} {formatTokenShare(tooltip.row.cache_creation_1h_tokens, tooltip.row.cache_creation_tokens) ? <span className="surface-muted">({formatTokenShare(tooltip.row.cache_creation_1h_tokens, tooltip.row.cache_creation_tokens)})</span> : null}</span>
              </div> : null}
              {[
                { ttl: '30m', tokens: tooltip.row.cache_creation_30m_tokens ?? 0 },
                { ttl: '12h', tokens: tooltip.row.cache_creation_12h_tokens ?? 0 },
              ].filter(bucket => bucket.tokens > 0).map(bucket => <div key={bucket.ttl} className="flex items-center justify-between gap-4">
                <span className="flex items-center gap-1.5 surface-muted">{t('admin.usage.cacheCreationTokens')}<span className="inline-flex items-center rounded px-1 py-px text-[10px] font-medium leading-tight bg-amber-500/20 text-amber-400 ring-1 ring-inset ring-amber-500/30">{bucket.ttl}</span></span>
                <span className="font-medium text-[var(--surface-text)]">{bucket.tokens.toLocaleString()}</span>
              </div>)}
            </> : <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('admin.usage.cacheCreationTokens')}</span><span className="font-medium text-[var(--surface-text)]">{tooltip.row.cache_creation_tokens.toLocaleString()} {requestTokenShare(tooltip.row, tooltip.row.cache_creation_tokens) ? <span className="surface-muted">({requestTokenShare(tooltip.row, tooltip.row.cache_creation_tokens)})</span> : null}</span></div> : null}
            {tooltip.row.cache_ttl_overridden ? <div className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 surface-muted">{t('usage.cacheTtlOverriddenLabel')}<span className="inline-flex items-center rounded px-1 py-px text-[10px] font-medium leading-tight bg-rose-500/20 text-rose-400 ring-1 ring-inset ring-rose-500/30">R-{tooltip.row.cache_creation_1h_tokens > 0 ? '1H' : '5m'}</span></span>
              <span className="font-medium text-rose-400">{tooltip.row.cache_creation_1h_tokens > 0 ? t('usage.cacheTtlOverridden1h') : t('usage.cacheTtlOverridden5m')}</span>
            </div> : null}
            {tooltip.row.cache_read_tokens > 0 ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('admin.usage.cacheReadTokens')}</span><span className="font-medium text-[var(--surface-text)]">{tooltip.row.cache_read_tokens.toLocaleString()} {requestTokenShare(tooltip.row, tooltip.row.cache_read_tokens) ? <span className="surface-muted">({requestTokenShare(tooltip.row, tooltip.row.cache_read_tokens)})</span> : null}</span></div> : null}
          </div>
          <div className="flex items-center justify-between gap-6 border-t border-[var(--surface-edge)] pt-1.5">
            <span className="surface-muted">{t('usage.totalTokens')}</span>
            <span className="font-semibold text-blue-400">{requestTokenTotal(tooltip.row).toLocaleString()}</span>
          </div>
        </div> : <div className="space-y-1.5" data-testid="latency-details-tooltip">
          <div className="text-xs font-semibold surface-muted mb-1">{t('usage.latencyDetails')}</div>
          <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.latencyFirstByte')}</span><span data-testid="detail-first-byte" className="font-medium text-[var(--surface-text)]">{formatFirstByteDuration(firstByteMs(tooltip.row))}</span></div>
          {firstByteMs(tooltip.row) == null ? <p className="text-[11px] surface-muted">{t('usage.latencyFirstByteUnavailable')}</p> : null}
          {tooltip.row.first_output_kind ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.latencyFirstOutputKind')}</span><span className="font-medium text-[var(--surface-text)]">{firstOutputModalityLabel(tooltip.row, 'kind')}</span></div> : null}
          {latencyDetailFirstOutputMs(tooltip.row) != null ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{firstOutputModalityLabel(tooltip.row, 'timing')}</span><span className="font-medium text-[var(--surface-text)]">{formatDuration(latencyDetailFirstOutputMs(tooltip.row))}</span></div> : null}
          <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.latencyFirstToken')}</span><span className="font-medium text-[var(--surface-text)]">{formatDuration(strictFirstTokenMs(tooltip.row))}</span></div>
          <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.latencyLastToken')}</span><span className="font-medium text-[var(--surface-text)]">{formatDuration(strictFirstTokenMs(tooltip.row) == null ? null : tooltip.row.last_token_ms)}</span></div>
          {tooltip.row.duration_ms != null ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.latencyDuration')}</span><span className="font-medium text-[var(--surface-text)]">{formatDuration(tooltip.row.duration_ms)}</span></div> : null}
          {averageTps(tooltip.row) != null ? <div className="flex items-center justify-between gap-4"><span className="surface-muted">{t('usage.latencyTps')}</span><span className="font-medium text-cyan-300">{formatTpsDisplay(averageTps(tooltip.row))}</span></div> : null}
          {tpsNote(tooltip.row) ? <div data-testid="latency-tps-note" className="border-t border-[var(--surface-edge)] pt-1.5 text-[11px] leading-relaxed surface-muted">{t(tpsNote(tooltip.row)!)}</div> : null}
          {latencyTooltipNote(tooltip.row) ? <div className="border-t border-[var(--surface-edge)] pt-1.5 text-[11px] leading-relaxed surface-muted">{latencyTooltipNote(tooltip.row)}</div> : null}
        </div>}
        {tooltipPosition.placement === 'right' ? <div className="absolute right-full top-1/2 h-0 w-0 -translate-y-1/2 border-b-[6px] border-r-[6px] border-t-[6px] border-b-transparent border-r-gray-900 border-t-transparent dark:border-r-gray-800" />
          : tooltipPosition.placement === 'left' ? <div className="absolute left-full top-1/2 h-0 w-0 -translate-y-1/2 border-b-[6px] border-l-[6px] border-t-[6px] border-b-transparent border-l-gray-900 border-t-transparent dark:border-l-gray-800" /> : null}
      </div>
    </div>
  </Portal> : null

  return <>
    <div className={'card overflow-hidden' + (workspace ? ' workspace-table-card workspace-shell' : '')}>
      <div className={'min-w-0' + (workspace ? ' workspace-body gap-0!' : '')}>
        <DataTable<AdminUsageLog>
          className={workspace ? 'workspace-table-viewport' : undefined}
          columns={availableColumns}
          data={data}
          loading={loading}
          serverSideSort={serverSideSort}
          defaultSortKey={defaultSortKey}
          defaultSortOrder={defaultSortOrder}
          onSortChange={onSort}
          emptyState={<EmptyState size="sm" title={t('common.noData')} description={t('usage.noRecords')} />}
        />
      </div>
    </div>
    {tip}
  </>
}

export default UsageTable
