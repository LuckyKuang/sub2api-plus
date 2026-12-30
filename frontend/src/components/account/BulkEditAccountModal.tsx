/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/stores/app'
import { cls } from '@/utils/classNames'
import { adminAPI } from '@/api/admin'
import type {
  Proxy as ProxyConfig,
  AdminGroup,
  AccountPlatform,
  AccountType,
  OpenAICompactMode,
  OpenAIEndpointCapability,
  OpenAIResponsesMode
} from '@/types'
import {
  buildModelMappingObject as buildModelMappingPayload,
  getPresetMappingsByPlatform
} from '@/hooks/useModelWhitelist'
import {
  buildHeaderOverridesObject,
  isHeaderOverrideCapable,
  validateHeaderOverrideRows,
  HEADER_OVERRIDE_ENABLED_CREDENTIAL_KEY,
  HEADER_OVERRIDES_CREDENTIAL_KEY,
  type HeaderOverrideRow
} from '@/components/account/credentialsBuilder'
import {
  OPENAI_IMAGE_SIZE_TIERS,
  OPENAI_IMAGE_SIZE_TIERS_EXTRA_KEY,
  openAIImageSizeTiersPayload,
  type OpenAIImageSizeTier
} from '@/components/account/openaiImageSizeTiers'
import { OPENAI_IGNORE_DEFAULT_SERVICE_TIER_DOWNGRADE_EXTRA_KEY } from '@/components/account/openaiServiceTierBilling'
import {
  OPENAI_WS_MODE_CTX_POOL,
  OPENAI_WS_MODE_OFF,
  OPENAI_WS_MODE_PASSTHROUGH,
  OPENAI_WS_MODE_HTTP_BRIDGE,
  isOpenAIWSModeEnabled,
  resolveOpenAIWSModeHintKey
} from '@/utils/openaiWsMode'
import {
  normalizeNonNegativeNumberOnBlur,
  normalizePositiveIntOnBlur,
  resolveNonNegativeNumberInput,
  resolveOptionalPositiveIntInput,
  resolvePositiveIntInput,
  type NumericInputValue
} from '@/utils/numberInput'
import type { OpenAIWSMode } from '@/utils/openaiWsMode'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Toggle } from '@/components/common/Toggle'
import OpenAIImageSizeTiersField from '@/components/account/OpenAIImageSizeTiersField'
import GrokBaseUrlPresets from '@/components/account/GrokBaseUrlPresets'
import ModelWhitelistSelector from '@/components/account/ModelWhitelistSelector'
import { Icon } from '@/components/common/Icon'
import HeaderOverrideEditor from '@/components/account/HeaderOverrideEditor'
import ProxySelector from '@/components/common/ProxySelector'
import { Select } from '@/components/common/Select'
import { GroupSelector } from '@/components/common/GroupSelector'
import { ConfirmDialog } from '@/components/common/overlay'

interface ModelMapping {
  from: string
  to: string
}

type CodexFingerprintMode = 'off' | 'device' | 'session' | 'full'

interface Props {
  show: boolean
  accountIds: number[]
  selectedPlatforms: AccountPlatform[]
  selectedTypes: AccountType[]
  target?: {
    mode: 'selected' | 'filtered'
    filters?: Record<string, unknown>
    previewCount?: number
    selectedPlatforms?: AccountPlatform[]
    selectedTypes?: AccountType[]
  }
  proxies: ProxyConfig[]
  groups: AdminGroup[]

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

interface FormState {
  enableBaseUrl: boolean
  enableModelRestriction: boolean
  enableCustomErrorCodes: boolean
  enableInterceptWarmup: boolean
  enableHeaderOverride: boolean
  enableProxy: boolean
  enableConcurrency: boolean
  enableLoadFactor: boolean
  enablePriority: boolean
  enableRateMultiplier: boolean
  enableStatus: boolean
  enableGroups: boolean
  enableOpenAIPassthrough: boolean
  enableOpenAIPassthroughModelFilter: boolean
  enableOpenAIFlattenNamespaces: boolean
  enableOpenAILongContextBilling: boolean
  enableOpenAIIgnoreDefaultServiceTierDowngrade: boolean
  enableOpenAIImageSizeTiers: boolean
  enableOpenAIEndpointCapabilities: boolean
  enableOpenAIResponsesMode: boolean
  enableOpenAIWSMode: boolean
  enableOpenAIAPIKeyWSMode: boolean
  enableCodexCLIOnly: boolean
  enableCodexFingerprintMode: boolean
  enableOpenAICompactMode: boolean
  enableOpenAICompactModelMapping: boolean
  enableRpmLimit: boolean
  submitting: boolean
  showMixedChannelWarning: boolean
  mixedChannelWarningMessage: string
  pendingUpdatesForConfirm: Record<string, unknown> | null
  baseUrl: string
  modelRestrictionMode: 'whitelist' | 'mapping'
  allowedModels: string[]
  modelMappings: ModelMapping[]
  selectedErrorCodes: number[]
  customErrorCodeInput: number | null
  interceptWarmupRequests: boolean
  headerOverrideEnabled: boolean
  headerOverrideRows: HeaderOverrideRow[]
  proxyId: number | null
  concurrency: NumericInputValue
  loadFactor: NumericInputValue
  priority: NumericInputValue
  rateMultiplier: NumericInputValue
  status: 'active' | 'inactive'
  groupIds: number[]
  openaiPassthroughEnabled: boolean
  openaiPassthroughModelFilterEnabled: boolean
  openaiFlattenNamespacesEnabled: boolean
  openAILongContextBillingEnabled: boolean
  openAIIgnoreDefaultServiceTierDowngradeEnabled: boolean
  openAIImageSizeTiers: OpenAIImageSizeTier[]
  openAIEndpointCapabilities: OpenAIEndpointCapability[]
  openAIResponsesMode: OpenAIResponsesMode
  openaiOAuthResponsesWebSocketV2Mode: OpenAIWSMode
  openaiAPIKeyResponsesWebSocketV2Mode: OpenAIWSMode
  codexCLIOnlyEnabled: boolean
  codexFingerprintMode: CodexFingerprintMode
  openAICompactMode: OpenAICompactMode
  openAICompactModelMappings: ModelMapping[]
  rpmLimitEnabled: boolean
  bulkBaseRpm: number | null
  bulkRpmStrategy: 'tiered' | 'sticky_exempt'
  bulkRpmStickyBuffer: number | null
  userMsgQueueMode: string | null
  mixedChannelConfirmed: boolean
}

const commonErrorCodes = [
  { value: 401, label: 'Unauthorized' },
  { value: 403, label: 'Forbidden' },
  { value: 429, label: 'Rate Limit' },
  { value: 500, label: 'Server Error' },
  { value: 502, label: 'Bad Gateway' },
  { value: 503, label: 'Unavailable' },
  { value: 529, label: 'Overloaded' }
]

function createInitialForm(): FormState {
  return {
    enableBaseUrl: false,
    enableModelRestriction: false,
    enableCustomErrorCodes: false,
    enableInterceptWarmup: false,
    enableHeaderOverride: false,
    enableProxy: false,
    enableConcurrency: false,
    enableLoadFactor: false,
    enablePriority: false,
    enableRateMultiplier: false,
    enableStatus: false,
    enableGroups: false,
    enableOpenAIPassthrough: false,
    enableOpenAIPassthroughModelFilter: false,
    enableOpenAIFlattenNamespaces: false,
    enableOpenAILongContextBilling: false,
    enableOpenAIIgnoreDefaultServiceTierDowngrade: false,
    enableOpenAIImageSizeTiers: false,
    enableOpenAIEndpointCapabilities: false,
    enableOpenAIResponsesMode: false,
    enableOpenAIWSMode: false,
    enableOpenAIAPIKeyWSMode: false,
    enableCodexCLIOnly: false,
    enableCodexFingerprintMode: false,
    enableOpenAICompactMode: false,
    enableOpenAICompactModelMapping: false,
    enableRpmLimit: false,
    submitting: false,
    showMixedChannelWarning: false,
    mixedChannelWarningMessage: '',
    pendingUpdatesForConfirm: null,
    baseUrl: '',
    modelRestrictionMode: 'whitelist',
    allowedModels: [],
    modelMappings: [],
    selectedErrorCodes: [],
    customErrorCodeInput: null,
    interceptWarmupRequests: false,
    headerOverrideEnabled: false,
    headerOverrideRows: [],
    proxyId: null,
    concurrency: null,
    loadFactor: null,
    priority: null,
    rateMultiplier: null,
    status: 'active',
    groupIds: [],
    openaiPassthroughEnabled: false,
    openaiPassthroughModelFilterEnabled: false,
    openaiFlattenNamespacesEnabled: false,
    openAILongContextBillingEnabled: false,
    openAIIgnoreDefaultServiceTierDowngradeEnabled: false,
    openAIImageSizeTiers: [...OPENAI_IMAGE_SIZE_TIERS],
    openAIEndpointCapabilities: ['chat_completions', 'embeddings'],
    openAIResponsesMode: 'auto',
    openaiOAuthResponsesWebSocketV2Mode: OPENAI_WS_MODE_OFF,
    openaiAPIKeyResponsesWebSocketV2Mode: OPENAI_WS_MODE_OFF,
    codexCLIOnlyEnabled: false,
    codexFingerprintMode: 'device',
    openAICompactMode: 'auto',
    openAICompactModelMappings: [],
    rpmLimitEnabled: false,
    bulkBaseRpm: null,
    bulkRpmStrategy: 'tiered',
    bulkRpmStickyBuffer: null,
    userMsgQueueMode: null,
    mixedChannelConfirmed: false
  }
}

function normalizeOpenAIEndpointCapabilities(values: OpenAIEndpointCapability[]) {
  const allowed: OpenAIEndpointCapability[] = ['chat_completions', 'embeddings', 'seedance']
  const selected = allowed.filter((value) => values.includes(value))
  return selected.length > 0 ? selected : ['chat_completions', 'embeddings'] as OpenAIEndpointCapability[]
}

export default function BulkEditAccountModal(props: Props) {
  const { t } = useTranslation()
  const [form, setForm] = useState<FormState>(createInitialForm)
  const formRef = useRef(form)
  formRef.current = form
  const update = (patch: Partial<FormState>) => {
    const next = { ...formRef.current, ...patch }
    formRef.current = next
    setForm(next)
  }
  const emit = (event: string, ...args: any[]) => {
    const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]
    if (typeof handler === 'function') handler(...args)
  }

  // Platform awareness
  const targetMode = props.target?.mode ?? 'selected'
  const targetPreviewCount = props.target?.previewCount ?? props.accountIds.length
  const targetSelectedPlatforms = props.target?.selectedPlatforms ?? props.selectedPlatforms
  const targetSelectedTypes = props.target?.selectedTypes ?? props.selectedTypes
  // Grok 快捷端点仅在所选账号全部为 grok 平台时展示（其他平台不显示）
  const allTargetsGrok =
    targetSelectedPlatforms.length > 0 &&
    targetSelectedPlatforms.every((p) => p === 'grok')
  const isMixedPlatform = targetSelectedPlatforms.length > 1

