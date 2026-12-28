/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */
// Ported 1:1 from frontend/src/components/account/BulkEditAccountModal.vue
import { useSetup, ref, computed, watch, useI18n, cls, vFor, toNumber, chkChecked, chkNext } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { useAppStore } from '@/lib/vueCompatServices'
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
} from '@/composables/useModelWhitelist'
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

export default function BulkEditAccountModal(props: Props) {
  const $s = useSetup(function useSetupState(props: Props) {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const appStore = useAppStore()

    // Platform awareness
    const targetMode = computed(() => props.target?.mode ?? 'selected')
    const targetPreviewCount = computed(() => props.target?.previewCount ?? props.accountIds.length)
    const targetSelectedPlatforms = computed(() => props.target?.selectedPlatforms ?? props.selectedPlatforms)
    const targetSelectedTypes = computed(() => props.target?.selectedTypes ?? props.selectedTypes)
    // Grok 快捷端点仅在所选账号全部为 grok 平台时展示（其他平台不显示）
    const allTargetsGrok = computed(
      () =>
        targetSelectedPlatforms.value.length > 0 &&
        targetSelectedPlatforms.value.every((p) => p === 'grok')
    )
    const isMixedPlatform = computed(() => targetSelectedPlatforms.value.length > 1)

    const allOpenAIPassthroughCapable = computed(() => {
      return (
        targetSelectedPlatforms.value.length === 1 &&
        targetSelectedPlatforms.value[0] === 'openai' &&
        targetSelectedTypes.value.length > 0 &&
        targetSelectedTypes.value.every(t => t === 'oauth' || t === 'setup-token' || t === 'apikey')
      )
    })

    const allOpenAIOAuth = computed(() => {
      return (
        targetSelectedPlatforms.value.length === 1 &&
        targetSelectedPlatforms.value[0] === 'openai' &&
        targetSelectedTypes.value.length > 0 &&
        targetSelectedTypes.value.every(t => t === 'oauth' || t === 'setup-token')
      )
    })

    // 严格 OAuth（不含 setup-token）：仅真实 OAuth 账号可使用的控制项。
    const allOpenAIOAuthOnly = computed(() => {
      return (
        targetSelectedPlatforms.value.length === 1 &&
        targetSelectedPlatforms.value[0] === 'openai' &&
        targetSelectedTypes.value.length > 0 &&
        targetSelectedTypes.value.every(t => t === 'oauth')
      )
    })

    const allOpenAIAPIKey = computed(() => {
      return (
        targetSelectedPlatforms.value.length === 1 &&
        targetSelectedPlatforms.value[0] === 'openai' &&
        targetSelectedTypes.value.length > 0 &&
        targetSelectedTypes.value.every(t => t === 'apikey')
      )
    })

    // 是否全部为支持请求头覆写的平台/账号类型
    // 所选平台 × 所选类型的全组合均需具备覆写资格（实际选中账号是该组合的子集，
    // 按交叉积判定偏保守但绝不放行不合资格的账号）
    const allHeaderOverrideCapable = computed(() => {
      return (
        targetSelectedPlatforms.value.length > 0 &&
        targetSelectedTypes.value.length > 0 &&
        targetSelectedPlatforms.value.every(p =>
          targetSelectedTypes.value.every(ty => isHeaderOverrideCapable(p, ty))
        )
      )
    })

    // 是否全部为 Anthropic OAuth/SetupToken（RPM 配置仅在此条件下显示）
    const allAnthropicOAuthOrSetupToken = computed(() => {
      return (
        targetSelectedPlatforms.value.length === 1 &&
        targetSelectedPlatforms.value[0] === 'anthropic' &&
        targetSelectedTypes.value.every(t => t === 'oauth' || t === 'setup-token')
      )
    })

    const filteredPresets = computed(() => {
      if (targetSelectedPlatforms.value.length === 0) return []

      const dedupedPresets = new Map<string, ReturnType<typeof getPresetMappingsByPlatform>[number]>()
      for (const platform of targetSelectedPlatforms.value) {
        for (const preset of getPresetMappingsByPlatform(platform)) {
          const key = `${preset.from}=>${preset.to}`
          if (!dedupedPresets.has(key)) {
            dedupedPresets.set(key, preset)
          }
        }
      }

      return Array.from(dedupedPresets.values())
    })

    // Model mapping type

    // State - field enable flags
    const enableBaseUrl = ref(false)
    const enableModelRestriction = ref(false)
    const enableCustomErrorCodes = ref(false)
    const enableInterceptWarmup = ref(false)
    const enableHeaderOverride = ref(false)
    const enableProxy = ref(false)
    const enableConcurrency = ref(false)
    const enableLoadFactor = ref(false)
    const enablePriority = ref(false)
    const enableRateMultiplier = ref(false)
    const enableStatus = ref(false)
    const enableGroups = ref(false)
    const enableOpenAIPassthrough = ref(false)
    const enableOpenAIPassthroughModelFilter = ref(false)
    const enableOpenAIFlattenNamespaces = ref(false)
    const enableOpenAILongContextBilling = ref(false)
    const enableOpenAIIgnoreDefaultServiceTierDowngrade = ref(false)
    const enableOpenAIImageSizeTiers = ref(false)
    const enableOpenAIEndpointCapabilities = ref(false)
    const enableOpenAIResponsesMode = ref(false)
    const enableOpenAIWSMode = ref(false)
    const enableOpenAIAPIKeyWSMode = ref(false)
    const enableCodexCLIOnly = ref(false)
    const enableOpenAICompactMode = ref(false)
    const enableOpenAICompactModelMapping = ref(false)
    const enableRpmLimit = ref(false)

    // State - field values
    const submitting = ref(false)
    const showMixedChannelWarning = ref(false)
    const mixedChannelWarningMessage = ref('')
    const pendingUpdatesForConfirm = ref<Record<string, unknown> | null>(null)
    const baseUrl = ref('')
    const modelRestrictionMode = ref<'whitelist' | 'mapping'>('whitelist')
    const allowedModels = ref<string[]>([])
    const modelMappings = ref<ModelMapping[]>([])
    const selectedErrorCodes = ref<number[]>([])
    const customErrorCodeInput = ref<number | null>(null)
    const interceptWarmupRequests = ref(false)
    const headerOverrideEnabled = ref(false)
    const headerOverrideRows = ref<HeaderOverrideRow[]>([])
    const proxyId = ref<number | null>(null)
    const concurrency = ref<NumericInputValue>(null)
    const loadFactor = ref<NumericInputValue>(null)
    const priority = ref<NumericInputValue>(null)
    const rateMultiplier = ref<NumericInputValue>(null)
    const resolvedConcurrency = computed(() => resolvePositiveIntInput(concurrency.value, 1))
    const status = ref<'active' | 'inactive'>('active')
    const groupIds = ref<number[]>([])
    const openaiPassthroughEnabled = ref(false)
    const openaiPassthroughModelFilterEnabled = ref(false)
    // Codex namespace 工具摊平兼容开关（仅 OAuth），缺省关闭即原样保留
    const openaiFlattenNamespacesEnabled = ref(false)
    const openAILongContextBillingEnabled = ref(false)
    const openAIIgnoreDefaultServiceTierDowngradeEnabled = ref(false)
    const openAIImageSizeTiers = ref<OpenAIImageSizeTier[]>([...OPENAI_IMAGE_SIZE_TIERS])
    const openAIEndpointCapabilities = ref<OpenAIEndpointCapability[]>([
      'chat_completions',
      'embeddings'
    ])
    const openAIResponsesMode = ref<OpenAIResponsesMode>('auto')
    const openaiOAuthResponsesWebSocketV2Mode = ref<OpenAIWSMode>(OPENAI_WS_MODE_OFF)
    const openaiAPIKeyResponsesWebSocketV2Mode = ref<OpenAIWSMode>(OPENAI_WS_MODE_OFF)
    const codexCLIOnlyEnabled = ref(false)

    const enableCodexFingerprintMode = ref(false)
    const codexFingerprintMode = ref<CodexFingerprintMode>('device')
    const codexFingerprintModeOptions = computed(() => [
      { value: 'off' as CodexFingerprintMode, label: t('admin.accounts.openai.codexFingerprintOff') },
      { value: 'device' as CodexFingerprintMode, label: t('admin.accounts.openai.codexFingerprintDevice') },
      { value: 'session' as CodexFingerprintMode, label: t('admin.accounts.openai.codexFingerprintSession') },
      { value: 'full' as CodexFingerprintMode, label: t('admin.accounts.openai.codexFingerprintFull') },
    ])
    const openAICompactMode = ref<OpenAICompactMode>('auto')
    const openAICompactModelMappings = ref<ModelMapping[]>([])
    const rpmLimitEnabled = ref(false)
    const bulkBaseRpm = ref<number | null>(null)
    const bulkRpmStrategy = ref<'tiered' | 'sticky_exempt'>('tiered')
    const bulkRpmStickyBuffer = ref<number | null>(null)
    const userMsgQueueMode = ref<string | null>(null)
    const umqModeOptions = computed(() => [
      { value: '', label: t('admin.accounts.quotaControl.rpmLimit.umqModeOff') },
      { value: 'throttle', label: t('admin.accounts.quotaControl.rpmLimit.umqModeThrottle') },
      { value: 'serialize', label: t('admin.accounts.quotaControl.rpmLimit.umqModeSerialize') },
    ])

    // Common HTTP error codes
    const commonErrorCodes = [
      { value: 401, label: 'Unauthorized' },
      { value: 403, label: 'Forbidden' },
      { value: 429, label: 'Rate Limit' },
      { value: 500, label: 'Server Error' },
      { value: 502, label: 'Bad Gateway' },
      { value: 503, label: 'Unavailable' },
      { value: 529, label: 'Overloaded' }
    ]

    const statusOptions = computed(() => [
      { value: 'active', label: t('common.active') },
      { value: 'inactive', label: t('common.inactive') }
    ])
    const isOpenAIModelRestrictionDisabled = computed(
      () =>
        allOpenAIPassthroughCapable.value &&
        enableOpenAIPassthrough.value &&
        openaiPassthroughEnabled.value &&
        enableOpenAIPassthroughModelFilter.value &&
        !openaiPassthroughModelFilterEnabled.value
    )

    const openAIWSModeOptions = computed(() => [
      { value: OPENAI_WS_MODE_OFF, label: t('admin.accounts.openai.wsModeOff') },
      { value: OPENAI_WS_MODE_CTX_POOL, label: t('admin.accounts.openai.wsModeCtxPool') },
      { value: OPENAI_WS_MODE_PASSTHROUGH, label: t('admin.accounts.openai.wsModePassthrough') },
      { value: OPENAI_WS_MODE_HTTP_BRIDGE, label: t('admin.accounts.openai.wsModeHttpBridge') }
    ])
    const openAICompactModeOptions = computed(() => [
      { value: 'auto', label: t('admin.accounts.openai.compactModeAuto') },
      { value: 'force_on', label: t('admin.accounts.openai.compactModeForceOn') },
      { value: 'force_off', label: t('admin.accounts.openai.compactModeForceOff') }
    ])
    const openAIResponsesModeOptions = computed(() => [
      { value: 'auto', label: t('admin.accounts.openai.responsesModeAuto') },
      { value: 'force_responses', label: t('admin.accounts.openai.responsesModeForceResponses') },
      {
        value: 'force_chat_completions',
        label: t('admin.accounts.openai.responsesModeForceChatCompletions')
      }
    ])
    const openAITextEndpointCapabilityLabel = computed(() => {
      if (openAIResponsesMode.value === 'force_responses') {
        return t('admin.accounts.openai.capabilityResponses')
      }
      if (openAIResponsesMode.value === 'force_chat_completions') {
        return t('admin.accounts.openai.capabilityChatCompletions')
      }
      return t('admin.accounts.openai.capabilityTextAuto')
    })
    const openAIEndpointCapabilityOptions = computed<
      Array<{ value: OpenAIEndpointCapability; label: string }>
    >(() => [
      { value: 'chat_completions', label: openAITextEndpointCapabilityLabel.value },
      { value: 'embeddings', label: t('admin.accounts.openai.capabilityEmbeddings') },
      { value: 'seedance', label: 'Seedance (Ark)' }
    ])
    const openAITextGenerationCapabilityEnabled = computed(() =>
      openAIEndpointCapabilities.value.includes('chat_completions')
    )
    const openAIResponsesModeApplicable = computed(
      () => !enableOpenAIEndpointCapabilities.value || openAITextGenerationCapabilityEnabled.value
    )

    const normalizeOpenAIEndpointCapabilities = (values: OpenAIEndpointCapability[]) => {
      const allowed: OpenAIEndpointCapability[] = ['chat_completions', 'embeddings', 'seedance']
      const selected = allowed.filter((value) => values.includes(value))
      return selected.length > 0 ? selected : ['chat_completions', 'embeddings'] as OpenAIEndpointCapability[]
    }

    const toggleOpenAIEndpointCapability = (
      capability: OpenAIEndpointCapability,
      event?: Event
    ) => {
      if (openAIEndpointCapabilities.value.includes(capability)) {
        if (openAIEndpointCapabilities.value.length <= 1) {
          const input = event?.target as HTMLInputElement | null
          if (input) input.checked = true
          return
        }
        openAIEndpointCapabilities.value = openAIEndpointCapabilities.value.filter(
          (value) => value !== capability
        )
        if (!openAITextGenerationCapabilityEnabled.value) {
          openAIResponsesMode.value = 'auto'
        }
        return
      }
      openAIEndpointCapabilities.value = normalizeOpenAIEndpointCapabilities([
        ...openAIEndpointCapabilities.value,
        capability
      ])
    }
    const openAIWSModeHintKey = computed(() =>
      resolveOpenAIWSModeHintKey(openaiOAuthResponsesWebSocketV2Mode.value)
    )
    const openAIAPIKeyWSModeHintKey = computed(() =>
      resolveOpenAIWSModeHintKey(openaiAPIKeyResponsesWebSocketV2Mode.value)
    )

    // Model mapping helpers
    const addModelMapping = () => {
      modelMappings.value.push({ from: '', to: '' })
    }

    const removeModelMapping = (index: number) => {
      modelMappings.value.splice(index, 1)
    }

    const addOpenAICompactModelMapping = () => {
      openAICompactModelMappings.value.push({ from: '', to: '' })
    }

    const removeOpenAICompactModelMapping = (index: number) => {
      openAICompactModelMappings.value.splice(index, 1)
    }

    const addPresetMapping = (from: string, to: string) => {
      const exists = modelMappings.value.some((m) => m.from === from)
      if (exists) {
        appStore.showInfo(t('admin.accounts.mappingExists', { model: from }))
        return
      }
      modelMappings.value.push({ from, to })
    }

    // Error code helpers
    const toggleErrorCode = (code: number) => {
      const index = selectedErrorCodes.value.indexOf(code)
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
        selectedErrorCodes.value.push(code)
      } else {
        selectedErrorCodes.value.splice(index, 1)
      }
    }

    const addCustomErrorCode = () => {
      const code = customErrorCodeInput.value
      if (code === null || code < 100 || code > 599) {
        appStore.showError(t('admin.accounts.invalidErrorCode'))
        return
      }
      if (selectedErrorCodes.value.includes(code)) {
        appStore.showInfo(t('admin.accounts.errorCodeExists'))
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
      selectedErrorCodes.value.push(code)
      customErrorCodeInput.value = null
    }

    const removeErrorCode = (code: number) => {
      const index = selectedErrorCodes.value.indexOf(code)
      if (index !== -1) {
        selectedErrorCodes.value.splice(index, 1)
      }
    }

    const buildModelMappingObject = (): Record<string, string> | null => {
      return buildModelMappingPayload(
        modelRestrictionMode.value,
        allowedModels.value,
        modelMappings.value
      )
    }

    const buildOpenAICompactModelMapping = (): Record<string, string> | null => {
      return buildModelMappingPayload('mapping', [], openAICompactModelMappings.value)
    }

    const buildUpdatePayload = (): Record<string, unknown> | null => {
      const updates: Record<string, unknown> = {}
      const credentials: Record<string, unknown> = {}
      let credentialsChanged = false
      const applyOpenAILongContextBilling =
        enableOpenAILongContextBilling.value && allOpenAIPassthroughCapable.value
      const applyOpenAIIgnoreDefaultServiceTierDowngrade =
        enableOpenAIIgnoreDefaultServiceTierDowngrade.value && allOpenAIAPIKey.value
      const applyOpenAIEndpointCapabilities =
        enableOpenAIEndpointCapabilities.value && allOpenAIAPIKey.value
      const applyOpenAIResponsesMode = enableOpenAIResponsesMode.value && allOpenAIAPIKey.value
      const ensureExtra = (): Record<string, unknown> => {
        if (!updates.extra) {
          updates.extra = {}
        }
        return updates.extra as Record<string, unknown>
      }

      if (enableProxy.value) {
        // 后端期望 proxy_id: 0 表示清除代理，而不是 null
        updates.proxy_id = proxyId.value === null ? 0 : proxyId.value
      }

      if (enableConcurrency.value) {
        updates.concurrency = resolvePositiveIntInput(concurrency.value, 1)
      }

      if (enableLoadFactor.value) {
        // 空值/NaN/0 时发送 0（后端约定 <= 0 表示清除）
        updates.load_factor = resolveOptionalPositiveIntInput(loadFactor.value) ?? 0
      }

      if (enablePriority.value) {
        updates.priority = resolvePositiveIntInput(priority.value, 1)
      }

      if (enableRateMultiplier.value) {
        updates.rate_multiplier = resolveNonNegativeNumberInput(rateMultiplier.value, 1)
      }

      if (enableStatus.value) {
        updates.status = status.value
      }

      if (enableGroups.value) {
        updates.group_ids = groupIds.value
      }

      if (enableBaseUrl.value) {
        const baseUrlValue = baseUrl.value.trim()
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

      if (enableOpenAIPassthrough.value) {
        const extra = ensureExtra()
        extra.openai_passthrough = openaiPassthroughEnabled.value
        if (!openaiPassthroughEnabled.value) {
          extra.openai_oauth_passthrough = false
        }
      }

      // extra 按键合并；未勾选修改时省略该键，保留各账号原有的筛选设置。
      if (enableOpenAIPassthroughModelFilter.value && allOpenAIPassthroughCapable.value) {
        ensureExtra().openai_passthrough_model_filter = openaiPassthroughModelFilterEnabled.value
      }

      // 同时校验可见性：勾选后又改了目标筛选条件时，不应把该键写到非 OAuth 账号上
      if (enableOpenAIFlattenNamespaces.value && allOpenAIOAuthOnly.value) {
        const extra = ensureExtra()
        extra.openai_responses_flatten_namespaces = openaiFlattenNamespacesEnabled.value
      }

      if (applyOpenAILongContextBilling) {
        const extra = ensureExtra()
        extra.openai_long_context_billing_enabled = openAILongContextBillingEnabled.value
      }

      if (applyOpenAIIgnoreDefaultServiceTierDowngrade) {
        const extra = ensureExtra()
        extra[OPENAI_IGNORE_DEFAULT_SERVICE_TIER_DOWNGRADE_EXTRA_KEY] =
          openAIIgnoreDefaultServiceTierDowngradeEnabled.value
      }

      if (enableOpenAIImageSizeTiers.value && allOpenAIPassthroughCapable.value) {
        // extra 按 JSONB 合并写入，不限档位用空列表覆盖旧值。
        ensureExtra()[OPENAI_IMAGE_SIZE_TIERS_EXTRA_KEY] = openAIImageSizeTiersPayload(openAIImageSizeTiers.value) ?? []
      }

      if (applyOpenAIEndpointCapabilities) {
        credentials.openai_capabilities =
          openAIEndpointCapabilities.value.length === 2 && !openAIEndpointCapabilities.value.includes('seedance')
            ? null
            : [...openAIEndpointCapabilities.value]
        credentialsChanged = true
      }

      if (
        applyOpenAIResponsesMode ||
        (applyOpenAIEndpointCapabilities && !openAITextGenerationCapabilityEnabled.value)
      ) {
        const extra = ensureExtra()
        extra.openai_responses_mode =
          !openAIResponsesModeApplicable.value || openAIResponsesMode.value === 'auto'
            ? null
            : openAIResponsesMode.value
      }

      if (enableModelRestriction.value && !isOpenAIModelRestrictionDisabled.value) {
        // 统一使用 model_mapping 字段
        if (modelRestrictionMode.value === 'whitelist') {
          // 白名单模式：将模型转换为 model_mapping 格式（key=value）
          // 空白名单表示“支持所有模型”，需显式发送空对象以覆盖已有限制。
          const mapping: Record<string, string> = {}
          for (const m of allowedModels.value) {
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

      if (enableCustomErrorCodes.value) {
        credentials.custom_error_codes_enabled = true
        credentials.custom_error_codes = [...selectedErrorCodes.value]
        credentialsChanged = true
      }

      if (enableInterceptWarmup.value) {
        credentials.intercept_warmup_requests = interceptWarmupRequests.value
        credentialsChanged = true
      }

      if (enableHeaderOverride.value) {
        // 后端使用 JSONB || merge 语义：关闭时显式写入 false + 空对象以清除旧配置
        credentials[HEADER_OVERRIDE_ENABLED_CREDENTIAL_KEY] = headerOverrideEnabled.value
        credentials[HEADER_OVERRIDES_CREDENTIAL_KEY] = headerOverrideEnabled.value
          ? buildHeaderOverridesObject(headerOverrideRows.value)
          : {}
        credentialsChanged = true
      }

      if (enableOpenAIWSMode.value) {
        const extra = ensureExtra()
        extra.openai_oauth_responses_websockets_v2_mode = openaiOAuthResponsesWebSocketV2Mode.value
        extra.openai_oauth_responses_websockets_v2_enabled = isOpenAIWSModeEnabled(
          openaiOAuthResponsesWebSocketV2Mode.value
        )
      }

      if (enableOpenAIAPIKeyWSMode.value) {
        const extra = ensureExtra()
        extra.openai_apikey_responses_websockets_v2_mode = openaiAPIKeyResponsesWebSocketV2Mode.value
        extra.openai_apikey_responses_websockets_v2_enabled = isOpenAIWSModeEnabled(
          openaiAPIKeyResponsesWebSocketV2Mode.value
        )
      }

      if (enableCodexCLIOnly.value) {
        const extra = ensureExtra()
        extra.codex_cli_only = codexCLIOnlyEnabled.value
      }

      if (enableCodexFingerprintMode.value) {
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
        extra.codex_fingerprint_mode = codexFingerprintMode.value
      }

      if (enableOpenAICompactMode.value) {
        const extra = ensureExtra()
        extra.openai_compact_mode = openAICompactMode.value
      }

      if (enableOpenAICompactModelMapping.value) {
        credentials.compact_model_mapping = buildOpenAICompactModelMapping() ?? {}
        credentialsChanged = true
      }

      // RPM limit settings (写入 extra 字段)
      if (enableRpmLimit.value) {
        const extra = ensureExtra()
        if (rpmLimitEnabled.value && bulkBaseRpm.value != null && bulkBaseRpm.value > 0) {
          extra.base_rpm = bulkBaseRpm.value
          extra.rpm_strategy = bulkRpmStrategy.value
          if (bulkRpmStickyBuffer.value != null && bulkRpmStickyBuffer.value > 0) {
            extra.rpm_sticky_buffer = bulkRpmStickyBuffer.value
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
      if (userMsgQueueMode.value !== null) {
        const umqExtra = ensureExtra()
        umqExtra.user_msg_queue_mode = userMsgQueueMode.value  // '' = 清除账号级覆盖
        umqExtra.user_msg_queue_enabled = false  // 清理旧字段（JSONB merge）
      }

      if (credentialsChanged) {
        updates.credentials = credentials
      }

      return Object.keys(updates).length > 0 ? updates : null
    }

    const mixedChannelConfirmed = ref(false)

    // 是否需要预检查：改了分组 + 全是单一的 antigravity 或 anthropic 平台
    // 多平台混合的情况由 submitBulkUpdate 的 409 catch 兜底
    const canPreCheck = () =>
      enableGroups.value &&
      groupIds.value.length > 0 &&
      targetSelectedPlatforms.value.length === 1 &&
      (targetSelectedPlatforms.value[0] === 'antigravity' || targetSelectedPlatforms.value[0] === 'anthropic')

    const handleClose = () => {
      showMixedChannelWarning.value = false
      mixedChannelWarningMessage.value = ''
      pendingUpdatesForConfirm.value = null
      mixedChannelConfirmed.value = false
      emit('close')
    }

    // 预检查：提交前调接口检测，有风险就弹窗阻止，返回 false 表示需要用户确认
    const preCheckMixedChannelRisk = async (built: Record<string, unknown>): Promise<boolean> => {
      if (!canPreCheck()) return true
      if (mixedChannelConfirmed.value) return true

      try {
        const result = await adminAPI.accounts.checkMixedChannelRisk({
          platform: targetSelectedPlatforms.value[0],
          group_ids: groupIds.value
        })
        if (!result.has_risk) return true

        pendingUpdatesForConfirm.value = built
        mixedChannelWarningMessage.value = result.message || t('admin.accounts.bulkEdit.failed')
        showMixedChannelWarning.value = true
        return false
      } catch (error: any) {
        appStore.showError(error.message || t('admin.accounts.bulkEdit.failed'))
        return false
      }
    }

    const handleSubmit = async () => {
      if (targetMode.value === 'selected' && props.accountIds.length === 0) {
        appStore.showError(t('admin.accounts.bulkEdit.noSelection'))
        return
      }

      const hasAnyFieldEnabled =
        enableBaseUrl.value ||
        enableOpenAIPassthrough.value ||
        (enableOpenAIPassthroughModelFilter.value && allOpenAIPassthroughCapable.value) ||
        enableOpenAIFlattenNamespaces.value ||
        (enableOpenAILongContextBilling.value && allOpenAIPassthroughCapable.value) ||
        (enableOpenAIIgnoreDefaultServiceTierDowngrade.value && allOpenAIAPIKey.value) ||
        (enableOpenAIImageSizeTiers.value && allOpenAIPassthroughCapable.value) ||
        (enableOpenAIEndpointCapabilities.value && allOpenAIAPIKey.value) ||
        (enableOpenAIResponsesMode.value && allOpenAIAPIKey.value) ||
        enableModelRestriction.value ||
        enableCustomErrorCodes.value ||
        enableInterceptWarmup.value ||
        enableHeaderOverride.value ||
        enableProxy.value ||
        enableConcurrency.value ||
        enableLoadFactor.value ||
        enablePriority.value ||
        enableRateMultiplier.value ||
        enableStatus.value ||
        enableGroups.value ||
        enableOpenAIWSMode.value ||
        enableOpenAIAPIKeyWSMode.value ||
        enableCodexCLIOnly.value ||
        enableCodexFingerprintMode.value ||
        enableOpenAICompactMode.value ||
        enableOpenAICompactModelMapping.value ||
        enableRpmLimit.value ||
        userMsgQueueMode.value !== null

      if (!hasAnyFieldEnabled) {
        appStore.showError(t('admin.accounts.bulkEdit.noFieldsSelected'))
        return
      }

      // base_url 现在也会作用于 Grok OAuth 订阅账号的转发端点；坏值会让请求期
      // 校验失败、账号请求全挂，因此保存前强制格式校验（与单账号编辑一致）。
      if (enableBaseUrl.value) {
        const trimmedBaseUrl = baseUrl.value.trim()
        if (trimmedBaseUrl && !/^https?:\/\//i.test(trimmedBaseUrl)) {
          appStore.showError(t('admin.accounts.grokCustomBaseUrl.invalid'))
          return
        }
      }

      if (enableHeaderOverride.value && headerOverrideEnabled.value) {
        // 批量保存对 header_overrides 是整键替换：开启但没有任何有效行会把所选账号的
        // 既有覆写配置静默清空，必须显式拦截（清空请走关闭开关的路径，有专门提示）
        if (!headerOverrideRows.value.some((row) => row.name.trim())) {
          appStore.showError(t('admin.accounts.headerOverride.bulkEmptyRows'))
          return
        }
        const headerError = validateHeaderOverrideRows(headerOverrideRows.value)
        if (headerError) {
          appStore.showError(t(`admin.accounts.headerOverride.${headerError}`))
          return
        }
      }

      const built = buildUpdatePayload()
      if (!built) {
        appStore.showError(t('admin.accounts.bulkEdit.noFieldsSelected'))
        return
      }

      const canContinue = await preCheckMixedChannelRisk(built)
      if (!canContinue) return

      await submitBulkUpdate(built)
    }

    const submitBulkUpdate = async (baseUpdates: Record<string, unknown>) => {
      // 无论是预检查确认还是 409 兜底确认，只要 mixedChannelConfirmed 为 true 就带上 flag
      const updates = mixedChannelConfirmed.value
        ? { ...baseUpdates, confirm_mixed_channel_risk: true }
        : baseUpdates

      submitting.value = true

      try {
        const res = targetMode.value === 'filtered' && props.target?.filters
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
            appStore.showSuccess(t('admin.accounts.bulkEdit.successWithInherited', {
              count: success,
              inherited
            }))
          } else {
            appStore.showSuccess(t('admin.accounts.bulkEdit.success', { count: success }))
          }
        } else if (success > 0) {
          const key = inherited > 0
            ? 'admin.accounts.bulkEdit.partialSuccessWithInherited'
            : 'admin.accounts.bulkEdit.partialSuccess'
          appStore.showError(t(key, { success, failed, inherited }))
        } else {
          appStore.showError(t('admin.accounts.bulkEdit.failed'))
        }

        if (success > 0) {
          pendingUpdatesForConfirm.value = null
          emit('updated')
          handleClose()
        }
      } catch (error: any) {
        // 兜底：多平台混合场景下，预检查跳过，由后端 409 触发确认框
        if (error.status === 409 && error.error === 'mixed_channel_warning') {
          pendingUpdatesForConfirm.value = baseUpdates
          mixedChannelWarningMessage.value = error.message
          showMixedChannelWarning.value = true
        } else if (error.reason === 'OPENAI_LONG_CONTEXT_PARENT_REQUIRED') {
          appStore.showError(t('admin.accounts.bulkEdit.longContextParentRequired'))
        } else {
          appStore.showError(error.message || t('admin.accounts.bulkEdit.failed'))
          console.error('Error bulk updating accounts:', error)
        }
      } finally {
        submitting.value = false
      }
    }

    const handleMixedChannelConfirm = async () => {
      showMixedChannelWarning.value = false
      mixedChannelConfirmed.value = true
      if (pendingUpdatesForConfirm.value) {
        await submitBulkUpdate(pendingUpdatesForConfirm.value)
      }
    }

    const handleMixedChannelCancel = () => {
      showMixedChannelWarning.value = false
      pendingUpdatesForConfirm.value = null
    }

    // Reset form when modal closes
    watch(
      () => props.show,
      (newShow) => {
        if (!newShow) {
          // Reset all enable flags
          enableBaseUrl.value = false
          enableModelRestriction.value = false
          enableCustomErrorCodes.value = false
          enableInterceptWarmup.value = false
          enableHeaderOverride.value = false
          enableProxy.value = false
          enableConcurrency.value = false
          enableLoadFactor.value = false
          enablePriority.value = false
          enableRateMultiplier.value = false
          enableStatus.value = false
          enableGroups.value = false
          enableOpenAIPassthrough.value = false
          enableOpenAIPassthroughModelFilter.value = false
          enableOpenAIFlattenNamespaces.value = false
          enableOpenAILongContextBilling.value = false
          enableOpenAIIgnoreDefaultServiceTierDowngrade.value = false
          enableOpenAIImageSizeTiers.value = false
          enableOpenAIEndpointCapabilities.value = false
          enableOpenAIResponsesMode.value = false
          enableOpenAIWSMode.value = false
          enableOpenAIAPIKeyWSMode.value = false
          enableCodexCLIOnly.value = false
          enableCodexFingerprintMode.value = false
          codexFingerprintMode.value = 'device'
          enableOpenAICompactMode.value = false
          enableOpenAICompactModelMapping.value = false
          enableRpmLimit.value = false

          // Reset all values
          baseUrl.value = ''
          openaiPassthroughEnabled.value = false
          openaiPassthroughModelFilterEnabled.value = false
          openaiFlattenNamespacesEnabled.value = false
          openAILongContextBillingEnabled.value = false
          openAIIgnoreDefaultServiceTierDowngradeEnabled.value = false
          openAIImageSizeTiers.value = [...OPENAI_IMAGE_SIZE_TIERS]
          openAIEndpointCapabilities.value = ['chat_completions', 'embeddings']
          openAIResponsesMode.value = 'auto'
          modelRestrictionMode.value = 'whitelist'
          allowedModels.value = []
          modelMappings.value = []
          selectedErrorCodes.value = []
          customErrorCodeInput.value = null
          interceptWarmupRequests.value = false
          headerOverrideEnabled.value = false
          headerOverrideRows.value = []
          proxyId.value = null
          concurrency.value = null
          loadFactor.value = null
          priority.value = null
          rateMultiplier.value = null
          status.value = 'active'
          groupIds.value = []
          openaiOAuthResponsesWebSocketV2Mode.value = OPENAI_WS_MODE_OFF
          openaiAPIKeyResponsesWebSocketV2Mode.value = OPENAI_WS_MODE_OFF
          codexCLIOnlyEnabled.value = false
          openAICompactMode.value = 'auto'
          openAICompactModelMappings.value = []
          rpmLimitEnabled.value = false
          bulkBaseRpm.value = null
          bulkRpmStrategy.value = 'tiered'
          bulkRpmStickyBuffer.value = null
          userMsgQueueMode.value = null

          // Reset mixed channel warning state
          showMixedChannelWarning.value = false
          mixedChannelWarningMessage.value = ''
          pendingUpdatesForConfirm.value = null
          mixedChannelConfirmed.value = false
        }
      }
    )

    return { t, handleClose, handleSubmit, removeModelMapping, addModelMapping, addPresetMapping, commonErrorCodes, toggleErrorCode, addCustomErrorCode, removeErrorCode, toggleOpenAIEndpointCapability, removeOpenAICompactModelMapping, addOpenAICompactModelMapping, handleMixedChannelConfirm, handleMixedChannelCancel, submitting, targetMode, targetPreviewCount, targetSelectedPlatforms, isMixedPlatform, enableOpenAIPassthrough, openaiPassthroughEnabled, allOpenAIPassthroughCapable, enableOpenAIPassthroughModelFilter, openaiPassthroughModelFilterEnabled, enableOpenAIFlattenNamespaces, openaiFlattenNamespacesEnabled, allOpenAIOAuthOnly, enableOpenAILongContextBilling, openAILongContextBillingEnabled, enableOpenAIIgnoreDefaultServiceTierDowngrade, openAIIgnoreDefaultServiceTierDowngradeEnabled, allOpenAIAPIKey, enableOpenAIImageSizeTiers, openAIImageSizeTiers, enableBaseUrl, baseUrl, allTargetsGrok, enableModelRestriction, isOpenAIModelRestrictionDisabled, modelRestrictionMode, modelMappings, allowedModels, filteredPresets, enableCustomErrorCodes, selectedErrorCodes, customErrorCodeInput, enableInterceptWarmup, interceptWarmupRequests, enableHeaderOverride, headerOverrideEnabled, headerOverrideRows, allHeaderOverrideCapable, enableProxy, proxyId, enableConcurrency, concurrency, resolvedConcurrency, enableLoadFactor, loadFactor, enablePriority, priority, enableRateMultiplier, rateMultiplier, enableStatus, statusOptions, status, enableOpenAIWSMode, openAIWSModeHintKey, openAIWSModeOptions, openaiOAuthResponsesWebSocketV2Mode, allOpenAIOAuth, enableCodexCLIOnly, codexCLIOnlyEnabled, enableCodexFingerprintMode, codexFingerprintModeOptions, codexFingerprintMode, enableOpenAIEndpointCapabilities, openAIEndpointCapabilityOptions, openAIEndpointCapabilities, enableOpenAIResponsesMode, openAIResponsesModeApplicable, openAIResponsesModeOptions, openAIResponsesMode, openAITextGenerationCapabilityEnabled, enableOpenAIAPIKeyWSMode, openAIAPIKeyWSModeHintKey, openaiAPIKeyResponsesWebSocketV2Mode, enableOpenAICompactMode, openAICompactModeOptions, openAICompactMode, enableOpenAICompactModelMapping, openAICompactModelMappings, enableRpmLimit, rpmLimitEnabled, bulkBaseRpm, bulkRpmStrategy, bulkRpmStickyBuffer, umqModeOptions, userMsgQueueMode, allAnthropicOAuthOrSetupToken, enableGroups, groupIds, showMixedChannelWarning, mixedChannelWarningMessage }
  }, props)
  const { t, handleClose, handleSubmit, removeModelMapping, addModelMapping, addPresetMapping, commonErrorCodes, toggleErrorCode, addCustomErrorCode, removeErrorCode, toggleOpenAIEndpointCapability, removeOpenAICompactModelMapping, addOpenAICompactModelMapping, handleMixedChannelConfirm, handleMixedChannelCancel, submitting, targetMode, targetPreviewCount, targetSelectedPlatforms, isMixedPlatform, enableOpenAIPassthrough, openaiPassthroughEnabled, allOpenAIPassthroughCapable, enableOpenAIPassthroughModelFilter, openaiPassthroughModelFilterEnabled, enableOpenAIFlattenNamespaces, openaiFlattenNamespacesEnabled, allOpenAIOAuthOnly, enableOpenAILongContextBilling, openAILongContextBillingEnabled, enableOpenAIIgnoreDefaultServiceTierDowngrade, openAIIgnoreDefaultServiceTierDowngradeEnabled, allOpenAIAPIKey, enableOpenAIImageSizeTiers, openAIImageSizeTiers, enableBaseUrl, baseUrl, allTargetsGrok, enableModelRestriction, isOpenAIModelRestrictionDisabled, modelRestrictionMode, modelMappings, allowedModels, filteredPresets, enableCustomErrorCodes, selectedErrorCodes, customErrorCodeInput, enableInterceptWarmup, interceptWarmupRequests, enableHeaderOverride, headerOverrideEnabled, headerOverrideRows, allHeaderOverrideCapable, enableProxy, proxyId, enableConcurrency, concurrency, resolvedConcurrency, enableLoadFactor, loadFactor, enablePriority, priority, enableRateMultiplier, rateMultiplier, enableStatus, statusOptions, status, enableOpenAIWSMode, openAIWSModeHintKey, openAIWSModeOptions, openaiOAuthResponsesWebSocketV2Mode, allOpenAIOAuth, enableCodexCLIOnly, codexCLIOnlyEnabled, enableCodexFingerprintMode, codexFingerprintModeOptions, codexFingerprintMode, enableOpenAIEndpointCapabilities, openAIEndpointCapabilityOptions, openAIEndpointCapabilities, enableOpenAIResponsesMode, openAIResponsesModeApplicable, openAIResponsesModeOptions, openAIResponsesMode, openAITextGenerationCapabilityEnabled, enableOpenAIAPIKeyWSMode, openAIAPIKeyWSModeHintKey, openaiAPIKeyResponsesWebSocketV2Mode, enableOpenAICompactMode, openAICompactModeOptions, openAICompactMode, enableOpenAICompactModelMapping, openAICompactModelMappings, enableRpmLimit, rpmLimitEnabled, bulkBaseRpm, bulkRpmStrategy, bulkRpmStickyBuffer, umqModeOptions, userMsgQueueMode, allAnthropicOAuthOrSetupToken, enableGroups, groupIds, showMixedChannelWarning, mixedChannelWarningMessage } = $s
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.accounts.bulkEdit.title')}
              width="wide"
              onClose={handleClose}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" type="button" onClick={handleClose}>{t('common.cancel')}</button>
                  <button className="btn btn-primary" type="submit" form="bulk-edit-account-form" disabled={submitting.value}>
                    {submitting.value ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg> : null}
                    {submitting.value ? t('admin.accounts.bulkEdit.updating') : t('admin.accounts.bulkEdit.submit')}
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
                    {t('admin.accounts.bulkEdit.selectionInfo', { count: targetMode.value === 'filtered' ? targetPreviewCount.value : props.accountIds.length })}
                  </p>
                </div>
                {isMixedPlatform.value ? <div className="rounded-lg bg-amber-50/[0.15] p-4 dark:bg-amber-900/20">
                    <p className="text-sm text-amber-700 dark:text-amber-400">
                      <svg className="mr-1.5 inline h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"></path>
                      </svg>
                      {" "}
                      {t('admin.accounts.bulkEdit.mixedPlatformWarning', { platforms: targetSelectedPlatforms.value.join(', ') })}
                    </p>
                  </div> : null}
                {allOpenAIPassthroughCapable.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="flex-1 pr-4">
                        <label className="input-label mb-0" id="bulk-edit-openai-passthrough-label" htmlFor="bulk-edit-openai-passthrough-enabled">{t('admin.accounts.openai.oauthPassthrough')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.oauthPassthroughDesc')}</p>
                      </div>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-passthrough-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-openai-passthrough-body"
                        checked={chkChecked(enableOpenAIPassthrough.value, undefined, undefined)}
                        onChange={($event: any) => { enableOpenAIPassthrough.value = chkNext(enableOpenAIPassthrough.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    <div className={cls(!enableOpenAIPassthrough.value && 'pointer-events-none opacity-50')}
                      id="bulk-edit-openai-passthrough-body"
                      role="group"
                      aria-labelledby="bulk-edit-openai-passthrough-label">
                      <Toggle id="bulk-edit-openai-passthrough-toggle"
                        modelValue={openaiPassthroughEnabled.value}
                        onChange={(v: any) => { openaiPassthroughEnabled.value = v }} />
                    </div>
                  </div> : null}
                {allOpenAIPassthroughCapable.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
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
                        checked={chkChecked(enableOpenAIPassthroughModelFilter.value, undefined, undefined)}
                        onChange={($event: any) => { enableOpenAIPassthroughModelFilter.value = chkNext(enableOpenAIPassthroughModelFilter.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    <div className={cls(!enableOpenAIPassthroughModelFilter.value && 'pointer-events-none opacity-50')}
                      id="bulk-edit-openai-passthrough-model-filter-body"
                      role="group"
                      aria-labelledby="bulk-edit-openai-passthrough-model-filter-label">
                      <label className="flex items-center gap-2 text-sm">
                        <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                          type="checkbox"
                          data-testid="bulk-openai-passthrough-model-filter"
                          disabled={!enableOpenAIPassthroughModelFilter.value}
                          checked={chkChecked(openaiPassthroughModelFilterEnabled.value, undefined, undefined)}
                          onChange={($event: any) => { openaiPassthroughModelFilterEnabled.value = chkNext(openaiPassthroughModelFilterEnabled.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                        {" "}
                        {t('common.enabled')}
                      </label>
                    </div>
                  </div> : null}
                {allOpenAIOAuthOnly.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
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
                        checked={chkChecked(enableOpenAIFlattenNamespaces.value, undefined, undefined)}
                        onChange={($event: any) => { enableOpenAIFlattenNamespaces.value = chkNext(enableOpenAIFlattenNamespaces.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    <div className={cls(!enableOpenAIFlattenNamespaces.value && 'pointer-events-none opacity-50')}
                      id="bulk-edit-openai-flatten-namespaces-body"
                      role="group"
                      aria-labelledby="bulk-edit-openai-flatten-namespaces-label">
                      <Toggle id="bulk-edit-openai-flatten-namespaces-toggle"
                        modelValue={openaiFlattenNamespacesEnabled.value}
                        onChange={(v: any) => { openaiFlattenNamespacesEnabled.value = v }} />
                    </div>
                  </div> : null}
                {allOpenAIPassthroughCapable.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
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
                        checked={chkChecked(enableOpenAILongContextBilling.value, undefined, undefined)}
                        onChange={($event: any) => { enableOpenAILongContextBilling.value = chkNext(enableOpenAILongContextBilling.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    <div className={cls(!enableOpenAILongContextBilling.value && 'pointer-events-none opacity-50')}
                      id="bulk-edit-openai-long-context-billing-body"
                      role="group"
                      aria-labelledby="bulk-edit-openai-long-context-billing-label">
                      <Toggle data-testid="bulk-edit-openai-long-context-billing-toggle"
                        disabled={!enableOpenAILongContextBilling.value}
                        modelValue={openAILongContextBillingEnabled.value}
                        onChange={(v: any) => { openAILongContextBillingEnabled.value = v }} />
                    </div>
                    <p className="mt-3 rounded-lg bg-amber-50/[0.15] px-3 py-2 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
                      data-testid="bulk-edit-openai-long-context-shadow-hint">{t('admin.accounts.bulkEdit.longContextShadowHint')}</p>
                  </div> : null}
                {allOpenAIAPIKey.value ? <div className="border-t border-gray-200 pt-4 dark:border-dark-600">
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
                        checked={chkChecked(enableOpenAIIgnoreDefaultServiceTierDowngrade.value, undefined, undefined)}
                        onChange={($event: any) => { enableOpenAIIgnoreDefaultServiceTierDowngrade.value = chkNext(enableOpenAIIgnoreDefaultServiceTierDowngrade.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    <div className={cls(!enableOpenAIIgnoreDefaultServiceTierDowngrade.value && 'pointer-events-none opacity-50')}
                      id="bulk-edit-openai-ignore-default-service-tier-downgrade-body"
                      role="group"
                      aria-labelledby="bulk-edit-openai-ignore-default-service-tier-downgrade-label">
                      <button className={cls([
                    'relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2',
                    openAIIgnoreDefaultServiceTierDowngradeEnabled.value ? 'bg-primary-600' : 'bg-gray-200 dark:bg-dark-600'
                  ])}
                        type="button"
                        data-testid="bulk-edit-openai-ignore-default-service-tier-downgrade-toggle"
                        role="switch"
                        aria-labelledby="bulk-edit-openai-ignore-default-service-tier-downgrade-label"
                        disabled={!enableOpenAIIgnoreDefaultServiceTierDowngrade.value}
                        aria-checked={openAIIgnoreDefaultServiceTierDowngradeEnabled.value}
                        onClick={() => openAIIgnoreDefaultServiceTierDowngradeEnabled.value = !openAIIgnoreDefaultServiceTierDowngradeEnabled.value}>
                        <span className={cls([
                      'pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out',
                      openAIIgnoreDefaultServiceTierDowngradeEnabled.value ? 'translate-x-5' : 'translate-x-0'
                    ])}></span>
                      </button>
                    </div>
                  </div> : null}
                {allOpenAIPassthroughCapable.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between gap-4">
                      <label className="input-label mb-0"
                        id="bulk-edit-openai-image-size-tiers-label"
                        htmlFor="bulk-edit-openai-image-size-tiers-enabled">{t('admin.accounts.openai.imageSizeTiers')}</label>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-image-size-tiers-enabled"
                        data-testid="bulk-edit-openai-image-size-tiers-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-openai-image-size-tiers-body"
                        checked={chkChecked(enableOpenAIImageSizeTiers.value, undefined, undefined)}
                        onChange={($event: any) => { enableOpenAIImageSizeTiers.value = chkNext(enableOpenAIImageSizeTiers.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    <div className={cls(!enableOpenAIImageSizeTiers.value && 'pointer-events-none opacity-50')}
                      id="bulk-edit-openai-image-size-tiers-body"
                      role="group"
                      aria-labelledby="bulk-edit-openai-image-size-tiers-label">
                      <OpenAIImageSizeTiersField disabled={!enableOpenAIImageSizeTiers.value}
                        hideLabel
                        testIdPrefix="bulk-edit-openai-image-size-tier"
                        modelValue={openAIImageSizeTiers.value}
                        onUpdateModelValue={(v: any) => { openAIImageSizeTiers.value = v }} />
                    </div>
                  </div> : null}
                <div className="border-t border-[var(--surface-edge)] pt-4">
                  <div className="mb-3 flex items-center justify-between">
                    <label className="input-label mb-0" id="bulk-edit-base-url-label" htmlFor="bulk-edit-base-url-enabled">{t('admin.accounts.baseUrl')}</label>
                    <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                      id="bulk-edit-base-url-enabled"
                      type="checkbox"
                      aria-controls="bulk-edit-base-url"
                      checked={chkChecked(enableBaseUrl.value, undefined, undefined)}
                      onChange={($event: any) => { enableBaseUrl.value = chkNext(enableBaseUrl.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                  </div>
                  <input className={cls("input", !enableBaseUrl.value && 'cursor-not-allowed opacity-50')}
                    id="bulk-edit-base-url"
                    type="text"
                    disabled={!enableBaseUrl.value}
                    placeholder={t('admin.accounts.bulkEdit.baseUrlPlaceholder')}
                    aria-labelledby="bulk-edit-base-url-label"
                    value={baseUrl.value ?? ''}
                    onChange={($event: any) => { baseUrl.value = $event.target.value }} />
                  {allTargetsGrok.value ? <GrokBaseUrlPresets className="mt-2" onSelect={($event: any) => { baseUrl.value = $event; enableBaseUrl.value = true }} /> : null}
                  <p className="input-hint">{t('admin.accounts.bulkEdit.baseUrlNotice')}</p>
                </div>
                <div className="border-t border-[var(--surface-edge)] pt-4">
                  <div className="mb-3 flex items-center justify-between">
                    <label className="input-label mb-0" id="bulk-edit-model-restriction-label" htmlFor="bulk-edit-model-restriction-enabled">{t('admin.accounts.modelRestriction')}</label>
                    <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                      id="bulk-edit-model-restriction-enabled"
                      type="checkbox"
                      aria-controls="bulk-edit-model-restriction-body"
                      checked={chkChecked(enableModelRestriction.value, undefined, undefined)}
                      onChange={($event: any) => { enableModelRestriction.value = chkNext(enableModelRestriction.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                  </div>
                  <div className={cls(!enableModelRestriction.value && 'pointer-events-none opacity-50')}
                    id="bulk-edit-model-restriction-body"
                    role="group"
                    aria-labelledby="bulk-edit-model-restriction-label">
                    {isOpenAIModelRestrictionDisabled.value ? <div className="rounded-lg bg-amber-50/[0.15] p-3 dark:bg-amber-900/20">
                        <p className="text-xs text-amber-700 dark:text-amber-400">{t('admin.accounts.openai.modelRestrictionDisabledByPassthrough')}</p>
                      </div> : <Fragment><div className="mb-4 flex gap-2">
                          <button className={cls([
                        'flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-all',
                        modelRestrictionMode.value === 'whitelist'
                          ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                          : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:bg-dark-500'
                      ])}
                            type="button"
                            onClick={() => modelRestrictionMode.value = 'whitelist'}>
                            <svg className="mr-1.5 inline h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                            </svg>
                            {" "}
                            {t('admin.accounts.modelWhitelist')}
                          </button>
                          <button className={cls([
                        'flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-all',
                        modelRestrictionMode.value === 'mapping'
                          ? 'bg-purple-100/[0.15] text-purple-700 dark:bg-purple-900/30 dark:text-purple-400'
                          : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:bg-dark-500'
                      ])}
                            type="button"
                            onClick={() => modelRestrictionMode.value = 'mapping'}>
                            <svg className="mr-1.5 inline h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"></path>
                            </svg>
                            {" "}
                            {t('admin.accounts.modelMapping')}
                          </button>
                        </div>{modelRestrictionMode.value === 'whitelist' ? <div>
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
                            <ModelWhitelistSelector modelMappings={modelMappings.value}
                              platforms={targetSelectedPlatforms.value}
                              modelValue={allowedModels.value}
                              onUpdateModelValue={(v: any) => { allowedModels.value = v }} />
                            <p className="text-xs surface-muted">
                              {t('admin.accounts.selectedModels', { count: allowedModels.value.length })}
                              {" "}
                              {allowedModels.value.length === 0 ? <span>{t('admin.accounts.supportsAllModels')}</span> : null}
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
                            {modelMappings.value.length > 0 ? <div className="mb-3 space-y-2">
                                {vFor(modelMappings.value, (mapping, index) => (<div className="flex items-center gap-2" key={index}>
                                    <input className="input flex-1"
                                      type="text"
                                      placeholder={t('admin.accounts.requestModel')}
                                      value={mapping.from ?? ''}
                                      onChange={($event: any) => { mapping.from = $event.target.value }} />
                                    <svg className="h-4 w-4 flex-shrink-0 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3"></path>
                                    </svg>
                                    <input className="input flex-1"
                                      type="text"
                                      placeholder={t('admin.accounts.actualModel')}
                                      value={mapping.to ?? ''}
                                      onChange={($event: any) => { mapping.to = $event.target.value }} />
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
                              {vFor(filteredPresets.value, (preset) => (<button className={cls(['rounded-lg px-3 py-1 text-xs transition-colors', preset.color])}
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
                      checked={chkChecked(enableCustomErrorCodes.value, undefined, undefined)}
                      onChange={($event: any) => { enableCustomErrorCodes.value = chkNext(enableCustomErrorCodes.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                  </div>
                  {enableCustomErrorCodes.value ? <div className="space-y-3" id="bulk-edit-custom-error-codes-body">
                      <div className="rounded-lg bg-amber-50/[0.15] p-3 dark:bg-amber-900/20">
                        <p className="text-xs text-amber-700 dark:text-amber-400">
                          <Icon className="mr-1 inline" name="exclamationTriangle" size="sm" strokeWidth={2} />
                          {" "}
                          {t('admin.accounts.customErrorCodesWarning')}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {vFor(commonErrorCodes, (code) => (<button className={cls([
                      'rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                      selectedErrorCodes.value.includes(code.value)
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
                          value={customErrorCodeInput.value ?? ''}
                          onChange={($event: any) => { customErrorCodeInput.value = toNumber($event.target.value) }} />
                        <button className="btn btn-secondary px-3" type="button" onClick={addCustomErrorCode}>
                          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"></path>
                          </svg>
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {vFor(selectedErrorCodes.value.sort((a, b) => a - b), (code) => (<span className="inline-flex items-center gap-1 rounded-md bg-red-100/[0.15] px-2.5 py-0.5 text-sm font-medium text-red-700 dark:bg-red-900/30 dark:text-red-400"
                            key={code}>
                            {code}
                            {" "}
                            <button className="hover:text-red-900 dark:hover:text-red-300 surface-control"
                              type="button"
                              onClick={() => removeErrorCode(code)}><Icon className="h-3.5 w-3.5" name="x" size="xs" strokeWidth={2} /></button>
                          </span>))}
                        {selectedErrorCodes.value.length === 0 ? <span className="text-xs surface-muted">{t('admin.accounts.noneSelectedUsesDefault')}</span> : null}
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
                      checked={chkChecked(enableInterceptWarmup.value, undefined, undefined)}
                      onChange={($event: any) => { enableInterceptWarmup.value = chkNext(enableInterceptWarmup.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                  </div>
                  {enableInterceptWarmup.value ? <div className="mt-3" id="bulk-edit-intercept-warmup-body">
                      <Toggle modelValue={interceptWarmupRequests.value} onChange={(v: any) => { interceptWarmupRequests.value = v }} />
                    </div> : null}
                </div>
                {allHeaderOverrideCapable.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="flex items-center justify-between">
                      <div className="flex-1 pr-4">
                        <label className="input-label mb-0" id="bulk-edit-header-override-label" htmlFor="bulk-edit-header-override-enabled">{t('admin.accounts.headerOverride.title')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.headerOverride.hint')}</p>
                      </div>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-header-override-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-header-override-body"
                        checked={chkChecked(enableHeaderOverride.value, undefined, undefined)}
                        onChange={($event: any) => { enableHeaderOverride.value = chkNext(enableHeaderOverride.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    {enableHeaderOverride.value ? <div className="mt-3 space-y-3" id="bulk-edit-header-override-body">
                        <Toggle modelValue={headerOverrideEnabled.value} onChange={(v: any) => { headerOverrideEnabled.value = v }} />
                        {headerOverrideEnabled.value ? <div className="space-y-3">
                            <div className="rounded-lg bg-blue-50/[0.15] p-3 dark:bg-blue-900/20">
                              <p className="text-xs text-blue-700 dark:text-blue-400">
                                <Icon className="mr-1 inline" name="exclamationCircle" size="sm" strokeWidth={2} />
                                {" "}
                                {t('admin.accounts.headerOverride.info')}
                              </p>
                            </div>
                            <p className="text-xs text-amber-600 dark:text-amber-400">{t('admin.accounts.headerOverride.bulkReplaceHint')}</p>
                            <HeaderOverrideEditor rows={headerOverrideRows.value} onUpdateRows={($event: any) => headerOverrideRows.value = $event} />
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
                      checked={chkChecked(enableProxy.value, undefined, undefined)}
                      onChange={($event: any) => { enableProxy.value = chkNext(enableProxy.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                  </div>
                  <div className={cls(!enableProxy.value && 'pointer-events-none opacity-50')} id="bulk-edit-proxy-body">
                    <ProxySelector proxies={props.proxies}
                      aria-labelledby="bulk-edit-proxy-label"
                      modelValue={proxyId.value}
                      onUpdateModelValue={(v: any) => { proxyId.value = v }} />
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
                        checked={chkChecked(enableConcurrency.value, undefined, undefined)}
                        onChange={($event: any) => { enableConcurrency.value = chkNext(enableConcurrency.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    <input className={cls("input", !enableConcurrency.value && 'cursor-not-allowed opacity-50')}
                      id="bulk-edit-concurrency"
                      type="number"
                      inputMode="numeric"
                      min="1"
                      step="1"
                      placeholder="1"
                      disabled={!enableConcurrency.value}
                      aria-labelledby="bulk-edit-concurrency-label"
                      value={concurrency.value ?? ''}
                      onBlur={($event: any) => { concurrency.value = normalizePositiveIntOnBlur($event.target.value) }}
                      onChange={($event: any) => { concurrency.value = $event.target.value === '' ? '' : Number($event.target.value) }} />
                  </div>
                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <label className="input-label mb-0" id="bulk-edit-load-factor-label" htmlFor="bulk-edit-load-factor-enabled">{t('admin.accounts.loadFactor')}</label>
                      <input className="h-4 w-4 shrink-0 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-load-factor-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-load-factor"
                        checked={chkChecked(enableLoadFactor.value, undefined, undefined)}
                        onChange={($event: any) => { enableLoadFactor.value = chkNext(enableLoadFactor.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    <input className={cls("input", !enableLoadFactor.value && 'cursor-not-allowed opacity-50')}
                      id="bulk-edit-load-factor"
                      type="number"
                      inputMode="numeric"
                      min="1"
                      step="1"
                      placeholder={String(resolvedConcurrency.value)}
                      disabled={!enableLoadFactor.value}
                      aria-labelledby="bulk-edit-load-factor-label"
                      value={loadFactor.value ?? ''}
                      onBlur={($event: any) => { loadFactor.value = resolveOptionalPositiveIntInput($event.target.value) }}
                      onChange={($event: any) => { loadFactor.value = $event.target.value === '' ? '' : Number($event.target.value) }} />
                    <p className="input-hint">{t('admin.accounts.loadFactorHint')}</p>
                  </div>
                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <label className="input-label mb-0" id="bulk-edit-priority-label" htmlFor="bulk-edit-priority-enabled">{t('admin.accounts.priority')}</label>
                      <input className="h-4 w-4 shrink-0 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-priority-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-priority"
                        checked={chkChecked(enablePriority.value, undefined, undefined)}
                        onChange={($event: any) => { enablePriority.value = chkNext(enablePriority.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    <input className={cls("input", !enablePriority.value && 'cursor-not-allowed opacity-50')}
                      id="bulk-edit-priority"
                      type="number"
                      inputMode="numeric"
                      min="1"
                      step="1"
                      placeholder="1"
                      disabled={!enablePriority.value}
                      aria-labelledby="bulk-edit-priority-label"
                      value={priority.value ?? ''}
                      onBlur={($event: any) => { priority.value = normalizePositiveIntOnBlur($event.target.value) }}
                      onChange={($event: any) => { priority.value = $event.target.value === '' ? '' : Number($event.target.value) }} />
                  </div>
                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <label className="input-label mb-0" id="bulk-edit-rate-multiplier-label" htmlFor="bulk-edit-rate-multiplier-enabled">{t('admin.accounts.billingRateMultiplier')}</label>
                      <input className="h-4 w-4 shrink-0 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-rate-multiplier-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-rate-multiplier"
                        checked={chkChecked(enableRateMultiplier.value, undefined, undefined)}
                        onChange={($event: any) => { enableRateMultiplier.value = chkNext(enableRateMultiplier.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    <input className={cls("input", !enableRateMultiplier.value && 'cursor-not-allowed opacity-50')}
                      id="bulk-edit-rate-multiplier"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      placeholder="1"
                      disabled={!enableRateMultiplier.value}
                      aria-labelledby="bulk-edit-rate-multiplier-label"
                      value={rateMultiplier.value ?? ''}
                      onBlur={($event: any) => { rateMultiplier.value = normalizeNonNegativeNumberOnBlur($event.target.value) }}
                      onChange={($event: any) => { rateMultiplier.value = $event.target.value === '' ? '' : Number($event.target.value) }} />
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
                      checked={chkChecked(enableStatus.value, undefined, undefined)}
                      onChange={($event: any) => { enableStatus.value = chkNext(enableStatus.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                  </div>
                  <div className={cls(!enableStatus.value && 'pointer-events-none opacity-50')} id="bulk-edit-status">
                    <Select options={statusOptions.value}
                      aria-labelledby="bulk-edit-status-label"
                      value={status.value}
                      onChange={(v: any) => { status.value = v }} />
                  </div>
                </div>
                {allOpenAIOAuth.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <label className="input-label mb-0" id="bulk-edit-openai-ws-mode-label" htmlFor="bulk-edit-openai-ws-mode-enabled">{t('admin.accounts.openai.wsMode')}</label>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-ws-mode-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-openai-ws-mode"
                        checked={chkChecked(enableOpenAIWSMode.value, undefined, undefined)}
                        onChange={($event: any) => { enableOpenAIWSMode.value = chkNext(enableOpenAIWSMode.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    <div className={cls(!enableOpenAIWSMode.value && 'pointer-events-none opacity-50')} id="bulk-edit-openai-ws-mode">
                      <p className="mb-3 text-xs surface-muted">{t('admin.accounts.openai.wsModeDesc')}</p>
                      {openAIWSModeHintKey.value ? <p className="mb-3 text-xs surface-muted">{t(openAIWSModeHintKey.value)}</p> : null}
                      <Select data-testid="bulk-edit-openai-ws-mode-select"
                        options={openAIWSModeOptions.value}
                        aria-labelledby="bulk-edit-openai-ws-mode-label"
                        value={openaiOAuthResponsesWebSocketV2Mode.value}
                        onChange={(v: any) => { openaiOAuthResponsesWebSocketV2Mode.value = v }} />
                    </div>
                  </div> : null}
                {allOpenAIOAuth.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <label className="input-label mb-0"
                        id="bulk-edit-openai-codex-cli-only-label"
                        htmlFor="bulk-edit-openai-codex-cli-only-enabled">{t('admin.accounts.openai.codexCLIOnly')}</label>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-codex-cli-only-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-openai-codex-cli-only"
                        checked={chkChecked(enableCodexCLIOnly.value, undefined, undefined)}
                        onChange={($event: any) => { enableCodexCLIOnly.value = chkNext(enableCodexCLIOnly.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    <div className={cls(!enableCodexCLIOnly.value && 'pointer-events-none opacity-50')} id="bulk-edit-openai-codex-cli-only">
                      <p className="mb-3 text-xs surface-muted">{t('admin.accounts.openai.codexCLIOnlyDesc')}</p>
                      <Toggle id="bulk-edit-openai-codex-cli-only-toggle"
                        modelValue={codexCLIOnlyEnabled.value}
                        onChange={(v: any) => { codexCLIOnlyEnabled.value = v }} />
                    </div>
                  </div> : null}
                {allOpenAIOAuthOnly.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <label className="input-label mb-0">{t('admin.accounts.openai.codexFingerprintMode')}</label>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-codex-fingerprint-mode-enabled"
                        data-testid="bulk-codex-fingerprint-mode-enabled"
                        type="checkbox"
                        checked={chkChecked(enableCodexFingerprintMode.value, undefined, undefined)}
                        onChange={($event: any) => { enableCodexFingerprintMode.value = chkNext(enableCodexFingerprintMode.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    <div className={cls(!enableCodexFingerprintMode.value && 'pointer-events-none opacity-50')}>
                      <p className="mb-2 text-xs surface-muted">{t('admin.accounts.openai.codexFingerprintModeDesc')}</p>
                      <Select data-testid="bulk-codex-fingerprint-mode-select"
                        options={codexFingerprintModeOptions.value}
                        value={codexFingerprintMode.value}
                        onChange={(v: any) => { codexFingerprintMode.value = v }} />
                    </div>
                  </div> : null}
                {allOpenAIAPIKey.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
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
                        checked={chkChecked(enableOpenAIEndpointCapabilities.value, undefined, undefined)}
                        onChange={($event: any) => { enableOpenAIEndpointCapabilities.value = chkNext(enableOpenAIEndpointCapabilities.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    <div className={cls(!enableOpenAIEndpointCapabilities.value && 'pointer-events-none opacity-50')}
                      id="bulk-edit-openai-endpoint-capabilities-body"
                      role="group"
                      aria-labelledby="bulk-edit-openai-endpoint-capabilities-label">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {vFor(openAIEndpointCapabilityOptions.value, (option) => (<label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--surface-edge)] px-3 py-2 text-sm"
                            key={option.value}>
                            <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                              type="checkbox"
                              disabled={!enableOpenAIEndpointCapabilities.value}
                              data-testid={`bulk-edit-openai-endpoint-capability-${option.value}`}
                              checked={openAIEndpointCapabilities.value.includes(option.value)}
                              onChange={($event: any) => toggleOpenAIEndpointCapability(option.value, $event)} />
                            <span className="surface-muted">{option.label}</span>
                          </label>))}
                      </div>
                    </div>
                  </div> : null}
                {allOpenAIAPIKey.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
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
                        checked={chkChecked(enableOpenAIResponsesMode.value, undefined, undefined)}
                        onChange={($event: any) => { enableOpenAIResponsesMode.value = chkNext(enableOpenAIResponsesMode.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    <div className={cls(!enableOpenAIResponsesMode.value && 'pointer-events-none opacity-50')}
                      id="bulk-edit-openai-responses-mode-body"
                      role="group"
                      aria-labelledby="bulk-edit-openai-responses-mode-label">
                      <Select disabled={!enableOpenAIResponsesMode.value || !openAIResponsesModeApplicable.value}
                        data-testid="bulk-edit-openai-responses-mode-select"
                        options={openAIResponsesModeOptions.value}
                        aria-labelledby="bulk-edit-openai-responses-mode-label"
                        value={openAIResponsesMode.value}
                        onChange={(v: any) => { openAIResponsesMode.value = v }} />
                      {enableOpenAIEndpointCapabilities.value && !openAITextGenerationCapabilityEnabled.value ? <p className="mt-2 rounded-lg bg-amber-50/[0.15] px-3 py-2 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
                          data-testid="bulk-edit-openai-responses-mode-not-applicable">{t('admin.accounts.openai.responsesModeTextDisabledHint')}</p> : null}
                    </div>
                  </div> : null}
                {allOpenAIAPIKey.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <label className="input-label mb-0"
                        id="bulk-edit-openai-apikey-ws-mode-label"
                        htmlFor="bulk-edit-openai-apikey-ws-mode-enabled">{t('admin.accounts.openai.wsMode')}</label>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-apikey-ws-mode-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-openai-apikey-ws-mode"
                        checked={chkChecked(enableOpenAIAPIKeyWSMode.value, undefined, undefined)}
                        onChange={($event: any) => { enableOpenAIAPIKeyWSMode.value = chkNext(enableOpenAIAPIKeyWSMode.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    <div className={cls(!enableOpenAIAPIKeyWSMode.value && 'pointer-events-none opacity-50')}
                      id="bulk-edit-openai-apikey-ws-mode">
                      <p className="mb-3 text-xs surface-muted">{t('admin.accounts.openai.wsModeDesc')}</p>
                      {openAIAPIKeyWSModeHintKey.value ? <p className="mb-3 text-xs surface-muted">{t(openAIAPIKeyWSModeHintKey.value)}</p> : null}
                      <Select data-testid="bulk-edit-openai-apikey-ws-mode-select"
                        options={openAIWSModeOptions.value}
                        aria-labelledby="bulk-edit-openai-apikey-ws-mode-label"
                        value={openaiAPIKeyResponsesWebSocketV2Mode.value}
                        onChange={(v: any) => { openaiAPIKeyResponsesWebSocketV2Mode.value = v }} />
                    </div>
                  </div> : null}
                {allOpenAIPassthroughCapable.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="flex-1 pr-4">
                        <label className="input-label mb-0" id="bulk-edit-openai-compact-mode-label" htmlFor="bulk-edit-openai-compact-mode-enabled">{t('admin.accounts.openai.compactMode')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.compactModeDesc')}</p>
                      </div>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-openai-compact-mode-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-openai-compact-mode"
                        checked={chkChecked(enableOpenAICompactMode.value, undefined, undefined)}
                        onChange={($event: any) => { enableOpenAICompactMode.value = chkNext(enableOpenAICompactMode.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    <div className={cls(!enableOpenAICompactMode.value && 'pointer-events-none opacity-50')} id="bulk-edit-openai-compact-mode">
                      <Select data-testid="bulk-edit-openai-compact-mode-select"
                        options={openAICompactModeOptions.value}
                        aria-labelledby="bulk-edit-openai-compact-mode-label"
                        value={openAICompactMode.value}
                        onChange={(v: any) => { openAICompactMode.value = v }} />
                    </div>
                  </div> : null}
                {allOpenAIPassthroughCapable.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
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
                        checked={chkChecked(enableOpenAICompactModelMapping.value, undefined, undefined)}
                        onChange={($event: any) => { enableOpenAICompactModelMapping.value = chkNext(enableOpenAICompactModelMapping.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    <div className={cls(!enableOpenAICompactModelMapping.value && 'pointer-events-none opacity-50')}
                      id="bulk-edit-openai-compact-model-mapping">
                      {openAICompactModelMappings.value.length > 0 ? <div className="mb-3 space-y-2">
                          {vFor(openAICompactModelMappings.value, (mapping, index) => (<div className="flex items-center gap-2" key={index}>
                              <input className="input flex-1"
                                type="text"
                                placeholder={t('admin.accounts.fromModel')}
                                data-testid="bulk-edit-openai-compact-model-mapping-input"
                                value={mapping.from ?? ''}
                                onChange={($event: any) => { mapping.from = $event.target.value }} />
                              <span className="surface-muted">→</span>
                              <input className="input flex-1"
                                type="text"
                                placeholder={t('admin.accounts.toModel')}
                                data-testid="bulk-edit-openai-compact-model-mapping-input"
                                value={mapping.to ?? ''}
                                onChange={($event: any) => { mapping.to = $event.target.value }} />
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
                {allAnthropicOAuthOrSetupToken.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <label className="input-label mb-0" id="bulk-edit-rpm-limit-label" htmlFor="bulk-edit-rpm-limit-enabled">{t('admin.accounts.quotaControl.rpmLimit.label')}</label>
                      <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                        id="bulk-edit-rpm-limit-enabled"
                        type="checkbox"
                        aria-controls="bulk-edit-rpm-limit-body"
                        checked={chkChecked(enableRpmLimit.value, undefined, undefined)}
                        onChange={($event: any) => { enableRpmLimit.value = chkNext(enableRpmLimit.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                    </div>
                    <div className={cls(!enableRpmLimit.value && 'pointer-events-none opacity-50')}
                      id="bulk-edit-rpm-limit-body"
                      role="group"
                      aria-labelledby="bulk-edit-rpm-limit-label">
                      <div className="mb-3 flex items-center justify-between">
                        <span className="text-sm surface-muted">{t('admin.accounts.quotaControl.rpmLimit.hint')}</span>
                        <Toggle modelValue={rpmLimitEnabled.value} onChange={(v: any) => { rpmLimitEnabled.value = v }} />
                      </div>
                      {rpmLimitEnabled.value ? <div className="space-y-3">
                          <div>
                            <label className="input-label text-xs">{t('admin.accounts.quotaControl.rpmLimit.baseRpm')}</label>
                            <input className="input"
                              type="number"
                              min="1"
                              max="1000"
                              step="1"
                              placeholder={t('admin.accounts.quotaControl.rpmLimit.baseRpmPlaceholder')}
                              value={bulkBaseRpm.value ?? ''}
                              onChange={($event: any) => { bulkBaseRpm.value = toNumber($event.target.value) }} />
                            <p className="input-hint">{t('admin.accounts.quotaControl.rpmLimit.baseRpmHint')}</p>
                          </div>
                          <div>
                            <label className="input-label text-xs">{t('admin.accounts.quotaControl.rpmLimit.strategy')}</label>
                            <div className="flex gap-2">
                              <button className={cls([
                          'flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-all',
                          bulkRpmStrategy.value === 'tiered'
                            ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                            : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:bg-dark-500'
                        ])}
                                type="button"
                                onClick={() => bulkRpmStrategy.value = 'tiered'}>{t('admin.accounts.quotaControl.rpmLimit.strategyTiered')}</button>
                              <button className={cls([
                          'flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-all',
                          bulkRpmStrategy.value === 'sticky_exempt'
                            ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                            : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:bg-dark-500'
                        ])}
                                type="button"
                                onClick={() => bulkRpmStrategy.value = 'sticky_exempt'}>{t('admin.accounts.quotaControl.rpmLimit.strategyStickyExempt')}</button>
                            </div>
                          </div>
                          {bulkRpmStrategy.value === 'tiered' ? <div>
                              <label className="input-label text-xs">{t('admin.accounts.quotaControl.rpmLimit.stickyBuffer')}</label>
                              <input className="input"
                                type="number"
                                min="1"
                                step="1"
                                placeholder={t('admin.accounts.quotaControl.rpmLimit.stickyBufferPlaceholder')}
                                value={bulkRpmStickyBuffer.value ?? ''}
                                onChange={($event: any) => { bulkRpmStickyBuffer.value = toNumber($event.target.value) }} />
                              <p className="input-hint">{t('admin.accounts.quotaControl.rpmLimit.stickyBufferHint')}</p>
                            </div> : null}
                        </div> : null}
                    </div>
                    <div className="mt-4">
                      <label className="input-label">{t('admin.accounts.quotaControl.rpmLimit.userMsgQueue')}</label>
                      <p className="mt-1 text-xs mb-2 surface-muted">{t('admin.accounts.quotaControl.rpmLimit.userMsgQueueHint')}</p>
                      <div className="flex space-x-2">
                        {vFor(umqModeOptions.value, (opt) => (<button className={cls([
                      'px-3 py-1.5 text-sm rounded-md border transition-colors',
                      userMsgQueueMode.value === opt.value
                        ? 'bg-primary-600 text-white border-primary-600'
                        : 'surface-inset surface-muted border-[var(--surface-edge)] hover:surface-hover dark:hover:surface-hover'
                    ])}
                            type="button"
                            onClick={() => userMsgQueueMode.value = userMsgQueueMode.value === opt.value ? null : opt.value}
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
                      checked={chkChecked(enableGroups.value, undefined, undefined)}
                      onChange={($event: any) => { enableGroups.value = chkNext(enableGroups.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                  </div>
                  <div className={cls(!enableGroups.value && 'pointer-events-none opacity-50')} id="bulk-edit-groups">
                    <GroupSelector groups={props.groups}
                      aria-labelledby="bulk-edit-groups-label"
                      value={groupIds.value}
                      onChange={(v: any) => { groupIds.value = v }} />
                  </div>
                </div>
              </form>
            </BaseDialog>
      <ConfirmDialog open={showMixedChannelWarning.value}
              title={t('admin.accounts.mixedChannelWarningTitle')}
              message={mixedChannelWarningMessage.value}
              confirmText={t('common.confirm')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={handleMixedChannelConfirm}
              onClose={handleMixedChannelCancel} />
    </>
  )
}