  const allOpenAIPassthroughCapable =
    targetSelectedPlatforms.length === 1 &&
    targetSelectedPlatforms[0] === 'openai' &&
    targetSelectedTypes.length > 0 &&
    targetSelectedTypes.every(t => t === 'oauth' || t === 'setup-token' || t === 'apikey')

  const allOpenAIOAuth =
    targetSelectedPlatforms.length === 1 &&
    targetSelectedPlatforms[0] === 'openai' &&
    targetSelectedTypes.length > 0 &&
    targetSelectedTypes.every(t => t === 'oauth' || t === 'setup-token')

  // 严格 OAuth（不含 setup-token）：仅真实 OAuth 账号可使用的控制项。
  const allOpenAIOAuthOnly =
    targetSelectedPlatforms.length === 1 &&
    targetSelectedPlatforms[0] === 'openai' &&
    targetSelectedTypes.length > 0 &&
    targetSelectedTypes.every(t => t === 'oauth')

  const allOpenAIAPIKey =
    targetSelectedPlatforms.length === 1 &&
    targetSelectedPlatforms[0] === 'openai' &&
    targetSelectedTypes.length > 0 &&
    targetSelectedTypes.every(t => t === 'apikey')

  // 是否全部为支持请求头覆写的平台/账号类型
  // 所选平台 × 所选类型的全组合均需具备覆写资格（实际选中账号是该组合的子集，
  // 按交叉积判定偏保守但绝不放行不合资格的账号）
  const allHeaderOverrideCapable =
    targetSelectedPlatforms.length > 0 &&
    targetSelectedTypes.length > 0 &&
    targetSelectedPlatforms.every(p =>
      targetSelectedTypes.every(ty => isHeaderOverrideCapable(p, ty))
    )

  // 是否全部为 Anthropic OAuth/SetupToken（RPM 配置仅在此条件下显示）
  const allAnthropicOAuthOrSetupToken =
    targetSelectedPlatforms.length === 1 &&
    targetSelectedPlatforms[0] === 'anthropic' &&
    targetSelectedTypes.every(t => t === 'oauth' || t === 'setup-token')

  const filteredPresets = (() => {
    if (targetSelectedPlatforms.length === 0) return []

    const dedupedPresets = new Map<string, ReturnType<typeof getPresetMappingsByPlatform>[number]>()
    for (const platform of targetSelectedPlatforms) {
      for (const preset of getPresetMappingsByPlatform(platform)) {
        const key = `${preset.from}=>${preset.to}`
        if (!dedupedPresets.has(key)) {
          dedupedPresets.set(key, preset)
        }
      }
    }

    return Array.from(dedupedPresets.values())
  })()

  const resolvedConcurrency = resolvePositiveIntInput(form.concurrency, 1)

  const codexFingerprintModeOptions: Array<{ value: CodexFingerprintMode; label: string }> = [
    { value: 'off', label: t('admin.accounts.openai.codexFingerprintOff') },
    { value: 'device', label: t('admin.accounts.openai.codexFingerprintDevice') },
    { value: 'session', label: t('admin.accounts.openai.codexFingerprintSession') },
    { value: 'full', label: t('admin.accounts.openai.codexFingerprintFull') },
  ]
  const umqModeOptions = [
    { value: '', label: t('admin.accounts.quotaControl.rpmLimit.umqModeOff') },
    { value: 'throttle', label: t('admin.accounts.quotaControl.rpmLimit.umqModeThrottle') },
    { value: 'serialize', label: t('admin.accounts.quotaControl.rpmLimit.umqModeSerialize') },
  ]
  const statusOptions = [
    { value: 'active', label: t('common.active') },
    { value: 'inactive', label: t('common.inactive') }
  ]
  const isOpenAIModelRestrictionDisabled =
    allOpenAIPassthroughCapable &&
    form.enableOpenAIPassthrough &&
    form.openaiPassthroughEnabled &&
    form.enableOpenAIPassthroughModelFilter &&
    !form.openaiPassthroughModelFilterEnabled
  const openAIWSModeOptions = [
    { value: OPENAI_WS_MODE_OFF, label: t('admin.accounts.openai.wsModeOff') },
    { value: OPENAI_WS_MODE_CTX_POOL, label: t('admin.accounts.openai.wsModeCtxPool') },
    { value: OPENAI_WS_MODE_PASSTHROUGH, label: t('admin.accounts.openai.wsModePassthrough') },
    { value: OPENAI_WS_MODE_HTTP_BRIDGE, label: t('admin.accounts.openai.wsModeHttpBridge') }
  ]
  const openAICompactModeOptions = [
    { value: 'auto', label: t('admin.accounts.openai.compactModeAuto') },
    { value: 'force_on', label: t('admin.accounts.openai.compactModeForceOn') },
    { value: 'force_off', label: t('admin.accounts.openai.compactModeForceOff') }
  ]
  const openAIResponsesModeOptions = [
    { value: 'auto', label: t('admin.accounts.openai.responsesModeAuto') },
    { value: 'force_responses', label: t('admin.accounts.openai.responsesModeForceResponses') },
    {
      value: 'force_chat_completions',
      label: t('admin.accounts.openai.responsesModeForceChatCompletions')
    }
  ]
  const openAITextEndpointCapabilityLabel = (() => {
    if (form.openAIResponsesMode === 'force_responses') {
      return t('admin.accounts.openai.capabilityResponses')
    }
    if (form.openAIResponsesMode === 'force_chat_completions') {
      return t('admin.accounts.openai.capabilityChatCompletions')
    }
    return t('admin.accounts.openai.capabilityTextAuto')
  })()
  const openAIEndpointCapabilityOptions: Array<{ value: OpenAIEndpointCapability; label: string }> = [
    { value: 'chat_completions', label: openAITextEndpointCapabilityLabel },
    { value: 'embeddings', label: t('admin.accounts.openai.capabilityEmbeddings') },
    { value: 'seedance', label: 'Seedance (Ark)' }
  ]
  const openAITextGenerationCapabilityEnabled = form.openAIEndpointCapabilities.includes('chat_completions')
  const openAIResponsesModeApplicable = !form.enableOpenAIEndpointCapabilities || openAITextGenerationCapabilityEnabled
  const openAIWSModeHintKey = resolveOpenAIWSModeHintKey(form.openaiOAuthResponsesWebSocketV2Mode)
  const openAIAPIKeyWSModeHintKey = resolveOpenAIWSModeHintKey(form.openaiAPIKeyResponsesWebSocketV2Mode)

  const toggleOpenAIEndpointCapability = (
    capability: OpenAIEndpointCapability,
    event?: { target: EventTarget | null }
  ) => {
    const current = formRef.current.openAIEndpointCapabilities
    if (current.includes(capability)) {
      if (current.length <= 1) {
        const input = event?.target as HTMLInputElement | null
        if (input) input.checked = true
        return
      }
      const next = current.filter((value) => value !== capability)
      update({
        openAIEndpointCapabilities: next,
        ...(next.includes('chat_completions') ? {} : { openAIResponsesMode: 'auto' as OpenAIResponsesMode })
      })
      return
    }
    update({
      openAIEndpointCapabilities: normalizeOpenAIEndpointCapabilities([
        ...current,
        capability
      ])
    })
  }

  // Model mapping helpers
  const addModelMapping = () => {
    update({ modelMappings: [...formRef.current.modelMappings, { from: '', to: '' }] })
  }

  const removeModelMapping = (index: number) => {
    update({ modelMappings: formRef.current.modelMappings.filter((_, i) => i !== index) })
  }

  const updateModelMapping = (index: number, patch: Partial<ModelMapping>) => {
    update({
      modelMappings: formRef.current.modelMappings.map((row, i) => i === index ? { ...row, ...patch } : row)
    })
  }

  const addOpenAICompactModelMapping = () => {
    update({ openAICompactModelMappings: [...formRef.current.openAICompactModelMappings, { from: '', to: '' }] })
  }

  const removeOpenAICompactModelMapping = (index: number) => {
    update({ openAICompactModelMappings: formRef.current.openAICompactModelMappings.filter((_, i) => i !== index) })
  }

  const updateOpenAICompactModelMapping = (index: number, patch: Partial<ModelMapping>) => {
    update({
      openAICompactModelMappings: formRef.current.openAICompactModelMappings.map((row, i) => i === index ? { ...row, ...patch } : row)
    })
  }

  const addPresetMapping = (from: string, to: string) => {
    const exists = formRef.current.modelMappings.some((m) => m.from === from)
    if (exists) {
      useAppStore.getState().showInfo(t('admin.accounts.mappingExists', { model: from }))
      return
    }
    update({ modelMappings: [...formRef.current.modelMappings, { from, to }] })
  }

  // Error code helpers
  const toggleErrorCode = (code: number) => {
    const current = formRef.current.selectedErrorCodes
    const index = current.indexOf(code)
    if (index === -1) {
      // Adding code - check for 429/529 warning
      if (code === 429) {
        if (!confirm(t('admin.accounts.customErrorCodes429Warning'))) {
          return
        }
      } else if (code === 529) {
        if (!confirm(t('admin.accounts.customErrorCodes529Warning'))) {
          return
        }
      }
      update({ selectedErrorCodes: [...current, code] })
    } else {
      update({ selectedErrorCodes: current.filter((_, i) => i !== index) })
    }
  }

  const addCustomErrorCode = () => {
    const { customErrorCodeInput: code, selectedErrorCodes } = formRef.current
    if (code === null || code < 100 || code > 599) {
      useAppStore.getState().showError(t('admin.accounts.invalidErrorCode'))
      return
    }
    if (selectedErrorCodes.includes(code)) {
      useAppStore.getState().showInfo(t('admin.accounts.errorCodeExists'))
      return
    }
    // Check for 429/529 warning
    if (code === 429) {
      if (!confirm(t('admin.accounts.customErrorCodes429Warning'))) {
        return
      }
    } else if (code === 529) {
      if (!confirm(t('admin.accounts.customErrorCodes529Warning'))) {
        return
      }
    }
    update({ selectedErrorCodes: [...selectedErrorCodes, code], customErrorCodeInput: null })
  }

  const removeErrorCode = (code: number) => {
    update({ selectedErrorCodes: formRef.current.selectedErrorCodes.filter((item) => item !== code) })
  }

  const buildModelMappingObject = (): Record<string, string> | null => {
    const f = formRef.current
    return buildModelMappingPayload(
      f.modelRestrictionMode,
      f.allowedModels,
      f.modelMappings
    )
  }

  const buildOpenAICompactModelMapping = (): Record<string, string> | null => {
    return buildModelMappingPayload('mapping', [], formRef.current.openAICompactModelMappings)
  }

  const buildUpdatePayload = (): Record<string, unknown> | null => {
    const f = formRef.current
    const updates: Record<string, unknown> = {}
    const credentials: Record<string, unknown> = {}
    let credentialsChanged = false
    const applyOpenAILongContextBilling =
      f.enableOpenAILongContextBilling && allOpenAIPassthroughCapable
    const applyOpenAIIgnoreDefaultServiceTierDowngrade =
      f.enableOpenAIIgnoreDefaultServiceTierDowngrade && allOpenAIAPIKey
    const applyOpenAIEndpointCapabilities =
      f.enableOpenAIEndpointCapabilities && allOpenAIAPIKey
    const applyOpenAIResponsesMode = f.enableOpenAIResponsesMode && allOpenAIAPIKey
    const ensureExtra = (): Record<string, unknown> => {
      if (!updates.extra) {
        updates.extra = {}
      }
      return updates.extra as Record<string, unknown>
    }

    if (f.enableProxy) {
      // 后端期望 proxy_id: 0 表示清除代理，而不是 null
      updates.proxy_id = f.proxyId === null ? 0 : f.proxyId
    }

    if (f.enableConcurrency) {
      updates.concurrency = resolvePositiveIntInput(f.concurrency, 1)
    }

    if (f.enableLoadFactor) {
      // 空值/NaN/0 时发送 0（后端约定 <= 0 表示清除）
      updates.load_factor = resolveOptionalPositiveIntInput(f.loadFactor) ?? 0
    }

    if (f.enablePriority) {
      updates.priority = resolvePositiveIntInput(f.priority, 1)
    }

    if (f.enableRateMultiplier) {
      updates.rate_multiplier = resolveNonNegativeNumberInput(f.rateMultiplier, 1)
    }

    if (f.enableStatus) {
      updates.status = f.status
    }

    if (f.enableGroups) {
      updates.group_ids = f.groupIds
    }

    if (f.enableBaseUrl) {
      const baseUrlValue = f.baseUrl.trim()
      if (baseUrlValue) {
        credentials.base_url = baseUrlValue
        if (props.selectedPlatforms.length > 0 && props.selectedPlatforms.every((p) => p === 'ollama_cloud')) {
          const anthropicBase = baseUrlValue.replace(/\/v1\/?$/, '') || baseUrlValue
          credentials.api_base_urls = {
            chat_completions: baseUrlValue,
            responses: baseUrlValue,
            anthropic: anthropicBase
          }
        }
        credentialsChanged = true
      }
    }

    if (f.enableOpenAIPassthrough) {
      const extra = ensureExtra()
      extra.openai_passthrough = f.openaiPassthroughEnabled
      if (!f.openaiPassthroughEnabled) {
        extra.openai_oauth_passthrough = false
      }
    }

    // extra 按键合并；未勾选修改时省略该键，保留各账号原有的筛选设置。
    if (f.enableOpenAIPassthroughModelFilter && allOpenAIPassthroughCapable) {
      ensureExtra().openai_passthrough_model_filter = f.openaiPassthroughModelFilterEnabled
    }

    // 同时校验可见性：勾选后又改了目标筛选条件时，不应把该键写到非 OAuth 账号上
    if (f.enableOpenAIFlattenNamespaces && allOpenAIOAuthOnly) {
      const extra = ensureExtra()
      extra.openai_responses_flatten_namespaces = f.openaiFlattenNamespacesEnabled
    }

    if (applyOpenAILongContextBilling) {
      const extra = ensureExtra()
      extra.openai_long_context_billing_enabled = f.openAILongContextBillingEnabled
    }

    if (applyOpenAIIgnoreDefaultServiceTierDowngrade) {
      const extra = ensureExtra()
      extra[OPENAI_IGNORE_DEFAULT_SERVICE_TIER_DOWNGRADE_EXTRA_KEY] =
        f.openAIIgnoreDefaultServiceTierDowngradeEnabled
    }

    if (f.enableOpenAIImageSizeTiers && allOpenAIPassthroughCapable) {
      // extra 按 JSONB 合并写入，不限档位用空列表覆盖旧值。
      ensureExtra()[OPENAI_IMAGE_SIZE_TIERS_EXTRA_KEY] = openAIImageSizeTiersPayload(f.openAIImageSizeTiers) ?? []
    }

    if (applyOpenAIEndpointCapabilities) {
      credentials.openai_capabilities =
        f.openAIEndpointCapabilities.length === 2 && !f.openAIEndpointCapabilities.includes('seedance')
          ? null
          : [...f.openAIEndpointCapabilities]
      credentialsChanged = true
    }

    if (
      applyOpenAIResponsesMode ||
      (applyOpenAIEndpointCapabilities && !f.openAIEndpointCapabilities.includes('chat_completions'))
    ) {
      const extra = ensureExtra()
      extra.openai_responses_mode =
        !openAIResponsesModeApplicable || f.openAIResponsesMode === 'auto'
          ? null
          : f.openAIResponsesMode
    }

    if (f.enableModelRestriction && !isOpenAIModelRestrictionDisabled) {
      // 统一使用 model_mapping 字段
      if (f.modelRestrictionMode === 'whitelist') {
        // 白名单模式：将模型转换为 model_mapping 格式（key=value）
        // 空白名单表示“支持所有模型”，需显式发送空对象以覆盖已有限制。
        const mapping: Record<string, string> = {}
        for (const m of f.allowedModels) {
          mapping[m] = m
        }
        credentials.model_mapping = mapping
        credentialsChanged = true
      } else {
        // 映射模式下空配置同样表示“支持所有模型”。
        const modelMapping = buildModelMappingObject()
        credentials.model_mapping = modelMapping ?? {}
        credentialsChanged = true
      }
      if (props.selectedPlatforms.includes('ollama_cloud') || props.selectedPlatforms.includes('typesafe')) {
        ensureExtra().allowed_models = null
      }
    }

    if (f.enableCustomErrorCodes) {
      credentials.custom_error_codes_enabled = true
      credentials.custom_error_codes = [...f.selectedErrorCodes]
      credentialsChanged = true
    }

    if (f.enableInterceptWarmup) {
      credentials.intercept_warmup_requests = f.interceptWarmupRequests
      credentialsChanged = true
    }

    if (f.enableHeaderOverride) {
      // 后端使用 JSONB || merge 语义：关闭时显式写入 false + 空对象以清除旧配置
      credentials[HEADER_OVERRIDE_ENABLED_CREDENTIAL_KEY] = f.headerOverrideEnabled
      credentials[HEADER_OVERRIDES_CREDENTIAL_KEY] = f.headerOverrideEnabled
        ? buildHeaderOverridesObject(f.headerOverrideRows)
        : {}
      credentialsChanged = true
    }

    if (f.enableOpenAIWSMode) {
      const extra = ensureExtra()
      extra.openai_oauth_responses_websockets_v2_mode = f.openaiOAuthResponsesWebSocketV2Mode
      extra.openai_oauth_responses_websockets_v2_enabled = isOpenAIWSModeEnabled(
        f.openaiOAuthResponsesWebSocketV2Mode
      )
    }

    if (f.enableOpenAIAPIKeyWSMode) {
      const extra = ensureExtra()
      extra.openai_apikey_responses_websockets_v2_mode = f.openaiAPIKeyResponsesWebSocketV2Mode
      extra.openai_apikey_responses_websockets_v2_enabled = isOpenAIWSModeEnabled(
        f.openaiAPIKeyResponsesWebSocketV2Mode
      )
    }

    if (f.enableCodexCLIOnly) {
      const extra = ensureExtra()
      extra.codex_cli_only = f.codexCLIOnlyEnabled
    }

    if (f.enableCodexFingerprintMode) {
      const extra = ensureExtra()
      // off 必须显式落键，不能靠删本地键表达。批量更新走 JSONB 顶层合并
      // （extra = COALESCE(extra,'{}') || payload），删掉 payload 里的键只表示
      // "本次不更新该键"，清不掉账号上已有的 device/session/full；而且只删不写会让
      // 整个 payload 退化成 {extra:{}}，被后端 len(req.Extra) > 0 判为空更新直接 400
      // "No updates provided"（#6327）。
      //
      // Create/Edit 那两个表单可以删键，是因为它们提交完整 extra 对象、后端整体
      // SetExtra 覆盖；批量接口只合并增量键，两种持久化语义不能共用同一套写法。
      //
      // 显式 off 与不设置在读取侧完全等价：codexFingerprintModeFromExtra 对空值/
      // 非法值走 default 回落 off，对 "off" 命中同一分支，所以 #5610 定下的
      // "不显式 opt-in 就保持旧客户端身份" 不受影响；ShouldEnsureCodexFingerprintSeed-
      // ForExtraUpdates 同样只在 device/session/full 时要种子，off 不会触发。
      //
      // 与本函数里其它"关闭/清除"字段的写法一致：codex_cli_only 直接落 false，
      // load_factor 落 0，proxy_id 落 0 —— 批量路径一律用显式哨兵值，不用省略。
      extra.codex_fingerprint_mode = f.codexFingerprintMode
    }

    if (f.enableOpenAICompactMode) {
      const extra = ensureExtra()
      extra.openai_compact_mode = f.openAICompactMode
    }

    if (f.enableOpenAICompactModelMapping) {
      credentials.compact_model_mapping = buildOpenAICompactModelMapping() ?? {}
      credentialsChanged = true
    }

    // RPM limit settings (写入 extra 字段)
    if (f.enableRpmLimit) {
      const extra = ensureExtra()
      if (f.rpmLimitEnabled && f.bulkBaseRpm != null && f.bulkBaseRpm > 0) {
        extra.base_rpm = f.bulkBaseRpm
        extra.rpm_strategy = f.bulkRpmStrategy
        if (f.bulkRpmStickyBuffer != null && f.bulkRpmStickyBuffer > 0) {
          extra.rpm_sticky_buffer = f.bulkRpmStickyBuffer
        }
      } else {
        // 关闭 RPM 限制 - 设置 base_rpm 为 0，并用空值覆盖关联字段
        // 后端使用 JSONB || merge 语义，不会删除已有 key，
        // 所以必须显式发送空值来重置（后端读取时会 fallback 到默认值）
        extra.base_rpm = 0
        extra.rpm_strategy = ''
        extra.rpm_sticky_buffer = 0
      }
      updates.extra = extra
    }

    // UMQ mode（独立于 RPM 保存）
    if (f.userMsgQueueMode !== null) {
      const umqExtra = ensureExtra()
      umqExtra.user_msg_queue_mode = f.userMsgQueueMode  // '' = 清除账号级覆盖
      umqExtra.user_msg_queue_enabled = false  // 清理旧字段（JSONB merge）
    }

    if (credentialsChanged) {
      updates.credentials = credentials
    }

    return Object.keys(updates).length > 0 ? updates : null
  }

  // 是否需要预检查：改了分组 + 全是单一的 antigravity 或 anthropic 平台
  // 多平台混合的情况由 submitBulkUpdate 的 409 catch 兜底
  const canPreCheck = (f: FormState) =>
    f.enableGroups &&
    f.groupIds.length > 0 &&
    targetSelectedPlatforms.length === 1 &&
    (targetSelectedPlatforms[0] === 'antigravity' || targetSelectedPlatforms[0] === 'anthropic')

  const handleClose = () => {
    update({
      showMixedChannelWarning: false,
      mixedChannelWarningMessage: '',
      pendingUpdatesForConfirm: null,
      mixedChannelConfirmed: false
    })
    emit('close')
  }

  // 预检查：提交前调接口检测，有风险就弹窗阻止，返回 false 表示需要用户确认
  const preCheckMixedChannelRisk = async (built: Record<string, unknown>): Promise<boolean> => {
    const f = formRef.current
    if (!canPreCheck(f)) return true
    if (f.mixedChannelConfirmed) return true

    try {
      const result = await adminAPI.accounts.checkMixedChannelRisk({
        platform: targetSelectedPlatforms[0]!,
        group_ids: f.groupIds
      })
      if (!result.has_risk) return true

      update({
        pendingUpdatesForConfirm: built,
        mixedChannelWarningMessage: result.message || t('admin.accounts.bulkEdit.failed'),
        showMixedChannelWarning: true
      })
      return false
    } catch (error: any) {
      useAppStore.getState().showError(error.message || t('admin.accounts.bulkEdit.failed'))
      return false
    }
  }

  const handleSubmit = async () => {
    const f = formRef.current
    if (targetMode === 'selected' && props.accountIds.length === 0) {
      useAppStore.getState().showError(t('admin.accounts.bulkEdit.noSelection'))
      return
    }

    const hasAnyFieldEnabled =
      f.enableBaseUrl ||
      f.enableOpenAIPassthrough ||
      (f.enableOpenAIPassthroughModelFilter && allOpenAIPassthroughCapable) ||
      f.enableOpenAIFlattenNamespaces ||
      (f.enableOpenAILongContextBilling && allOpenAIPassthroughCapable) ||
      (f.enableOpenAIIgnoreDefaultServiceTierDowngrade && allOpenAIAPIKey) ||
      (f.enableOpenAIImageSizeTiers && allOpenAIPassthroughCapable) ||
      (f.enableOpenAIEndpointCapabilities && allOpenAIAPIKey) ||
      (f.enableOpenAIResponsesMode && allOpenAIAPIKey) ||
      f.enableModelRestriction ||
      f.enableCustomErrorCodes ||
      f.enableInterceptWarmup ||
      f.enableHeaderOverride ||
      f.enableProxy ||
      f.enableConcurrency ||
      f.enableLoadFactor ||
      f.enablePriority ||
      f.enableRateMultiplier ||
      f.enableStatus ||
      f.enableGroups ||
      f.enableOpenAIWSMode ||
      f.enableOpenAIAPIKeyWSMode ||
      f.enableCodexCLIOnly ||
      f.enableCodexFingerprintMode ||
      f.enableOpenAICompactMode ||
      f.enableOpenAICompactModelMapping ||
      f.enableRpmLimit ||
      f.userMsgQueueMode !== null

    if (!hasAnyFieldEnabled) {
      useAppStore.getState().showError(t('admin.accounts.bulkEdit.noFieldsSelected'))
      return
    }

    // base_url 现在也会作用于 Grok OAuth 订阅账号的转发端点；坏值会让请求期
    // 校验失败、账号请求全挂，因此保存前强制格式校验（与单账号编辑一致）。
    if (f.enableBaseUrl) {
      const trimmedBaseUrl = f.baseUrl.trim()
      if (trimmedBaseUrl && !/^https?:\/\//i.test(trimmedBaseUrl)) {
        useAppStore.getState().showError(t('admin.accounts.grokCustomBaseUrl.invalid'))
        return
      }
    }

    if (f.enableHeaderOverride && f.headerOverrideEnabled) {
      // 批量保存对 header_overrides 是整键替换：开启但没有任何有效行会把所选账号的
      // 既有覆写配置静默清空，必须显式拦截（清空请走关闭开关的路径，有专门提示）
      if (!f.headerOverrideRows.some((row) => row.name.trim())) {
        useAppStore.getState().showError(t('admin.accounts.headerOverride.bulkEmptyRows'))
        return
      }
      const headerError = validateHeaderOverrideRows(f.headerOverrideRows)
      if (headerError) {
        useAppStore.getState().showError(t(`admin.accounts.headerOverride.${headerError}`))
        return
      }
    }

    const built = buildUpdatePayload()
    if (!built) {
      useAppStore.getState().showError(t('admin.accounts.bulkEdit.noFieldsSelected'))
      return
    }

    const canContinue = await preCheckMixedChannelRisk(built)
    if (!canContinue) return

    await submitBulkUpdate(built)
  }

  const submitBulkUpdate = async (baseUpdates: Record<string, unknown>) => {
    // 无论是预检查确认还是 409 兜底确认，只要 mixedChannelConfirmed 为 true 就带上 flag
    const updates = formRef.current.mixedChannelConfirmed
      ? { ...baseUpdates, confirm_mixed_channel_risk: true }
      : baseUpdates

    update({ submitting: true })

    try {
      const res = targetMode === 'filtered' && props.target?.filters
        ? await adminAPI.accounts.bulkUpdate({
          filters: props.target.filters,
          ...updates
        })
        : await adminAPI.accounts.bulkUpdate(props.accountIds, updates)
      const success = res.success || 0
      const failed = res.failed || 0
      const inherited = res.long_context_inherited_count || 0

      if (success > 0 && failed === 0) {
        if (inherited > 0) {
          useAppStore.getState().showSuccess(t('admin.accounts.bulkEdit.successWithInherited', {
            count: success,
            inherited
          }))
        } else {
          useAppStore.getState().showSuccess(t('admin.accounts.bulkEdit.success', { count: success }))
        }
      } else if (success > 0) {
        const key = inherited > 0
          ? 'admin.accounts.bulkEdit.partialSuccessWithInherited'
          : 'admin.accounts.bulkEdit.partialSuccess'
        useAppStore.getState().showError(t(key, { success, failed, inherited }))
      } else {
        useAppStore.getState().showError(t('admin.accounts.bulkEdit.failed'))
      }

      if (success > 0) {
        update({ pendingUpdatesForConfirm: null })
        emit('updated')
        handleClose()
      }
    } catch (error: any) {
      // 兜底：多平台混合场景下，预检查跳过，由后端 409 触发确认框
      if (error.status === 409 && error.error === 'mixed_channel_warning') {
        update({
          pendingUpdatesForConfirm: baseUpdates,
          mixedChannelWarningMessage: error.message,
          showMixedChannelWarning: true
        })
      } else if (error.reason === 'OPENAI_LONG_CONTEXT_PARENT_REQUIRED') {
        useAppStore.getState().showError(t('admin.accounts.bulkEdit.longContextParentRequired'))
      } else {
        useAppStore.getState().showError(error.message || t('admin.accounts.bulkEdit.failed'))
        console.error('Error bulk updating accounts:', error)
      }
    } finally {
      update({ submitting: false })
    }
  }

  const handleMixedChannelConfirm = async () => {
    const pending = formRef.current.pendingUpdatesForConfirm
    update({ showMixedChannelWarning: false, mixedChannelConfirmed: true })
    if (pending) {
      await submitBulkUpdate(pending)
    }
  }

  const handleMixedChannelCancel = () => {
    update({ showMixedChannelWarning: false, pendingUpdatesForConfirm: null })
  }

  // Reset form when modal closes
  const previousShow = useRef(props.show)
  useEffect(() => {
    const prev = previousShow.current
    previousShow.current = props.show
    if (prev === props.show) return
    if (!props.show) {
      const next = createInitialForm()
      next.submitting = formRef.current.submitting
      formRef.current = next
      setForm(next)
    }
  }, [props.show])

  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.accounts.bulkEdit.title')}
              width="wide"
              onClose={handleClose}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" type="button" onClick={handleClose}>{t('common.cancel')}</button>
                  <button className="btn btn-primary" type="submit" form="bulk-edit-account-form" disabled={form.submitting}>
                    {form.submitting ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg> : null}
                    {form.submitting ? t('admin.accounts.bulkEdit.updating') : t('admin.accounts.bulkEdit.submit')}
                  </button>
                </div></Fragment>}>
              <form className="space-y-5"
                id="bulk-edit-account-form"
                onSubmit={($event: any) => { $event.preventDefault(); handleSubmit() }}>
                <div className="rounded-lg bg-blue-50/[0.15] p-4 dark:bg-blue-900/20">
                  <p className="text-sm text-blue-700 dark:text-blue-400">
                    <svg className="mr-1.5 inline h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2"
                        d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                    </svg>
                    {" "}
                    {t('admin.accounts.bulkEdit.selectionInfo', { count: targetMode === 'filtered' ? targetPreviewCount : props.accountIds.length })}
                  </p>
                </div>
                {isMixedPlatform ? <div className="rounded-lg bg-amber-50/[0.15] p-4 dark:bg-amber-900/20">
                    <p className="text-sm text-amber-700 dark:text-amber-400">
                      <svg className="mr-1.5 inline h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"></path>
                      </svg>
                      {" "}
                      {t('admin.accounts.bulkEdit.mixedPlatformWarning', { platforms: targetSelectedPlatforms.join(', ') })}
                    </p>
                  </div> : null}
                {allOpenAIPassthroughCapable ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="flex-1 pr-4">
                        <label className="input-label mb-0" id="bulk-edit-openai-passthrough-label" htmlFor="bulk-edit-openai-passthrough-enabled">{t('admin.accounts.openai.oauthPassthrough')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.oauthPassthroughDesc')}</p>
                      </div>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-passthrough-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-openai-passthrough-body"
                        checked={form.enableOpenAIPassthrough}
                        onChange={($event: any) => update({ enableOpenAIPassthrough: $event.target.checked })} />
                    </div>
                    <div className={cls(!form.enableOpenAIPassthrough && 'pointer-events-none opacity-50')}
                      id="bulk-edit-openai-passthrough-body"
                      role="group"
                      aria-labelledby="bulk-edit-openai-passthrough-label">
                      <Toggle id="bulk-edit-openai-passthrough-toggle"
                        modelValue={form.openaiPassthroughEnabled}
                        onChange={(v: any) => update({ openaiPassthroughEnabled: v })} />
                    </div>
                  </div> : null}
                {allOpenAIPassthroughCapable ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="flex-1 pr-4">
                        <label className="input-label mb-0"
                          id="bulk-edit-openai-passthrough-model-filter-label"
                          htmlFor="bulk-edit-openai-passthrough-model-filter-enabled">{t('admin.accounts.openai.passthroughModelFilter')}</label>
                        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t('admin.accounts.openai.passthroughModelFilterDesc')}</p>
                      </div>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-passthrough-model-filter-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-openai-passthrough-model-filter-body"
                        checked={form.enableOpenAIPassthroughModelFilter}
                        onChange={($event: any) => update({ enableOpenAIPassthroughModelFilter: $event.target.checked })} />
                    </div>
                    <div className={cls(!form.enableOpenAIPassthroughModelFilter && 'pointer-events-none opacity-50')}
                      id="bulk-edit-openai-passthrough-model-filter-body"
                      role="group"
                      aria-labelledby="bulk-edit-openai-passthrough-model-filter-label">
                      <label className="flex items-center gap-2 text-sm">
                        <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                          type="checkbox"
                          data-testid="bulk-openai-passthrough-model-filter"
                          disabled={!form.enableOpenAIPassthroughModelFilter}
                          checked={form.openaiPassthroughModelFilterEnabled}
                          onChange={($event: any) => update({ openaiPassthroughModelFilterEnabled: $event.target.checked })} />
                        {" "}
                        {t('common.enabled')}
                      </label>
                    </div>
                  </div> : null}
                {allOpenAIOAuthOnly ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="flex-1 pr-4">
                        <label className="input-label mb-0"
                          id="bulk-edit-openai-flatten-namespaces-label"
                          htmlFor="bulk-edit-openai-flatten-namespaces-enabled">{t('admin.accounts.openai.flattenNamespaces')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.flattenNamespacesDesc')}</p>
                      </div>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-flatten-namespaces-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-openai-flatten-namespaces-body"
                        checked={form.enableOpenAIFlattenNamespaces}
                        onChange={($event: any) => update({ enableOpenAIFlattenNamespaces: $event.target.checked })} />
                    </div>
                    <div className={cls(!form.enableOpenAIFlattenNamespaces && 'pointer-events-none opacity-50')}
                      id="bulk-edit-openai-flatten-namespaces-body"
                      role="group"
                      aria-labelledby="bulk-edit-openai-flatten-namespaces-label">
                      <Toggle id="bulk-edit-openai-flatten-namespaces-toggle"
                        modelValue={form.openaiFlattenNamespacesEnabled}
                        onChange={(v: any) => update({ openaiFlattenNamespacesEnabled: v })} />
                    </div>
                  </div> : null}
                {allOpenAIPassthroughCapable ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between gap-4">
                      <div className="flex-1">
                        <label className="input-label mb-0"
                          id="bulk-edit-openai-long-context-billing-label"
                          htmlFor="bulk-edit-openai-long-context-billing-enabled">{t('admin.accounts.openai.longContextBilling')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.longContextBillingDesc')}</p>
                      </div>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-long-context-billing-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-openai-long-context-billing-body"
                        checked={form.enableOpenAILongContextBilling}
                        onChange={($event: any) => update({ enableOpenAILongContextBilling: $event.target.checked })} />
                    </div>
                    <div className={cls(!form.enableOpenAILongContextBilling && 'pointer-events-none opacity-50')}
                      id="bulk-edit-openai-long-context-billing-body"
                      role="group"
                      aria-labelledby="bulk-edit-openai-long-context-billing-label">
                      <Toggle data-testid="bulk-edit-openai-long-context-billing-toggle"
                        disabled={!form.enableOpenAILongContextBilling}
                        modelValue={form.openAILongContextBillingEnabled}
                        onChange={(v: any) => update({ openAILongContextBillingEnabled: v })} />
                    </div>
                    <p className="mt-3 rounded-lg bg-amber-50/[0.15] px-3 py-2 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
                      data-testid="bulk-edit-openai-long-context-shadow-hint">{t('admin.accounts.bulkEdit.longContextShadowHint')}</p>
                  </div> : null}
                {allOpenAIAPIKey ? <div className="border-t border-gray-200 pt-4 dark:border-dark-600">
                    <div className="mb-3 flex items-center justify-between gap-4">
                      <div className="flex-1">
                        <label className="input-label mb-0"
                          id="bulk-edit-openai-ignore-default-service-tier-downgrade-label"
                          htmlFor="bulk-edit-openai-ignore-default-service-tier-downgrade-enabled">{t('admin.accounts.openai.ignoreDefaultServiceTierDowngrade')}</label>
                        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t('admin.accounts.openai.ignoreDefaultServiceTierDowngradeDesc')}</p>
                      </div>
                      <input className="rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-ignore-default-service-tier-downgrade-enabled"
                        data-testid="bulk-edit-openai-ignore-default-service-tier-downgrade-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-openai-ignore-default-service-tier-downgrade-body"
                        checked={form.enableOpenAIIgnoreDefaultServiceTierDowngrade}
                        onChange={($event: any) => update({ enableOpenAIIgnoreDefaultServiceTierDowngrade: $event.target.checked })} />
                    </div>
                    <div className={cls(!form.enableOpenAIIgnoreDefaultServiceTierDowngrade && 'pointer-events-none opacity-50')}
                      id="bulk-edit-openai-ignore-default-service-tier-downgrade-body"
                      role="group"
                      aria-labelledby="bulk-edit-openai-ignore-default-service-tier-downgrade-label">
                      <button className={cls([
                    'relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden focus:ring-2 focus:ring-primary-500 focus:ring-offset-2',
                    form.openAIIgnoreDefaultServiceTierDowngradeEnabled ? 'bg-primary-600' : 'bg-gray-200 dark:bg-dark-600'
                  ])}
                        type="button"
                        data-testid="bulk-edit-openai-ignore-default-service-tier-downgrade-toggle"
                        role="switch"
                        aria-labelledby="bulk-edit-openai-ignore-default-service-tier-downgrade-label"
                        disabled={!form.enableOpenAIIgnoreDefaultServiceTierDowngrade}
                        aria-checked={form.openAIIgnoreDefaultServiceTierDowngradeEnabled}
                        onClick={() => update({ openAIIgnoreDefaultServiceTierDowngradeEnabled: !formRef.current.openAIIgnoreDefaultServiceTierDowngradeEnabled })}>
                        <span className={cls([
                      'pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out',
                      form.openAIIgnoreDefaultServiceTierDowngradeEnabled ? 'translate-x-5' : 'translate-x-0'
                    ])}></span>
                      </button>
                    </div>
                  </div> : null}
                {allOpenAIPassthroughCapable ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between gap-4">
                      <label className="input-label mb-0"
                        id="bulk-edit-openai-image-size-tiers-label"
                        htmlFor="bulk-edit-openai-image-size-tiers-enabled">{t('admin.accounts.openai.imageSizeTiers')}</label>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-image-size-tiers-enabled"
                        data-testid="bulk-edit-openai-image-size-tiers-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-openai-image-size-tiers-body"
                        checked={form.enableOpenAIImageSizeTiers}
                        onChange={($event: any) => update({ enableOpenAIImageSizeTiers: $event.target.checked })} />
                    </div>
                    <div className={cls(!form.enableOpenAIImageSizeTiers && 'pointer-events-none opacity-50')}
                      id="bulk-edit-openai-image-size-tiers-body"
                      role="group"
                      aria-labelledby="bulk-edit-openai-image-size-tiers-label">
                      <OpenAIImageSizeTiersField disabled={!form.enableOpenAIImageSizeTiers}
                        hideLabel
                        testIdPrefix="bulk-edit-openai-image-size-tier"
                        modelValue={form.openAIImageSizeTiers}
                        onUpdateModelValue={(v: any) => update({ openAIImageSizeTiers: v })} />
                    </div>
                  </div> : null}
                <div className="border-t border-[var(--surface-edge)] pt-4">
                  <div className="mb-3 flex items-center justify-between">
                    <label className="input-label mb-0" id="bulk-edit-base-url-label" htmlFor="bulk-edit-base-url-enabled">{t('admin.accounts.baseUrl')}</label>
                    <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                      id="bulk-edit-base-url-enabled"
                      type="checkbox"
                      aria-controls="bulk-edit-base-url"
                      checked={form.enableBaseUrl}
                      onChange={($event: any) => update({ enableBaseUrl: $event.target.checked })} />
                  </div>
                  <input className={cls("input", !form.enableBaseUrl && 'cursor-not-allowed opacity-50')}
                    id="bulk-edit-base-url"
                    type="text"
                    disabled={!form.enableBaseUrl}
                    placeholder={t('admin.accounts.bulkEdit.baseUrlPlaceholder')}
                    aria-labelledby="bulk-edit-base-url-label"
                    value={form.baseUrl ?? ''}
                    onChange={($event: any) => update({ baseUrl: $event.target.value })} />
                  {allTargetsGrok ? <GrokBaseUrlPresets className="mt-2" onSelect={($event: any) => update({ baseUrl: $event, enableBaseUrl: true })} /> : null}
                  <p className="input-hint">{t('admin.accounts.bulkEdit.baseUrlNotice')}</p>
                </div>
                <div className="border-t border-[var(--surface-edge)] pt-4">
                  <div className="mb-3 flex items-center justify-between">
                    <label className="input-label mb-0" id="bulk-edit-model-restriction-label" htmlFor="bulk-edit-model-restriction-enabled">{t('admin.accounts.modelRestriction')}</label>
                    <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                      id="bulk-edit-model-restriction-enabled"
                      type="checkbox"
                      aria-controls="bulk-edit-model-restriction-body"
                      checked={form.enableModelRestriction}
                      onChange={($event: any) => update({ enableModelRestriction: $event.target.checked })} />
                  </div>
                  <div className={cls(!form.enableModelRestriction && 'pointer-events-none opacity-50')}
                    id="bulk-edit-model-restriction-body"
                    role="group"
                    aria-labelledby="bulk-edit-model-restriction-label">
                    {isOpenAIModelRestrictionDisabled ? <div className="rounded-lg bg-amber-50/[0.15] p-3 dark:bg-amber-900/20">
                        <p className="text-xs text-amber-700 dark:text-amber-400">{t('admin.accounts.openai.modelRestrictionDisabledByPassthrough')}</p>
                      </div> : <Fragment><div className="mb-4 flex gap-2">
                          <button className={cls([
                        'flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-all',
                        form.modelRestrictionMode === 'whitelist'
                          ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                          : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:bg-dark-500'
                      ])}
                            type="button"
                            onClick={() => update({ modelRestrictionMode: 'whitelist' })}>
                            <svg className="mr-1.5 inline h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                            </svg>
                            {" "}
                            {t('admin.accounts.modelWhitelist')}
                          </button>
                          <button className={cls([
                        'flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-all',
                        form.modelRestrictionMode === 'mapping'
                          ? 'bg-purple-100/[0.15] text-purple-700 dark:bg-purple-900/30 dark:text-purple-400'
                          : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:bg-dark-500'
                      ])}
                            type="button"
                            onClick={() => update({ modelRestrictionMode: 'mapping' })}>
                            <svg className="mr-1.5 inline h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"></path>
                            </svg>
                            {" "}
                            {t('admin.accounts.modelMapping')}
                          </button>
                        </div>{form.modelRestrictionMode === 'whitelist' ? <div>
                            <div className="mb-3 rounded-lg bg-blue-50/[0.15] p-3 dark:bg-blue-900/20">
                              <p className="text-xs text-blue-700 dark:text-blue-400">
                                <svg className="mr-1 inline h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth="2"
                                    d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                                </svg>
                                {" "}
                                {t('admin.accounts.selectAllowedModels')}
                              </p>
                            </div>
                            <ModelWhitelistSelector modelMappings={form.modelMappings}
                              platforms={targetSelectedPlatforms}
                              modelValue={form.allowedModels}
                              onUpdateModelValue={(v: any) => update({ allowedModels: v })} />
                            <p className="text-xs surface-muted">
                              {t('admin.accounts.selectedModels', { count: form.allowedModels.length })}
                              {" "}
                              {form.allowedModels.length === 0 ? <span>{t('admin.accounts.supportsAllModels')}</span> : null}
                            </p>
                          </div> : <div>
                            <div className="mb-3 rounded-lg bg-purple-50/[0.15] p-3 dark:bg-purple-900/20">
                              <p className="text-xs text-purple-700 dark:text-purple-400">
                                <svg className="mr-1 inline h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth="2"
                                    d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                                </svg>
                                {" "}
                                {t('admin.accounts.mapRequestModels')}
                              </p>
                            </div>
                            {form.modelMappings.length > 0 ? <div className="mb-3 space-y-2">
                                {form.modelMappings.map((mapping, index) => (<div className="flex items-center gap-2" key={index}>
                                    <input className="input flex-1"
                                      type="text"
                                      placeholder={t('admin.accounts.requestModel')}
                                      value={mapping.from ?? ''}
                                      onChange={($event: any) => updateModelMapping(index, { from: $event.target.value })} />
                                    <svg className="h-4 w-4 shrink-0 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3"></path>
                                    </svg>
                                    <input className="input flex-1"
                                      type="text"
                                      placeholder={t('admin.accounts.actualModel')}
                                      value={mapping.to ?? ''}
                                      onChange={($event: any) => updateModelMapping(index, { to: $event.target.value })} />
                                    <button className="rounded-lg p-2 text-red-500 transition-colors hover:bg-red-50/25 hover:text-red-600 dark:hover:bg-red-900/20 surface-control"
                                      type="button"
                                      onClick={() => removeModelMapping(index)}>
                                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round"
                                          strokeLinejoin="round"
                                          strokeWidth="2"
                                          d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path>
                                      </svg>
                                    </button>
                                  </div>))}
                              </div> : null}
                            <button className="mb-3 w-full rounded-lg border-2 border-dashed border-[var(--surface-edge)] px-4 py-2 transition-colors hover:border-gray-400 hover:text-gray-700 dark:hover:border-dark-400 dark:hover:text-gray-300 surface-control surface-muted"
                              type="button"
                              onClick={addModelMapping}>
                              <svg className="mr-1 inline h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"></path>
                              </svg>
                              {" "}
                              {t('admin.accounts.addMapping')}
                            </button>
                            <div className="flex flex-wrap gap-2">
                              {filteredPresets.map((preset) => (<button className={cls(['rounded-lg px-3 py-1 text-xs transition-colors', preset.color])}
                                  type="button"
                                  onClick={() => addPresetMapping(preset.from, preset.to)}
                                  key={preset.label}>{" + "}{preset.label}</button>))}
                            </div>
                          </div>}</Fragment>}
                  </div>
                </div>
                <div className="border-t border-[var(--surface-edge)] pt-4">
                  <div className="mb-3 flex items-center justify-between">
                    <div>
                      <label className="input-label mb-0" id="bulk-edit-custom-error-codes-label" htmlFor="bulk-edit-custom-error-codes-enabled">{t('admin.accounts.customErrorCodes')}</label>
                      <p className="mt-1 text-xs surface-muted">{t('admin.accounts.customErrorCodesHint')}</p>
                    </div>
                    <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                      id="bulk-edit-custom-error-codes-enabled"
                      type="checkbox"
                      aria-controls="bulk-edit-custom-error-codes-body"
                      checked={form.enableCustomErrorCodes}
                      onChange={($event: any) => update({ enableCustomErrorCodes: $event.target.checked })} />
                  </div>
                  {form.enableCustomErrorCodes ? <div className="space-y-3" id="bulk-edit-custom-error-codes-body">
                      <div className="rounded-lg bg-amber-50/[0.15] p-3 dark:bg-amber-900/20">
                        <p className="text-xs text-amber-700 dark:text-amber-400">
                          <Icon className="mr-1 inline" name="exclamationTriangle" size="sm" strokeWidth={2} />
                          {" "}
                          {t('admin.accounts.customErrorCodesWarning')}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {commonErrorCodes.map((code) => (<button className={cls([
                      'rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                      form.selectedErrorCodes.includes(code.value)
                        ? 'bg-red-100/[0.15] text-red-700 ring-1 ring-red-500 dark:bg-red-900/30 dark:text-red-400'
                        : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:bg-dark-500'
                    ])}
                            type="button"
                            onClick={() => toggleErrorCode(code.value)}
                            key={code.value}>{code.value}{" "}{code.label}</button>))}
                      </div>
                      <div className="flex items-center gap-2">
                        <input className="input flex-1"
                          id="bulk-edit-custom-error-code-input"
                          type="number"
                          min="100"
                          max="599"
                          placeholder={t('admin.accounts.enterErrorCode')}
                          aria-labelledby="bulk-edit-custom-error-codes-label"
                          onKeyUp={($event: any) => { if ($event.key !== "Enter") return; addCustomErrorCode() }}
                          value={form.customErrorCodeInput ?? ''}
                          onChange={($event: any) => update({ customErrorCodeInput: Number($event.target.value) })} />
                        <button className="btn btn-secondary px-3" type="button" onClick={addCustomErrorCode}>
                          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"></path>
                          </svg>
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {[...form.selectedErrorCodes].sort((a, b) => a - b).map((code) => (<span className="inline-flex items-center gap-1 rounded-md bg-red-100/[0.15] px-2.5 py-0.5 text-sm font-medium text-red-700 dark:bg-red-900/30 dark:text-red-400"
                            key={code}>
                            {code}
                            {" "}
                            <button className="hover:text-red-900 dark:hover:text-red-300 surface-control"
                              type="button"
                              onClick={() => removeErrorCode(code)}><Icon className="h-3.5 w-3.5" name="x" size="xs" strokeWidth={2} /></button>
                          </span>))}
                        {form.selectedErrorCodes.length === 0 ? <span className="text-xs surface-muted">{t('admin.accounts.noneSelectedUsesDefault')}</span> : null}
                      </div>
                    </div> : null}
                </div>
                <div className="border-t border-[var(--surface-edge)] pt-4">
                  <div className="flex items-center justify-between">
                    <div className="flex-1 pr-4">
                      <label className="input-label mb-0" id="bulk-edit-intercept-warmup-label" htmlFor="bulk-edit-intercept-warmup-enabled">{t('admin.accounts.interceptWarmupRequests')}</label>
                      <p className="mt-1 text-xs surface-muted">{t('admin.accounts.interceptWarmupRequestsDesc')}</p>
                    </div>
                    <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                      id="bulk-edit-intercept-warmup-enabled"
                      type="checkbox"
                      aria-controls="bulk-edit-intercept-warmup-body"
                      checked={form.enableInterceptWarmup}
                      onChange={($event: any) => update({ enableInterceptWarmup: $event.target.checked })} />
                  </div>
                  {form.enableInterceptWarmup ? <div className="mt-3" id="bulk-edit-intercept-warmup-body">
                      <Toggle modelValue={form.interceptWarmupRequests} onChange={(v: any) => update({ interceptWarmupRequests: v })} />
                    </div> : null}
                </div>
                {allHeaderOverrideCapable ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="flex items-center justify-between">
                      <div className="flex-1 pr-4">
                        <label className="input-label mb-0" id="bulk-edit-header-override-label" htmlFor="bulk-edit-header-override-enabled">{t('admin.accounts.headerOverride.title')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.headerOverride.hint')}</p>
                      </div>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-header-override-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-header-override-body"
                        checked={form.enableHeaderOverride}
                        onChange={($event: any) => update({ enableHeaderOverride: $event.target.checked })} />
                    </div>
                    {form.enableHeaderOverride ? <div className="mt-3 space-y-3" id="bulk-edit-header-override-body">
                        <Toggle modelValue={form.headerOverrideEnabled} onChange={(v: any) => update({ headerOverrideEnabled: v })} />
                        {form.headerOverrideEnabled ? <div className="space-y-3">
                            <div className="rounded-lg bg-blue-50/[0.15] p-3 dark:bg-blue-900/20">
                              <p className="text-xs text-blue-700 dark:text-blue-400">
                                <Icon className="mr-1 inline" name="exclamationCircle" size="sm" strokeWidth={2} />
                                {" "}
                                {t('admin.accounts.headerOverride.info')}
                              </p>
                            </div>
                            <p className="text-xs text-amber-600 dark:text-amber-400">{t('admin.accounts.headerOverride.bulkReplaceHint')}</p>
                            <HeaderOverrideEditor rows={form.headerOverrideRows} onUpdateRows={($event: any) => update({ headerOverrideRows: $event })} />
                          </div> : <p className="text-xs surface-muted">{t('admin.accounts.headerOverride.bulkDisableHint')}</p>}
                      </div> : null}
                  </div> : null}
                <div className="border-t border-[var(--surface-edge)] pt-4">
                  <div className="mb-3 flex items-center justify-between">
                    <label className="input-label mb-0" id="bulk-edit-proxy-label" htmlFor="bulk-edit-proxy-enabled">{t('admin.accounts.proxy')}</label>
                    <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                      id="bulk-edit-proxy-enabled"
                      type="checkbox"
                      aria-controls="bulk-edit-proxy-body"
                      checked={form.enableProxy}
                      onChange={($event: any) => update({ enableProxy: $event.target.checked })} />
                  </div>
                  <div className={cls(!form.enableProxy && 'pointer-events-none opacity-50')} id="bulk-edit-proxy-body">
                    <ProxySelector proxies={props.proxies}
                      aria-labelledby="bulk-edit-proxy-label"
                      modelValue={form.proxyId}
                      onUpdateModelValue={(v: any) => update({ proxyId: v })} />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-4 border-t border-[var(--surface-edge)] pt-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <label className="input-label mb-0" id="bulk-edit-concurrency-label" htmlFor="bulk-edit-concurrency-enabled">{t('admin.accounts.concurrency')}</label>
                      <input className="h-4 w-4 shrink-0 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-concurrency-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-concurrency"
                        checked={form.enableConcurrency}
                        onChange={($event: any) => update({ enableConcurrency: $event.target.checked })} />
                    </div>
                    <input className={cls("input", !form.enableConcurrency && 'cursor-not-allowed opacity-50')}
                      id="bulk-edit-concurrency"
                      type="number"
                      inputMode="numeric"
                      min="1"
                      step="1"
                      placeholder="1"
                      disabled={!form.enableConcurrency}
                      aria-labelledby="bulk-edit-concurrency-label"
                      value={form.concurrency ?? ''}
                      onBlur={($event: any) => update({ concurrency: normalizePositiveIntOnBlur($event.target.value) })}
                      onChange={($event: any) => update({ concurrency: $event.target.value === '' ? '' : Number($event.target.value) })} />
                  </div>
                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <label className="input-label mb-0" id="bulk-edit-load-factor-label" htmlFor="bulk-edit-load-factor-enabled">{t('admin.accounts.loadFactor')}</label>
                      <input className="h-4 w-4 shrink-0 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-load-factor-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-load-factor"
                        checked={form.enableLoadFactor}
                        onChange={($event: any) => update({ enableLoadFactor: $event.target.checked })} />
                    </div>
                    <input className={cls("input", !form.enableLoadFactor && 'cursor-not-allowed opacity-50')}
                      id="bulk-edit-load-factor"
                      type="number"
                      inputMode="numeric"
                      min="1"
                      step="1"
                      placeholder={String(resolvedConcurrency)}
                      disabled={!form.enableLoadFactor}
                      aria-labelledby="bulk-edit-load-factor-label"
                      value={form.loadFactor ?? ''}
                      onBlur={($event: any) => update({ loadFactor: resolveOptionalPositiveIntInput($event.target.value) })}
                      onChange={($event: any) => update({ loadFactor: $event.target.value === '' ? '' : Number($event.target.value) })} />
                    <p className="input-hint">{t('admin.accounts.loadFactorHint')}</p>
                  </div>
                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <label className="input-label mb-0" id="bulk-edit-priority-label" htmlFor="bulk-edit-priority-enabled">{t('admin.accounts.priority')}</label>
                      <input className="h-4 w-4 shrink-0 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-priority-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-priority"
                        checked={form.enablePriority}
                        onChange={($event: any) => update({ enablePriority: $event.target.checked })} />
                    </div>
                    <input className={cls("input", !form.enablePriority && 'cursor-not-allowed opacity-50')}
                      id="bulk-edit-priority"
                      type="number"
                      inputMode="numeric"
                      min="1"
                      step="1"
                      placeholder="1"
                      disabled={!form.enablePriority}
                      aria-labelledby="bulk-edit-priority-label"
                      value={form.priority ?? ''}
                      onBlur={($event: any) => update({ priority: normalizePositiveIntOnBlur($event.target.value) })}
                      onChange={($event: any) => update({ priority: $event.target.value === '' ? '' : Number($event.target.value) })} />
                  </div>
                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <label className="input-label mb-0" id="bulk-edit-rate-multiplier-label" htmlFor="bulk-edit-rate-multiplier-enabled">{t('admin.accounts.billingRateMultiplier')}</label>
                      <input className="h-4 w-4 shrink-0 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-rate-multiplier-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-rate-multiplier"
                        checked={form.enableRateMultiplier}
                        onChange={($event: any) => update({ enableRateMultiplier: $event.target.checked })} />
                    </div>
                    <input className={cls("input", !form.enableRateMultiplier && 'cursor-not-allowed opacity-50')}
                      id="bulk-edit-rate-multiplier"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      placeholder="1"
                      disabled={!form.enableRateMultiplier}
                      aria-labelledby="bulk-edit-rate-multiplier-label"
                      value={form.rateMultiplier ?? ''}
                      onBlur={($event: any) => update({ rateMultiplier: normalizeNonNegativeNumberOnBlur($event.target.value) })}
                      onChange={($event: any) => update({ rateMultiplier: $event.target.value === '' ? '' : Number($event.target.value) })} />
                    <p className="input-hint">{t('admin.accounts.billingRateMultiplierHint')}</p>
                  </div>
                </div>
                <div className="border-t border-[var(--surface-edge)] pt-4">
                  <div className="mb-3 flex items-center justify-between">
                    <label className="input-label mb-0" id="bulk-edit-status-label" htmlFor="bulk-edit-status-enabled">{t('common.status')}</label>
                    <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                      id="bulk-edit-status-enabled"
                      type="checkbox"
                      aria-controls="bulk-edit-status"
                      checked={form.enableStatus}
                      onChange={($event: any) => update({ enableStatus: $event.target.checked })} />
                  </div>
                  <div className={cls(!form.enableStatus && 'pointer-events-none opacity-50')} id="bulk-edit-status">
                    <Select options={statusOptions}
                      aria-labelledby="bulk-edit-status-label"
                      value={form.status}
                      onChange={(v: any) => update({ status: v })} />
                  </div>
                </div>
                {allOpenAIOAuth ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <label className="input-label mb-0" id="bulk-edit-openai-ws-mode-label" htmlFor="bulk-edit-openai-ws-mode-enabled">{t('admin.accounts.openai.wsMode')}</label>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-ws-mode-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-openai-ws-mode"
                        checked={form.enableOpenAIWSMode}
                        onChange={($event: any) => update({ enableOpenAIWSMode: $event.target.checked })} />
                    </div>
                    <div className={cls(!form.enableOpenAIWSMode && 'pointer-events-none opacity-50')} id="bulk-edit-openai-ws-mode">
                      <p className="mb-3 text-xs surface-muted">{t('admin.accounts.openai.wsModeDesc')}</p>
                      {openAIWSModeHintKey ? <p className="mb-3 text-xs surface-muted">{t(openAIWSModeHintKey)}</p> : null}
                      <Select data-testid="bulk-edit-openai-ws-mode-select"
                        options={openAIWSModeOptions}
                        aria-labelledby="bulk-edit-openai-ws-mode-label"
                        value={form.openaiOAuthResponsesWebSocketV2Mode}
                        onChange={(v: any) => update({ openaiOAuthResponsesWebSocketV2Mode: v })} />
                    </div>
                  </div> : null}
                {allOpenAIOAuth ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <label className="input-label mb-0"
                        id="bulk-edit-openai-codex-cli-only-label"
                        htmlFor="bulk-edit-openai-codex-cli-only-enabled">{t('admin.accounts.openai.codexCLIOnly')}</label>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-codex-cli-only-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-openai-codex-cli-only"
                        checked={form.enableCodexCLIOnly}
                        onChange={($event: any) => update({ enableCodexCLIOnly: $event.target.checked })} />
                    </div>
                    <div className={cls(!form.enableCodexCLIOnly && 'pointer-events-none opacity-50')} id="bulk-edit-openai-codex-cli-only">
                      <p className="mb-3 text-xs surface-muted">{t('admin.accounts.openai.codexCLIOnlyDesc')}</p>
                      <Toggle id="bulk-edit-openai-codex-cli-only-toggle"
                        modelValue={form.codexCLIOnlyEnabled}
                        onChange={(v: any) => update({ codexCLIOnlyEnabled: v })} />
                    </div>
                  </div> : null}
                {allOpenAIOAuthOnly ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <label className="input-label mb-0">{t('admin.accounts.openai.codexFingerprintMode')}</label>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-codex-fingerprint-mode-enabled"
                        data-testid="bulk-codex-fingerprint-mode-enabled"
                        type="checkbox"
                        checked={form.enableCodexFingerprintMode}
                        onChange={($event: any) => update({ enableCodexFingerprintMode: $event.target.checked })} />
                    </div>
                    <div className={cls(!form.enableCodexFingerprintMode && 'pointer-events-none opacity-50')}>
                      <p className="mb-2 text-xs surface-muted">{t('admin.accounts.openai.codexFingerprintModeDesc')}</p>
                      <Select data-testid="bulk-codex-fingerprint-mode-select"
                        options={codexFingerprintModeOptions}
                        value={form.codexFingerprintMode}
                        onChange={(v: any) => update({ codexFingerprintMode: v })} />
                    </div>
                  </div> : null}
                {allOpenAIAPIKey ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between gap-4">
                      <div className="flex-1">
                        <label className="input-label mb-0"
                          id="bulk-edit-openai-endpoint-capabilities-label"
                          htmlFor="bulk-edit-openai-endpoint-capabilities-enabled">{t('admin.accounts.openai.endpointCapabilities')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.endpointCapabilitiesDesc')}</p>
                      </div>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-endpoint-capabilities-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-openai-endpoint-capabilities-body"
                        checked={form.enableOpenAIEndpointCapabilities}
                        onChange={($event: any) => update({ enableOpenAIEndpointCapabilities: $event.target.checked })} />
                    </div>
                    <div className={cls(!form.enableOpenAIEndpointCapabilities && 'pointer-events-none opacity-50')}
                      id="bulk-edit-openai-endpoint-capabilities-body"
                      role="group"
                      aria-labelledby="bulk-edit-openai-endpoint-capabilities-label">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {openAIEndpointCapabilityOptions.map((option) => (<label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--surface-edge)] px-3 py-2 text-sm"
                            key={option.value}>
                            <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                              type="checkbox"
                              disabled={!form.enableOpenAIEndpointCapabilities}
                              data-testid={`bulk-edit-openai-endpoint-capability-${option.value}`}
                              checked={form.openAIEndpointCapabilities.includes(option.value)}
                              onChange={($event: any) => toggleOpenAIEndpointCapability(option.value, $event)} />
                            <span className="surface-muted">{option.label}</span>
                          </label>))}
                      </div>
                    </div>
                  </div> : null}
                {allOpenAIAPIKey ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between gap-4">
                      <div className="flex-1">
                        <label className="input-label mb-0"
                          id="bulk-edit-openai-responses-mode-label"
                          htmlFor="bulk-edit-openai-responses-mode-enabled">{t('admin.accounts.openai.responsesMode')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.responsesModeDesc')}</p>
                      </div>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-responses-mode-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-openai-responses-mode-body"
                        checked={form.enableOpenAIResponsesMode}
                        onChange={($event: any) => update({ enableOpenAIResponsesMode: $event.target.checked })} />
                    </div>
                    <div className={cls(!form.enableOpenAIResponsesMode && 'pointer-events-none opacity-50')}
                      id="bulk-edit-openai-responses-mode-body"
                      role="group"
                      aria-labelledby="bulk-edit-openai-responses-mode-label">
                      <Select disabled={!form.enableOpenAIResponsesMode || !openAIResponsesModeApplicable}
                        data-testid="bulk-edit-openai-responses-mode-select"
                        options={openAIResponsesModeOptions}
                        aria-labelledby="bulk-edit-openai-responses-mode-label"
                        value={form.openAIResponsesMode}
                        onChange={(v: any) => update({ openAIResponsesMode: v })} />
                      {form.enableOpenAIEndpointCapabilities && !openAITextGenerationCapabilityEnabled ? <p className="mt-2 rounded-lg bg-amber-50/[0.15] px-3 py-2 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
                          data-testid="bulk-edit-openai-responses-mode-not-applicable">{t('admin.accounts.openai.responsesModeTextDisabledHint')}</p> : null}
                    </div>
                  </div> : null}
                {allOpenAIAPIKey ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <label className="input-label mb-0"
                        id="bulk-edit-openai-apikey-ws-mode-label"
                        htmlFor="bulk-edit-openai-apikey-ws-mode-enabled">{t('admin.accounts.openai.wsMode')}</label>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-apikey-ws-mode-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-openai-apikey-ws-mode"
                        checked={form.enableOpenAIAPIKeyWSMode}
                        onChange={($event: any) => update({ enableOpenAIAPIKeyWSMode: $event.target.checked })} />
                    </div>
                    <div className={cls(!form.enableOpenAIAPIKeyWSMode && 'pointer-events-none opacity-50')}
                      id="bulk-edit-openai-apikey-ws-mode">
                      <p className="mb-3 text-xs surface-muted">{t('admin.accounts.openai.wsModeDesc')}</p>
                      {openAIAPIKeyWSModeHintKey ? <p className="mb-3 text-xs surface-muted">{t(openAIAPIKeyWSModeHintKey)}</p> : null}
                      <Select data-testid="bulk-edit-openai-apikey-ws-mode-select"
                        options={openAIWSModeOptions}
                        aria-labelledby="bulk-edit-openai-apikey-ws-mode-label"
                        value={form.openaiAPIKeyResponsesWebSocketV2Mode}
                        onChange={(v: any) => update({ openaiAPIKeyResponsesWebSocketV2Mode: v })} />
                    </div>
                  </div> : null}
                {allOpenAIPassthroughCapable ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="flex-1 pr-4">
                        <label className="input-label mb-0" id="bulk-edit-openai-compact-mode-label" htmlFor="bulk-edit-openai-compact-mode-enabled">{t('admin.accounts.openai.compactMode')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.compactModeDesc')}</p>
                      </div>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-compact-mode-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-openai-compact-mode"
                        checked={form.enableOpenAICompactMode}
                        onChange={($event: any) => update({ enableOpenAICompactMode: $event.target.checked })} />
                    </div>
                    <div className={cls(!form.enableOpenAICompactMode && 'pointer-events-none opacity-50')} id="bulk-edit-openai-compact-mode">
                      <Select data-testid="bulk-edit-openai-compact-mode-select"
                        options={openAICompactModeOptions}
                        aria-labelledby="bulk-edit-openai-compact-mode-label"
                        value={form.openAICompactMode}
                        onChange={(v: any) => update({ openAICompactMode: v })} />
                    </div>
                  </div> : null}
                {allOpenAIPassthroughCapable ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="flex-1 pr-4">
                        <label className="input-label mb-0"
                          id="bulk-edit-openai-compact-model-mapping-label"
                          htmlFor="bulk-edit-openai-compact-model-mapping-enabled">{t('admin.accounts.openai.compactModelMapping')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.compactModelMappingDesc')}</p>
                      </div>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-compact-model-mapping-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-openai-compact-model-mapping"
                        checked={form.enableOpenAICompactModelMapping}
                        onChange={($event: any) => update({ enableOpenAICompactModelMapping: $event.target.checked })} />
                    </div>
                    <div className={cls(!form.enableOpenAICompactModelMapping && 'pointer-events-none opacity-50')}
                      id="bulk-edit-openai-compact-model-mapping">
                      {form.openAICompactModelMappings.length > 0 ? <div className="mb-3 space-y-2">
                          {form.openAICompactModelMappings.map((mapping, index) => (<div className="flex items-center gap-2" key={index}>
                              <input className="input flex-1"
                                type="text"
                                placeholder={t('admin.accounts.fromModel')}
                                data-testid="bulk-edit-openai-compact-model-mapping-input"
                                value={mapping.from ?? ''}
                                onChange={($event: any) => updateOpenAICompactModelMapping(index, { from: $event.target.value })} />
                              <span className="surface-muted">→</span>
                              <input className="input flex-1"
                                type="text"
                                placeholder={t('admin.accounts.toModel')}
                                data-testid="bulk-edit-openai-compact-model-mapping-input"
                                value={mapping.to ?? ''}
                                onChange={($event: any) => updateOpenAICompactModelMapping(index, { to: $event.target.value })} />
                              <button className="rounded-lg p-2 text-red-500 transition-colors hover:bg-red-50/25 hover:text-red-600 dark:hover:bg-red-900/20 surface-control"
                                type="button"
                                onClick={() => removeOpenAICompactModelMapping(index)}><Icon name="trash" size="sm" /></button>
                            </div>))}
                        </div> : null}
                      <button className="mb-3 w-full rounded-lg border-2 border-dashed border-[var(--surface-edge)] px-4 py-2 transition-colors hover:border-gray-400 hover:text-gray-700 dark:hover:border-dark-400 dark:hover:text-gray-300 surface-control surface-muted"
                        type="button"
                        data-testid="bulk-edit-openai-compact-model-mapping-add"
                        onClick={addOpenAICompactModelMapping}>{" + "}{t('admin.accounts.addMapping')}</button>
                    </div>
                  </div> : null}
                {allAnthropicOAuthOrSetupToken ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <label className="input-label mb-0" id="bulk-edit-rpm-limit-label" htmlFor="bulk-edit-rpm-limit-enabled">{t('admin.accounts.quotaControl.rpmLimit.label')}</label>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-rpm-limit-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-rpm-limit-body"
                        checked={form.enableRpmLimit}
                        onChange={($event: any) => update({ enableRpmLimit: $event.target.checked })} />
                    </div>
                    <div className={cls(!form.enableRpmLimit && 'pointer-events-none opacity-50')}
                      id="bulk-edit-rpm-limit-body"
                      role="group"
                      aria-labelledby="bulk-edit-rpm-limit-label">
                      <div className="mb-3 flex items-center justify-between">
                        <span className="text-sm surface-muted">{t('admin.accounts.quotaControl.rpmLimit.hint')}</span>
                        <Toggle modelValue={form.rpmLimitEnabled} onChange={(v: any) => update({ rpmLimitEnabled: v })} />
                      </div>
                      {form.rpmLimitEnabled ? <div className="space-y-3">
                          <div>
                            <label className="input-label text-xs">{t('admin.accounts.quotaControl.rpmLimit.baseRpm')}</label>
                            <input className="input"
                              type="number"
                              min="1"
                              max="1000"
                              step="1"
                              placeholder={t('admin.accounts.quotaControl.rpmLimit.baseRpmPlaceholder')}
                              value={form.bulkBaseRpm ?? ''}
                              onChange={($event: any) => update({ bulkBaseRpm: Number($event.target.value) })} />
                            <p className="input-hint">{t('admin.accounts.quotaControl.rpmLimit.baseRpmHint')}</p>
                          </div>
                          <div>
                            <label className="input-label text-xs">{t('admin.accounts.quotaControl.rpmLimit.strategy')}</label>
                            <div className="flex gap-2">
                              <button className={cls([
                          'flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-all',
                          form.bulkRpmStrategy === 'tiered'
                            ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                            : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:bg-dark-500'
                        ])}
                                type="button"
                                onClick={() => update({ bulkRpmStrategy: 'tiered' })}>{t('admin.accounts.quotaControl.rpmLimit.strategyTiered')}</button>
                              <button className={cls([
                          'flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-all',
                          form.bulkRpmStrategy === 'sticky_exempt'
                            ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                            : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:bg-dark-500'
                        ])}
                                type="button"
                                onClick={() => update({ bulkRpmStrategy: 'sticky_exempt' })}>{t('admin.accounts.quotaControl.rpmLimit.strategyStickyExempt')}</button>
                            </div>
                          </div>
                          {form.bulkRpmStrategy === 'tiered' ? <div>
                              <label className="input-label text-xs">{t('admin.accounts.quotaControl.rpmLimit.stickyBuffer')}</label>
                              <input className="input"
                                type="number"
                                min="1"
                                step="1"
                                placeholder={t('admin.accounts.quotaControl.rpmLimit.stickyBufferPlaceholder')}
                                value={form.bulkRpmStickyBuffer ?? ''}
                                onChange={($event: any) => update({ bulkRpmStickyBuffer: Number($event.target.value) })} />
                              <p className="input-hint">{t('admin.accounts.quotaControl.rpmLimit.stickyBufferHint')}</p>
                            </div> : null}
                        </div> : null}
                    </div>
                    <div className="mt-4">
                      <label className="input-label">{t('admin.accounts.quotaControl.rpmLimit.userMsgQueue')}</label>
                      <p className="mt-1 text-xs mb-2 surface-muted">{t('admin.accounts.quotaControl.rpmLimit.userMsgQueueHint')}</p>
                      <div className="flex space-x-2">
                        {umqModeOptions.map((opt) => (<button className={cls([
                      'px-3 py-1.5 text-sm rounded-md border transition-colors',
                      form.userMsgQueueMode === opt.value
                        ? 'bg-primary-600 text-white border-primary-600'
                        : 'surface-inset surface-muted border-[var(--surface-edge)] hover:surface-hover dark:hover:surface-hover'
                    ])}
                            type="button"
                            onClick={() => update({ userMsgQueueMode: formRef.current.userMsgQueueMode === opt.value ? null : opt.value })}
                            key={opt.value}>{opt.label}</button>))}
                      </div>
                    </div>
                  </div> : null}
                <div className="border-t border-[var(--surface-edge)] pt-4">
                  <div className="mb-3 flex items-center justify-between">
                    <label className="input-label mb-0" id="bulk-edit-groups-label" htmlFor="bulk-edit-groups-enabled">{t('nav.groups')}</label>
                    <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                      id="bulk-edit-groups-enabled"
                      type="checkbox"
                      aria-controls="bulk-edit-groups"
                      checked={form.enableGroups}
                      onChange={($event: any) => update({ enableGroups: $event.target.checked })} />
                  </div>
                  <div className={cls(!form.enableGroups && 'pointer-events-none opacity-50')} id="bulk-edit-groups">
                    <GroupSelector groups={props.groups}
                      aria-labelledby="bulk-edit-groups-label"
                      value={form.groupIds}
                      onChange={(v: any) => update({ groupIds: v })} />
                  </div>
                </div>
              </form>
            </BaseDialog>
      <ConfirmDialog open={form.showMixedChannelWarning}
              title={t('admin.accounts.mixedChannelWarningTitle')}
              message={form.mixedChannelWarningMessage}
              confirmText={t('common.confirm')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={handleMixedChannelConfirm}
              onClose={handleMixedChannelCancel} />
    </>
  )
}
