/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */
import { cls, sty } from '@/utils/classNames'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/stores/app'
import { Fragment, useEffect, useRef, useState } from 'react'
import { SCHEDULING_THRESHOLD_PLATFORMS } from '@/api/admin/settings'
import CNOAuthPanel from './CNOAuthPanel'
import { isCNOAuthPlatform } from '@/api/admin/cnOAuth'
import OutboundIdentityEditor from './OutboundIdentityEditor'
import CodexCLIEditor from './CodexCLIEditor'
import type { CodexCLIAccountPatch, CodexCLIAccountView } from '@/api/admin/codexCli'
import type { IdentitySelection } from '@/api/admin/outboundIdentity'
import { accountOAuthOwnerSnapshot } from '@/utils/accountOAuthOwnerSnapshot'
import { assertCredentialOwner, credentialOwner } from '@/features/admin/safety'
import StepFunUsageSettings from './StepFunUsageSettings'
import { adminAPI } from '@/api/admin'
import { useQuotaNotifyState } from '@/lib/quotaNotifyState'
import type {
  Account,
  Proxy,
  AdminGroup,
  Group,
  CheckMixedChannelResponse,
  OpenAICompactMode,
  OpenAIResponsesMode,
  OpenAIEndpointCapability,
  OllamaCloudUsageState,
  GrokMediaEligibilityMode,
  GrokMediaEligibilityState,
  GrokModelDiagnostics,

  TempUnschedulableScope
} from '@/types'
import { getTimezoneOptions } from '@/utils/timezones'
import { getCountryOptions } from '@/utils/countries'
import UpstreamRequestIdHeaderField from '@/components/account/UpstreamRequestIdHeaderField'
import OpenAIImageSizeTiersField from '@/components/account/OpenAIImageSizeTiersField'
import {
  OPENAI_IMAGE_SIZE_TIERS,
  applyOpenAIImageSizeTiersToExtra,
  readOpenAIImageSizeTiers,
  type OpenAIImageSizeTier
} from '@/components/account/openaiImageSizeTiers'
import QuotaLimitCard from '@/components/account/QuotaLimitCard'
import GrokBaseUrlPresets from '@/components/account/GrokBaseUrlPresets'
import CnBaseUrlPresets from '@/components/account/CnBaseUrlPresets'
import {
  applyExplicitCacheUpstreamCredentials,
  isOfficialGeminiBaseUrl,
  normalizeExplicitCacheUpstreamMaxTTL
} from '@/utils/geminiExplicitCache'
import { extractApiErrorMessage } from '@/utils/apiError'
import OpenCodeGoProtocolRulesEditor from '@/components/account/OpenCodeGoProtocolRulesEditor'
import HeaderOverrideEditor from '@/components/account/HeaderOverrideEditor'
import OllamaCloudUsageSettings from '@/components/account/OllamaCloudUsageSettings'
import {
  applyAntigravityProjectID,
  applyHeaderOverride,
  applyInterceptWarmup,
  applyOpenCodeGoProtocolRules,
  applyPlanType,
  buildPlanTypeOptions,
  cloneOpenCodeGoProtocolRules,
  defaultOpenCodeProtocolRules,
  defaultProviderApiProtocol,
  defaultProviderProtocolRules,
  isMultiProtocolApiKeyPlatform,
  isStepFunPlanCNBase,
  stepFunUsageQueryMode,
  parseOllamaMonthlyCreditUsd,
  parseOpenCodeGoProtocolRules,
  providerAccountModes,
  providerModeLabel,
  providerNativeProtocols,
  providerRoutesByModel,
  resolveProviderAccountMode,
  readPlanType,
  resolveOpenCodeAccountMode,
  isCustomGrokBaseUrl,
  isHeaderOverrideCapable,
  splitHeaderOverridesObject,
  validateHeaderOverrideRows,
  cnSupportsNativeResponses,
  defaultCNAdaptiveBaseUrls,
  defaultCNBaseUrl,
  isCNProviderPlatform,
  HEADER_OVERRIDE_ENABLED_CREDENTIAL_KEY,
  HEADER_OVERRIDES_CREDENTIAL_KEY,
  type CnAccountMode,
  type CnApiProtocol,
  type CnNativeApiProtocol,
  type CnProviderPlatform,
  type HeaderOverrideRow,
  type OpenCodeAccountMode,
  type OpenCodeGoProtocolRule
} from '@/components/account/credentialsBuilder'
import {
  formatDateTime,
  formatDateTimeLocalInput,
  getBrowserTimeZone,
  parseDateTimeLocalInput
} from '@/utils/format'
import { createStableObjectKeyResolver } from '@/utils/stableObjectKey'
import { supportsAccountQuota } from '@/utils/accountQuota'
import { getAccountExpiryTimestamp } from '@/components/account/accountExpiry'
import { allSelectedGroupsEnableLongContextPricing } from '@/components/account/longContextBilling'
import {
  OPENAI_IGNORE_DEFAULT_SERVICE_TIER_DOWNGRADE_EXTRA_KEY,
  isCustomOpenAIBaseUrl
} from '@/components/account/openaiServiceTierBilling'
import { VERTEX_LOCATION_OPTIONS } from '@/constants/account'
import {
  OPENAI_WS_MODE_CTX_POOL,
  OPENAI_WS_MODE_OFF,
  OPENAI_WS_MODE_PASSTHROUGH,
  OPENAI_WS_MODE_HTTP_BRIDGE,
  isOpenAIWSModeEnabled,
  resolveOpenAIWSModeHintKey,
  type OpenAIWSMode,
  resolveOpenAIWSModeFromExtra
} from '@/utils/openaiWsMode'
import {
  normalizeNonNegativeNumberOnBlur,
  normalizePositiveIntOnBlur,
  resolveNonNegativeNumberInput,
  resolveOptionalPositiveIntInput,
  resolvePositiveIntInput,
  type NumericInputValue
} from '@/utils/numberInput'
import {
  getPresetMappingsByPlatform,
  commonErrorCodes,
  buildModelMappingObject,
  splitModelMappingObject,
  isValidWildcardPattern
} from '@/hooks/useModelWhitelist'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { GrokModelDiagnosticsPanel } from '@/features/admin/GrokModelDiagnosticsPanel'
import ModelWhitelistSelector from '@/components/account/ModelWhitelistSelector'
import { Toggle } from '@/components/common/Toggle'
import { Select } from '@/components/common/Select'
import ProxySelector from '@/components/common/ProxySelector'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { GroupSelector } from '@/components/common/GroupSelector'
import { ConfirmDialog } from '@/components/common/overlay'

interface ModelMapping {
  from: string
  to: string
}

interface TempUnschedRuleForm {
  error_code: number | null
  keywords: string
  duration_minutes: number | null
  description: string
  // 作用范围：account 暂停整个账号，model 只冷却本次请求的模型。
  scope: TempUnschedulableScope
}

interface CodexCLIEditorHandle {
  prepareSave(): { accountID: number; generation: number; payload: CodexCLIAccountPatch } | null
  save(prepared: { accountID: number; generation: number; payload: CodexCLIAccountPatch }): Promise<CodexCLIAccountView>
  readonly enabled: boolean
}

interface ModelWhitelistSelectorHandle {
  readonly isSyncingUpstream: boolean
  syncUpstreamModels(): Promise<void>
}

type CodexFingerprintMode = 'off' | 'device' | 'session' | 'full'

type CodexImageToolMode = 'inherit' | 'enabled' | 'disabled' | 'block'

type AnthropicAPIKeyAuthScheme = 'x_api_key' | 'authorization_bearer'

interface Props {
  show: boolean
  account: Account | null
  proxies: Proxy[]
  groups: AdminGroup[]

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

const DEFAULT_POOL_MODE_RETRY_COUNT = 3
const MAX_POOL_MODE_RETRY_COUNT = 10
const DEFAULT_POOL_MODE_RETRY_STATUS_CODES = [401, 403, 429]

function createInitialState() {
  return {
    cnOAuthGeneration: 0,
    submitting: false,
    submitBusy: false,
    editBaseUrl: 'https://api.anthropic.com',
    stepFunUsageQuery: ('') as unknown as ReturnType<typeof stepFunUsageQueryMode>,
    editApiKey: '',
    editOllamaMonthlyCreditUsd: '60',
    editApiProtocol: ('adaptive') as unknown as CnApiProtocol,
    editOpenCodeGoProtocolRules: (cloneOpenCodeGoProtocolRules()) as unknown as OpenCodeGoProtocolRule[],
    editAccountMode: ('payg') as unknown as string,
    editOpenCodeAccountMode: ('go') as unknown as OpenCodeAccountMode,
    editZhipuOrganization: '',
    editZhipuProject: '',
    editAdaptiveBaseUrls: ({
      chat_completions: '',
      anthropic: '',
      responses: ''
    }) as unknown as Record<CnNativeApiProtocol, string>,
    syncingForm: false,
    editBedrockAccessKeyId: '',
    editBedrockSecretAccessKey: '',
    editBedrockSessionToken: '',
    editBedrockRegion: '',
    editBedrockForceGlobal: false,
    editBedrockApiKeyValue: '',
    editVertexProjectId: '',
    editVertexClientEmail: '',
    editVertexLocation: 'us-central1',
    editVertexApiKey: '',
    modelMappings: ([]) as unknown as ModelMapping[],
    openAICompactModelMappings: ([]) as unknown as ModelMapping[],
    modelRestrictionMode: ('whitelist') as unknown as 'whitelist' | 'mapping',
    allowedModels: ([]) as unknown as string[],
    poolModeEnabled: false,
    explicitCacheUpstreamEnabled: false,
    explicitCacheUpstreamMaxTTL: ('') as unknown as string | number,
    poolModeRetryCount: DEFAULT_POOL_MODE_RETRY_COUNT,
    poolModeRetryStatusCodesInput: '',
    customErrorCodesEnabled: false,
    selectedErrorCodes: ([]) as unknown as number[],
    customErrorCodeInput: (null) as unknown as number | null,
    headerOverrideEnabled: false,
    headerOverrideRows: ([]) as unknown as HeaderOverrideRow[],
    grokOAuthCustomBaseUrlEnabled: false,
    grokOAuthBaseUrl: '',
    grokDiagnostics: (null) as unknown as GrokModelDiagnostics | null,
    diagnosticsLoading: false,
    diagnosticsRefreshFailed: false,
    grokDiagnosticsSyncing: false,
    grokMediaEligibilityMode: ('auto') as unknown as GrokMediaEligibilityMode,
    grokMediaEligibilityInitialMode: ('auto') as unknown as GrokMediaEligibilityMode,
    grokMediaEligibilityState: (null) as unknown as GrokMediaEligibilityState | null,
    grokMediaEligibilityLoading: false,
    grokMediaEligibilityError: '',
    interceptWarmupRequests: false,
    autoPauseOnExpired: false,
    autoPause5hThreshold: (null) as unknown as number | null,
    autoPause7dThreshold: (null) as unknown as number | null,
    autoPause5hDisabled: false,
    autoPause7dDisabled: false,
    autoResetCreditEnabled: false,
    autoResetCredit5hSelected: true,
    autoResetCredit7dSelected: true,
    autoResetCredit5hThreshold: 100,
    autoResetCredit7dThreshold: 100,
    mixedScheduling: false,
    allowOverages: false,
    antigravityProjectId: '',
    antigravityModelRestrictionMode: ('whitelist') as unknown as 'whitelist' | 'mapping',
    antigravityWhitelistModels: ([]) as unknown as string[],
    antigravityModelMappings: ([]) as unknown as ModelMapping[],
    isSyncingAntigravityUpstream: false,
    tempUnschedEnabled: false,
    accountSchedulingThresholdOverrideEnabled: false,
    accountSchedulingThresholdOverrideValue: 100,
    tempUnschedRules: ([]) as unknown as TempUnschedRuleForm[],
    showMixedChannelWarning: false,
    mixedChannelWarningDetails: (null) as unknown as { groupName: string; currentPlatform: string; otherPlatform: string } | null,
    mixedChannelWarningRawMessage: '',
    mixedChannelWarningAction: (null) as unknown as (() => Promise<void>) | null,
    antigravityMixedChannelConfirmed: false,
    windowCostEnabled: false,
    windowCostLimit: (null) as unknown as number | null,
    windowCostStickyReserve: (null) as unknown as number | null,
    sessionLimitEnabled: false,
    maxSessions: (null) as unknown as number | null,
    sessionIdleTimeout: (null) as unknown as number | null,
    rpmLimitEnabled: false,
    baseRpm: (null) as unknown as number | null,
    rpmStrategy: ('tiered') as unknown as 'tiered' | 'sticky_exempt',
    rpmStickyBuffer: (null) as unknown as number | null,
    userMsgQueueMode: '',
    tlsFingerprintEnabled: false,
    tlsFingerprintProfileId: (null) as unknown as number | null,
    tlsFingerprintProfiles: ([]) as unknown as { id: number; name: string }[],
    sessionIdMaskingEnabled: false,
    cacheTTLOverrideEnabled: false,
    cacheTTLOverrideTarget: ('5m') as unknown as string,
    customBaseUrlEnabled: false,
    customBaseUrl: '',
    openaiPassthroughEnabled: false,
    openaiAccountUserAgent: '',
    outboundIdentitySelection: (null) as unknown as IdentitySelection | null,
    openaiOAuthSessionSharingEnabled: false,
    openaiPassthroughModelFilterEnabled: false,
    openaiFlattenNamespacesEnabled: false,
    openAILongContextBillingEnabled: false,
    openAIIgnoreDefaultServiceTierDowngradeEnabled: false,
    editPlanType: ('') as unknown as string,
    openAICompactMode: ('auto') as unknown as OpenAICompactMode,
    openAIResponsesMode: ('auto') as unknown as OpenAIResponsesMode,
    upstreamRequestIdHeader: '',
    openAIImagesUrlToB64JsonEnabled: false,
    openAIImageGenerationEnabled: true,
    openAIImageSizeTiers: ([...OPENAI_IMAGE_SIZE_TIERS]) as unknown as OpenAIImageSizeTier[],
    openAIEndpointCapabilities: (['chat_completions', 'embeddings']) as unknown as OpenAIEndpointCapability[],
    openaiOAuthResponsesWebSocketV2Mode: (OPENAI_WS_MODE_OFF) as unknown as OpenAIWSMode,
    openaiAPIKeyResponsesWebSocketV2Mode: (OPENAI_WS_MODE_OFF) as unknown as OpenAIWSMode,
    codexCLIOnlyEnabled: false,
    codexCLITaskOnlyEnabled: false,
    codexFingerprintMode: ('device') as unknown as CodexFingerprintMode,
    codexEnvironmentTimezone: '',
    codexEgressCountry: '',
    codexImageToolMode: ('inherit') as unknown as CodexImageToolMode,
    anthropicPassthroughEnabled: false,
    anthropicAPIKeyAuthScheme: ('x_api_key') as unknown as AnthropicAPIKeyAuthScheme,
    webSearchEmulationMode: 'default',
    webSearchGlobalEnabled: false,
    editQuotaLimit: (null) as unknown as number | null,
    editQuotaDailyLimit: (null) as unknown as number | null,
    editQuotaWeeklyLimit: (null) as unknown as number | null,
    editDailyResetMode: (null) as unknown as 'rolling' | 'fixed' | null,
    editDailyResetHour: (null) as unknown as number | null,
    editWeeklyResetMode: (null) as unknown as 'rolling' | 'fixed' | null,
    editWeeklyResetDay: (null) as unknown as number | null,
    editWeeklyResetHour: (null) as unknown as number | null,
    editResetTimezone: (null) as unknown as string | null,
    form: {
      name: '',
      notes: '',
      proxy_id: null as number | null,
      concurrency: 1 as NumericInputValue,
      load_factor: null as NumericInputValue,
      priority: 1 as NumericInputValue,
      rate_multiplier: 1 as NumericInputValue,
      status: 'active' as 'active' | 'inactive' | 'error',
      group_ids: [] as number[],
      expires_at: null as number | null
    },
  }
}

type EditAccountModalState = ReturnType<typeof createInitialState>

export default function EditAccountModal(rawProps: Props) {
  if (!rawProps.account) return null
  return <EditAccountModalContent rawProps={rawProps} />
}

export function useEditAccountModalController(props: Props & { account: Account }) {
  const propsRef = useRef(props)
  propsRef.current = props
  const { t, i18n } = useTranslation()
  const locale = i18n?.resolvedLanguage || i18n?.language || 'en'
  const [state, setState] = useState(createInitialState)
  const stateRef = useRef(state)
  stateRef.current = state
  const update = (patch: Partial<EditAccountModalState>) => {
    const next = { ...stateRef.current, ...patch }
    stateRef.current = next
    setState(next)
  }
  const updateForm = (patch: any) => update({ form: { ...stateRef.current.form, ...patch } })
  const { cnOAuthGeneration, submitting, editBaseUrl, stepFunUsageQuery, editApiKey, editOllamaMonthlyCreditUsd, editApiProtocol, editOpenCodeGoProtocolRules, editAccountMode, editOpenCodeAccountMode, editZhipuOrganization, editZhipuProject, editAdaptiveBaseUrls, editBedrockAccessKeyId, editBedrockSecretAccessKey, editBedrockSessionToken, editBedrockRegion, editBedrockForceGlobal, editBedrockApiKeyValue, editVertexProjectId, editVertexLocation, editVertexApiKey, modelMappings, openAICompactModelMappings, modelRestrictionMode, allowedModels, poolModeEnabled, explicitCacheUpstreamEnabled, explicitCacheUpstreamMaxTTL, poolModeRetryCount, poolModeRetryStatusCodesInput, customErrorCodesEnabled, selectedErrorCodes, customErrorCodeInput, headerOverrideEnabled, headerOverrideRows, grokOAuthCustomBaseUrlEnabled, grokOAuthBaseUrl, grokDiagnostics, diagnosticsLoading, diagnosticsRefreshFailed, grokDiagnosticsSyncing, grokMediaEligibilityMode, grokMediaEligibilityState, grokMediaEligibilityLoading, grokMediaEligibilityError, interceptWarmupRequests, autoPauseOnExpired, autoPause5hThreshold, autoPause7dThreshold, autoPause5hDisabled, autoPause7dDisabled, autoResetCreditEnabled, autoResetCredit5hSelected, autoResetCredit7dSelected, autoResetCredit5hThreshold, autoResetCredit7dThreshold, mixedScheduling, allowOverages, antigravityProjectId, antigravityModelMappings, isSyncingAntigravityUpstream, tempUnschedEnabled, accountSchedulingThresholdOverrideEnabled, accountSchedulingThresholdOverrideValue, tempUnschedRules, showMixedChannelWarning, mixedChannelWarningDetails, mixedChannelWarningRawMessage, windowCostEnabled, windowCostLimit, windowCostStickyReserve, sessionLimitEnabled, maxSessions, sessionIdleTimeout, rpmLimitEnabled, baseRpm, rpmStrategy, rpmStickyBuffer, userMsgQueueMode, tlsFingerprintEnabled, tlsFingerprintProfileId, tlsFingerprintProfiles, sessionIdMaskingEnabled, cacheTTLOverrideEnabled, cacheTTLOverrideTarget, customBaseUrlEnabled, customBaseUrl, openaiPassthroughEnabled, openaiAccountUserAgent, outboundIdentitySelection, openaiOAuthSessionSharingEnabled, openaiPassthroughModelFilterEnabled, openaiFlattenNamespacesEnabled, openAILongContextBillingEnabled, openAIIgnoreDefaultServiceTierDowngradeEnabled, editPlanType, openAICompactMode, openAIResponsesMode, upstreamRequestIdHeader, openAIImagesUrlToB64JsonEnabled, openAIImageGenerationEnabled, openAIImageSizeTiers, openAIEndpointCapabilities, openaiOAuthResponsesWebSocketV2Mode, openaiAPIKeyResponsesWebSocketV2Mode, codexCLIOnlyEnabled, codexCLITaskOnlyEnabled, codexFingerprintMode, codexEnvironmentTimezone, codexEgressCountry, codexImageToolMode, anthropicPassthroughEnabled, anthropicAPIKeyAuthScheme, webSearchEmulationMode, webSearchGlobalEnabled, editQuotaLimit, editQuotaDailyLimit, editQuotaWeeklyLimit, editDailyResetMode, editDailyResetHour, editWeeklyResetMode, editWeeklyResetDay, editWeeklyResetHour, editResetTimezone, form } = state
  const codexCLIEditor = useRef<CodexCLIEditorHandle | null>(null)
  const grokApiKeyWhitelistRef = useRef<ModelWhitelistSelectorHandle | null>(null)
  const grokOAuthWhitelistRef = useRef<ModelWhitelistSelectorHandle | null>(null)
  const accountSaveSequenceRef = useRef(0)
  const diagnosticsGenerationRef = useRef(0)
  const grokDiagnosticsSyncVersionRef = useRef(0)
  const grokMediaEligibilityRequestVersionRef = useRef(0)
    const {
      globalEnabled: quotaNotifyGlobalEnabled,
      state: quotaNotifyState,
      loadGlobalState: loadQuotaNotifyGlobal,
      loadFromExtra: loadQuotaNotifyFromExtra,
      writeToExtra: writeQuotaNotifyToExtra,
      reset: resetQuotaNotify,
      setDim: setQuotaNotifyDim,
    } = useQuotaNotifyState()

  const setOpenaiResponsesWebSocketV2Mode = (mode: OpenAIWSMode) => {
        if (propsRef.current.account?.type === 'apikey') {
          update({ openaiAPIKeyResponsesWebSocketV2Mode: mode })
          return
        }
        update({ openaiOAuthResponsesWebSocketV2Mode: mode })
      }
  const setExpiresAtInput = (value: string) => { updateForm({ expires_at: parseDateTimeLocal(value) }) }


    // 身份上报变量仅 api_key 账号可用：OAuth 订阅上游不能收到网关用户身份
    const watchStarted1 = useRef(false)
    useEffect(() => {
      if (!watchStarted1.current) {
        watchStarted1.current = true
        return
      }
 update({ cnOAuthGeneration: stateRef.current.cnOAuthGeneration + (1) })
    }, [propsRef.current.show, accountOAuthOwnerSnapshot(propsRef.current.account)])
    useEffect(() => () => { stateRef.current.cnOAuthGeneration += 1 }, [])
    const emit = (event: string, ...args: any[]) => { const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const browserTimeZone = getBrowserTimeZone()


    // Spark 影子账号(parent_account_id 非空):代理恒继承母账号,不可独立编辑(外审 B/P1),
    // 故隐藏代理选择器。


    const handleOllamaCloudUsageUpdated = (state: OllamaCloudUsageState) => {
      if (propsRef.current.account) emit('updated', { ...propsRef.current.account, ollama_cloud_usage: state })
    }

    // Platform-specific hint for Base URL


    // Model mapping type

    // State
    const watchStarted2 = useRef(false)
    useEffect(() => {
      if (!watchStarted2.current) {
        watchStarted2.current = true
        return
      }

      accountSaveSequenceRef.current += 1
      update({ submitting: false })
    
    }, [propsRef.current.show, propsRef.current.account?.id])

    // ── 国产供应商（Kimi / Zhipu / DeepSeek）account_mode / api_protocol 编辑 ──
    // account_mode 决定额度/余额监控路径，api_protocol 决定转发端点与格式；
    // 二者均可修正（早期创建的账号可能存错默认值），切换时重置 base_url 预置。
    // 覆盖全部多协议 API Key 供应商（国产厂商、OpenCode 与走通用表单的供应商）。
    // 前端没有专属界面、走通用表单的多协议供应商：模式 / 协议 / 默认端点来自 profile。
    // Ollama Cloud credits 模式的月度信用额度（USD）输入；仅 credits 模式写入凭据。
    // CnBaseUrlPresets 的 platform prop 是平台字面量联合类型，模板里不能写
    // `as` 断言（其中的 `|` 会被 eslint 误判为 legacy filter 语法），经此 computed 传递。
    // 多协议供应商（国产厂商与走通用表单的供应商）的接入模式；OpenCode 用 editOpenCodeAccountMode。
    // 国产厂商的接入模式只有 payg / coding。
    function currentOpenCodeOrCNMode(): string {
      return propsRef.current.account?.platform === 'opencode_go' ? stateRef.current.editOpenCodeAccountMode : stateRef.current.editAccountMode
    }
    // 智谱团队版 Coding Plan：组织/项目 ID，写入 credentials 供额度探测切换团队端点
    // 回填窗口标志：syncFormFromAccount 会同步改写 editAccountMode / editApiProtocol，
    // 而 watcher（pre-flush）在同步代码执行完之后才触发——若不抑制，会把刚恢复的
    // 存储版 base_url（可能是用户自定义/中转地址）覆盖为官方预设并在下次保存时持久化。
    // nextTick 后解除，此后用户主动切换模式/协议仍正常联动重置。
    const NATIVE_PROTOCOL_LABEL_KEYS: Record<CnNativeApiProtocol, string> = {
      chat_completions: 'chatCompletions',
      anthropic: 'anthropic',
      responses: 'responses'
    }
    // 当前供应商与接入模式提供原生端点的协议（profile 中有默认基址的协议）。
    const watchPrev3 = useRef<any>(undefined)
    const watchStarted3 = useRef(false)
    useEffect(() => {
      const watchCurrent = stateRef.current.editApiProtocol
      if (!watchStarted3.current) {
        watchStarted3.current = true
        watchPrev3.current = watchCurrent
        return
      }
      const watchPrevious = watchPrev3.current
      watchPrev3.current = watchCurrent
      const protocol: CnApiProtocol = watchCurrent
      const previousProtocol: CnApiProtocol = watchPrevious

      if (!isCNApiKeyAccount || stateRef.current.syncingForm) return
      if (protocol === 'adaptive') {
        const defaults = defaultCNAdaptiveBaseUrls(adaptivePresetPlatform, currentOpenCodeOrCNMode())
        for (const item of editAdaptiveProtocolOptions) {
          if (!stateRef.current.editAdaptiveBaseUrls[item.value]) update({ editAdaptiveBaseUrls: { ...stateRef.current.editAdaptiveBaseUrls, [item.value]: defaults[item.value] } })
        }
        if (previousProtocol !== 'adaptive' && stateRef.current.editBaseUrl.trim()) {
          update({ editAdaptiveBaseUrls: { ...stateRef.current.editAdaptiveBaseUrls, [previousProtocol]: stateRef.current.editBaseUrl.trim() } })
        }
        update({ editBaseUrl: stateRef.current.editAdaptiveBaseUrls.chat_completions })
        return
      }
      if (previousProtocol === 'adaptive') {
        update({ editBaseUrl: stateRef.current.editAdaptiveBaseUrls[protocol] ||
          defaultCNBaseUrl(propsRef.current.account!.platform, currentOpenCodeOrCNMode(), protocol) })
        return
      }
      const previousDefault = defaultCNBaseUrl(propsRef.current.account!.platform, currentOpenCodeOrCNMode(), previousProtocol)
      const nextDefault = defaultCNBaseUrl(propsRef.current.account!.platform, currentOpenCodeOrCNMode(), protocol)
      if (!stateRef.current.editBaseUrl.trim() || stateRef.current.editBaseUrl.trim() === previousDefault) { update({ editBaseUrl: nextDefault }) }
    
    }, [stateRef.current.editApiProtocol])
    const watchPrev4 = useRef<any>(undefined)
    const watchStarted4 = useRef(false)
    useEffect(() => {
      const watchCurrent = stateRef.current.editAccountMode
      if (!watchStarted4.current) {
        watchStarted4.current = true
        watchPrev4.current = watchCurrent
        return
      }
      const watchPrevious = watchPrev4.current
      watchPrev4.current = watchCurrent
      const mode = watchCurrent
      const previousMode = watchPrevious

      if (!isCNApiKeyAccount || stateRef.current.syncingForm) return
      if (propsRef.current.account?.platform === 'opencode_go') return
      // 供应商没有的接入模式（如 deepseek 无 coding 套餐）防御性回退默认模式（UI 已隐藏该选项）。
      const effectiveMode = resolveProviderAccountMode(propsRef.current.account!.platform, mode)
      if (effectiveMode !== mode) {
        update({ editAccountMode: effectiveMode })
        return
      }
      if (providerRoutesByModel(propsRef.current.account!.platform)) {
        const previousRules = JSON.stringify(defaultProviderProtocolRules(propsRef.current.account!.platform, previousMode))
        if (JSON.stringify(stateRef.current.editOpenCodeGoProtocolRules) === previousRules) {
          update({ editOpenCodeGoProtocolRules: cloneOpenCodeGoProtocolRules(
            defaultProviderProtocolRules(propsRef.current.account!.platform, mode)
          ) })
        }
      }
      if (stateRef.current.editApiProtocol === 'adaptive') {
        const previousDefaults = defaultCNAdaptiveBaseUrls(adaptivePresetPlatform, previousMode)
        const nextDefaults = defaultCNAdaptiveBaseUrls(adaptivePresetPlatform, mode)
        for (const item of editAdaptiveProtocolOptions) {
          if (!stateRef.current.editAdaptiveBaseUrls[item.value] || stateRef.current.editAdaptiveBaseUrls[item.value] === previousDefaults[item.value]) {
            update({ editAdaptiveBaseUrls: { ...stateRef.current.editAdaptiveBaseUrls, [item.value]: nextDefaults[item.value] } })
          }
        }
        update({ editBaseUrl: stateRef.current.editAdaptiveBaseUrls.chat_completions })
        return
      }
      const stepGlobal = propsRef.current.account!.platform === 'stepfun' && stateRef.current.editBaseUrl.startsWith('https://api.stepfun.ai/')
      const modeDefault = (value: typeof mode) => {
        const url = defaultCNBaseUrl(propsRef.current.account!.platform, value, stateRef.current.editApiProtocol)
        return stepGlobal ? url.replace('api.stepfun.com', 'api.stepfun.ai') : url
      }
      if (!stateRef.current.editBaseUrl.trim() || stateRef.current.editBaseUrl.trim() === modeDefault(previousMode)) { update({ editBaseUrl: modeDefault(mode) }) }
    
    }, [stateRef.current.editAccountMode])
    const watchPrev5 = useRef<any>(undefined)
    const watchStarted5 = useRef(false)
    useEffect(() => {
      const watchCurrent = stateRef.current.editOpenCodeAccountMode
      if (!watchStarted5.current) {
        watchStarted5.current = true
        watchPrev5.current = watchCurrent
        return
      }
      const watchPrevious = watchPrev5.current
      watchPrev5.current = watchCurrent
      const mode = watchCurrent
      const previousMode = watchPrevious

      if (!isCNApiKeyAccount || propsRef.current.account?.platform !== 'opencode_go' || stateRef.current.syncingForm) return
      if (stateRef.current.editApiProtocol === 'adaptive') {
        const previousDefaults = defaultCNAdaptiveBaseUrls('opencode_go', previousMode)
        const nextDefaults = defaultCNAdaptiveBaseUrls('opencode_go', mode)
        for (const item of editAdaptiveProtocolOptions) {
          if (!stateRef.current.editAdaptiveBaseUrls[item.value] || stateRef.current.editAdaptiveBaseUrls[item.value] === previousDefaults[item.value]) {
            update({ editAdaptiveBaseUrls: { ...stateRef.current.editAdaptiveBaseUrls, [item.value]: nextDefaults[item.value] } })
          }
        }
        update({ editBaseUrl: stateRef.current.editAdaptiveBaseUrls.chat_completions })
      } else { update({ editBaseUrl: defaultCNBaseUrl('opencode_go', mode, stateRef.current.editApiProtocol) }) }
      const previousRules = JSON.stringify(defaultOpenCodeProtocolRules(previousMode))
      if (JSON.stringify(stateRef.current.editOpenCodeGoProtocolRules) === previousRules) { update({ editOpenCodeGoProtocolRules: cloneOpenCodeGoProtocolRules(defaultOpenCodeProtocolRules(mode)) }) }
    
    }, [stateRef.current.editOpenCodeAccountMode])
    // 点击预设端点：回填 base url 与对应模式/协议。
    function onCnPresetSelect(preset: { mode: CnAccountMode; protocol: CnApiProtocol; url: string }) {
      update({ editAccountMode: preset.mode })
      update({ editApiProtocol: preset.protocol })
      update({ editBaseUrl: preset.url })
    }
    // Bedrock credentials

    function parsePoolModeRetryStatusCodes(input: string): number[] {
      if (!input || !input.trim()) return []
      const seen = new Set<number>()
      const out: number[] = []
      for (const token of input.split(/[,\s]+/)) {
        const trimmed = token.trim()
        if (!trimmed) continue
        const n = Number(trimmed)
        if (!Number.isFinite(n) || !Number.isInteger(n)) continue
        if (n < 100 || n > 599) continue
        if (seen.has(n)) continue
        seen.add(n)
        out.push(n)
      }
      return out.sort((a, b) => a - b)
    }

    function formatPoolModeRetryStatusCodes(value: unknown): string {
      if (!Array.isArray(value)) return ''
      const out: number[] = []
      const seen = new Set<number>()
      for (const v of value) {
        const n = typeof v === 'string' ? Number(v.trim()) : Number(v)
        if (!Number.isFinite(n) || !Number.isInteger(n)) continue
        if (n < 100 || n > 599) continue
        if (seen.has(n)) continue
        seen.add(n)
        out.push(n)
      }
      return out.sort((a, b) => a - b).join(', ')
    }


    // Grok OAuth 自定义上游地址（仅转发端点；OAuth 授权/令牌刷新不受影响）
    // The saved upstream catalogue lists what the account can actually serve today,
    // including models newer than the bundled per-platform preset list.
    const GROK_API_KEY_DEFAULT_BASE_URL = 'https://api.x.ai/v1'

    function normalizedGrokMapping(value: unknown): Record<string, string> {
      if (!value || typeof value !== 'object') return {}
      const mapping: Record<string, string> = {}
      for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
        if (typeof raw !== 'string') continue
        const from = key.trim()
        const to = raw.trim()
        if (!from || !to) continue
        mapping[from] = to
      }
      return mapping
    }

    function sameGrokMapping(left: Record<string, string>, right: Record<string, string>): boolean {
      const leftKeys = Object.keys(left).sort()
      const rightKeys = Object.keys(right).sort()
      return leftKeys.length === rightKeys.length
        && leftKeys.every((key, index) => key === rightKeys[index] && left[key] === right[key])
    }


    const resetGrokDiagnostics = () => {
      diagnosticsGenerationRef.current += 1
      grokDiagnosticsSyncVersionRef.current += 1
      update({ grokDiagnostics: null })
      update({ diagnosticsLoading: false })
      update({ diagnosticsRefreshFailed: false })
      update({ grokDiagnosticsSyncing: false })
    }

    const refreshGrokDiagnostics = async () => {
      const id = propsRef.current.account?.id
      if (!propsRef.current.show || propsRef.current.account?.platform !== 'grok' || !id) return
      const generation = ++diagnosticsGenerationRef.current
      update({ diagnosticsLoading: true })
      update({ diagnosticsRefreshFailed: false })
      try {
        const fresh = await adminAPI.accounts.getById(id)
        if (generation !== diagnosticsGenerationRef.current || !propsRef.current.show || propsRef.current.account?.id !== id) return
        update({ grokDiagnostics: fresh.grok_model_diagnostics ?? null })
      } catch {
        if (generation === diagnosticsGenerationRef.current) update({ diagnosticsRefreshFailed: true })
      } finally {
        if (generation === diagnosticsGenerationRef.current) update({ diagnosticsLoading: false })
      }
    }

    const syncGrokDiagnostics = async () => {
      const id = propsRef.current.account?.id
      if (!propsRef.current.show || propsRef.current.account?.platform !== 'grok' || !id || stateRef.current.grokDiagnosticsSyncing) return
      const syncVersion = grokDiagnosticsSyncVersionRef.current
      update({ grokDiagnosticsSyncing: true })
      try {
        const result = await adminAPI.accounts.syncUpstreamModels(id)
        if (syncVersion !== grokDiagnosticsSyncVersionRef.current || !propsRef.current.show || propsRef.current.account?.id !== id) return
        const warnings = result.warnings ?? []
        if (result.discovery_source === 'configured_fallback') {
          useAppStore.getState().showWarning(t('admin.accounts.grokModelDiagnostics.configuredFallback'))
        }
        const hasIncompleteMetadata = warnings.some((warning) => warning.code === 'upstream_model_metadata_incomplete')
        const hasPartialMetadata = warnings.some((warning) => warning.code === 'upstream_model_metadata_partial')
        if (hasIncompleteMetadata) {
          useAppStore.getState().showWarning(t('admin.accounts.syncUpstreamModelsMetadataIncomplete'))
        } else if (hasPartialMetadata) {
          useAppStore.getState().showWarning(t('admin.accounts.syncUpstreamModelsMetadataPartial'))
        }
      } catch (error) {
        if (syncVersion !== grokDiagnosticsSyncVersionRef.current || !propsRef.current.show || propsRef.current.account?.id !== id) return
        const message = extractApiErrorMessage(error, t('admin.accounts.syncUpstreamModelsFailed'))
        useAppStore.getState().showError(t('admin.accounts.syncUpstreamModelsError', { message }))
      } finally {
        if (syncVersion === grokDiagnosticsSyncVersionRef.current && propsRef.current.show && propsRef.current.account?.id === id) {
          update({ grokDiagnosticsSyncing: false })
          await refreshGrokDiagnostics()
        }
      }
    }

    const requestGrokCatalogSync = async () => {
      if (!propsRef.current.show || propsRef.current.account?.platform !== 'grok' || !propsRef.current.account.id
          || stateRef.current.diagnosticsLoading || isGrokCatalogSyncing) return
      const mode = stateRef.current.modelRestrictionMode
      const selector = activeGrokWhitelist
      if (mode === 'whitelist') {
        if (!selector) return
        await selector.syncUpstreamModels()
        return
      }
      await syncGrokDiagnostics()
    }

    const watchPrev6 = useRef<any>(undefined)
    const watchStarted6 = useRef(false)
    useEffect(() => {
      const watchCurrent = [propsRef.current.show, propsRef.current.account?.id, propsRef.current.account?.platform] as const
      if (!watchStarted6.current) {
        watchStarted6.current = true
        watchPrev6.current = []
      }
      const watchPrevious = watchPrev6.current
      watchPrev6.current = watchCurrent
      const [show, id, platform] = watchCurrent
      const previous = watchPrevious

        const wasShow = previous?.[0]
        const previousId = previous?.[1]
        if (!show || platform !== 'grok' || !id) {
          resetGrokDiagnostics()
          return
        }
        if (!wasShow || id !== previousId) {
          resetGrokDiagnostics()
          void refreshGrokDiagnostics()
        }
      
    }, [propsRef.current.show, propsRef.current.account?.id, propsRef.current.account?.platform])

    useEffect(() => () => {
      resetGrokDiagnostics()
    }, [])


    const modeFromGrokMediaExtra = (extra: Record<string, unknown> | undefined): GrokMediaEligibilityMode => {
      if (extra?.grok_media_eligible === true) return 'enabled'
      if (extra?.grok_media_eligible === false) return 'disabled'
      return 'auto'
    }

    const loadGrokMediaEligibility = async (accountID: number): Promise<GrokMediaEligibilityState | null> => {
      if (!isGrokOAuthAccount || typeof adminAPI.accounts.getGrokMediaEligibility !== 'function') {
        return null
      }
      const requestVersion = ++grokMediaEligibilityRequestVersionRef.current
      update({ grokMediaEligibilityLoading: true })
      update({ grokMediaEligibilityError: '' })
      try {
        const state = await adminAPI.accounts.getGrokMediaEligibility(accountID)
        if (requestVersion !== grokMediaEligibilityRequestVersionRef.current) return null
        update({ grokMediaEligibilityState: state })
        update({ grokMediaEligibilityMode: state.mode })
        update({ grokMediaEligibilityInitialMode: state.mode })
        return state
      } catch (error: any) {
        if (requestVersion !== grokMediaEligibilityRequestVersionRef.current) return null
        update({ grokMediaEligibilityError: error?.message || t('admin.accounts.grokMediaEligibility.loadFailed') })
        return null
      } finally {
        if (requestVersion === grokMediaEligibilityRequestVersionRef.current) { update({ grokMediaEligibilityLoading: false }) }
      }
    }

    const ACCOUNT_SCHEDULING_THRESHOLD_CREDENTIAL_KEY = 'account_scheduling_threshold'
    const getModelMappingKeyRef = useRef<((item: ModelMapping) => string) | null>(null)
    if (!getModelMappingKeyRef.current) getModelMappingKeyRef.current = createStableObjectKeyResolver<ModelMapping>('edit-model-mapping')
    const getModelMappingKey = getModelMappingKeyRef.current!
    const getOpenAICompactModelMappingKeyRef = useRef<((item: ModelMapping) => string) | null>(null)
    if (!getOpenAICompactModelMappingKeyRef.current) getOpenAICompactModelMappingKeyRef.current = createStableObjectKeyResolver<ModelMapping>('edit-openai-compact-model-mapping')
    const getOpenAICompactModelMappingKey = getOpenAICompactModelMappingKeyRef.current!
    const getAntigravityModelMappingKeyRef = useRef<((item: ModelMapping) => string) | null>(null)
    if (!getAntigravityModelMappingKeyRef.current) getAntigravityModelMappingKeyRef.current = createStableObjectKeyResolver<ModelMapping>('edit-antigravity-model-mapping')
    const getAntigravityModelMappingKey = getAntigravityModelMappingKeyRef.current!
    const getTempUnschedRuleKeyRef = useRef<((item: TempUnschedRuleForm) => string) | null>(null)
    if (!getTempUnschedRuleKeyRef.current) getTempUnschedRuleKeyRef.current = createStableObjectKeyResolver<TempUnschedRuleForm>('edit-temp-unsched-rule')
    const getTempUnschedRuleKey = getTempUnschedRuleKeyRef.current!


    // Quota control state (Anthropic OAuth/SetupToken only)

    // 与后端 Account.IsTLSFingerprintEnabled 的平台默认保持一致。
    const isCodexTLSPlatform = (platform: string | undefined, type: string | undefined) =>
      platform === 'openai' && (type === 'oauth' || type === 'setup-token' || type === 'apikey')

    // 指纹控件只对能发送专属 ClientHello 的账号出现；范围与后端
    // Account.IsTLSFingerprintEligible 一致。


    // OpenAI 自动透传开关（OAuth/API Key）
    // OpenAI Codex namespace 工具摊平兼容开关（仅 OAuth），缺省关闭即原样保留
    const isValidAutoResetThreshold = (value: number) => Number.isFinite(value) && value >= 0.1 && value <= 100
    // OpenAI 订阅档位（Plus / Pro 20x / Pro 5x / Business Standard / Business Premium / Free）手动覆盖值,
    // 存于 credentials.plan_type;'' 表示清空/自动识别
    // 桥接开关由 CodexCLIEditor 自己维护；任务专用账号必须同时打开它，否则既被普通
    // 流量跳过又无法执行 task，所以这里读它的实时值来门控 task-only 开关。




    // Load global feature states once
    useEffect(() => {
      adminAPI.settings.getWebSearchEmulationConfig().then(cfg => { update({ webSearchGlobalEnabled: cfg?.enabled === true && (cfg?.providers?.length ?? 0) > 0 }) }).catch(() => { update({ webSearchGlobalEnabled: false }) })
    }, [])

    useEffect(() => { loadQuotaNotifyGlobal() }, [])

    // OpenAI 订阅档位手动覆盖选项(清空 + Plus/Pro/Free;别名/自定义值友好显示且保留 canonical)

    const normalizeOpenAIEndpointCapabilities = (values: OpenAIEndpointCapability[]) => {
      const allowed: OpenAIEndpointCapability[] = ['chat_completions', 'embeddings', 'seedance']
      const selected = allowed.filter((value) => values.includes(value))
      return selected.length > 0 ? selected : ['chat_completions', 'embeddings'] as OpenAIEndpointCapability[]
    }

    const readOpenAIEndpointCapabilities = (credentials?: Record<string, unknown>): OpenAIEndpointCapability[] => {
      const raw = credentials?.openai_capabilities
      if (Array.isArray(raw)) {
        return normalizeOpenAIEndpointCapabilities(
          raw.filter((value): value is OpenAIEndpointCapability =>
            value === 'chat_completions' || value === 'embeddings' || value === 'seedance'
          )
        )
      }
      if (raw !== null && typeof raw === 'object') {
        const capabilityMap = raw as Record<string, unknown>
        return normalizeOpenAIEndpointCapabilities(
          openAIEndpointCapabilityOptions
            .map((option) => option.value)
            .filter((value) => capabilityMap[value] === true)
        )
      }
      return ['chat_completions', 'embeddings']
    }

    const toggleOpenAIEndpointCapability = (capability: OpenAIEndpointCapability, event?: Event) => {
      if (stateRef.current.openAIEndpointCapabilities.includes(capability)) {
        if (stateRef.current.openAIEndpointCapabilities.length <= 1) {
          const input = event?.target as HTMLInputElement | null
          if (input) input.checked = true
          return
        }
        const nextCapabilities = stateRef.current.openAIEndpointCapabilities.filter(
          (value) => value !== capability
        )
        update({ openAIEndpointCapabilities: nextCapabilities })
        if (!nextCapabilities.includes('chat_completions')) { update({ openAIResponsesMode: 'auto' }) }
        return
      }
      update({ openAIEndpointCapabilities: normalizeOpenAIEndpointCapabilities([
        ...stateRef.current.openAIEndpointCapabilities,
        capability
      ]) })
    }

    const applyOpenAIEndpointCapabilities = (credentials: Record<string, unknown>) => {
      const capabilities = normalizeOpenAIEndpointCapabilities(stateRef.current.openAIEndpointCapabilities)
      if (capabilities.length === 2 && !capabilities.includes('seedance')) {
        delete credentials.openai_capabilities
        return
      }
      credentials.openai_capabilities = capabilities
    }
    const normalizeOpenAIResponsesMode = (mode: unknown): OpenAIResponsesMode => {
      if (mode === 'force_responses' || mode === 'force_chat_completions') {
        return mode
      }
      return 'auto'
    }

    // Computed: current preset mappings based on platform


    // Computed: default base URL based on platform





    // Watchers
    const normalizePoolModeRetryCount = (value: number) => {
      if (!Number.isFinite(value)) {
        return DEFAULT_POOL_MODE_RETRY_COUNT
      }
      const normalized = Math.trunc(value)
      if (normalized < 0) {
        return 0
      }
      if (normalized > MAX_POOL_MODE_RETRY_COUNT) {
        return MAX_POOL_MODE_RETRY_COUNT
      }
      return normalized
    }

    const loadModelRestrictionFromMapping = (rawMapping?: Record<string, unknown>) => {
      const parsed = splitModelMappingObject(rawMapping)
      update({ allowedModels: parsed.allowedModels })
      update({ modelMappings: parsed.modelMappings })
      update({ modelRestrictionMode: parsed.modelMappings.length > 0 && parsed.allowedModels.length === 0
          ? 'mapping'
          : 'whitelist' })
    }

    const buildModelRestrictionMapping = () =>
      buildModelMappingObject('combined', stateRef.current.allowedModels, stateRef.current.modelMappings)

    const applyOpenAIModelMappingCredentials = (credentials: Record<string, unknown>) => {
      const shouldApplyModelMapping = !isOpenAIModelRestrictionDisabled

      if (shouldApplyModelMapping) {
        const modelMapping = buildModelRestrictionMapping()
        if (modelMapping) {
          credentials.model_mapping = modelMapping
        } else {
          delete credentials.model_mapping
        }
      } else if (!credentials.model_mapping) {
        delete credentials.model_mapping
      }

      const compactModelMapping = buildModelMappingObject('mapping', [], stateRef.current.openAICompactModelMappings)
      if (compactModelMapping) {
        credentials.compact_model_mapping = compactModelMapping
      } else {
        delete credentials.compact_model_mapping
      }
    }

    const applyOpenAIAccountUserAgent = (credentials: Record<string, unknown>) => {
      const userAgent = stateRef.current.openaiAccountUserAgent.trim()
      if (userAgent) {
        credentials.user_agent = userAgent
      } else {
        delete credentials.user_agent
      }
    }

    const syncFormFromAccount = (newAccount: Account | null) => {
      if (!newAccount) {
        return
      }
      // 进入回填窗口：抑制 CN 模式/协议 watcher 联动重置 base_url（见 syncingForm 注释）。
      update({ syncingForm: true })
      void Promise.resolve().then(() => { update({ syncingForm: false }) })
      update({ antigravityMixedChannelConfirmed: false })
      update({ showMixedChannelWarning: false })
      update({ mixedChannelWarningDetails: null })
      update({ mixedChannelWarningRawMessage: '' })
      update({ mixedChannelWarningAction: null })
      updateForm({ name: newAccount.name })
      update({ outboundIdentitySelection: (newAccount.credentials?.outbound_identity as IdentitySelection | undefined) || null })
      updateForm({ notes: newAccount.notes || '' })
      updateForm({ proxy_id: newAccount.proxy_id })
      updateForm({ concurrency: newAccount.concurrency })
      updateForm({ load_factor: newAccount.load_factor ?? null })
      updateForm({ priority: newAccount.priority })
      updateForm({ rate_multiplier: newAccount.rate_multiplier ?? 1 })
      updateForm({ status: (newAccount.status === 'active' || newAccount.status === 'inactive' || newAccount.status === 'error')
        ? newAccount.status
        : 'active' })
      updateForm({ group_ids: newAccount.group_ids || [] })
      updateForm({ expires_at: newAccount.expires_at ?? null })

      // Load intercept warmup requests setting (applies to all account types)
      const credentials = newAccount.credentials as Record<string, unknown> | undefined
      update({ interceptWarmupRequests: credentials?.intercept_warmup_requests === true })
      update({ autoPauseOnExpired: newAccount.auto_pause_on_expired === true })
      update({ editVertexProjectId: '' })
      update({ editVertexClientEmail: '' })
      update({ editVertexLocation: 'us-central1' })
      update({ editVertexApiKey: '' })
      update({ antigravityProjectId: newAccount.platform === 'antigravity' &&
        newAccount.type === 'oauth' &&
        typeof credentials?.antigravity_project_id === 'string'
          ? credentials.antigravity_project_id.trim()
          : '' })

      // Load mixed scheduling setting (only for antigravity accounts)
      update({ mixedScheduling: false })
      update({ allowOverages: false })
        const extra = newAccount.extra as Record<string, unknown> | undefined
        update({ mixedScheduling: extra?.mixed_scheduling === true })
        update({ allowOverages: extra?.allow_overages === true })
      update({ upstreamRequestIdHeader: typeof extra?.upstream_request_id_header === 'string' ? extra.upstream_request_id_header : '' })
        update({ openAIImagesUrlToB64JsonEnabled: extra?.images_url_to_b64_json === true })
        update({ openAIImageGenerationEnabled: extra?.openai_image_generation_enabled !== false })
        update({ openAIImageSizeTiers: readOpenAIImageSizeTiers(extra) })
        update({ autoPause5hThreshold: typeof extra?.auto_pause_5h_threshold === 'number' ? extra.auto_pause_5h_threshold * 100 : null })
        update({ autoPause7dThreshold: typeof extra?.auto_pause_7d_threshold === 'number' ? extra.auto_pause_7d_threshold * 100 : null })
        update({ autoPause5hDisabled: extra?.auto_pause_5h_disabled === true })
        update({ autoPause7dDisabled: extra?.auto_pause_7d_disabled === true })
        update({ autoResetCreditEnabled: extra?.auto_reset_credit_enabled === true })
        update({ autoResetCredit5hSelected: extra?.auto_reset_credit_5h_disabled !== true })
        update({ autoResetCredit7dSelected: extra?.auto_reset_credit_7d_disabled !== true })
        update({ autoResetCredit5hThreshold: typeof extra?.auto_reset_credit_5h_threshold === 'number' ? extra.auto_reset_credit_5h_threshold * 100 : 100 })
        update({ autoResetCredit7dThreshold: typeof extra?.auto_reset_credit_7d_threshold === 'number' ? extra.auto_reset_credit_7d_threshold * 100 : 100 })

      // Load OpenAI passthrough toggle (OpenAI OAuth/SetupToken/API Key)
      update({ openaiPassthroughEnabled: false })
      update({ openaiAccountUserAgent: '' })
      update({ openaiOAuthSessionSharingEnabled: false })
      update({ openaiPassthroughModelFilterEnabled: false })
      update({ openaiFlattenNamespacesEnabled: false })
      update({ openAILongContextBillingEnabled: false })
      update({ openAIIgnoreDefaultServiceTierDowngradeEnabled: false })
      update({ editPlanType: '' })
      update({ openAICompactMode: 'auto' })
      update({ openAIResponsesMode: 'auto' })
      update({ openAIEndpointCapabilities: ['chat_completions', 'embeddings'] })
      update({ openAICompactModelMappings: [] })
      update({ openaiOAuthResponsesWebSocketV2Mode: OPENAI_WS_MODE_OFF })
      update({ openaiAPIKeyResponsesWebSocketV2Mode: OPENAI_WS_MODE_OFF })
      update({ codexCLIOnlyEnabled: false })
      update({ codexFingerprintMode: 'device' })
      update({ codexImageToolMode: 'inherit' })
      update({ anthropicPassthroughEnabled: false })
      update({ anthropicAPIKeyAuthScheme: 'x_api_key' })
      update({ webSearchEmulationMode: 'default' })
      if (newAccount.platform === 'openai' && (newAccount.type === 'oauth' || newAccount.type === 'setup-token' || newAccount.type === 'apikey')) {
        update({ openaiPassthroughEnabled: typeof extra?.openai_passthrough === 'boolean'
          ? extra.openai_passthrough
          : extra?.openai_oauth_passthrough === true })
        const sessionPolicy = extra?.openai_oauth_session_policy as Record<string, unknown> | undefined
        update({ openaiOAuthSessionSharingEnabled: newAccount.type === 'oauth' && !isSparkShadow && sessionPolicy?.enabled === true })
        update({ openaiPassthroughModelFilterEnabled: extra?.openai_passthrough_model_filter === true })
        update({ openaiFlattenNamespacesEnabled: newAccount.type === 'oauth' && extra?.openai_responses_flatten_namespaces === true })
        const longContextBillingValue = extra?.openai_long_context_billing_enabled
        update({ openAILongContextBillingEnabled: longContextBillingValue === true })
        update({ editPlanType: newAccount.type === 'oauth'
          ? readPlanType(newAccount.credentials as Record<string, unknown> | undefined)
          : '' })
        update({ openAICompactMode: (extra?.openai_compact_mode as OpenAICompactMode) || 'auto' })
        if (newAccount.type === 'apikey') {
          update({ openAIResponsesMode: normalizeOpenAIResponsesMode(extra?.openai_responses_mode) })
          const syncedCapabilities = readOpenAIEndpointCapabilities(
            newAccount.credentials as Record<string, unknown> | undefined
          )
          update({ openAIEndpointCapabilities: syncedCapabilities })
          if (!syncedCapabilities.includes('chat_completions')) { update({ openAIResponsesMode: 'auto' }) }
        }
        const codexImageGenerationBridgeValue = typeof extra?.codex_image_generation_bridge === 'boolean'
          ? extra.codex_image_generation_bridge
          : extra?.codex_image_generation_bridge_enabled
        if (extra?.codex_image_generation_explicit_tool_policy === 'strip') { update({ codexImageToolMode: 'block' }) } else if (codexImageGenerationBridgeValue === true) { update({ codexImageToolMode: 'enabled' }) } else if (codexImageGenerationBridgeValue === false) { update({ codexImageToolMode: 'disabled' }) }
        update({ openaiOAuthResponsesWebSocketV2Mode: resolveOpenAIWSModeFromExtra(extra, {
          modeKey: 'openai_oauth_responses_websockets_v2_mode',
          enabledKey: 'openai_oauth_responses_websockets_v2_enabled',
          fallbackEnabledKeys: ['responses_websockets_v2_enabled', 'openai_ws_enabled'],
          defaultMode: OPENAI_WS_MODE_OFF
        }) })
        update({ openaiAPIKeyResponsesWebSocketV2Mode: resolveOpenAIWSModeFromExtra(extra, {
          modeKey: 'openai_apikey_responses_websockets_v2_mode',
          enabledKey: 'openai_apikey_responses_websockets_v2_enabled',
          fallbackEnabledKeys: ['responses_websockets_v2_enabled', 'openai_ws_enabled'],
          defaultMode: OPENAI_WS_MODE_OFF
        }) })
        if (newAccount.type === 'oauth' || newAccount.type === 'setup-token') {
          update({ codexCLIOnlyEnabled: extra?.codex_cli_only === true })
          update({ codexCLITaskOnlyEnabled: extra?.codex_cli_task_only === true })
        }
        if (newAccount.type === 'oauth') {
          const fpMode = extra?.codex_fingerprint_mode as string | undefined
          // Missing or invalid legacy values use the device-only default.
          update({ codexFingerprintMode: (['off', 'device', 'session', 'full'].includes(fpMode || '')
            ? fpMode as CodexFingerprintMode
            : 'device') })
          const envTz = extra?.codex_environment_timezone as string | undefined
          update({ codexEnvironmentTimezone: typeof envTz === 'string' ? envTz.trim() : '' })
          const egressCountry = extra?.egress_country as string | undefined
          update({ codexEgressCountry: typeof egressCountry === 'string' ? egressCountry.trim() : '' })
        }
        const credentials = newAccount.credentials as Record<string, unknown> | undefined
            update({ openaiAccountUserAgent: !isSparkShadow && typeof credentials?.user_agent === 'string'
                ? credentials.user_agent.trim()
                : '' })
        const compactMappings = credentials?.compact_model_mapping as Record<string, string> | undefined
        if (compactMappings && typeof compactMappings === 'object') {
          update({ openAICompactModelMappings: Object.entries(compactMappings).map(([from, to]) => ({ from, to })) })
        }
      }
      if (newAccount.platform === 'anthropic' && newAccount.type === 'apikey') {
        update({ anthropicPassthroughEnabled: extra?.anthropic_passthrough === true })
        update({ anthropicAPIKeyAuthScheme: extra?.anthropic_apikey_auth_scheme === 'authorization_bearer'
          ? 'authorization_bearer'
          : 'x_api_key' })
      }
      if ((newAccount.platform === 'anthropic' || newAccount.platform === 'openai') && newAccount.type === 'apikey') {
        // 三态：string "default"/"enabled"/"disabled"，向后兼容旧 bool
        const wsVal = extra?.web_search_emulation
        if (wsVal === 'enabled' || wsVal === 'disabled') { update({ webSearchEmulationMode: wsVal }) } else if (wsVal === true) { update({ webSearchEmulationMode: 'enabled' }) } else { update({ webSearchEmulationMode: 'default' }) }
      }

      // Load quota limit for apikey/bedrock/service_account accounts (bedrock quota is also loaded in its own branch above)
      if (supportsAccountQuota(newAccount.type)) {
        const quotaVal = extra?.quota_limit as number | undefined
        update({ editQuotaLimit: (quotaVal && quotaVal > 0) ? quotaVal : null })
        const dailyVal = extra?.quota_daily_limit as number | undefined
        update({ editQuotaDailyLimit: (dailyVal && dailyVal > 0) ? dailyVal : null })
        const weeklyVal = extra?.quota_weekly_limit as number | undefined
        update({ editQuotaWeeklyLimit: (weeklyVal && weeklyVal > 0) ? weeklyVal : null })
        update({ editDailyResetMode: (extra?.quota_daily_reset_mode as 'rolling' | 'fixed') || null })
        update({ editDailyResetHour: (extra?.quota_daily_reset_hour as number) ?? null })
        update({ editWeeklyResetMode: (extra?.quota_weekly_reset_mode as 'rolling' | 'fixed') || null })
        update({ editWeeklyResetDay: (extra?.quota_weekly_reset_day as number) ?? null })
        update({ editWeeklyResetHour: (extra?.quota_weekly_reset_hour as number) ?? null })
        update({ editResetTimezone: (extra?.quota_reset_timezone as string) || null })
        loadQuotaNotifyFromExtra(extra)
      } else {
        update({ editQuotaLimit: null })
        update({ editQuotaDailyLimit: null })
        update({ editQuotaWeeklyLimit: null })
        update({ editDailyResetMode: null })
        update({ editDailyResetHour: null })
        update({ editWeeklyResetMode: null })
        update({ editWeeklyResetDay: null })
        update({ editWeeklyResetHour: null })
        update({ editResetTimezone: null })
        resetQuotaNotify()
      }

      // Load antigravity model mapping (Antigravity 只支持映射模式)
      if (newAccount.platform === 'antigravity') {
        const credentials = newAccount.credentials as Record<string, unknown> | undefined

        // Antigravity 始终使用映射模式
        update({ antigravityModelRestrictionMode: 'mapping' })
        update({ antigravityWhitelistModels: [] })

        // 从 model_mapping 读取映射配置
        const rawAgMapping = credentials?.model_mapping as Record<string, string> | undefined
        if (rawAgMapping && typeof rawAgMapping === 'object') {
          const entries = Object.entries(rawAgMapping)
          // 无论是白名单样式(key===value)还是真正的映射，都统一转换为映射列表
          update({ antigravityModelMappings: entries.map(([from, to]) => ({ from, to })) })
        } else {
          // 兼容旧数据：从 model_whitelist 读取，转换为映射格式
          const rawWhitelist = credentials?.model_whitelist
          if (Array.isArray(rawWhitelist) && rawWhitelist.length > 0) {
            update({ antigravityModelMappings: rawWhitelist
              .map((v) => String(v).trim())
              .filter((v) => v.length > 0)
              .map((m) => ({ from: m, to: m })) })
          } else { update({ antigravityModelMappings: [] }) }
        }
      } else {
        update({ antigravityModelRestrictionMode: 'mapping' })
        update({ antigravityWhitelistModels: [] })
        update({ antigravityModelMappings: [] })
      }

      // Load quota control settings (Anthropic OAuth/SetupToken only)
      loadQuotaControlSettings(newAccount)

      loadTempUnschedRules(credentials)
      loadAccountSchedulingThresholdOverride(newAccount.platform, credentials)

      // Load header override state for eligible account platforms/types
      update({ headerOverrideEnabled: false })
      update({ headerOverrideRows: [] })
      if (newAccount.credentials && isHeaderOverrideCapable(newAccount.platform, newAccount.type)) {
        const overrideCreds = newAccount.credentials as Record<string, unknown>
        update({ headerOverrideEnabled: overrideCreds[HEADER_OVERRIDE_ENABLED_CREDENTIAL_KEY] === true })
        update({ headerOverrideRows: splitHeaderOverridesObject(
          overrideCreds[HEADER_OVERRIDES_CREDENTIAL_KEY]
        ) })
      }

      // Load Grok OAuth custom upstream URL state（存储的官方地址视同未定制）
      update({ grokOAuthCustomBaseUrlEnabled: false })
      update({ grokOAuthBaseUrl: '' })
      update({ grokMediaEligibilityMode: modeFromGrokMediaExtra(extra) })
      update({ grokMediaEligibilityInitialMode: stateRef.current.grokMediaEligibilityMode })
      update({ grokMediaEligibilityState: null })
      update({ grokMediaEligibilityError: '' })
      if (newAccount.platform === 'grok' && newAccount.type === 'oauth') {
        void loadGrokMediaEligibility(newAccount.id)
      } else {
        grokMediaEligibilityRequestVersionRef.current++
      }
      if (newAccount.platform === 'grok' && newAccount.type === 'oauth' && newAccount.credentials) {
        const grokCreds = newAccount.credentials as Record<string, unknown>
        if (isCustomGrokBaseUrl(grokCreds.base_url)) {
          update({ grokOAuthCustomBaseUrlEnabled: true })
          update({ grokOAuthBaseUrl: (grokCreds.base_url as string).trim() })
        }
      }

      // Initialize API Key fields for apikey type
      if (newAccount.type === 'apikey' && newAccount.credentials) {
        const credentials = newAccount.credentials as Record<string, unknown>
        update({ stepFunUsageQuery: stepFunUsageQueryMode(credentials.stepfun_usage_query) })
        if (isMultiProtocolApiKeyPlatform(newAccount.platform)) {
          if (newAccount.platform === 'opencode_go') { update({ editOpenCodeAccountMode: resolveOpenCodeAccountMode(credentials.account_mode) }) } else if (isCNProviderPlatform(newAccount.platform)) { update({ editAccountMode: credentials.account_mode === 'coding' ? 'coding' : 'payg' }) } else { update({ editAccountMode: resolveProviderAccountMode(newAccount.platform, credentials.account_mode) }) }
          if (newAccount.platform === 'ollama_cloud') {
            const storedCredit = Number(credentials.monthly_credit_usd)
            update({ editOllamaMonthlyCreditUsd: Number.isFinite(storedCredit) && storedCredit > 0 ? String(storedCredit) : '60' })
          }
          const storedProtocol = credentials.api_protocol
          update({ editApiProtocol: storedProtocol === 'adaptive' ||
            storedProtocol === 'chat_completions' ||
            storedProtocol === 'anthropic' ||
            storedProtocol === 'responses'
              ? storedProtocol
              : defaultProviderApiProtocol(newAccount.platform) })
          if (!cnSupportsNativeResponses(newAccount.platform, currentOpenCodeOrCNMode()) && stateRef.current.editApiProtocol === 'responses') { update({ editApiProtocol: 'chat_completions' }) }
          const adaptiveDefaults = defaultCNAdaptiveBaseUrls(newAccount.platform, currentOpenCodeOrCNMode())
          const storedBaseUrls = (credentials.api_base_urls as Record<string, unknown> | undefined) || {}
          const legacyBaseUrl = typeof credentials.base_url === 'string' ? credentials.base_url.trim() : ''
          const storedChatBaseUrl = typeof storedBaseUrls.chat_completions === 'string'
            ? storedBaseUrls.chat_completions.trim()
            : ''
          const storedAnthropicBaseUrl = typeof storedBaseUrls.anthropic === 'string'
            ? storedBaseUrls.anthropic.trim()
            : ''
          const storedResponsesBaseUrl = typeof storedBaseUrls.responses === 'string'
            ? storedBaseUrls.responses.trim()
            : ''
          const nextAdaptiveBaseUrls: Record<CnNativeApiProtocol, string> = {
            chat_completions: storedChatBaseUrl || adaptiveDefaults.chat_completions,
            anthropic: storedAnthropicBaseUrl || adaptiveDefaults.anthropic,
            responses: storedResponsesBaseUrl || adaptiveDefaults.responses
          }
          const legacyProtocol: CnNativeApiProtocol = stateRef.current.editApiProtocol === 'anthropic'
            ? 'anthropic'
            : stateRef.current.editApiProtocol === 'responses'
              ? 'responses'
              : 'chat_completions'
          const storedLegacyBaseUrl = legacyProtocol === 'anthropic'
            ? storedAnthropicBaseUrl
            : legacyProtocol === 'responses'
              ? storedResponsesBaseUrl
              : storedChatBaseUrl
          if (legacyBaseUrl && !storedLegacyBaseUrl) {
            nextAdaptiveBaseUrls[legacyProtocol] = legacyBaseUrl
          }
          update({ editAdaptiveBaseUrls: nextAdaptiveBaseUrls })
          if (newAccount.platform === 'zhipu') {
            update({ editZhipuOrganization: typeof credentials.zhipu_organization === 'string' ? credentials.zhipu_organization : '' })
            update({ editZhipuProject: typeof credentials.zhipu_project === 'string' ? credentials.zhipu_project : '' })
          }
          if (providerRoutesByModel(newAccount.platform)) {
            update({ editOpenCodeGoProtocolRules: parseOpenCodeGoProtocolRules(credentials.protocol_rules) ??
              cloneOpenCodeGoProtocolRules(defaultProviderProtocolRules(newAccount.platform, currentOpenCodeOrCNMode())) })
          }
        }
        const platformDefaultUrl =
          newAccount.platform === 'openai'
            ? 'https://api.openai.com'
            : newAccount.platform === 'gemini'
              ? 'https://generativelanguage.googleapis.com'
              : newAccount.platform === 'grok'
                ? 'https://api.x.ai/v1'
                : newAccount.platform === 'typesafe'
                  ? 'https://api.typesafe.ai'
                : isMultiProtocolApiKeyPlatform(newAccount.platform)
                  ? defaultCNBaseUrl(newAccount.platform, currentOpenCodeOrCNMode(), stateRef.current.editApiProtocol)
                  : 'https://api.anthropic.com'
        update({ editBaseUrl: isCNApiKeyAccount && stateRef.current.editApiProtocol === 'adaptive'
          ? stateRef.current.editAdaptiveBaseUrls.chat_completions
          : (credentials.base_url as string) || platformDefaultUrl })

        // Load model mappings and detect mode
        loadModelRestrictionFromMapping(credentials.model_mapping as Record<string, unknown> | undefined)
        if (
          (newAccount.platform === 'ollama_cloud' || newAccount.platform === 'typesafe') &&
          stateRef.current.allowedModels.length === 0 &&
          stateRef.current.modelMappings.length === 0 &&
          Array.isArray((newAccount.extra as Record<string, unknown> | undefined)?.allowed_models)
        ) {
          const extraAllowed = ((newAccount.extra as Record<string, unknown>).allowed_models as unknown[])
            .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
            .map((item) => item.trim())
          if (extraAllowed.length > 0) {
            update({ allowedModels: Array.from(new Set(extraAllowed)) })
            update({ modelRestrictionMode: 'whitelist' })
          }
        }

        // Load pool mode
        update({ poolModeEnabled: credentials.pool_mode === true })
        update({ poolModeRetryCount: normalizePoolModeRetryCount(
          Number(credentials.pool_mode_retry_count ?? DEFAULT_POOL_MODE_RETRY_COUNT)
        ) })
        update({ poolModeRetryStatusCodesInput: formatPoolModeRetryStatusCodes(credentials.pool_mode_retry_status_codes) })

        update({ explicitCacheUpstreamEnabled: credentials.explicit_cache_upstream === true })
        update({ explicitCacheUpstreamMaxTTL: normalizeExplicitCacheUpstreamMaxTTL(credentials.explicit_cache_upstream_max_ttl_seconds) ?? '' })

        // Load custom error codes
        update({ customErrorCodesEnabled: credentials.custom_error_codes_enabled === true })
        const existingErrorCodes = credentials.custom_error_codes as number[] | undefined
        if (existingErrorCodes && Array.isArray(existingErrorCodes)) { update({ selectedErrorCodes: [...existingErrorCodes] }) } else { update({ selectedErrorCodes: [] }) }

      } else if (newAccount.type === 'bedrock' && newAccount.credentials) {
        const bedrockCreds = newAccount.credentials as Record<string, unknown>
        const authMode = (bedrockCreds.auth_mode as string) || 'sigv4'
        update({ editBedrockRegion: (bedrockCreds.aws_region as string) || '' })
        update({ editBedrockForceGlobal: (bedrockCreds.aws_force_global as string) === 'true' })

        if (authMode === 'apikey') { update({ editBedrockApiKeyValue: '' }) } else {
          update({ editBedrockAccessKeyId: (bedrockCreds.aws_access_key_id as string) || '' })
          update({ editBedrockSecretAccessKey: '' })
          update({ editBedrockSessionToken: '' })
        }

        // Load pool mode for bedrock
        update({ poolModeEnabled: bedrockCreds.pool_mode === true })
        const retryCount = bedrockCreds.pool_mode_retry_count
        update({ poolModeRetryCount: (typeof retryCount === 'number' && retryCount >= 0) ? retryCount : DEFAULT_POOL_MODE_RETRY_COUNT })
        update({ poolModeRetryStatusCodesInput: formatPoolModeRetryStatusCodes(bedrockCreds.pool_mode_retry_status_codes) })

        // Load quota limits for bedrock
        const bedrockExtra = (newAccount.extra as Record<string, unknown>) || {}
        update({ editQuotaLimit: typeof bedrockExtra.quota_limit === 'number' ? bedrockExtra.quota_limit : null })
        update({ editQuotaDailyLimit: typeof bedrockExtra.quota_daily_limit === 'number' ? bedrockExtra.quota_daily_limit : null })
        update({ editQuotaWeeklyLimit: typeof bedrockExtra.quota_weekly_limit === 'number' ? bedrockExtra.quota_weekly_limit : null })
        loadQuotaNotifyFromExtra(bedrockExtra)

        // Load model mappings for bedrock
        loadModelRestrictionFromMapping(bedrockCreds.model_mapping as Record<string, unknown> | undefined)
      } else if (newAccount.type === 'upstream' && newAccount.credentials) {
        const credentials = newAccount.credentials as Record<string, unknown>
        update({ editBaseUrl: (credentials.base_url as string) || '' })
      } else if ((newAccount.platform === 'gemini' || newAccount.platform === 'anthropic') && newAccount.type === 'service_account' && newAccount.credentials) {
        const credentials = newAccount.credentials as Record<string, unknown>
        update({ editVertexProjectId: (credentials.project_id as string) || '' })
        update({ editVertexClientEmail: (credentials.client_email as string) || '' })
        update({ editVertexLocation: (credentials.location as string) || (credentials.vertex_location as string) || 'us-central1' })
        update({ editVertexApiKey: '' })

        // Load model mappings for service_account
        loadModelRestrictionFromMapping(credentials.model_mapping as Record<string, unknown> | undefined)
      } else {
        const platformDefaultUrl =
          newAccount.platform === 'openai'
            ? 'https://api.openai.com'
            : newAccount.platform === 'gemini'
              ? 'https://generativelanguage.googleapis.com'
              : newAccount.platform === 'grok'
                ? 'https://api.x.ai/v1'
                : 'https://api.anthropic.com'
        update({ editBaseUrl: platformDefaultUrl })

        // Load model mappings for OAuth accounts with a restriction editor.
        if ((newAccount.platform === 'openai' || newAccount.platform === 'grok' || newAccount.platform === 'stepfun') && newAccount.credentials) {
          const oauthCredentials = newAccount.credentials as Record<string, unknown>
          loadModelRestrictionFromMapping(oauthCredentials.model_mapping as Record<string, unknown> | undefined)
        } else {
          update({ modelRestrictionMode: 'whitelist' })
          update({ modelMappings: [] })
          update({ allowedModels: [] })
        }
        update({ poolModeEnabled: false })
        update({ poolModeRetryCount: DEFAULT_POOL_MODE_RETRY_COUNT })
        update({ poolModeRetryStatusCodesInput: '' })
        update({ explicitCacheUpstreamEnabled: false })
        update({ explicitCacheUpstreamMaxTTL: '' })
        update({ customErrorCodesEnabled: false })
        update({ selectedErrorCodes: [] })
      }
      update({ editApiKey: '' })
      update({ openAIIgnoreDefaultServiceTierDowngradeEnabled: newAccount.platform === 'openai' && newAccount.type === 'apikey' &&
        isCustomOpenAIBaseUrl(stateRef.current.editBaseUrl) && extra?.[OPENAI_IGNORE_DEFAULT_SERVICE_TIER_DOWNGRADE_EXTRA_KEY] === true })
    }

    async function loadTLSProfiles() {
      try {
        const profiles = await adminAPI.tlsFingerprintProfiles.list()
        update({ tlsFingerprintProfiles: profiles.map(p => ({ id: p.id, name: p.name })) })
      } catch { update({ tlsFingerprintProfiles: [] }) }
    }

    const watchPrev7 = useRef<any>(undefined)
    const watchStarted7 = useRef(false)
    useEffect(() => {
      const watchCurrent = [propsRef.current.show, propsRef.current.account] as const
      if (!watchStarted7.current) {
        watchStarted7.current = true
        watchPrev7.current = []
      }
      const watchPrevious = watchPrev7.current
      watchPrev7.current = watchCurrent
      const [show, newAccount] = watchCurrent
      const [wasShow, previousAccount] = watchPrevious

        if (!show || !newAccount) {
          return
        }
        if (!wasShow || newAccount !== previousAccount) {
          syncFormFromAccount(newAccount)
          loadTLSProfiles()
        }
      
    }, [propsRef.current.show, propsRef.current.account])

    // Model mapping helpers
    const addModelMapping = () => {
      update({ modelMappings: [...stateRef.current.modelMappings, { from: '', to: '' }] })
    }

    const removeModelMapping = (index: number) => {
      update({ modelMappings: stateRef.current.modelMappings.filter((_, i) => i !== (index)) })
    }

    const addPresetMapping = (from: string, to: string) => {
      const exists = stateRef.current.modelMappings.some((m) => m.from === from)
      if (exists) {
        useAppStore.getState().showInfo(t('admin.accounts.mappingExists', { model: from }))
        return
      }
      update({ modelMappings: [...stateRef.current.modelMappings, { from, to }] })
    }

    const addAntigravityModelMapping = () => {
      update({ antigravityModelMappings: [...stateRef.current.antigravityModelMappings, { from: '', to: '' }] })
    }

    const addOpenAICompactModelMapping = () => {
      update({ openAICompactModelMappings: [...stateRef.current.openAICompactModelMappings, { from: '', to: '' }] })
    }

    const removeOpenAICompactModelMapping = (index: number) => {
      update({ openAICompactModelMappings: stateRef.current.openAICompactModelMappings.filter((_, i) => i !== (index)) })
    }

    const removeAntigravityModelMapping = (index: number) => {
      update({ antigravityModelMappings: stateRef.current.antigravityModelMappings.filter((_, i) => i !== (index)) })
    }

    const addAntigravityPresetMapping = (from: string, to: string) => {
      const exists = stateRef.current.antigravityModelMappings.some((m) => m.from === from)
      if (exists) {
        useAppStore.getState().showInfo(t('admin.accounts.mappingExists', { model: from }))
        return
      }
      update({ antigravityModelMappings: [...stateRef.current.antigravityModelMappings, { from, to }] })
    }

    const syncAntigravityUpstreamModels = async () => {
      if (!propsRef.current.account?.id || stateRef.current.isSyncingAntigravityUpstream) return

      update({ isSyncingAntigravityUpstream: true })
      try {
        const result = await adminAPI.accounts.syncUpstreamModels(propsRef.current.account.id)
        const upstreamModels = result.models.map((model) => model.trim()).filter(Boolean)
        if (upstreamModels.length === 0) {
          useAppStore.getState().showInfo(t('admin.accounts.syncUpstreamModelsEmpty'))
          return
        }

        let addedCount = 0
        for (const model of upstreamModels) {
          const exists = stateRef.current.antigravityModelMappings.some((mapping) => mapping.from === model)
          if (!exists) {
            update({ antigravityModelMappings: [...stateRef.current.antigravityModelMappings, { from: model, to: model }] })
            addedCount += 1
          }
        }

        if (result.warnings?.some((warning) => warning.code === 'upstream_model_metadata_incomplete')) {
          useAppStore.getState().showWarning(t('admin.accounts.syncUpstreamModelsMetadataIncomplete'))
          return
        }
        if (addedCount > 0) {
          useAppStore.getState().showSuccess(t('admin.accounts.syncUpstreamModelsSuccess', { count: addedCount, total: upstreamModels.length }))
        } else {
          useAppStore.getState().showInfo(t('admin.accounts.syncUpstreamModelsNoChanges', { count: upstreamModels.length }))
        }
      } catch (error) {
        const message = extractApiErrorMessage(error, t('admin.accounts.syncUpstreamModelsFailed'))
        useAppStore.getState().showError(t('admin.accounts.syncUpstreamModelsError', { message }))
      } finally { update({ isSyncingAntigravityUpstream: false }) }
    }

    // Error code toggle helper
    const toggleErrorCode = (code: number) => {
      const index = stateRef.current.selectedErrorCodes.indexOf(code)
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
        update({ selectedErrorCodes: [...stateRef.current.selectedErrorCodes, code] })
      } else {
        update({ selectedErrorCodes: stateRef.current.selectedErrorCodes.filter((_, i) => i !== (index)) })
      }
    }

    // Add custom error code from input
    const addCustomErrorCode = () => {
      const code = stateRef.current.customErrorCodeInput
      if (code === null || code < 100 || code > 599) {
        useAppStore.getState().showError(t('admin.accounts.invalidErrorCode'))
        return
      }
      if (stateRef.current.selectedErrorCodes.includes(code)) {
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
      update({ selectedErrorCodes: [...stateRef.current.selectedErrorCodes, code] })
      update({ customErrorCodeInput: null })
    }

    // Remove error code
    const removeErrorCode = (code: number) => {
      const index = stateRef.current.selectedErrorCodes.indexOf(code)
      if (index !== -1) {
        update({ selectedErrorCodes: stateRef.current.selectedErrorCodes.filter((_, i) => i !== (index)) })
      }
    }

    const addTempUnschedRule = (preset?: TempUnschedRuleForm) => {
      if (preset) {
        update({ tempUnschedRules: [...stateRef.current.tempUnschedRules, { ...preset }] })
        return
      }
      update({ tempUnschedRules: [...stateRef.current.tempUnschedRules, {
        error_code: null,
        keywords: '',
        duration_minutes: 30,
        description: '',
        scope: 'model'
      }] })
    }

    const removeTempUnschedRule = (index: number) => {
      update({ tempUnschedRules: stateRef.current.tempUnschedRules.filter((_, i) => i !== (index)) })
    }

    const moveTempUnschedRule = (index: number, direction: number) => {
      const target = index + direction
      if (target < 0 || target >= stateRef.current.tempUnschedRules.length) return
      const rules = [...stateRef.current.tempUnschedRules]
      const current = rules[index]
      rules[index] = rules[target]
      rules[target] = current
      update({ tempUnschedRules: rules })
    }

    const buildTempUnschedRules = (rules: TempUnschedRuleForm[]) => {
      const out: Array<{
        error_code: number
        keywords: string[]
        duration_minutes: number
        description: string
        scope: TempUnschedulableScope
      }> = []

      for (const rule of rules) {
        const errorCode = Number(rule.error_code)
        const duration = Number(rule.duration_minutes)
        const keywords = splitTempUnschedKeywords(rule.keywords)
        if (!Number.isFinite(errorCode) || errorCode < 100 || errorCode > 599) {
          continue
        }
        if (!Number.isFinite(duration) || duration <= 0) {
          continue
        }
        if (keywords.length === 0) {
          continue
        }
        out.push({
          error_code: Math.trunc(errorCode),
          keywords,
          duration_minutes: Math.trunc(duration),
          description: rule.description.trim(),
          scope: rule.scope
        })
      }

      return out
    }

    const applyTempUnschedConfig = (credentials: Record<string, unknown>) => {
      if (!stateRef.current.tempUnschedEnabled) {
        delete credentials.temp_unschedulable_enabled
        delete credentials.temp_unschedulable_rules
        return true
      }

      const rules = buildTempUnschedRules(stateRef.current.tempUnschedRules)
      if (rules.length === 0) {
        useAppStore.getState().showError(t('admin.accounts.tempUnschedulable.rulesInvalid'))
        return false
      }

      credentials.temp_unschedulable_enabled = true
      credentials.temp_unschedulable_rules = rules
      return true
    }

    function supportsAccountSchedulingThresholdOverridePlatform(platform: Account['platform'] | undefined) {
      return SCHEDULING_THRESHOLD_PLATFORMS.some(value => value === platform)
    }

    function normalizeAccountSchedulingThresholdOverride(value: unknown): number | null {
      if (value === null || value === undefined || value === '') {
        return null
      }
      const numeric = Number(value)
      if (!Number.isFinite(numeric)) {
        return null
      }
      const integer = Math.trunc(numeric)
      if (integer < 1 || integer > 100) {
        return null
      }
      return integer
    }

    function clampAccountSchedulingThresholdOverride(value: unknown): number {
      return Math.min(100, Math.max(1, Math.trunc(Number(value) || 100)))
    }

    function loadAccountSchedulingThresholdOverride(
      platform: Account['platform'] | undefined,
      credentials: Record<string, unknown> | undefined
    ) {
      if (!supportsAccountSchedulingThresholdOverridePlatform(platform)) {
        update({ accountSchedulingThresholdOverrideEnabled: false })
        update({ accountSchedulingThresholdOverrideValue: 100 })
        return
      }
      const value = normalizeAccountSchedulingThresholdOverride(
        credentials?.[ACCOUNT_SCHEDULING_THRESHOLD_CREDENTIAL_KEY]
      )
      update({ accountSchedulingThresholdOverrideEnabled: value !== null })
      update({ accountSchedulingThresholdOverrideValue: value ?? 100 })
    }

    const applyAccountSchedulingThresholdOverridePatch = (
      credentials: Record<string, unknown>,
      currentCredentials: Record<string, unknown>,
      platform: Account['platform'] | undefined = propsRef.current.account?.platform
    ) => {
      if (!supportsAccountSchedulingThresholdOverridePlatform(platform)) {
        return
      }
      const current = normalizeAccountSchedulingThresholdOverride(
        currentCredentials[ACCOUNT_SCHEDULING_THRESHOLD_CREDENTIAL_KEY]
      )
      if (isOllamaCreditsAccount) {
        if (current !== null) {
          credentials[ACCOUNT_SCHEDULING_THRESHOLD_CREDENTIAL_KEY] = null
        } else {
          delete credentials[ACCOUNT_SCHEDULING_THRESHOLD_CREDENTIAL_KEY]
        }
        return
      }
      if (!stateRef.current.accountSchedulingThresholdOverrideEnabled) {
        if (current !== null) {
          credentials[ACCOUNT_SCHEDULING_THRESHOLD_CREDENTIAL_KEY] = null
        }
        return
      }
      const next = clampAccountSchedulingThresholdOverride(stateRef.current.accountSchedulingThresholdOverrideValue)
      if (current !== next) {
        credentials[ACCOUNT_SCHEDULING_THRESHOLD_CREDENTIAL_KEY] = next
      }
    }

    function loadTempUnschedRules(credentials?: Record<string, unknown>) {
      update({ tempUnschedEnabled: credentials?.temp_unschedulable_enabled === true })
      const rawRules = credentials?.temp_unschedulable_rules
      if (!Array.isArray(rawRules)) {
        update({ tempUnschedRules: [] })
        return
      }

      update({ tempUnschedRules: rawRules.map((rule) => {
        const entry = rule as Record<string, unknown>
        const errorCode = toPositiveNumber(entry.error_code)
        return {
          error_code: errorCode,
          keywords: formatTempUnschedKeywords(entry.keywords),
          duration_minutes: toPositiveNumber(entry.duration_minutes),
          description: typeof entry.description === 'string' ? entry.description : '',
          scope: resolveTempUnschedScope(entry.scope, errorCode)
        }
      }) })
    }

    // Load quota control settings from account (Anthropic OAuth/SetupToken only)
    function loadQuotaControlSettings(account: Account) {
      // Reset all quota control state first
      update({ windowCostEnabled: false })
      update({ windowCostLimit: null })
      update({ windowCostStickyReserve: null })
      update({ sessionLimitEnabled: false })
      update({ maxSessions: null })
      update({ sessionIdleTimeout: null })
      update({ rpmLimitEnabled: false })
      update({ baseRpm: null })
      update({ rpmStrategy: 'tiered' })
      update({ rpmStickyBuffer: null })
      update({ userMsgQueueMode: '' })
      update({ tlsFingerprintEnabled: false })
      update({ tlsFingerprintProfileId: null })
      update({ sessionIdMaskingEnabled: false })
      update({ cacheTTLOverrideEnabled: false })
      update({ cacheTTLOverrideTarget: '5m' })
      update({ customBaseUrlEnabled: false })
      update({ customBaseUrl: '' })

      // Remaining quota control settings only apply to Anthropic accounts
      if (account.platform !== 'anthropic') {
        return
      }

      // Window cost / session limit only apply to Anthropic OAuth/SetupToken accounts
      if (account.type !== 'oauth' && account.type !== 'setup-token') {
        return
      }

      // Load from extra field (via backend DTO fields)
      if (account.window_cost_limit != null && account.window_cost_limit > 0) {
        update({ windowCostEnabled: true })
        update({ windowCostLimit: account.window_cost_limit })
        update({ windowCostStickyReserve: account.window_cost_sticky_reserve ?? 10 })
      }

      if (account.max_sessions != null && account.max_sessions > 0) {
        update({ sessionLimitEnabled: true })
        update({ maxSessions: account.max_sessions })
        update({ sessionIdleTimeout: account.session_idle_timeout_minutes ?? 5 })
      }

      // RPM limit
      if (account.base_rpm != null && account.base_rpm > 0) {
        update({ rpmLimitEnabled: true })
        update({ baseRpm: account.base_rpm })
        update({ rpmStrategy: (account.rpm_strategy as 'tiered' | 'sticky_exempt') || 'tiered' })
        update({ rpmStickyBuffer: account.rpm_sticky_buffer ?? null })
      }

      // UMQ mode（独立于 RPM 加载，防止编辑无 RPM 账号时丢失已有配置）
      update({ userMsgQueueMode: account.user_msg_queue_mode ?? '' })

      // Load TLS fingerprint setting
      // 适用账号的 DTO 始终输出解析结果（平台默认或显式值），直接用它渲染开关。
      update({ tlsFingerprintEnabled: account.enable_tls_fingerprint === true })
      update({ tlsFingerprintProfileId: account.tls_fingerprint_profile_id ?? null })

      // Load session ID masking setting
      if (account.session_id_masking_enabled === true) { update({ sessionIdMaskingEnabled: true }) }

      // Load cache TTL override setting
      if (account.cache_ttl_override_enabled === true) {
        update({ cacheTTLOverrideEnabled: true })
        update({ cacheTTLOverrideTarget: account.cache_ttl_override_target || '5m' })
      }

      // Load custom base URL setting
      if (account.custom_base_url_enabled === true) {
        update({ customBaseUrlEnabled: true })
        update({ customBaseUrl: account.custom_base_url || '' })
      }
    }

    function formatTempUnschedKeywords(value: unknown) {
      if (Array.isArray(value)) {
        return value
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter((item) => item.length > 0)
          .join(', ')
      }
      if (typeof value === 'string') {
        return value
      }
      return ''
    }

    // 未设置 scope 的规则由后端按「401 账号级、其余模型级」处理，这里按同一规则回显，
    // 保证打开再保存不改变规则行为。
    function resolveTempUnschedScope(value: unknown, errorCode: number | null): TempUnschedulableScope {
      const scope = typeof value === 'string' ? value.trim().toLowerCase() : ''
      if (scope === 'account' || scope === 'model') {
        return scope
      }
      return errorCode === 401 ? 'account' : 'model'
    }

    const splitTempUnschedKeywords = (value: string) => {
      return value
        .split(/[,;]/)
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
    }

    function toPositiveNumber(value: unknown) {
      const num = Number(value)
      if (!Number.isFinite(num) || num <= 0) {
        return null
      }
      return Math.trunc(num)
    }

    const needsMixedChannelCheck = () => propsRef.current.account?.platform === 'antigravity' || propsRef.current.account?.platform === 'anthropic'

    const buildMixedChannelDetails = (resp?: CheckMixedChannelResponse) => {
      const details = resp?.details
      if (!details) {
        return null
      }
      return {
        groupName: details.group_name || 'Unknown',
        currentPlatform: details.current_platform || 'Unknown',
        otherPlatform: details.other_platform || 'Unknown'
      }
    }

    const clearMixedChannelDialog = () => {
      update({ showMixedChannelWarning: false })
      update({ mixedChannelWarningDetails: null })
      update({ mixedChannelWarningRawMessage: '' })
      update({ mixedChannelWarningAction: null })
    }

    const openMixedChannelDialog = (opts: {
      response?: CheckMixedChannelResponse
      message?: string
      onConfirm: () => Promise<void>
    }) => {
      update({ mixedChannelWarningDetails: buildMixedChannelDetails(opts.response) })
      update({ mixedChannelWarningRawMessage: opts.message || opts.response?.message || t('admin.accounts.failedToUpdate') })
      update({ mixedChannelWarningAction: opts.onConfirm })
      update({ showMixedChannelWarning: true })
    }

    const withAntigravityConfirmFlag = (payload: Record<string, unknown>) => {
      if (needsMixedChannelCheck() && stateRef.current.antigravityMixedChannelConfirmed) {
        return {
          ...payload,
          confirm_mixed_channel_risk: true
        }
      }
      const cloned = { ...payload }
      delete cloned.confirm_mixed_channel_risk
      return cloned
    }

    const ensureAntigravityMixedChannelConfirmed = async (onConfirm: () => Promise<void>): Promise<boolean> => {
      if (!needsMixedChannelCheck()) {
        return true
      }
      if (stateRef.current.antigravityMixedChannelConfirmed) {
        return true
      }
      if (!propsRef.current.account) {
        return false
      }

      try {
        const result = await adminAPI.accounts.checkMixedChannelRisk({
          platform: propsRef.current.account.platform,
          group_ids: stateRef.current.form.group_ids,
          account_id: propsRef.current.account.id
        })
        if (!result.has_risk) {
          return true
        }
        openMixedChannelDialog({
          response: result,
          onConfirm: async () => {
            update({ antigravityMixedChannelConfirmed: true })
            await onConfirm()
          }
        })
        return false
      } catch (error: any) {
        useAppStore.getState().showError(error.message || t('admin.accounts.failedToUpdate'))
        return false
      }
    }

    const formatDateTimeLocal = formatDateTimeLocalInput
    const parseDateTimeLocal = parseDateTimeLocalInput

    // Methods
    const handleClose = () => {
      update({ cnOAuthGeneration: stateRef.current.cnOAuthGeneration + (1) })
      update({ antigravityMixedChannelConfirmed: false })
      clearMixedChannelDialog()
      emit('close')
    }

    const persistGrokMediaEligibility = async (accountID: number, updatedAccount: Account): Promise<Account | null> => {
      if (
        !isGrokOAuthAccount ||
        stateRef.current.grokMediaEligibilityMode === stateRef.current.grokMediaEligibilityInitialMode ||
        typeof adminAPI.accounts.updateGrokMediaEligibility !== 'function'
      ) {
        return updatedAccount
      }

      try {
        const state = await adminAPI.accounts.updateGrokMediaEligibility(accountID, stateRef.current.grokMediaEligibilityMode)
        update({ grokMediaEligibilityState: state })
        update({ grokMediaEligibilityInitialMode: state.mode })
        const nextExtra = { ...((updatedAccount.extra as Record<string, unknown> | undefined) || {}) }
        if (state.mode === 'auto') {
          delete nextExtra.grok_media_eligible
        } else {
          nextExtra.grok_media_eligible = state.mode === 'enabled'
        }
        updatedAccount.extra = nextExtra
      } catch (error: any) {
        useAppStore.getState().showError(t('admin.accounts.grokMediaEligibility.partialSave'))
        try {
          const state = await loadGrokMediaEligibility(accountID)
          if (state) {
            const nextExtra = { ...((updatedAccount.extra as Record<string, unknown> | undefined) || {}) }
            if (state.mode === 'auto') delete nextExtra.grok_media_eligible
            else nextExtra.grok_media_eligible = state.mode === 'enabled'
            updatedAccount.extra = nextExtra
          }
        } catch {
          // The original save result remains useful even when the refresh fails.
        }
        return null
      }
      return updatedAccount
    }

    const handleCNOAuthCompleted = async (id: number) => {
      const generation = stateRef.current.cnOAuthGeneration
      const isCurrent = () => propsRef.current.show && propsRef.current.account?.id === id && generation === stateRef.current.cnOAuthGeneration
      if (!isCurrent()) return
      try {
        const updated = await adminAPI.accounts.getById(id)
        if (!isCurrent()) return
        emit('updated', updated)
        useAppStore.getState().showSuccess(t('admin.accounts.accountUpdated'))
        handleClose()
      } catch {
        if (!isCurrent()) return
        useAppStore.getState().showError(t('admin.accounts.oauth.domestic.reload'))
        handleClose()
      }
    }

    const submitUpdateAccount = async (accountID: number, updatePayload: Record<string, unknown>) => {
      if (propsRef.current.account && (stateRef.current.outboundIdentitySelection || propsRef.current.account.credentials?.outbound_identity)) {
        const credentials = (updatePayload.credentials || { ...propsRef.current.account.credentials }) as Record<string, unknown>
        credentials.outbound_identity = stateRef.current.outboundIdentitySelection || null
        updatePayload.credentials = credentials
      }
      const editor = codexCLIEditor.current
      const saveSequence = ++accountSaveSequenceRef.current
      const currentGeneration = stateRef.current.cnOAuthGeneration
      const isCurrent = () => propsRef.current.show && propsRef.current.account?.id === accountID && currentGeneration === stateRef.current.cnOAuthGeneration
      let accountSaved = false
      update({ submitting: true })
      try {
        // Capture the original owner and all edits before saving either resource.
        const cliUpdate = editor?.prepareSave()
        if (cliUpdate && (updatePayload.proxy_id ?? 0) !== (propsRef.current.account?.proxy_id ?? 0)) {
          // The CLI form is bound to the saved route. Changing that route first
          // would inevitably reject the second write with an obsolete owner.
          throw new Error(t('codexCli.account.saveProxyFirst'))
        }
        if (cliUpdate && propsRef.current.account?.platform === 'openai' && propsRef.current.account.type === 'apikey') {
          const currentCredentials = propsRef.current.account.credentials || {}
          const nextCredentials = updatePayload.credentials as Record<string, unknown> | undefined
          // CLI CAS owns the saved credential and destination. Reject a combined
          // owner change before either write instead of creating partial success.
          if (nextCredentials && ['api_key', 'base_url'].some(key =>
            Object.prototype.hasOwnProperty.call(nextCredentials, key)
            && nextCredentials[key] !== currentCredentials[key])) {
            throw new Error(t('codexCli.account.saveCredentialsFirst'))
          }
        }
        let updatedAccount: Account | null = await adminAPI.accounts.update(accountID, withAntigravityConfirmFlag(updatePayload))
        accountSaved = true
        if (!isCurrent()) return
        // Save the redacted general form first so it cannot overwrite a new CLI grant.
        if (cliUpdate) {
          const cliView = await editor!.save(cliUpdate)
          updatedAccount = {
            ...updatedAccount,
            oauth_credential_owner: cliView.oauth_credential_owner,
            credentials_status: { ...updatedAccount.credentials_status, ...cliView.auth_status },
          }
        }
        if (!isCurrent()) return
        updatedAccount = await persistGrokMediaEligibility(accountID, updatedAccount)
        if (!updatedAccount || !isCurrent()) return
        useAppStore.getState().showSuccess(t('admin.accounts.accountUpdated'))
        emit('updated', updatedAccount)
        handleClose()
      } catch (error: any) {
        if (!isCurrent()) return
        if (accountSaved) {
          useAppStore.getState().showError(t('codexCli.account.partialSave'))
          return
        }
        if (error.status === 409 && error.error === 'mixed_channel_warning' && needsMixedChannelCheck()) {
          openMixedChannelDialog({
            message: error.message,
            onConfirm: async () => {
              update({ antigravityMixedChannelConfirmed: true })
              await submitUpdateAccount(accountID, updatePayload)
            }
          })
          return
        }
        useAppStore.getState().showError(error.message || t('admin.accounts.failedToUpdate'))
      } finally {
        if (saveSequence === accountSaveSequenceRef.current) update({ submitting: false })
      }
    }

    const handleSubmit = async () => {
      if (stateRef.current.submitBusy || !propsRef.current.account) return
      update({ submitBusy: true })
      try {
      const accountID = propsRef.current.account.id

      if (stateRef.current.form.status !== 'active' && stateRef.current.form.status !== 'inactive' && stateRef.current.form.status !== 'error') {
        useAppStore.getState().showError(t('admin.accounts.pleaseSelectStatus'))
        return
      }
      if (
        propsRef.current.account.platform === 'openai' &&
        propsRef.current.account.type === 'oauth' &&
        !isSparkShadow &&
        stateRef.current.autoResetCreditEnabled
      ) {
        if (!stateRef.current.autoResetCredit5hSelected && !stateRef.current.autoResetCredit7dSelected) {
          useAppStore.getState().showError(t('admin.accounts.autoResetCredit.conditionRequired'))
          return
        }
        if (
          (stateRef.current.autoResetCredit5hSelected && !isValidAutoResetThreshold(stateRef.current.autoResetCredit5hThreshold)) ||
          (stateRef.current.autoResetCredit7dSelected && !isValidAutoResetThreshold(stateRef.current.autoResetCredit7dThreshold))
        ) {
          useAppStore.getState().showError(t('admin.accounts.autoResetCredit.thresholdInvalid'))
          return
        }
      }

      const ollamaMonthlyCreditUsd = isOllamaCreditsAccount
        ? parseOllamaMonthlyCreditUsd(stateRef.current.editOllamaMonthlyCreditUsd)
        : null
      if (isOllamaCreditsAccount && ollamaMonthlyCreditUsd === null) {
        useAppStore.getState().showError(t('admin.accounts.ollamaCloud.accountMode.monthlyCreditUsdInvalid'))
        return
      }

      const updatePayload: Record<string, unknown> = { ...stateRef.current.form }
      try {
        const currentAccount = await adminAPI.accounts.getById(accountID)
        assertCredentialOwner(credentialOwner(propsRef.current.account), currentAccount, propsRef.current.account.type)
        // 后端期望 proxy_id: 0 表示清除代理，而不是 null
        if (updatePayload.proxy_id === null) {
          updatePayload.proxy_id = 0
        }
        if (stateRef.current.form.expires_at === null) {
          updatePayload.expires_at = 0
        }
        // 数值字段允许清空编辑（清空后展示淡色默认占位 1），提交时统一归一化
        updatePayload.concurrency = resolvePositiveIntInput(stateRef.current.form.concurrency, 1)
        updatePayload.priority = resolvePositiveIntInput(stateRef.current.form.priority, 1)
        updatePayload.rate_multiplier = resolveNonNegativeNumberInput(stateRef.current.form.rate_multiplier, 1)
        // load_factor: 空值/NaN/0/负数 时发送 0（后端约定 <= 0 = 清除）
        updatePayload.load_factor = resolveOptionalPositiveIntInput(stateRef.current.form.load_factor) ?? 0
        updatePayload.auto_pause_on_expired = stateRef.current.autoPauseOnExpired
        // For apikey type, handle credentials update
        if (propsRef.current.account.type === 'apikey') {
          const currentCredentials = (propsRef.current.account.credentials as Record<string, unknown>) || {}
          const newBaseUrl = stateRef.current.editBaseUrl.trim() || defaultBaseUrl
          const shouldApplyModelMapping = !isOpenAIModelRestrictionDisabled

          // Always update credentials for apikey type to handle model mapping changes
          const newCredentials: Record<string, unknown> = {
            ...currentCredentials,
            base_url: newBaseUrl
          }
          if (propsRef.current.account.platform === 'openai'
            && newBaseUrl === (String(currentCredentials.base_url || '').trim() || defaultBaseUrl)) {
            // An unchanged effective default must not mutate the saved owner by
            // converting an absent/empty destination into an explicit URL.
            if (Object.prototype.hasOwnProperty.call(currentCredentials, 'base_url')) {
              newCredentials.base_url = currentCredentials.base_url
            } else {
              delete newCredentials.base_url
            }
          }

          // 国产供应商：模式与协议写入凭据（决定额度/余额探测与转发端点/格式）。
          if (isCNApiKeyAccount) {
            newCredentials.account_mode = currentOpenCodeOrCNMode()
            if (propsRef.current.account.platform === 'ollama_cloud') {
              if (ollamaMonthlyCreditUsd !== null) newCredentials.monthly_credit_usd = ollamaMonthlyCreditUsd
              else delete newCredentials.monthly_credit_usd
            }
            newCredentials.api_protocol = stateRef.current.editApiProtocol
            if (propsRef.current.account.platform === 'stepfun') {
              newCredentials.region = stateRef.current.editBaseUrl.startsWith('https://api.stepfun.ai/') ? 'global' : 'cn'
              if (isStepFunPlanCNBase(stateRef.current.editBaseUrl) && stateRef.current.stepFunUsageQuery) {
                newCredentials.stepfun_usage_query = stateRef.current.stepFunUsageQuery
              } else {
                delete newCredentials.stepfun_usage_query
              }
            }
            if (stateRef.current.editApiProtocol === 'adaptive') {
              const defaults = defaultCNAdaptiveBaseUrls(adaptivePresetPlatform, currentOpenCodeOrCNMode())
              const protocolBaseUrls: Record<string, string> = {}
              for (const item of editAdaptiveProtocolOptions) {
                protocolBaseUrls[item.value] = (stateRef.current.editAdaptiveBaseUrls[item.value] || defaults[item.value]).trim()
              }
              newCredentials.api_base_urls = protocolBaseUrls
              newCredentials.base_url = protocolBaseUrls.chat_completions
            } else {
              delete newCredentials.api_base_urls
            }
            if (providerRoutesByModel(propsRef.current.account.platform)) {
              applyOpenCodeGoProtocolRules(newCredentials, stateRef.current.editOpenCodeGoProtocolRules, 'edit')
            }
            // 智谱团队版 Coding Plan：组织/项目 ID 写入凭据（非空才写，清空即移除回落个人版路径）
            if (propsRef.current.account.platform === 'zhipu') {
              const org = stateRef.current.editZhipuOrganization.trim()
              const project = stateRef.current.editZhipuProject.trim()
              if (org) {
                newCredentials.zhipu_organization = org
                if (project) newCredentials.zhipu_project = project
                else delete newCredentials.zhipu_project
              } else {
                delete newCredentials.zhipu_organization
                delete newCredentials.zhipu_project
              }
            }
          }

          // Handle API key
          // 后端响应已脱敏：currentCredentials 不会再包含 api_key 原文。
          // 用户填入新值则覆盖；留空时优先看 credentials_status.has_api_key；
          // 若后端尚未升级（无 credentials_status），回退读旧结构 currentCredentials.api_key。
          // 两者都无才报错。
          const hasExistingApiKey =
            propsRef.current.account.credentials_status?.has_api_key ?? Boolean(currentCredentials.api_key)
          if (stateRef.current.editApiKey.trim()) {
            newCredentials.api_key = stateRef.current.editApiKey.trim()
          } else if (!hasExistingApiKey) {
            useAppStore.getState().showError(t('admin.accounts.apiKeyIsRequired'))
            return
          }

          // Add model mapping if configured（OpenAI 开启自动透传时保留现有映射，不再编辑）
          if (shouldApplyModelMapping) {
            const modelMapping = buildModelRestrictionMapping()
            if (modelMapping) {
              newCredentials.model_mapping = modelMapping
            } else {
              delete newCredentials.model_mapping
            }
          } else if (currentCredentials.model_mapping) {
            newCredentials.model_mapping = currentCredentials.model_mapping
          }
          if (propsRef.current.account.platform === 'openai') {
            applyOpenAIEndpointCapabilities(newCredentials)
            const compactModelMapping = buildModelMappingObject('mapping', [], stateRef.current.openAICompactModelMappings)
            if (compactModelMapping) {
              newCredentials.compact_model_mapping = compactModelMapping
            } else {
              delete newCredentials.compact_model_mapping
            }
          }

          // Add pool mode if enabled
          if (stateRef.current.poolModeEnabled) {
            newCredentials.pool_mode = true
            newCredentials.pool_mode_retry_count = normalizePoolModeRetryCount(stateRef.current.poolModeRetryCount)
            const parsedRetryStatusCodes = parsePoolModeRetryStatusCodes(stateRef.current.poolModeRetryStatusCodesInput)
            if (parsedRetryStatusCodes.length > 0) {
              newCredentials.pool_mode_retry_status_codes = parsedRetryStatusCodes
            } else {
              delete newCredentials.pool_mode_retry_status_codes
            }
          } else {
            delete newCredentials.pool_mode
            delete newCredentials.pool_mode_retry_count
            delete newCredentials.pool_mode_retry_status_codes
          }

          applyExplicitCacheUpstreamCredentials(
            newCredentials,
            propsRef.current.account.platform === 'gemini' && !isOfficialGeminiBaseUrl(stateRef.current.editBaseUrl) && stateRef.current.explicitCacheUpstreamEnabled,
            stateRef.current.explicitCacheUpstreamMaxTTL
          )

          // Add custom error codes if enabled
          if (stateRef.current.customErrorCodesEnabled) {
            newCredentials.custom_error_codes_enabled = true
            newCredentials.custom_error_codes = [...stateRef.current.selectedErrorCodes]
          } else {
            delete newCredentials.custom_error_codes_enabled
            delete newCredentials.custom_error_codes
          }

          // Add header override if enabled for this API-key platform
          if (isHeaderOverrideCapable(propsRef.current.account.platform, 'apikey')) {
            if (stateRef.current.headerOverrideEnabled) {
              const headerError = validateHeaderOverrideRows(stateRef.current.headerOverrideRows, {
              allowVariables: headerOverrideAllowVariables
            })
              if (headerError) {
                useAppStore.getState().showError(t(`admin.accounts.headerOverride.${headerError}`))
                return
              }
            }
            applyHeaderOverride(newCredentials, stateRef.current.headerOverrideEnabled, stateRef.current.headerOverrideRows, 'edit')
          }

          // Add intercept warmup requests setting
          applyInterceptWarmup(newCredentials, stateRef.current.interceptWarmupRequests, 'edit')
          applyAccountSchedulingThresholdOverridePatch(newCredentials, currentCredentials)
          if (!applyTempUnschedConfig(newCredentials)) {
            return
          }

          updatePayload.credentials = newCredentials
        } else if (propsRef.current.account.type === 'upstream') {
          const currentCredentials = (propsRef.current.account.credentials as Record<string, unknown>) || {}
          const newCredentials: Record<string, unknown> = { ...currentCredentials }

          newCredentials.base_url = stateRef.current.editBaseUrl.trim()

          if (stateRef.current.editApiKey.trim()) {
            newCredentials.api_key = stateRef.current.editApiKey.trim()
          }

          // Add intercept warmup requests setting
          applyInterceptWarmup(newCredentials, stateRef.current.interceptWarmupRequests, 'edit')

          applyAccountSchedulingThresholdOverridePatch(newCredentials, currentCredentials)
          if (!applyTempUnschedConfig(newCredentials)) {
            return
          }

          updatePayload.credentials = newCredentials
        } else if ((propsRef.current.account.platform === 'gemini' || propsRef.current.account.platform === 'anthropic') && propsRef.current.account.type === 'service_account') {
          const currentCredentials = (propsRef.current.account.credentials as Record<string, unknown>) || {}
          const newCredentials: Record<string, unknown> = { ...currentCredentials }
          const credentialsStatus = propsRef.current.account.credentials_status

          if (isVertexAPIKeyMode) {
            // API Key 已脱敏不再随 credentials 返回，存在性读 credentials_status；留空表示保留原 Key。
            const newApiKey = stateRef.current.editVertexApiKey.trim()
            const hasExistingApiKey = credentialsStatus
              ? Boolean(credentialsStatus.has_api_key)
              : Boolean(currentCredentials.api_key)
            if (!newApiKey && !hasExistingApiKey) {
              useAppStore.getState().showError(t('admin.accounts.vertexApiKeyRequired'))
              return
            }
            const projectId = stateRef.current.editVertexProjectId.trim()
            if (projectId && !stateRef.current.editVertexLocation.trim()) {
              useAppStore.getState().showError(t('admin.accounts.vertexLocationRequired'))
              return
            }
            if (newApiKey) {
              newCredentials.api_key = newApiKey
            }
            if (projectId) {
              newCredentials.project_id = projectId
            } else {
              delete newCredentials.project_id
            }
            newCredentials.location = stateRef.current.editVertexLocation.trim() || 'global'
          } else {
            if (!stateRef.current.editVertexProjectId.trim()) {
              useAppStore.getState().showError(t('admin.accounts.vertexSaJsonMissingProjectId'))
              return
            }
            if (!stateRef.current.editVertexClientEmail.trim()) {
              useAppStore.getState().showError(t('admin.accounts.vertexSaJsonMissingClientEmail'))
              return
            }
            if (!stateRef.current.editVertexLocation.trim()) {
              useAppStore.getState().showError(t('admin.accounts.vertexLocationRequired'))
              return
            }

            // SA JSON 已脱敏不再随 credentials 返回，存在性优先读 credentials_status。
            // 若后端尚未升级（无 credentials_status），回退读旧结构 service_account_json / service_account。
            const hasExistingServiceAccountJson = credentialsStatus
              ? Boolean(
                  credentialsStatus.has_service_account_json || credentialsStatus.has_service_account
                )
              : Boolean(currentCredentials.service_account_json || currentCredentials.service_account)
            if (!hasExistingServiceAccountJson) {
              useAppStore.getState().showError(t('admin.accounts.vertexSaJsonRequired'))
              return
            }
            newCredentials.project_id = stateRef.current.editVertexProjectId.trim()
            newCredentials.client_email = stateRef.current.editVertexClientEmail.trim()
            newCredentials.location = stateRef.current.editVertexLocation.trim()
          }
          newCredentials.tier_id = 'vertex'

          // Add model mapping if configured
          const modelMapping = buildModelRestrictionMapping()
          if (modelMapping) {
            newCredentials.model_mapping = modelMapping
          } else {
            delete newCredentials.model_mapping
          }

          applyInterceptWarmup(newCredentials, stateRef.current.interceptWarmupRequests, 'edit')
          applyAccountSchedulingThresholdOverridePatch(newCredentials, currentCredentials)
          if (!applyTempUnschedConfig(newCredentials)) {
            return
          }

          updatePayload.credentials = newCredentials
        } else if (propsRef.current.account.type === 'bedrock') {
          const currentCredentials = (propsRef.current.account.credentials as Record<string, unknown>) || {}
          const newCredentials: Record<string, unknown> = { ...currentCredentials }

          newCredentials.aws_region = stateRef.current.editBedrockRegion.trim()
          if (stateRef.current.editBedrockForceGlobal) {
            newCredentials.aws_force_global = 'true'
          } else {
            delete newCredentials.aws_force_global
          }

          if (isBedrockAPIKeyMode) {
            // API Key mode: only update api_key if user provided new value
            if (stateRef.current.editBedrockApiKeyValue.trim()) {
              newCredentials.api_key = stateRef.current.editBedrockApiKeyValue.trim()
            }
          } else {
            // SigV4 mode
            newCredentials.aws_access_key_id = stateRef.current.editBedrockAccessKeyId.trim()
            if (stateRef.current.editBedrockSecretAccessKey.trim()) {
              newCredentials.aws_secret_access_key = stateRef.current.editBedrockSecretAccessKey.trim()
            }
            if (stateRef.current.editBedrockSessionToken.trim()) {
              newCredentials.aws_session_token = stateRef.current.editBedrockSessionToken.trim()
            }
          }

          // Pool mode
          if (stateRef.current.poolModeEnabled) {
            newCredentials.pool_mode = true
            newCredentials.pool_mode_retry_count = normalizePoolModeRetryCount(stateRef.current.poolModeRetryCount)
            const parsedRetryStatusCodes = parsePoolModeRetryStatusCodes(stateRef.current.poolModeRetryStatusCodesInput)
            if (parsedRetryStatusCodes.length > 0) {
              newCredentials.pool_mode_retry_status_codes = parsedRetryStatusCodes
            } else {
              delete newCredentials.pool_mode_retry_status_codes
            }
          } else {
            delete newCredentials.pool_mode
            delete newCredentials.pool_mode_retry_count
            delete newCredentials.pool_mode_retry_status_codes
          }

          // Model mapping
          const modelMapping = buildModelRestrictionMapping()
          if (modelMapping) {
            newCredentials.model_mapping = modelMapping
          } else {
            delete newCredentials.model_mapping
          }

          applyInterceptWarmup(newCredentials, stateRef.current.interceptWarmupRequests, 'edit')
          applyAccountSchedulingThresholdOverridePatch(newCredentials, currentCredentials)
          if (!applyTempUnschedConfig(newCredentials)) {
            return
          }

          updatePayload.credentials = newCredentials
        } else {
          // For oauth/setup-token types, only update intercept_warmup_requests if changed
          const currentCredentials = (propsRef.current.account.credentials as Record<string, unknown>) || {}
          const newCredentials: Record<string, unknown> = { ...currentCredentials }

          applyInterceptWarmup(newCredentials, stateRef.current.interceptWarmupRequests, 'edit')
          applyAccountSchedulingThresholdOverridePatch(newCredentials, currentCredentials)
          if (!applyTempUnschedConfig(newCredentials)) {
            return
          }

          updatePayload.credentials = newCredentials
        }

        // OAuth model restrictions use the same credential mapping as API keys.
        if ((propsRef.current.account.platform === 'openai' || propsRef.current.account.platform === 'grok' || propsRef.current.account.platform === 'stepfun') && propsRef.current.account.type === 'oauth') {
          const currentCredentials = isSparkShadow
            ? {}
            : (updatePayload.credentials as Record<string, unknown>) ||
              ((propsRef.current.account.credentials as Record<string, unknown>) || {})
          const newCredentials: Record<string, unknown> = { ...currentCredentials }
          if (propsRef.current.account.platform === 'openai') {
            applyOpenAIModelMappingCredentials(newCredentials)
          } else {
            const modelMapping = buildModelRestrictionMapping()
            if (modelMapping) {
              newCredentials.model_mapping = modelMapping
            } else {
              delete newCredentials.model_mapping
            }
          }

          updatePayload.credentials = newCredentials
        }

        // Grok OAuth: 自定义上游地址 + 请求头覆写。base_url 仅改写转发端点，
        // OAuth 授权与令牌刷新链路不读取该值；关闭开关即恢复默认官方网关。
        if (propsRef.current.account.platform === 'grok' && propsRef.current.account.type === 'oauth') {
          const currentCredentials =
            (updatePayload.credentials as Record<string, unknown>) ||
            ((propsRef.current.account.credentials as Record<string, unknown>) || {})
          const newCredentials: Record<string, unknown> = { ...currentCredentials }

          if (stateRef.current.grokOAuthCustomBaseUrlEnabled) {
            const trimmedBaseUrl = stateRef.current.grokOAuthBaseUrl.trim()
            if (!trimmedBaseUrl) {
              useAppStore.getState().showError(t('admin.accounts.grokCustomBaseUrl.required'))
              return
            }
            if (!/^https?:\/\//i.test(trimmedBaseUrl)) {
              useAppStore.getState().showError(t('admin.accounts.grokCustomBaseUrl.invalid'))
              return
            }
            newCredentials.base_url = trimmedBaseUrl
          } else {
            delete newCredentials.base_url
          }

          if (stateRef.current.headerOverrideEnabled) {
            const headerError = validateHeaderOverrideRows(stateRef.current.headerOverrideRows, {
              allowVariables: headerOverrideAllowVariables
            })
            if (headerError) {
              useAppStore.getState().showError(t(`admin.accounts.headerOverride.${headerError}`))
              return
            }
          }
          applyHeaderOverride(newCredentials, stateRef.current.headerOverrideEnabled, stateRef.current.headerOverrideRows, 'edit')

          updatePayload.credentials = newCredentials
        }

        // OpenAI: 手动覆盖订阅档位 plan_type（Plus / Pro 20x / Pro 5x / Business Standard / Business Premium / Free）。
        // 仅 OAuth 非影子账号：
        // 影子账号凭据由母账号管理(且后端会 sanitize),setup-token 无订阅调度语义。
        if (propsRef.current.account.platform === 'openai' && propsRef.current.account.type === 'oauth' && !isSparkShadow) {
          const currentCredentials = (updatePayload.credentials as Record<string, unknown>) ||
            ((propsRef.current.account.credentials as Record<string, unknown>) || {})
          updatePayload.credentials = applyPlanType({ ...currentCredentials }, stateRef.current.editPlanType)
        }

        // Antigravity: persist model mapping to credentials (applies to all antigravity types)
        // Antigravity 只支持映射模式
        if (propsRef.current.account.platform === 'antigravity') {
          const currentCredentials = (updatePayload.credentials as Record<string, unknown>) ||
            ((propsRef.current.account.credentials as Record<string, unknown>) || {})
          const newCredentials: Record<string, unknown> = { ...currentCredentials }
          if (propsRef.current.account.type === 'oauth') {
            applyAntigravityProjectID(newCredentials, stateRef.current.antigravityProjectId, 'edit')
          }

          // 移除旧字段
          delete newCredentials.model_whitelist
          delete newCredentials.model_mapping

          // 只使用映射模式
          const antigravityModelMapping = buildModelMappingObject(
            'mapping',
            [],
            stateRef.current.antigravityModelMappings
          )
          if (antigravityModelMapping) {
            newCredentials.model_mapping = antigravityModelMapping
          }

          updatePayload.credentials = newCredentials
        }

        // For antigravity accounts, handle mixed_scheduling and allow_overages in extra
        if (propsRef.current.account.platform === 'antigravity') {
          const currentExtra = (propsRef.current.account.extra as Record<string, unknown>) || {}
          const newExtra: Record<string, unknown> = { ...currentExtra }
          if (stateRef.current.mixedScheduling) {
            newExtra.mixed_scheduling = true
          } else {
            delete newExtra.mixed_scheduling
          }
          if (stateRef.current.allowOverages) {
            newExtra.allow_overages = true
          } else {
            delete newExtra.allow_overages
          }
          updatePayload.extra = newExtra
        }

        // For Anthropic OAuth/SetupToken accounts, handle quota control settings in extra
        if (propsRef.current.account.platform === 'anthropic' && (propsRef.current.account.type === 'oauth' || propsRef.current.account.type === 'setup-token')) {
          const currentExtra = (updatePayload.extra as Record<string, unknown>) || (propsRef.current.account.extra as Record<string, unknown>) || {}
          const newExtra: Record<string, unknown> = { ...currentExtra }

          // Window cost limit settings
          if (stateRef.current.windowCostEnabled && stateRef.current.windowCostLimit != null && stateRef.current.windowCostLimit > 0) {
            newExtra.window_cost_limit = stateRef.current.windowCostLimit
            newExtra.window_cost_sticky_reserve = stateRef.current.windowCostStickyReserve ?? 10
          } else {
            delete newExtra.window_cost_limit
            delete newExtra.window_cost_sticky_reserve
          }

          // Session limit settings
          if (stateRef.current.sessionLimitEnabled && stateRef.current.maxSessions != null && stateRef.current.maxSessions > 0) {
            newExtra.max_sessions = stateRef.current.maxSessions
            newExtra.session_idle_timeout_minutes = stateRef.current.sessionIdleTimeout ?? 5
          } else {
            delete newExtra.max_sessions
            delete newExtra.session_idle_timeout_minutes
          }

          // RPM limit settings
          if (stateRef.current.rpmLimitEnabled) {
            const DEFAULT_BASE_RPM = 15
            newExtra.base_rpm = (stateRef.current.baseRpm != null && stateRef.current.baseRpm > 0)
              ? stateRef.current.baseRpm
              : DEFAULT_BASE_RPM
            newExtra.rpm_strategy = stateRef.current.rpmStrategy
            if (stateRef.current.rpmStickyBuffer != null && stateRef.current.rpmStickyBuffer > 0) {
              newExtra.rpm_sticky_buffer = stateRef.current.rpmStickyBuffer
            } else {
              delete newExtra.rpm_sticky_buffer
            }
          } else {
            delete newExtra.base_rpm
            delete newExtra.rpm_strategy
            delete newExtra.rpm_sticky_buffer
          }

          // UMQ mode（独立于 RPM 保存）
          if (stateRef.current.userMsgQueueMode) {
            newExtra.user_msg_queue_mode = stateRef.current.userMsgQueueMode
          } else {
            delete newExtra.user_msg_queue_mode
          }
          delete newExtra.user_msg_queue_enabled  // 清理旧字段

          // TLS fingerprint setting
          if (stateRef.current.tlsFingerprintEnabled) {
            newExtra.enable_tls_fingerprint = true
            if (stateRef.current.tlsFingerprintProfileId) {
              newExtra.tls_fingerprint_profile_id = stateRef.current.tlsFingerprintProfileId
            } else {
              delete newExtra.tls_fingerprint_profile_id
            }
          } else if (isCodexTLSPlatform(propsRef.current.account?.platform, propsRef.current.account?.type)) {
            // OpenAI 账号默认开启官方 Codex CLI 兼容握手，关闭时必须显式写入 false。
            newExtra.enable_tls_fingerprint = false
            delete newExtra.tls_fingerprint_profile_id
          } else {
            delete newExtra.enable_tls_fingerprint
            delete newExtra.tls_fingerprint_profile_id
          }

          // Session ID masking setting
          if (stateRef.current.sessionIdMaskingEnabled) {
            newExtra.session_id_masking_enabled = true
          } else {
            delete newExtra.session_id_masking_enabled
          }

          // Cache TTL override setting
          if (stateRef.current.cacheTTLOverrideEnabled) {
            newExtra.cache_ttl_override_enabled = true
            newExtra.cache_ttl_override_target = stateRef.current.cacheTTLOverrideTarget
          } else {
            delete newExtra.cache_ttl_override_enabled
            delete newExtra.cache_ttl_override_target
          }

          // Custom base URL relay setting
          if (stateRef.current.customBaseUrlEnabled && stateRef.current.customBaseUrl.trim()) {
            newExtra.custom_base_url_enabled = true
            newExtra.custom_base_url = stateRef.current.customBaseUrl.trim()
          } else {
            delete newExtra.custom_base_url_enabled
            delete newExtra.custom_base_url
          }

          updatePayload.extra = newExtra
        }

        // For Anthropic API Key accounts, handle passthrough mode + web search emulation in extra
        if (propsRef.current.account.platform === 'anthropic' && propsRef.current.account.type === 'apikey') {
          const currentExtra = (updatePayload.extra as Record<string, unknown>) || (propsRef.current.account.extra as Record<string, unknown>) || {}
          const newExtra: Record<string, unknown> = { ...currentExtra }
          if (stateRef.current.anthropicPassthroughEnabled) {
            newExtra.anthropic_passthrough = true
          } else {
            delete newExtra.anthropic_passthrough
          }
          if (stateRef.current.anthropicAPIKeyAuthScheme === 'authorization_bearer') {
            newExtra.anthropic_apikey_auth_scheme = 'authorization_bearer'
          } else {
            delete newExtra.anthropic_apikey_auth_scheme
          }
          if (stateRef.current.webSearchEmulationMode === 'default') {
            delete newExtra.web_search_emulation
          } else {
            newExtra.web_search_emulation = stateRef.current.webSearchEmulationMode
          }
          updatePayload.extra = newExtra
        }

        // For OpenAI OAuth/SetupToken/API Key accounts, handle passthrough mode in extra
        if (propsRef.current.account.platform === 'openai' && (propsRef.current.account.type === 'oauth' || propsRef.current.account.type === 'setup-token' || propsRef.current.account.type === 'apikey')) {
          const currentExtra = (propsRef.current.account.extra as Record<string, unknown>) || {}
          const newExtra: Record<string, unknown> = { ...currentExtra }
          const hadCodexCLIOnlyEnabled = currentExtra.codex_cli_only === true
          if (propsRef.current.account.type === 'oauth' || propsRef.current.account.type === 'setup-token') {
            newExtra.openai_oauth_responses_websockets_v2_mode = stateRef.current.openaiOAuthResponsesWebSocketV2Mode
            newExtra.openai_oauth_responses_websockets_v2_enabled = isOpenAIWSModeEnabled(stateRef.current.openaiOAuthResponsesWebSocketV2Mode)
          } else if (propsRef.current.account.type === 'apikey') {
            newExtra.openai_apikey_responses_websockets_v2_mode = stateRef.current.openaiAPIKeyResponsesWebSocketV2Mode
            newExtra.openai_apikey_responses_websockets_v2_enabled = isOpenAIWSModeEnabled(stateRef.current.openaiAPIKeyResponsesWebSocketV2Mode)
          }
          delete newExtra.responses_websockets_v2_enabled
          delete newExtra.openai_ws_enabled
          delete newExtra.openai_oauth_passthrough
          if (stateRef.current.openaiPassthroughEnabled) {
            newExtra.openai_passthrough = true
          } else {
            delete newExtra.openai_passthrough
          }
          if (!isSparkShadow && propsRef.current.account.type === 'oauth' && stateRef.current.openaiOAuthSessionSharingEnabled) {
            newExtra.openai_oauth_session_policy = {
              enabled: true,
              allowed_group_ids: [...stateRef.current.form.group_ids]
            }
          } else {
            delete newExtra.openai_oauth_session_policy
          }
          if (stateRef.current.openaiPassthroughEnabled && stateRef.current.openaiPassthroughModelFilterEnabled) {
            newExtra.openai_passthrough_model_filter = true
          } else {
            delete newExtra.openai_passthrough_model_filter
          }
          // 缺省即保留 namespace，不写空值，避免 extra 里堆积默认项
          if (propsRef.current.account.type === 'oauth' && stateRef.current.openaiFlattenNamespacesEnabled) {
            newExtra.openai_responses_flatten_namespaces = true
          } else {
            delete newExtra.openai_responses_flatten_namespaces
          }
          if (isSparkShadow) {
            delete newExtra.openai_long_context_billing_enabled
          } else {
            newExtra.openai_long_context_billing_enabled = stateRef.current.openAILongContextBillingEnabled
          }
            if (!isSparkShadow) {
                const currentCredentials = (updatePayload.credentials as Record<string, unknown>) ||
                    ((propsRef.current.account.credentials as Record<string, unknown>) || {})
                const newCredentials: Record<string, unknown> = { ...currentCredentials }
                applyOpenAIAccountUserAgent(newCredentials)
                updatePayload.credentials = newCredentials
            }
          if (propsRef.current.account.type === 'apikey' && ignoreDefaultTierDowngrade) {
            newExtra[OPENAI_IGNORE_DEFAULT_SERVICE_TIER_DOWNGRADE_EXTRA_KEY] = true
          } else {
            delete newExtra[OPENAI_IGNORE_DEFAULT_SERVICE_TIER_DOWNGRADE_EXTRA_KEY]
          }
          if (stateRef.current.openAICompactMode === 'auto') {
            delete newExtra.openai_compact_mode
          } else {
            newExtra.openai_compact_mode = stateRef.current.openAICompactMode
          }
            if (propsRef.current.account.type === 'apikey') {
            if (!openAITextGenerationCapabilityEnabled || stateRef.current.openAIResponsesMode === 'auto') {
              delete newExtra.openai_responses_mode
            } else {
              newExtra.openai_responses_mode = stateRef.current.openAIResponsesMode
            }
                if (stateRef.current.openAIImagesUrlToB64JsonEnabled) {
                    newExtra.images_url_to_b64_json = true
                } else {
                    delete newExtra.images_url_to_b64_json
                }
                if (stateRef.current.webSearchEmulationMode === 'default') {
                    delete newExtra.web_search_emulation
                } else {
                    newExtra.web_search_emulation = stateRef.current.webSearchEmulationMode
                }
            }
            applyOpenAIImageSizeTiersToExtra(newExtra, stateRef.current.openAIImageSizeTiers)
            if (stateRef.current.openAIImageGenerationEnabled) {
                delete newExtra.openai_image_generation_enabled
            } else {
                newExtra.openai_image_generation_enabled = false
            }
            if (stateRef.current.autoPause5hThreshold != null && stateRef.current.autoPause5hThreshold > 0) {
                newExtra.auto_pause_5h_threshold = stateRef.current.autoPause5hThreshold / 100
            } else {
                delete newExtra.auto_pause_5h_threshold
            }
            if (stateRef.current.autoPause7dThreshold != null && stateRef.current.autoPause7dThreshold > 0) {
                newExtra.auto_pause_7d_threshold = stateRef.current.autoPause7dThreshold / 100
            } else {
                delete newExtra.auto_pause_7d_threshold
            }
            if (stateRef.current.autoPause5hDisabled) {
                newExtra.auto_pause_5h_disabled = true
            } else {
                delete newExtra.auto_pause_5h_disabled
            }
            if (stateRef.current.autoPause7dDisabled) {
                newExtra.auto_pause_7d_disabled = true
            } else {
                delete newExtra.auto_pause_7d_disabled
            }
            if (propsRef.current.account.type === 'oauth' && !isSparkShadow) {
                newExtra.auto_reset_credit_enabled = stateRef.current.autoResetCreditEnabled
                newExtra.auto_reset_credit_5h_disabled = !stateRef.current.autoResetCredit5hSelected
                newExtra.auto_reset_credit_7d_disabled = !stateRef.current.autoResetCredit7dSelected
                const assignAutoResetThreshold = (
                    key: 'auto_reset_credit_5h_threshold' | 'auto_reset_credit_7d_threshold',
                    draft: number
                ) => {
                    const saved = propsRef.current.account?.extra?.[key]
                    if (isValidAutoResetThreshold(draft)) {
                        newExtra[key] = draft / 100
                    } else if (typeof saved === 'number' && isValidAutoResetThreshold(saved * 100)) {
                        newExtra[key] = saved
                    } else {
                        delete newExtra[key]
                    }
                }
                assignAutoResetThreshold('auto_reset_credit_5h_threshold', stateRef.current.autoResetCredit5hThreshold)
                assignAutoResetThreshold('auto_reset_credit_7d_threshold', stateRef.current.autoResetCredit7dThreshold)
            }
            // 运行态只允许后端服务更新，账号编辑不得回写旧状态。
            delete newExtra.codex_auto_reset_credit_state

            delete newExtra.codex_image_generation_bridge_enabled
          switch (stateRef.current.codexImageToolMode) {
            case 'enabled':
            case 'disabled':
              newExtra.codex_image_generation_bridge = stateRef.current.codexImageToolMode === 'enabled'
              delete newExtra.codex_image_generation_explicit_tool_policy
              break
            case 'block':
              newExtra.codex_image_generation_explicit_tool_policy = 'strip'
              delete newExtra.codex_image_generation_bridge
              break
            default:
              delete newExtra.codex_image_generation_bridge
              delete newExtra.codex_image_generation_explicit_tool_policy
          }

          if (propsRef.current.account.type === 'oauth' || propsRef.current.account.type === 'setup-token') {
            if (stateRef.current.codexCLIOnlyEnabled) {
              newExtra.codex_cli_only = true
            } else if (hadCodexCLIOnlyEnabled) {
              // 关闭时显式写 false，避免 extra 为空被后端忽略导致旧值无法清除
              newExtra.codex_cli_only = false
            } else {
              delete newExtra.codex_cli_only
            }
            // Claude Code 插件放行已迁移到全局 codex_cli_only_whitelist，编辑时清理废弃账号级快捷字段。
            delete newExtra.codex_cli_only_allowed_clients
            // Clean up the retired app-server exception when an account is next edited.
            delete newExtra.codex_cli_only_allow_app_server
          }

          // task 专用账号不参与普通 Responses/WS 调度。
          if (stateRef.current.codexCLITaskOnlyEnabled) {
            newExtra.codex_cli_task_only = true
          } else {
            delete newExtra.codex_cli_task_only
          }

          // Every mode is persisted explicitly so account behavior is version-independent.
          if (propsRef.current.account.type === 'oauth' && !isSparkShadow) {
            newExtra.codex_fingerprint_mode = stateRef.current.codexFingerprintMode
            const envTz = stateRef.current.codexEnvironmentTimezone.trim()
            if (envTz) {
              newExtra.codex_environment_timezone = envTz
            } else {
              // Empty means "follow the global default"; drop the stale key.
              delete newExtra.codex_environment_timezone
            }
            const egressCountry = stateRef.current.codexEgressCountry.trim().toUpperCase()
            if (egressCountry) {
              newExtra.egress_country = egressCountry
            } else {
              // Empty means "follow the global default"; drop the stale key.
              delete newExtra.egress_country
            }
          } else {
            delete newExtra.codex_fingerprint_mode
            delete newExtra.codex_environment_timezone
            delete newExtra.egress_country
          }

          updatePayload.extra = newExtra
        }

        // For apikey/bedrock/service_account accounts, handle quota_limit in extra
        if (supportsAccountQuota(propsRef.current.account.type)) {
          const currentExtra = (updatePayload.extra as Record<string, unknown>) ||
            (propsRef.current.account.extra as Record<string, unknown>) || {}
          const newExtra: Record<string, unknown> = { ...currentExtra }
          if ((propsRef.current.account.platform === 'ollama_cloud' || propsRef.current.account.platform === 'typesafe') && !isOpenAIModelRestrictionDisabled) {
            delete newExtra.allowed_models
          }
          // Total quota
          if (stateRef.current.editQuotaLimit != null && stateRef.current.editQuotaLimit > 0) {
            newExtra.quota_limit = stateRef.current.editQuotaLimit
          } else {
            delete newExtra.quota_limit
          }
          // Daily quota
          if (stateRef.current.editQuotaDailyLimit != null && stateRef.current.editQuotaDailyLimit > 0) {
            newExtra.quota_daily_limit = stateRef.current.editQuotaDailyLimit
          } else {
            delete newExtra.quota_daily_limit
            delete newExtra.quota_daily_used
            delete newExtra.quota_daily_start
          }
          // Weekly quota
          if (stateRef.current.editQuotaWeeklyLimit != null && stateRef.current.editQuotaWeeklyLimit > 0) {
            newExtra.quota_weekly_limit = stateRef.current.editQuotaWeeklyLimit
          } else {
            delete newExtra.quota_weekly_limit
            delete newExtra.quota_weekly_used
            delete newExtra.quota_weekly_start
          }
          // Quota reset mode config
          if (stateRef.current.editDailyResetMode === 'fixed') {
            newExtra.quota_daily_reset_mode = 'fixed'
            newExtra.quota_daily_reset_hour = stateRef.current.editDailyResetHour ?? 0
          } else {
            delete newExtra.quota_daily_reset_mode
            delete newExtra.quota_daily_reset_hour
          }
          if (stateRef.current.editWeeklyResetMode === 'fixed') {
            newExtra.quota_weekly_reset_mode = 'fixed'
            newExtra.quota_weekly_reset_day = stateRef.current.editWeeklyResetDay ?? 1
            newExtra.quota_weekly_reset_hour = stateRef.current.editWeeklyResetHour ?? 0
          } else {
            delete newExtra.quota_weekly_reset_mode
            delete newExtra.quota_weekly_reset_day
            delete newExtra.quota_weekly_reset_hour
          }
          if (stateRef.current.editDailyResetMode === 'fixed' || stateRef.current.editWeeklyResetMode === 'fixed') {
            newExtra.quota_reset_timezone = stateRef.current.editResetTimezone || 'UTC'
          } else {
            delete newExtra.quota_reset_timezone
          }
          // Quota notify config
          writeQuotaNotifyToExtra(newExtra, 'update')
          updatePayload.extra = newExtra
        }

        const currentExtra = (updatePayload.extra as Record<string, unknown>) ||
          (propsRef.current.account.extra as Record<string, unknown>) || {}
        const normalizedExtra: Record<string, unknown> = { ...currentExtra }
        const upstreamHeader = stateRef.current.upstreamRequestIdHeader.trim()
        if (upstreamHeader) {
          normalizedExtra.upstream_request_id_header = upstreamHeader
        } else {
          delete normalizedExtra.upstream_request_id_header
        }
        updatePayload.extra = normalizedExtra

        if (
          updatePayload.extra &&
          typeof updatePayload.extra === 'object' &&
          !(propsRef.current.account.platform === 'openai' && propsRef.current.account.type === 'oauth' && !isSparkShadow)
        ) {
          const sanitizedExtra = updatePayload.extra as Record<string, unknown>
          delete sanitizedExtra.auto_reset_credit_enabled
          delete sanitizedExtra.auto_reset_credit_5h_disabled
          delete sanitizedExtra.auto_reset_credit_7d_disabled
          delete sanitizedExtra.auto_reset_credit_5h_threshold
          delete sanitizedExtra.auto_reset_credit_7d_threshold
          delete sanitizedExtra.codex_auto_reset_credit_state
        }

        const canContinue = await ensureAntigravityMixedChannelConfirmed(async () => {
          await submitUpdateAccount(accountID, updatePayload)
        })
        if (!canContinue) {
          return
        }

        await submitUpdateAccount(accountID, updatePayload)
      } catch (error: any) {
        useAppStore.getState().showError(error.message || t('admin.accounts.failedToUpdate'))
      }
      } finally { update({ submitBusy: false }) }
    }

    // Handle mixed channel warning confirmation
    const handleMixedChannelConfirm = async () => {
      const action = stateRef.current.mixedChannelWarningAction
      if (!action) {
        clearMixedChannelDialog()
        return
      }
      clearMixedChannelDialog()
      update({ submitting: true })
      try {
        await action()
      } finally { update({ submitting: false }) }
    }

    const handleMixedChannelCancel = () => {
      clearMixedChannelDialog()
    }


  const openaiResponsesWebSocketV2Mode = (() => {
        if (propsRef.current.account?.type === 'apikey') {
          return openaiAPIKeyResponsesWebSocketV2Mode
        }
        return openaiOAuthResponsesWebSocketV2Mode
      })()
  const expiresAtInput = (() => formatDateTimeLocal(form.expires_at))()
  const headerOverrideAllowVariables = (() => propsRef.current.account?.type === 'apikey')()
  const selectableGroups = (() => {
      const groups = new Map<number, Group>(propsRef.current.groups.map(group => [group.id, group]))
      const assignedIds = new Set(propsRef.current.account?.group_ids ?? [])
      for (const group of propsRef.current.account?.groups ?? []) {
        if (assignedIds.has(group.id) && !groups.has(group.id)) {
          groups.set(group.id, group)
        }
      }
      return Array.from(groups.values())
    })()
  const isSparkShadow = (() => propsRef.current.account?.parent_account_id != null)()
  const hideAccountLongContextBilling = (() => {
      return allSelectedGroupsEnableLongContextPricing(form.group_ids, propsRef.current.groups)
    })()
  const baseUrlHint = (() => {
      if (!propsRef.current.account) return t('admin.accounts.baseUrlHint')
      if (propsRef.current.account.platform === 'openai') return t('admin.accounts.openai.baseUrlHint')
      if (propsRef.current.account.platform === 'gemini') return t('admin.accounts.gemini.baseUrlHint')
      if (propsRef.current.account.platform === 'grok') return ''
      return t('admin.accounts.baseUrlHint')
    })()
  const antigravityPresetMappings = (() => getPresetMappingsByPlatform('antigravity'))()
  const bedrockPresets = (() => getPresetMappingsByPlatform('bedrock'))()
  const isCNApiKeyAccount = (() => propsRef.current.account?.type === 'apikey' && isMultiProtocolApiKeyPlatform(propsRef.current.account.platform))()
  const isGenericMultiProtocolAccount = (() =>
        isCNApiKeyAccount &&
        !isCNProviderPlatform(propsRef.current.account?.platform ?? '') &&
        propsRef.current.account?.platform !== 'opencode_go')()
  const genericAccountModes = (() => providerAccountModes(propsRef.current.account?.platform ?? ''))()
  const isOllamaCreditsAccount = (() => isGenericMultiProtocolAccount && propsRef.current.account?.platform === 'ollama_cloud' && editAccountMode === 'ollama_credits')()
  const cnPresetPlatform: CnProviderPlatform = (() => {
      const platform = propsRef.current.account?.platform
      if (isCNProviderPlatform(platform ?? '')) {
        return platform as CnProviderPlatform
      }
      return 'kimi'
    })()
  const adaptivePresetPlatform: string = (() => {
      if (isCNApiKeyAccount) return propsRef.current.account!.platform
      return cnPresetPlatform
    })()
  const cnPresetMode: CnAccountMode = (() => (editAccountMode === 'coding' ? 'coding' : 'payg'))()
  const cnAccountModeOptions: Array<{ value: CnAccountMode; labelKey: 'payg' | 'coding' }> = (() => {
        // DeepSeek 无 coding 套餐（与创建弹窗一致），仅保留按量付费。
        if (propsRef.current.account?.platform === 'deepseek') {
          return [{ value: 'payg', labelKey: 'payg' }]
        }
        return [
          { value: 'payg', labelKey: 'payg' },
          { value: 'coding', labelKey: 'coding' }
        ]
      })()
  const editAdaptiveProtocolOptions: Array<{ value: CnNativeApiProtocol; labelKey: string }> = (() =>
      providerNativeProtocols(propsRef.current.account?.platform ?? '', currentOpenCodeOrCNMode()).map(value => ({
        value,
        labelKey: NATIVE_PROTOCOL_LABEL_KEYS[value]
      })))()
  const cnProtocolOptions: Array<{ value: CnApiProtocol; labelKey: string }> = (() => propsRef.current.account?.platform === 'stepfun' ? editAdaptiveProtocolOptions : [
      { value: 'adaptive', labelKey: 'adaptive' },
      ...editAdaptiveProtocolOptions
    ])()
  const cnProtocolDescKey = (() => cnProtocolOptions.find(o => o.value === editApiProtocol)?.labelKey ?? 'chatCompletions')()
  const isVertexAPIKeyMode = (() =>
      propsRef.current.account?.platform === 'gemini' &&
      propsRef.current.account?.type === 'service_account' &&
      (propsRef.current.account?.credentials as Record<string, unknown>)?.auth_mode === 'apikey')()
  const isBedrockAPIKeyMode = (() =>
      propsRef.current.account?.type === 'bedrock' &&
      (propsRef.current.account?.credentials as Record<string, unknown>)?.auth_mode === 'apikey')()
  const headerOverrideCapable = (() => !!propsRef.current.account && isHeaderOverrideCapable(propsRef.current.account.platform, propsRef.current.account.type))()
  const grokUpstreamModels = (() => (propsRef.current.account?.platform === 'grok' ? grokDiagnostics?.models ?? [] : []))()
  const grokDiagnosticsDirty = (() => {
      if (propsRef.current.account?.platform !== 'grok') return false
      const credentials = (propsRef.current.account.credentials as Record<string, unknown> | undefined) || {}
      if (!sameGrokMapping(normalizedGrokMapping(credentials.model_mapping), normalizedGrokMapping(buildModelRestrictionMapping()))) {
        return true
      }

      const savedBase = typeof credentials.base_url === 'string' ? credentials.base_url.trim() : ''
      if (propsRef.current.account.type === 'oauth') {
        const savedCustom = isCustomGrokBaseUrl(savedBase)
        if (grokOAuthCustomBaseUrlEnabled !== savedCustom) return true
        return grokOAuthCustomBaseUrlEnabled && grokOAuthBaseUrl.trim() !== savedBase
      }
      if (propsRef.current.account.type === 'apikey') {
        const savedEffective = savedBase || GROK_API_KEY_DEFAULT_BASE_URL
        const current = editBaseUrl.trim() || GROK_API_KEY_DEFAULT_BASE_URL
        return current !== savedEffective
      }
      return false
    })()
  const activeGrokWhitelist = (() => propsRef.current.account?.type === 'oauth'
      ? grokOAuthWhitelistRef.current : grokApiKeyWhitelistRef.current)()
  const isGrokCatalogSyncing = (() => grokDiagnosticsSyncing
      || Boolean(activeGrokWhitelist?.isSyncingUpstream))()
  const isGrokOAuthAccount = (() => propsRef.current.account?.platform === 'grok' && propsRef.current.account?.type === 'oauth')()
  const supportsAccountSchedulingThresholdOverride = (() => supportsAccountSchedulingThresholdOverridePlatform(propsRef.current.account?.platform) && !isOllamaCreditsAccount)()
  const umqModeOptions = (() => [
      { value: '', label: t('admin.accounts.quotaControl.rpmLimit.umqModeOff') },
      { value: 'throttle', label: t('admin.accounts.quotaControl.rpmLimit.umqModeThrottle') },
      { value: 'serialize', label: t('admin.accounts.quotaControl.rpmLimit.umqModeSerialize') },
    ])()
  const tlsFingerprintEligible = (() => {
      const platform = propsRef.current.account?.platform
      const type = propsRef.current.account?.type
      if (platform === 'anthropic') return type === 'oauth' || type === 'setup-token'
      return isCodexTLSPlatform(platform, type)
    })()
  const tlsFingerprintProfileOptions = (() => {
      const codex = isCodexTLSPlatform(propsRef.current.account?.platform, propsRef.current.account?.type)
      const options: { value: number | null; label: string }[] = [
        {
          value: null,
          label: t(
            codex
              ? 'admin.accounts.quotaControl.tlsFingerprint.codexProfile'
              : 'admin.accounts.quotaControl.tlsFingerprint.defaultProfile'
          ),
        },
      ]
      // 随机模板只对 Anthropic 生效，Codex 账号不提供该选项。
      if (!codex && tlsFingerprintProfiles.length > 0) {
        options.push({ value: -1, label: t('admin.accounts.quotaControl.tlsFingerprint.randomProfile') })
      }
      for (const profile of tlsFingerprintProfiles) {
        options.push({ value: profile.id, label: profile.name })
      }
      return options
    })()
  const ignoreDefaultTierDowngrade: boolean = (() =>
      isCustomOpenAIBaseUrl(editBaseUrl) && openAIIgnoreDefaultServiceTierDowngradeEnabled)()
  const codexCLIBridgeEnabled = (() => codexCLIEditor.current?.enabled === true)()
  const codexTimezoneOptions = (() => [
      { label: t('admin.accounts.openai.codexEnvironmentTimezoneNone'), value: '' },
      ...getTimezoneOptions(),
    ])()
  const codexEgressCountryOptions = (() => [
      { label: t('admin.accounts.openai.codexEgressCountryNone'), value: '' },
      ...getCountryOptions(locale),
    ])()
  const codexFingerprintModeOptions = (() => [
      { value: 'off' as CodexFingerprintMode, label: t('admin.accounts.openai.codexFingerprintOff') },
      { value: 'device' as CodexFingerprintMode, label: t('admin.accounts.openai.codexFingerprintDevice') },
      { value: 'session' as CodexFingerprintMode, label: t('admin.accounts.openai.codexFingerprintSession') },
      { value: 'full' as CodexFingerprintMode, label: t('admin.accounts.openai.codexFingerprintFull') },
    ])()
  const openAIWSModeOptions = (() => [
      { value: OPENAI_WS_MODE_OFF, label: t('admin.accounts.openai.wsModeOff') },
      { value: OPENAI_WS_MODE_CTX_POOL, label: t('admin.accounts.openai.wsModeCtxPool') },
      { value: OPENAI_WS_MODE_PASSTHROUGH, label: t('admin.accounts.openai.wsModePassthrough') },
      { value: OPENAI_WS_MODE_HTTP_BRIDGE, label: t('admin.accounts.openai.wsModeHttpBridge') }
    ])()
  const openAIWSModeHintKey = (() =>
      resolveOpenAIWSModeHintKey(openaiResponsesWebSocketV2Mode))()
  const codexImageToolOptions: Array<{
      value: CodexImageToolMode
      label: string
      description: string
      selectedCardClass: string
      selectedDotClass: string
    }> = (() => [
      {
        value: 'inherit',
        label: t('admin.accounts.openai.codexImageToolInherit'),
        description: t('admin.accounts.openai.codexImageToolInheritDesc'),
        selectedCardClass: 'border-sky-300 bg-sky-50/[0.15] text-sky-900 shadow-sm ring-1 ring-sky-200 dark:border-sky-700 dark:bg-sky-900/25 dark:text-sky-100 dark:ring-sky-800',
        selectedDotClass: 'border-sky-500 bg-sky-500 text-white'
      },
      {
        value: 'enabled',
        label: t('admin.accounts.openai.codexImageToolEnabled'),
        description: t('admin.accounts.openai.codexImageToolEnabledDesc'),
        selectedCardClass: 'border-emerald-300 bg-emerald-50/[0.15] text-emerald-900 shadow-sm ring-1 ring-emerald-200 dark:border-emerald-700 dark:bg-emerald-900/25 dark:text-emerald-100 dark:ring-emerald-800',
        selectedDotClass: 'border-emerald-500 bg-emerald-500 text-white'
      },
      {
        value: 'disabled',
        label: t('admin.accounts.openai.codexImageToolDisabled'),
        description: t('admin.accounts.openai.codexImageToolDisabledDesc'),
        selectedCardClass: 'border-amber-300 bg-amber-50/[0.15] text-amber-900 shadow-sm ring-1 ring-amber-200 dark:border-amber-700 dark:bg-amber-900/25 dark:text-amber-100 dark:ring-amber-800',
        selectedDotClass: 'border-amber-500 bg-amber-500 text-white'
      },
      {
        value: 'block',
        label: t('admin.accounts.openai.codexImageToolBlock'),
        description: t('admin.accounts.openai.codexImageToolBlockDesc'),
        selectedCardClass: 'border-rose-300 bg-rose-50/[0.15] text-rose-900 shadow-sm ring-1 ring-rose-200 dark:border-rose-700 dark:bg-rose-900/25 dark:text-rose-100 dark:ring-rose-800',
        selectedDotClass: 'border-rose-500 bg-rose-500 text-white'
      }
    ])()
  const codexImageToolBadgeLabel = (() => {
      switch (codexImageToolMode) {
        case 'enabled':
          return t('admin.accounts.openai.codexImageToolBadgeEnabled')
        case 'disabled':
          return t('admin.accounts.openai.codexImageToolBadgeDisabled')
        case 'block':
          return t('admin.accounts.openai.codexImageToolBadgeBlock')
        default:
          return t('admin.accounts.openai.codexImageToolBadgeInherit')
      }
    })()
  const codexImageToolBadgeClass = (() => {
      switch (codexImageToolMode) {
        case 'enabled':
          return 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
        case 'disabled':
          return 'bg-amber-100/[0.15] text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
        case 'block':
          return 'bg-rose-100/[0.15] text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
        default:
          return 'surface-inset text-slate-600 dark:text-slate-300'
      }
    })()
  const openAICompactModeOptions = (() => [
      { value: 'auto', label: t('admin.accounts.openai.compactModeAuto') },
      { value: 'force_on', label: t('admin.accounts.openai.compactModeForceOn') },
      { value: 'force_off', label: t('admin.accounts.openai.compactModeForceOff') }
    ])()
  const planTypeOptions = (() =>
      buildPlanTypeOptions(editPlanType, t('admin.accounts.openai.planTypeClear')))()
  const openAIResponsesModeOptions = (() => [
      { value: 'auto', label: t('admin.accounts.openai.responsesModeAuto') },
      { value: 'force_responses', label: t('admin.accounts.openai.responsesModeForceResponses') },
      { value: 'force_chat_completions', label: t('admin.accounts.openai.responsesModeForceChatCompletions') }
    ])()
  const openAITextEndpointCapabilityLabel = (() => {
      if (openAIResponsesMode === 'force_responses') {
        return t('admin.accounts.openai.capabilityResponses')
      }
      if (openAIResponsesMode === 'force_chat_completions') {
        return t('admin.accounts.openai.capabilityChatCompletions')
      }
      const extra = propsRef.current.account?.extra as Record<string, unknown> | undefined
      if (extra?.openai_responses_supported === true) {
        return t('admin.accounts.openai.capabilityResponsesAuto')
      }
      if (extra?.openai_responses_supported === false) {
        return t('admin.accounts.openai.capabilityChatCompletionsAuto')
      }
      return t('admin.accounts.openai.capabilityTextAuto')
    })()
  const openAIEndpointCapabilityOptions: { value: OpenAIEndpointCapability; label: string }[] = (() => [
      { value: 'chat_completions', label: openAITextEndpointCapabilityLabel },
      { value: 'embeddings', label: t('admin.accounts.openai.capabilityEmbeddings') },
      { value: 'seedance', label: 'Seedance (Ark)' }
    ])()
  const openAITextGenerationCapabilityEnabled = (() =>
      openAIEndpointCapabilities.includes('chat_completions'))()
  const isOpenAIModelRestrictionDisabled = (() =>
      propsRef.current.account?.platform === 'openai' && openaiPassthroughEnabled && !openaiPassthroughModelFilterEnabled)()
  const openAIResponsesStatusKey = (() => {
      if (openAIResponsesMode === 'force_responses') {
        return 'admin.accounts.openai.responsesStatusForcedResponses'
      }
      if (openAIResponsesMode === 'force_chat_completions') {
        return 'admin.accounts.openai.responsesStatusForcedChatCompletions'
      }
      const extra = propsRef.current.account?.extra as Record<string, unknown> | undefined
      if (extra?.openai_responses_supported === true) {
        return 'admin.accounts.openai.responsesStatusAutoSupported'
      }
      if (extra?.openai_responses_supported === false) {
        return 'admin.accounts.openai.responsesStatusAutoUnsupported'
      }
      return 'admin.accounts.openai.responsesStatusAutoUnknown'
    })()
  const openAICompactStatusKey = (() => {
      const extra = propsRef.current.account?.extra as Record<string, unknown> | undefined
      if (!propsRef.current.account || propsRef.current.account.platform !== 'openai') return ''
      const mode = typeof extra?.openai_compact_mode === 'string' ? extra.openai_compact_mode : 'auto'
      if (mode === 'force_on') return 'admin.accounts.openai.compactSupported'
      if (mode === 'force_off') return 'admin.accounts.openai.compactUnsupported'
      if (typeof extra?.openai_compact_supported === 'boolean') {
        return extra.openai_compact_supported
          ? 'admin.accounts.openai.compactSupported'
          : 'admin.accounts.openai.compactUnsupported'
      }
      return 'admin.accounts.openai.compactAuto'
    })()
  const presetMappings = (() => getPresetMappingsByPlatform(propsRef.current.account?.platform || 'anthropic'))()
  const tempUnschedScopeOptions: Array<{ value: TempUnschedulableScope; label: string; description: string }> = (() => [
      {
        value: 'model',
        label: t('admin.accounts.tempUnschedulable.scopeModel'),
        description: t('admin.accounts.tempUnschedulable.scopeModelDesc')
      },
      {
        value: 'account',
        label: t('admin.accounts.tempUnschedulable.scopeAccount'),
        description: t('admin.accounts.tempUnschedulable.scopeAccountDesc')
      }
    ])()
  const tempUnschedPresets = (() => [
      {
        label: t('admin.accounts.tempUnschedulable.presets.overloadLabel'),
        rule: {
          error_code: 529,
          keywords: 'overloaded, too many',
          duration_minutes: 60,
          description: t('admin.accounts.tempUnschedulable.presets.overloadDesc'),
          scope: 'model' as const
        }
      },
      {
        label: t('admin.accounts.tempUnschedulable.presets.rateLimitLabel'),
        rule: {
          error_code: 429,
          keywords: 'rate limit, too many requests',
          duration_minutes: 10,
          description: t('admin.accounts.tempUnschedulable.presets.rateLimitDesc'),
          scope: 'model' as const
        }
      },
      {
        label: t('admin.accounts.tempUnschedulable.presets.unavailableLabel'),
        rule: {
          error_code: 503,
          keywords: 'unavailable, maintenance',
          duration_minutes: 30,
          description: t('admin.accounts.tempUnschedulable.presets.unavailableDesc'),
          scope: 'model' as const
        }
      }
    ])()
  const defaultBaseUrl = (() => {
      if (propsRef.current.account?.platform === 'openai') return 'https://api.openai.com'
      if (propsRef.current.account?.platform === 'gemini') return 'https://generativelanguage.googleapis.com'
      if (propsRef.current.account?.platform === 'grok') return 'https://api.x.ai/v1'
      if (propsRef.current.account?.platform === 'typesafe') return 'https://api.typesafe.ai'
      // CN 供应商：按当前模式/协议回落到官方预设（清空输入框提交时使用），
      // 不能落到 anthropic 默认值（会被当 CC base 拼出错误端点）。
      if (propsRef.current.account && isMultiProtocolApiKeyPlatform(propsRef.current.account.platform)) {
        return defaultCNBaseUrl(propsRef.current.account.platform, currentOpenCodeOrCNMode(), editApiProtocol)
      }
      return 'https://api.anthropic.com'
    })()
  const mixedChannelWarningMessageText = (() => {
      if (mixedChannelWarningDetails) {
        return t('admin.accounts.mixedChannelWarning', mixedChannelWarningDetails)
      }
      return mixedChannelWarningRawMessage
    })()
  const statusOptions = (() => {
      const options = [
        { value: 'active', label: t('common.active') },
        { value: 'inactive', label: t('common.inactive') }
      ]
      if (form.status === 'error') {
        options.push({ value: 'error', label: t('admin.accounts.status.error') })
      }
      return options
    })()

  return { t, i18n, locale, state, setState, stateRef, update, updateForm, cnOAuthGeneration, submitting, editBaseUrl, stepFunUsageQuery, editApiKey, editOllamaMonthlyCreditUsd, editApiProtocol, editOpenCodeGoProtocolRules, editAccountMode, editOpenCodeAccountMode, editZhipuOrganization, editZhipuProject, editAdaptiveBaseUrls, editBedrockAccessKeyId, editBedrockSecretAccessKey, editBedrockSessionToken, editBedrockRegion, editBedrockForceGlobal, editBedrockApiKeyValue, editVertexProjectId, editVertexLocation, editVertexApiKey, modelMappings, openAICompactModelMappings, modelRestrictionMode, allowedModels, poolModeEnabled, explicitCacheUpstreamEnabled, explicitCacheUpstreamMaxTTL, poolModeRetryCount, poolModeRetryStatusCodesInput, customErrorCodesEnabled, selectedErrorCodes, customErrorCodeInput, headerOverrideEnabled, headerOverrideRows, grokOAuthCustomBaseUrlEnabled, grokOAuthBaseUrl, grokDiagnostics, diagnosticsLoading, diagnosticsRefreshFailed, grokDiagnosticsSyncing, grokMediaEligibilityMode, grokMediaEligibilityState, grokMediaEligibilityLoading, grokMediaEligibilityError, interceptWarmupRequests, autoPauseOnExpired, autoPause5hThreshold, autoPause7dThreshold, autoPause5hDisabled, autoPause7dDisabled, autoResetCreditEnabled, autoResetCredit5hSelected, autoResetCredit7dSelected, autoResetCredit5hThreshold, autoResetCredit7dThreshold, mixedScheduling, allowOverages, antigravityProjectId, antigravityModelMappings, isSyncingAntigravityUpstream, tempUnschedEnabled, accountSchedulingThresholdOverrideEnabled, accountSchedulingThresholdOverrideValue, tempUnschedRules, showMixedChannelWarning, mixedChannelWarningDetails, mixedChannelWarningRawMessage, windowCostEnabled, windowCostLimit, windowCostStickyReserve, sessionLimitEnabled, maxSessions, sessionIdleTimeout, rpmLimitEnabled, baseRpm, rpmStrategy, rpmStickyBuffer, userMsgQueueMode, tlsFingerprintEnabled, tlsFingerprintProfileId, tlsFingerprintProfiles, sessionIdMaskingEnabled, cacheTTLOverrideEnabled, cacheTTLOverrideTarget, customBaseUrlEnabled, customBaseUrl, openaiPassthroughEnabled, openaiAccountUserAgent, outboundIdentitySelection, openaiOAuthSessionSharingEnabled, openaiPassthroughModelFilterEnabled, openaiFlattenNamespacesEnabled, openAILongContextBillingEnabled, openAIIgnoreDefaultServiceTierDowngradeEnabled, editPlanType, openAICompactMode, openAIResponsesMode, upstreamRequestIdHeader, openAIImagesUrlToB64JsonEnabled, openAIImageGenerationEnabled, openAIImageSizeTiers, openAIEndpointCapabilities, openaiOAuthResponsesWebSocketV2Mode, openaiAPIKeyResponsesWebSocketV2Mode, codexCLIOnlyEnabled, codexCLITaskOnlyEnabled, codexFingerprintMode, codexEnvironmentTimezone, codexEgressCountry, codexImageToolMode, anthropicPassthroughEnabled, anthropicAPIKeyAuthScheme, webSearchEmulationMode, webSearchGlobalEnabled, editQuotaLimit, editQuotaDailyLimit, editQuotaWeeklyLimit, editDailyResetMode, editDailyResetHour, editWeeklyResetMode, editWeeklyResetDay, editWeeklyResetHour, editResetTimezone, form, codexCLIEditor, grokApiKeyWhitelistRef, grokOAuthWhitelistRef, accountSaveSequenceRef, diagnosticsGenerationRef, grokDiagnosticsSyncVersionRef, grokMediaEligibilityRequestVersionRef, quotaNotifyGlobalEnabled, quotaNotifyState, loadQuotaNotifyGlobal, loadQuotaNotifyFromExtra, writeQuotaNotifyToExtra, resetQuotaNotify, setQuotaNotifyDim, setOpenaiResponsesWebSocketV2Mode, setExpiresAtInput, watchStarted1, emit, browserTimeZone, handleOllamaCloudUsageUpdated, watchStarted2, currentOpenCodeOrCNMode, NATIVE_PROTOCOL_LABEL_KEYS, watchPrev3, watchStarted3, watchPrev4, watchStarted4, watchPrev5, watchStarted5, onCnPresetSelect, parsePoolModeRetryStatusCodes, formatPoolModeRetryStatusCodes, GROK_API_KEY_DEFAULT_BASE_URL, normalizedGrokMapping, sameGrokMapping, resetGrokDiagnostics, refreshGrokDiagnostics, syncGrokDiagnostics, requestGrokCatalogSync, watchPrev6, watchStarted6, modeFromGrokMediaExtra, loadGrokMediaEligibility, ACCOUNT_SCHEDULING_THRESHOLD_CREDENTIAL_KEY, getModelMappingKeyRef, getModelMappingKey, getOpenAICompactModelMappingKeyRef, getOpenAICompactModelMappingKey, getAntigravityModelMappingKeyRef, getAntigravityModelMappingKey, getTempUnschedRuleKeyRef, getTempUnschedRuleKey, isCodexTLSPlatform, isValidAutoResetThreshold, normalizeOpenAIEndpointCapabilities, readOpenAIEndpointCapabilities, toggleOpenAIEndpointCapability, applyOpenAIEndpointCapabilities, normalizeOpenAIResponsesMode, normalizePoolModeRetryCount, loadModelRestrictionFromMapping, buildModelRestrictionMapping, applyOpenAIModelMappingCredentials, applyOpenAIAccountUserAgent, syncFormFromAccount, loadTLSProfiles, watchPrev7, watchStarted7, addModelMapping, removeModelMapping, addPresetMapping, addAntigravityModelMapping, addOpenAICompactModelMapping, removeOpenAICompactModelMapping, removeAntigravityModelMapping, addAntigravityPresetMapping, syncAntigravityUpstreamModels, toggleErrorCode, addCustomErrorCode, removeErrorCode, addTempUnschedRule, removeTempUnschedRule, moveTempUnschedRule, buildTempUnschedRules, applyTempUnschedConfig, supportsAccountSchedulingThresholdOverridePlatform, normalizeAccountSchedulingThresholdOverride, clampAccountSchedulingThresholdOverride, loadAccountSchedulingThresholdOverride, applyAccountSchedulingThresholdOverridePatch, loadTempUnschedRules, loadQuotaControlSettings, formatTempUnschedKeywords, resolveTempUnschedScope, splitTempUnschedKeywords, toPositiveNumber, needsMixedChannelCheck, buildMixedChannelDetails, clearMixedChannelDialog, openMixedChannelDialog, withAntigravityConfirmFlag, ensureAntigravityMixedChannelConfirmed, formatDateTimeLocal, parseDateTimeLocal, handleClose, persistGrokMediaEligibility, handleCNOAuthCompleted, submitUpdateAccount, handleSubmit, handleMixedChannelConfirm, handleMixedChannelCancel, openaiResponsesWebSocketV2Mode, expiresAtInput, headerOverrideAllowVariables, selectableGroups, isSparkShadow, hideAccountLongContextBilling, baseUrlHint, antigravityPresetMappings, bedrockPresets, isCNApiKeyAccount, isGenericMultiProtocolAccount, genericAccountModes, isOllamaCreditsAccount, cnPresetPlatform, adaptivePresetPlatform, cnPresetMode, cnAccountModeOptions, editAdaptiveProtocolOptions, cnProtocolOptions, cnProtocolDescKey, isVertexAPIKeyMode, isBedrockAPIKeyMode, headerOverrideCapable, grokUpstreamModels, grokDiagnosticsDirty, activeGrokWhitelist, isGrokCatalogSyncing, isGrokOAuthAccount, supportsAccountSchedulingThresholdOverride, umqModeOptions, tlsFingerprintEligible, tlsFingerprintProfileOptions, ignoreDefaultTierDowngrade, codexCLIBridgeEnabled, codexTimezoneOptions, codexEgressCountryOptions, codexFingerprintModeOptions, openAIWSModeOptions, openAIWSModeHintKey, codexImageToolOptions, codexImageToolBadgeLabel, codexImageToolBadgeClass, openAICompactModeOptions, planTypeOptions, openAIResponsesModeOptions, openAITextEndpointCapabilityLabel, openAIEndpointCapabilityOptions, openAITextGenerationCapabilityEnabled, isOpenAIModelRestrictionDisabled, openAIResponsesStatusKey, openAICompactStatusKey, presetMappings, tempUnschedScopeOptions, tempUnschedPresets, defaultBaseUrl, mixedChannelWarningMessageText, statusOptions }
}

type EditAccountModalController = ReturnType<typeof useEditAccountModalController>

function EditAccountModalContent({ rawProps }: { rawProps: Props }) {
  const props = rawProps as Props & { account: Account }
  const controller = useEditAccountModalController(props)
  return <EditAccountModalView props={props} controller={controller} />
}

export function EditAccountModalView({ props, controller }: { props: Props & { account: Account }; controller: EditAccountModalController }) {
  const { t, stateRef, update, updateForm, cnOAuthGeneration, submitting, editBaseUrl, stepFunUsageQuery, editApiKey, editOllamaMonthlyCreditUsd, editApiProtocol, editOpenCodeGoProtocolRules, editAccountMode, editOpenCodeAccountMode, editZhipuOrganization, editZhipuProject, editAdaptiveBaseUrls, editBedrockAccessKeyId, editBedrockSecretAccessKey, editBedrockSessionToken, editBedrockRegion, editBedrockForceGlobal, editBedrockApiKeyValue, editVertexProjectId, editVertexLocation, editVertexApiKey, modelMappings, openAICompactModelMappings, modelRestrictionMode, allowedModels, poolModeEnabled, explicitCacheUpstreamEnabled, explicitCacheUpstreamMaxTTL, poolModeRetryCount, poolModeRetryStatusCodesInput, customErrorCodesEnabled, selectedErrorCodes, customErrorCodeInput, headerOverrideEnabled, headerOverrideRows, grokOAuthCustomBaseUrlEnabled, grokOAuthBaseUrl, grokDiagnostics, diagnosticsLoading, diagnosticsRefreshFailed, grokMediaEligibilityMode, grokMediaEligibilityState, grokMediaEligibilityLoading, grokMediaEligibilityError, interceptWarmupRequests, autoPauseOnExpired, autoPause5hThreshold, autoPause7dThreshold, autoPause5hDisabled, autoPause7dDisabled, autoResetCreditEnabled, autoResetCredit5hSelected, autoResetCredit7dSelected, autoResetCredit5hThreshold, autoResetCredit7dThreshold, mixedScheduling, allowOverages, antigravityProjectId, antigravityModelMappings, isSyncingAntigravityUpstream, tempUnschedEnabled, accountSchedulingThresholdOverrideEnabled, accountSchedulingThresholdOverrideValue, tempUnschedRules, showMixedChannelWarning, windowCostEnabled, windowCostLimit, windowCostStickyReserve, sessionLimitEnabled, maxSessions, sessionIdleTimeout, rpmLimitEnabled, baseRpm, rpmStrategy, rpmStickyBuffer, userMsgQueueMode, tlsFingerprintEnabled, tlsFingerprintProfileId, sessionIdMaskingEnabled, cacheTTLOverrideEnabled, cacheTTLOverrideTarget, customBaseUrlEnabled, customBaseUrl, openaiPassthroughEnabled, openaiAccountUserAgent, outboundIdentitySelection, openaiOAuthSessionSharingEnabled, openaiPassthroughModelFilterEnabled, openaiFlattenNamespacesEnabled, openAILongContextBillingEnabled, openAIIgnoreDefaultServiceTierDowngradeEnabled, editPlanType, openAICompactMode, openAIResponsesMode, upstreamRequestIdHeader, openAIImagesUrlToB64JsonEnabled, openAIImageGenerationEnabled, openAIImageSizeTiers, openAIEndpointCapabilities, codexCLIOnlyEnabled, codexCLITaskOnlyEnabled, codexFingerprintMode, codexEnvironmentTimezone, codexEgressCountry, codexImageToolMode, anthropicPassthroughEnabled, anthropicAPIKeyAuthScheme, webSearchEmulationMode, webSearchGlobalEnabled, editQuotaLimit, editQuotaDailyLimit, editQuotaWeeklyLimit, editDailyResetMode, editDailyResetHour, editWeeklyResetMode, editWeeklyResetDay, editWeeklyResetHour, editResetTimezone, form, codexCLIEditor, grokApiKeyWhitelistRef, grokOAuthWhitelistRef, quotaNotifyGlobalEnabled, quotaNotifyState, setQuotaNotifyDim, setOpenaiResponsesWebSocketV2Mode, setExpiresAtInput, browserTimeZone, handleOllamaCloudUsageUpdated, currentOpenCodeOrCNMode, onCnPresetSelect, refreshGrokDiagnostics, requestGrokCatalogSync, getModelMappingKey, getOpenAICompactModelMappingKey, getAntigravityModelMappingKey, getTempUnschedRuleKey, toggleOpenAIEndpointCapability, addModelMapping, removeModelMapping, addPresetMapping, addAntigravityModelMapping, addOpenAICompactModelMapping, removeOpenAICompactModelMapping, removeAntigravityModelMapping, addAntigravityPresetMapping, syncAntigravityUpstreamModels, toggleErrorCode, addCustomErrorCode, removeErrorCode, addTempUnschedRule, removeTempUnschedRule, moveTempUnschedRule, handleClose, handleCNOAuthCompleted, handleSubmit, handleMixedChannelConfirm, handleMixedChannelCancel, openaiResponsesWebSocketV2Mode, expiresAtInput, headerOverrideAllowVariables, selectableGroups, isSparkShadow, hideAccountLongContextBilling, baseUrlHint, antigravityPresetMappings, bedrockPresets, isCNApiKeyAccount, isGenericMultiProtocolAccount, genericAccountModes, isOllamaCreditsAccount, cnPresetPlatform, cnPresetMode, cnAccountModeOptions, editAdaptiveProtocolOptions, cnProtocolOptions, cnProtocolDescKey, isVertexAPIKeyMode, isBedrockAPIKeyMode, headerOverrideCapable, grokUpstreamModels, grokDiagnosticsDirty, isGrokCatalogSyncing, isGrokOAuthAccount, supportsAccountSchedulingThresholdOverride, umqModeOptions, tlsFingerprintEligible, tlsFingerprintProfileOptions, ignoreDefaultTierDowngrade, codexCLIBridgeEnabled, codexTimezoneOptions, codexEgressCountryOptions, codexFingerprintModeOptions, openAIWSModeOptions, openAIWSModeHintKey, codexImageToolOptions, codexImageToolBadgeLabel, codexImageToolBadgeClass, openAICompactModeOptions, planTypeOptions, openAIResponsesModeOptions, openAIEndpointCapabilityOptions, openAITextGenerationCapabilityEnabled, isOpenAIModelRestrictionDisabled, openAIResponsesStatusKey, openAICompactStatusKey, presetMappings, tempUnschedScopeOptions, tempUnschedPresets, mixedChannelWarningMessageText, statusOptions } = controller

  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.accounts.editAccount')}
              width="wide"
              onClose={handleClose}
              footer={<Fragment>{props.account ? <div className="flex justify-end gap-3">
                    <button className="btn btn-secondary" onClick={handleClose} type="button">{t('common.cancel')}</button>
                    <button className="btn btn-primary"
                      type="submit"
                      form="edit-account-form"
                      disabled={submitting}
                      data-tour="account-form-submit">
                      {submitting ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75"
                            fill="currentColor"
                            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg> : null}
                      {submitting ? t('admin.accounts.updating') : t('common.update')}
                    </button>
                  </div> : null}</Fragment>}>
              {props.account ? <form className="space-y-5"
                  id="edit-account-form"
                  onSubmit={($event: any) => { $event.preventDefault(); handleSubmit() }}>
                  {props.account.type === 'oauth' && isCNOAuthPlatform(props.account.platform) ? <CNOAuthPanel platform={props.account.platform}
                      accountId={props.account.id}
                      initialRegion={String(props.account.credentials?.oauth_region || 'cn')}
                      onCompleted={handleCNOAuthCompleted}
                      key={cnOAuthGeneration} /> : null}
                  <OutboundIdentityEditor platform={props.account?.platform || ''}
                    accountType={props.account?.type || ''}
                    codexUserAgent={openaiAccountUserAgent}
                    modelValue={outboundIdentitySelection}
                    onUpdateModelValue={(v: any) => { update({ outboundIdentitySelection: v })}} />
                  <div>
                    <label className="input-label">{t('common.name')}</label>
                    <input className="input"
                      type="text"
                      required
                      data-tour="edit-account-form-name"
                      value={form.name ?? ''}
                      onChange={($event: any) => { updateForm({ name: $event.target.value })}} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.accounts.notes')}</label>
                    <textarea className="input"
                      rows={3}
                      placeholder={t('admin.accounts.notesPlaceholder')}
                      value={form.notes ?? ''}
                      onChange={($event: any) => { updateForm({ notes: $event.target.value })}}></textarea>
                    <p className="input-hint">{t('admin.accounts.notesHint')}</p>
                  </div>
                  {props.account.type === 'apikey' ? <div className="space-y-4">
                      {!isCNApiKeyAccount || editApiProtocol !== 'adaptive' ? <div>
                          <label className="input-label">{t('admin.accounts.baseUrl')}</label>
                          <input className="input"
                            type="text"
                            placeholder={props.account.platform === 'openai'
                      ? 'https://api.openai.com'
                      : props.account.platform === 'gemini'
                        ? 'https://generativelanguage.googleapis.com'
                        : props.account.platform === 'antigravity'
                          ? 'https://cloudcode-pa.googleapis.com'
                          : props.account.platform === 'grok'
                            ? 'https://api.x.ai/v1'
                            : 'https://api.anthropic.com'}
                            value={editBaseUrl ?? ''}
                            onChange={($event: any) => { update({ editBaseUrl: $event.target.value }); if (props.account?.platform === 'openai' && props.account.type === 'apikey') update({ openAIIgnoreDefaultServiceTierDowngradeEnabled: false })}} />
                          {baseUrlHint ? <p className="input-hint">{baseUrlHint}</p> : null}
                          {props.account.platform === 'grok' ? <GrokBaseUrlPresets className="mt-2" onSelect={($event: any) => update({ editBaseUrl: $event })} /> : null}
                          {isCNApiKeyAccount && isCNProviderPlatform(props.account.platform) ? <CnBaseUrlPresets className="mt-2"
                              platform={cnPresetPlatform}
                              mode={cnPresetMode}
                              protocol={editApiProtocol}
                              currentUrl={editBaseUrl}
                              onSelect={onCnPresetSelect} /> : null}
                        </div> : <div>
                          <label className="input-label">{t('admin.accounts.cnProviders.apiProtocol.endpoints')}</label>
                          <div className="mt-2 space-y-3">
                            {editAdaptiveProtocolOptions.map((item) => (<div key={item.value}>
                                <label className="mb-1 block text-xs font-medium surface-muted">{t(`admin.accounts.cnProviders.apiProtocol.${item.labelKey}`)}</label>
                                <input className="input"
                                  type="text"
                                  value={editAdaptiveBaseUrls[item.value] ?? ''}
                                  onChange={($event: any) => { update({ editAdaptiveBaseUrls: { ...stateRef.current.editAdaptiveBaseUrls, [item.value]: $event.target.value } })}} />
                              </div>))}
                          </div>
                          {!cnSupportsNativeResponses(props.account.platform, currentOpenCodeOrCNMode()) ? <p className="input-hint">{t('admin.accounts.cnProviders.apiProtocol.responsesFallbackDesc')}</p> : null}
                        </div>}
                      {props.account.platform === 'stepfun' && isStepFunPlanCNBase(editBaseUrl) ? <StepFunUsageSettings modelValue={stepFunUsageQuery} onUpdateModelValue={(v: any) => { update({ stepFunUsageQuery: v })}} /> : null}
                      {isCNApiKeyAccount && props.account.platform === 'opencode_go' ? <div>
                          <label className="input-label">{t('admin.accounts.cnProviders.accountMode.title')}</label>
                          <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <button className={cls([
                      'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                      editOpenCodeAccountMode === 'zen'
                        ? 'border-amber-500 bg-amber-50/[0.15] dark:bg-amber-900/20'
                        : 'border-[var(--surface-edge)] hover:border-gray-400 dark:hover:border-gray-600'
                    ])}
                              type="button"
                              onClick={() => update({ editOpenCodeAccountMode: 'zen' })}>
                              <div className={cls([
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                        editOpenCodeAccountMode === 'zen' ? 'bg-amber-500 text-white' : 'surface-inset text-gray-500 dark:text-gray-400'
                      ])}><Icon name="creditCard" size="sm" /></div>
                              <div>
                                <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.opencodeGo.accountMode.zen')}</span>
                                <span className="text-xs surface-muted">{t('admin.accounts.opencodeGo.accountMode.zenDesc')}</span>
                              </div>
                            </button>
                            <button className={cls([
                      'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                      editOpenCodeAccountMode === 'go'
                        ? 'border-amber-500 bg-amber-50/[0.15] dark:bg-amber-900/20'
                        : 'border-[var(--surface-edge)] hover:border-gray-400 dark:hover:border-gray-600'
                    ])}
                              type="button"
                              onClick={() => update({ editOpenCodeAccountMode: 'go' })}>
                              <div className={cls([
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                        editOpenCodeAccountMode === 'go' ? 'bg-amber-500 text-white' : 'surface-inset text-gray-500 dark:text-gray-400'
                      ])}><Icon name="bolt" size="sm" /></div>
                              <div>
                                <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.opencodeGo.accountMode.go')}</span>
                                <span className="text-xs surface-muted">{t('admin.accounts.opencodeGo.accountMode.goDesc')}</span>
                              </div>
                            </button>
                          </div>
                        </div> : null}
                      {isGenericMultiProtocolAccount && genericAccountModes.length > 1 ? <div data-testid="edit-generic-account-mode">
                          <label className="input-label">{t('admin.accounts.cnProviders.accountMode.title')}</label>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {genericAccountModes.map((mode) => (<button className={cls([
                      'rounded-lg border-2 px-3 py-1.5 text-xs transition-all',
                      editAccountMode === mode
                        ? 'border-primary-500 bg-primary-50/[0.15] font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300'
                        : 'border-[var(--surface-edge)] text-gray-700 hover:border-gray-400 dark:text-gray-300 dark:hover:border-gray-600'
                    ])}
                                type="button"
                                onClick={() => update({ editAccountMode: mode })}
                                key={mode}>{providerModeLabel(mode, t)}</button>))}
                          </div>
                        </div> : null}
                      {isOllamaCreditsAccount ? <div data-testid="edit-ollama-monthly-credit">
                          <label className="input-label">{t('admin.accounts.ollamaCloud.accountMode.monthlyCreditUsd')}</label>
                          <input className="input"
                            type="number"
                            min="0"
                            step="any"
                            placeholder={t('admin.accounts.ollamaCloud.accountMode.monthlyCreditUsdPlaceholder')}
                            data-testid="edit-ollama-monthly-credit-usd"
                            value={editOllamaMonthlyCreditUsd ?? ''}
                            onChange={($event: any) => { update({ editOllamaMonthlyCreditUsd: $event.target.value })}} />
                        </div> : null}
                      {isCNApiKeyAccount && isCNProviderPlatform(props.account.platform) ? <div>
                          <label className="input-label">{t('admin.accounts.cnProviders.accountMode.title')}</label>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {cnAccountModeOptions.map((opt) => (<button className={cls([
                      'rounded-lg border-2 px-3 py-1.5 text-xs transition-all',
                      editAccountMode === opt.value
                        ? 'border-primary-500 bg-primary-50/[0.15] font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300'
                        : 'border-[var(--surface-edge)] text-gray-700 hover:border-gray-400 dark:text-gray-300 dark:hover:border-gray-600'
                    ])}
                                type="button"
                                onClick={() => update({ editAccountMode: opt.value })}
                                key={opt.value}>{t(`admin.accounts.cnProviders.accountMode.${opt.labelKey}`)}</button>))}
                          </div>
                          <p className="input-hint">{t(`admin.accounts.cnProviders.accountMode.${editAccountMode}Desc`)}</p>
                        </div> : null}
                      {isCNApiKeyAccount ? <div>
                          <label className="input-label">{t('admin.accounts.cnProviders.apiProtocol.title')}</label>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {cnProtocolOptions.map((opt) => (<button className={cls([
                      'rounded-lg border-2 px-3 py-1.5 text-xs transition-all',
                      editApiProtocol === opt.value
                        ? 'border-primary-500 bg-primary-50/[0.15] font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300'
                        : 'border-[var(--surface-edge)] text-gray-700 hover:border-gray-400 dark:text-gray-300 dark:hover:border-gray-600'
                    ])}
                                type="button"
                                onClick={() => update({ editApiProtocol: opt.value })}
                                key={opt.value}>{t(`admin.accounts.cnProviders.apiProtocol.${opt.labelKey}`)}</button>))}
                          </div>
                          <p className="input-hint">{t(`admin.accounts.cnProviders.apiProtocol.${cnProtocolDescKey}Desc`)}</p>
                        </div> : null}
                      {isCNApiKeyAccount && providerRoutesByModel(props.account.platform) && editApiProtocol === 'adaptive' ? <OpenCodeGoProtocolRulesEditor platform={props.account.platform}
                          plan={currentOpenCodeOrCNMode()}
                          rows={editOpenCodeGoProtocolRules}
                          onUpdateRows={(v: any) => { update({ editOpenCodeGoProtocolRules: v })}} /> : null}
                      {props.account.platform === 'zhipu' && editAccountMode === 'coding' ? <div>
                          <div className="flex items-center">
                            <label className="input-label">{t('admin.accounts.cnProviders.zhipuTeam.title')}</label>
                            <HelpTooltip trigger="click" widthClass="w-80">
                              <p className="mb-1 font-medium">{t('admin.accounts.cnProviders.zhipuTeam.help.title')}</p>
                              <ol className="list-decimal space-y-1 pl-4">
                                <li>{t('admin.accounts.cnProviders.zhipuTeam.help.step1')}</li>
                                <li>{t('admin.accounts.cnProviders.zhipuTeam.help.step2')}</li>
                                <li>{t('admin.accounts.cnProviders.zhipuTeam.help.step3')}</li>
                                <li>{t('admin.accounts.cnProviders.zhipuTeam.help.step4')}</li>
                              </ol>
                              <p className="mt-2 break-all rounded bg-black/20 p-1.5 font-mono text-[11px] leading-relaxed">{t('admin.accounts.cnProviders.zhipuTeam.help.example')}</p>
                            </HelpTooltip>
                          </div>
                          <div className="mt-2 grid gap-4 sm:grid-cols-2">
                            <div>
                              <label className="input-label">{t('admin.accounts.cnProviders.zhipuTeam.organization')}</label>
                              <input className="input"
                                type="text"
                                placeholder={t('admin.accounts.cnProviders.zhipuTeam.organizationPlaceholder')}
                                value={editZhipuOrganization ?? ''}
                                onChange={($event: any) => { update({ editZhipuOrganization: $event.target.value })}} />
                            </div>
                            <div>
                              <label className="input-label">{t('admin.accounts.cnProviders.zhipuTeam.project')}</label>
                              <input className="input"
                                type="text"
                                placeholder={t('admin.accounts.cnProviders.zhipuTeam.projectPlaceholder')}
                                value={editZhipuProject ?? ''}
                                onChange={($event: any) => { update({ editZhipuProject: $event.target.value })}} />
                            </div>
                          </div>
                          <p className="input-hint mt-2">{t('admin.accounts.cnProviders.zhipuTeam.hint')}</p>
                        </div> : null}
                      <div>
                        <label className="input-label">{t('admin.accounts.apiKey')}</label>
                        <input className="input font-mono"
                          type="password"
                          autoComplete="new-password"
                          data-1p-ignore
                          data-lpignore="true"
                          data-bwignore="true"
                          placeholder={props.account.platform === 'openai'
                      ? 'sk-proj-...'
                      : props.account.platform === 'gemini'
                        ? 'AQ.Ab...'
                        : props.account.platform === 'antigravity'
                          ? 'sk-...'
                          : props.account.platform === 'grok'
                            ? 'xai-...'
                            : 'sk-ant-...'}
                          value={editApiKey ?? ''}
                          onChange={($event: any) => { update({ editApiKey: $event.target.value })}} />
                        <p className="input-hint">{t('admin.accounts.leaveEmptyToKeep')}</p>
                      </div>
                      {props.account.platform !== 'antigravity' ? <div className="border-t border-[var(--surface-edge)] pt-4"
                          data-testid={props.account.platform === 'grok' ? 'grok-model-settings' : undefined}>
                          <label className="input-label">{t('admin.accounts.modelRestriction')}</label>
                          {isOpenAIModelRestrictionDisabled ? <div className="mb-3 rounded-lg bg-amber-50/[0.15] p-3 dark:bg-amber-900/20">
                              <p className="text-xs text-amber-700 dark:text-amber-400">{t('admin.accounts.openai.modelRestrictionDisabledByPassthrough')}</p>
                            </div> : <Fragment><div className={cls(props.account.platform === 'grok'
                      ? 'mb-4 flex gap-1 rounded-lg border border-[var(--surface-edge)] surface-inset p-1'
                      : 'mb-4 flex gap-2')}
                                data-testid={props.account.platform === 'grok' ? 'grok-model-mode-tabs' : undefined}>
                                <button className={cls(props.account.platform === 'grok'
                        ? [
                            'rounded-md px-3 py-2 text-sm font-medium transition-colors',
                            modelRestrictionMode === 'whitelist'
                              ? 'surface-card text-cyan-700 shadow-sm dark:text-cyan-300'
                              : 'surface-muted hover:text-gray-900 dark:hover:text-gray-100'
                          ]
                        : [
                            'flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-all',
                            modelRestrictionMode === 'whitelist'
                              ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                              : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400'
                          ])}
                                  type="button"
                                  onClick={() => update({ modelRestrictionMode: 'whitelist' })}
                                  aria-pressed={props.account.platform === 'grok' ? modelRestrictionMode === 'whitelist' : undefined}>
                                  {props.account.platform !== 'grok' ? <svg className="mr-1.5 inline h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                                    </svg> : null}
                                  {t('admin.accounts.modelWhitelist')}
                                </button>
                                <button className={cls(props.account.platform === 'grok'
                        ? [
                            'rounded-md px-3 py-2 text-sm font-medium transition-colors',
                            modelRestrictionMode === 'mapping'
                              ? 'surface-card text-purple-700 shadow-sm dark:text-purple-300'
                              : 'surface-muted hover:text-gray-900 dark:hover:text-gray-100'
                          ]
                        : [
                            'flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-all',
                            modelRestrictionMode === 'mapping'
                              ? 'bg-purple-100/[0.15] text-purple-700 dark:bg-purple-900/30 dark:text-purple-400'
                              : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400'
                          ])}
                                  type="button"
                                  onClick={() => update({ modelRestrictionMode: 'mapping' })}
                                  aria-pressed={props.account.platform === 'grok' ? modelRestrictionMode === 'mapping' : undefined}>
                                  {props.account.platform !== 'grok' ? <svg className="mr-1.5 inline h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"></path>
                                    </svg> : null}
                                  {t('admin.accounts.modelMapping')}
                                </button>
                              </div>{props.account.platform === 'grok' ? <GrokModelDiagnosticsPanel diagnostics={grokDiagnostics}
                                  loading={diagnosticsLoading}
                                  dirty={grokDiagnosticsDirty}
                                  refreshFailed={diagnosticsRefreshFailed}
                                  canSync={Boolean(props.account.id)}
                                  syncing={isGrokCatalogSyncing}
                                  onSync={requestGrokCatalogSync}
                                  key={'grok-diagnostics-' + props.account.id} /> : null}<ModelWhitelistSelector modelMappings={modelMappings}
                                platform={props.account?.platform || 'anthropic'}
                                accountId={props.account?.id}
                                showSyncButton={props.account.platform !== 'grok' || !props.account.id}
                                upstreamModels={grokUpstreamModels}
                                onUpstreamSyncFinished={refreshGrokDiagnostics}
                                modelValue={allowedModels}
                                onUpdateModelValue={(v: any) => { update({ allowedModels: v })}}
                                style={sty({ display: (modelRestrictionMode === 'whitelist') ? undefined : 'none' })}
                                ref={grokApiKeyWhitelistRef} />{modelRestrictionMode === 'whitelist' ? <div>
                                  <p className="text-xs text-gray-500 dark:text-gray-400">
                                    {t('admin.accounts.selectedModels', { count: allowedModels.length })}
                                    {" "}
                                    {allowedModels.length === 0 && modelMappings.length === 0 ? <span>{t('admin.accounts.supportsAllModels')}</span> : null}
                                  </p>
                                </div> : <div data-testid={props.account.platform === 'grok' ? 'grok-model-mapping-editor' : undefined}>
                                  <div className={cls(props.account.platform === 'grok' ? 'mb-3' : 'mb-3 rounded-lg bg-purple-50/[0.15] p-3 dark:bg-purple-900/20')}>
                                    <p className={cls(props.account.platform === 'grok' ? 'text-xs text-gray-500 dark:text-dark-400' : 'text-xs text-purple-700 dark:text-purple-400')}>
                                      {props.account.platform !== 'grok' ? <svg className="mr-1 inline h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                          <path strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth="2"
                                            d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                                        </svg> : null}
                                      {t('admin.accounts.mapRequestModels')}
                                    </p>
                                  </div>
                                  {props.account.platform === 'grok' ? <div className="mb-1.5 grid grid-cols-[minmax(0,1fr)_1rem_minmax(0,1.2fr)_2rem] gap-1.5 text-xs text-gray-500 dark:text-dark-400 sm:gap-2">
                                      <span>{t('admin.accounts.grokModelDiagnostics.requestColumn')}</span>
                                      <span></span>
                                      <span>{t('admin.accounts.grokModelDiagnostics.targetColumn')}</span>
                                    </div> : null}
                                  {modelMappings.length > 0 ? <div className="mb-3 space-y-2">
                                      {modelMappings.map((mapping, index) => (<div className={cls(props.account.platform === 'grok'
                        ? 'grid grid-cols-[minmax(0,1fr)_1rem_minmax(0,1.2fr)_2rem] items-center gap-1.5 sm:gap-2'
                        : 'flex items-center gap-2')}
                                          data-testid={props.account.platform === 'grok' ? 'grok-model-mapping-row' : undefined}
                                          key={getModelMappingKey(mapping)}>
                                          <input className={cls(props.account.platform === 'grok' ? 'input min-w-0 w-full font-mono text-xs' : 'input flex-1')}
                                            type="text"
                                            aria-label={props.account.platform === 'grok' ? t('admin.accounts.grokModelDiagnostics.mappingFromAria', { index: index + 1 }) : undefined}
                                            placeholder={t('admin.accounts.requestModel')}
                                            value={mapping.from ?? ''}
                                            onChange={($event: any) => { mapping.from = $event.target.value; update({ modelMappings: [...stateRef.current.modelMappings] }) }} />
                                          {props.account.platform === 'grok' ? <Icon className="w-4 shrink-0 text-gray-400" name="arrowRight" size="sm" aria-hidden="true" /> : <svg className="h-4 w-4 shrink-0 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3"></path>
                                            </svg>}
                                          <input className={cls(props.account.platform === 'grok' ? 'input min-w-0 w-full font-mono text-xs' : 'input flex-1')}
                                            type="text"
                                            aria-label={props.account.platform === 'grok' ? t('admin.accounts.grokModelDiagnostics.mappingTargetAria', { index: index + 1 }) : undefined}
                                            placeholder={t('admin.accounts.actualModel')}
                                            value={mapping.to ?? ''}
                                            onChange={($event: any) => { mapping.to = $event.target.value; update({ modelMappings: [...stateRef.current.modelMappings] }) }} />
                                          <button className={cls(props.account.platform === 'grok'
                          ? 'rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 focus-visible:ring-2 focus-visible:ring-primary-500 dark:text-gray-400 dark:hover:bg-dark-700'
                          : 'rounded-lg p-2 text-red-500 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20')}
                                            type="button"
                                            onClick={() => removeModelMapping(index)}
                                            aria-label={props.account.platform === 'grok' ? t('admin.accounts.grokModelDiagnostics.removeMappingAria', { index: index + 1 }) : undefined}>
                                            {props.account.platform === 'grok' ? <Icon name="trash" size="sm" aria-hidden="true" /> : <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                <path strokeLinecap="round"
                                                  strokeLinejoin="round"
                                                  strokeWidth="2"
                                                  d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path>
                                              </svg>}
                                          </button>
                                        </div>))}
                                    </div> : null}
                                  <button className={cls(props.account.platform === 'grok'
                      ? 'mb-3 inline-flex items-center gap-1 py-2 text-xs text-primary-700 dark:text-primary-300'
                      : 'mb-3 w-full rounded-lg border-2 border-dashed border-[var(--surface-edge)] px-4 py-2 text-gray-600 transition-colors hover:border-gray-400 hover:text-gray-700 dark:text-gray-400 dark:hover:border-dark-400 dark:hover:text-gray-300')}
                                    type="button"
                                    onClick={addModelMapping}
                                    data-testid={props.account.platform === 'grok' ? 'grok-model-mapping-add' : undefined}>
                                    <svg className="mr-1 inline h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"></path>
                                    </svg>
                                    {" "}
                                    {t('admin.accounts.addMapping')}
                                  </button>
                                  <div className="flex flex-wrap gap-2">
                                    {presetMappings.map((preset) => (<button className={cls(['rounded-lg px-3 py-1 text-xs transition-colors', preset.color])}
                                        type="button"
                                        onClick={() => addPresetMapping(preset.from, preset.to)}
                                        key={preset.label}>{" + "}{preset.label}</button>))}
                                  </div>
                                </div>}</Fragment>}
                        </div> : null}
                      <div className="border-t border-[var(--surface-edge)] pt-4">
                        <div className="mb-3 flex items-center justify-between">
                          <div>
                            <label className="input-label mb-0">{t('admin.accounts.poolMode')}</label>
                            <p className="mt-1 text-xs surface-muted">{t('admin.accounts.poolModeHint')}</p>
                          </div>
                          <Toggle modelValue={poolModeEnabled} onChange={(v: any) => { update({ poolModeEnabled: v })}} />
                        </div>
                        {poolModeEnabled ? <div className="rounded-lg bg-blue-50/[0.15] p-3 dark:bg-blue-900/20">
                            <p className="text-xs text-blue-700 dark:text-blue-400">
                              <Icon className="mr-1 inline" name="exclamationCircle" size="sm" strokeWidth={2} />
                              {" "}
                              {t('admin.accounts.poolModeInfo')}
                            </p>
                          </div> : null}
                        {poolModeEnabled ? <div className="mt-3">
                            <label className="input-label">{t('admin.accounts.poolModeRetryCount')}</label>
                            <input className="input"
                              type="number"
                              min="0"
                              max={MAX_POOL_MODE_RETRY_COUNT}
                              step="1"
                              value={poolModeRetryCount ?? ''}
                              onChange={($event: any) => { update({ poolModeRetryCount: Number($event.target.value) })}} />
                            <p className="mt-1 text-xs surface-muted">
                              {t('admin.accounts.poolModeRetryCountHint', {
                        default: DEFAULT_POOL_MODE_RETRY_COUNT,
                        max: MAX_POOL_MODE_RETRY_COUNT
                      })}
                            </p>
                          </div> : null}
                        {poolModeEnabled ? <div className="mt-3">
                            <label className="input-label">{t('admin.accounts.poolModeRetryStatusCodes')}</label>
                            <input className="input"
                              type="text"
                              placeholder={DEFAULT_POOL_MODE_RETRY_STATUS_CODES.join(', ')}
                              value={poolModeRetryStatusCodesInput ?? ''}
                              onChange={($event: any) => { update({ poolModeRetryStatusCodesInput: $event.target.value })}} />
                            <p className="mt-1 text-xs surface-muted">
                              {t('admin.accounts.poolModeRetryStatusCodesHint', { default: DEFAULT_POOL_MODE_RETRY_STATUS_CODES.join(', ') })}
                            </p>
                          </div> : null}
                      </div>
                      {props.account.platform === 'gemini' && !isOfficialGeminiBaseUrl(editBaseUrl) ? <div className="border-t border-[var(--surface-edge)] pt-4" data-testid="explicit-cache-upstream-section">
                          <div className="flex items-center justify-between gap-4">
                            <div>
                              <label className="input-label mb-0">{t('admin.accounts.explicitCacheUpstream')}</label>
                              <p className="mt-1 text-xs surface-muted">{t('admin.accounts.explicitCacheUpstreamHint')}</p>
                            </div>
                            <Toggle data-testid="explicit-cache-upstream-toggle"
                              aria-label={t('admin.accounts.explicitCacheUpstream')}
                              modelValue={explicitCacheUpstreamEnabled}
                              onChange={(v: any) => { update({ explicitCacheUpstreamEnabled: v })}} />
                          </div>
                          {explicitCacheUpstreamEnabled ? <div className="mt-3 rounded-lg bg-blue-50/[0.15] p-3 dark:bg-blue-900/20">
                              <p className="text-xs text-blue-700 dark:text-blue-400">
                                <Icon className="mr-1 inline" name="exclamationCircle" size="sm" strokeWidth={2} />
                                {" "}
                                {t('admin.accounts.explicitCacheUpstreamInfo')}
                              </p>
                            </div> : null}
                          {explicitCacheUpstreamEnabled ? <div className="mt-3">
                              <label className="input-label">{t('admin.accounts.explicitCacheUpstreamMaxTTL')}</label>
                              <input className="input"
                                data-testid="explicit-cache-upstream-max-ttl"
                                type="number"
                                min="1"
                                step="1"
                                placeholder="86400"
                                value={explicitCacheUpstreamMaxTTL ?? ''}
                                onChange={($event: any) => { update({ explicitCacheUpstreamMaxTTL: Number($event.target.value) })}} />
                              <p className="mt-1 text-xs surface-muted">{t('admin.accounts.explicitCacheUpstreamMaxTTLHint')}</p>
                            </div> : null}
                        </div> : null}
                      <div className="border-t border-[var(--surface-edge)] pt-4">
                        <div className="mb-3 flex items-center justify-between">
                          <div>
                            <label className="input-label mb-0">{t('admin.accounts.customErrorCodes')}</label>
                            <p className="mt-1 text-xs surface-muted">{t('admin.accounts.customErrorCodesHint')}</p>
                          </div>
                          <Toggle modelValue={customErrorCodesEnabled} onChange={(v: any) => { update({ customErrorCodesEnabled: v })}} />
                        </div>
                        {customErrorCodesEnabled ? <div className="space-y-3">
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
                        selectedErrorCodes.includes(code.value)
                          ? 'bg-red-100/[0.15] text-red-700 ring-1 ring-red-500 dark:bg-red-900/30 dark:text-red-400'
                          : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:bg-dark-500'
                      ])}
                                  type="button"
                                  onClick={() => toggleErrorCode(code.value)}
                                  key={code.value}>{code.value}{" "}{code.label}</button>))}
                            </div>
                            <div className="flex items-center gap-2">
                              <input className="input flex-1"
                                type="number"
                                min="100"
                                max="599"
                                placeholder={t('admin.accounts.enterErrorCode')}
                                onKeyUp={($event: any) => { if ($event.key !== "Enter") return; addCustomErrorCode() }}
                                value={customErrorCodeInput ?? ''}
                                onChange={($event: any) => { update({ customErrorCodeInput: Number($event.target.value) })}} />
                              <button className="btn btn-secondary px-3" type="button" onClick={addCustomErrorCode}>
                                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"></path>
                                </svg>
                              </button>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {[...selectedErrorCodes].sort((a, b) => a - b).map((code) => (<span className="inline-flex items-center gap-1 rounded-md bg-red-100/[0.15] px-2.5 py-0.5 text-sm font-medium text-red-700 dark:bg-red-900/30 dark:text-red-400"
                                  key={code}>
                                  {code}
                                  {" "}
                                  <button className="hover:text-red-900 dark:hover:text-red-300 surface-control"
                                    type="button"
                                    onClick={() => removeErrorCode(code)}><Icon name="x" size="sm" strokeWidth={2} /></button>
                                </span>))}
                              {selectedErrorCodes.length === 0 ? <span className="text-xs surface-muted">{t('admin.accounts.noneSelectedUsesDefault')}</span> : null}
                            </div>
                          </div> : null}
                      </div>
                    </div> : null}
                  {isGrokOAuthAccount ? <div className="border-t border-[var(--surface-edge)] pt-4" data-testid="grok-media-eligibility-card">
                      <div className="space-y-3">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.grokMediaEligibility.title')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.grokMediaEligibility.hint')}</p>
                        </div>
                        <Select data-testid="grok-media-eligibility-mode"
                          disabled={grokMediaEligibilityLoading}
                          searchable={false}
                          options={[{ value: 'auto', label: t('admin.accounts.grokMediaEligibility.auto') }, { value: 'enabled', label: t('admin.accounts.grokMediaEligibility.enabled') }, { value: 'disabled', label: t('admin.accounts.grokMediaEligibility.disabled') }]}
                          value={grokMediaEligibilityMode}
                          onChange={(v: any) => { update({ grokMediaEligibilityMode: v })}} />
                        {grokMediaEligibilityLoading ? <p className="text-xs surface-muted">{t('admin.accounts.grokMediaEligibility.loading')}</p> : grokMediaEligibilityError ? <p className="text-xs text-red-600 dark:text-red-400">{grokMediaEligibilityError}</p> : grokMediaEligibilityState ? <div className="rounded-lg surface-inset p-3 text-xs">
                            <span className="font-medium">{t('admin.accounts.grokMediaEligibility.current')}</span>
                            <span className="ml-1" data-testid="grok-media-eligibility-status">
                              {grokMediaEligibilityState.eligible ? t('admin.accounts.grokMediaEligibility.eligible') : t('admin.accounts.grokMediaEligibility.ineligible')}
                              {" · "}
                              {t(`admin.accounts.grokMediaEligibility.reasons.${grokMediaEligibilityState.reason}`)}
                            </span>
                          </div> : null}
                        {grokMediaEligibilityMode === 'enabled' ? <div className="rounded-lg bg-amber-50/[0.15] p-3 dark:bg-amber-900/20">
                            <p className="text-xs text-amber-700 dark:text-amber-400">
                              <Icon className="mr-1 inline" name="exclamationTriangle" size="sm" strokeWidth={2} />
                              {" "}
                              {t('admin.accounts.grokMediaEligibility.forceEnableWarning')}
                            </p>
                          </div> : grokMediaEligibilityMode === 'auto' ? <p className="text-xs surface-muted">{t('admin.accounts.grokMediaEligibility.autoHint')}</p> : null}
                      </div>
                    </div> : null}
                  {props.account.platform === 'grok' && props.account.type === 'oauth' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="mb-3 flex items-center justify-between">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.grokCustomBaseUrl.title')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.grokCustomBaseUrl.hint')}</p>
                        </div>
                        <Toggle data-testid="grok-custom-base-url-toggle"
                          modelValue={grokOAuthCustomBaseUrlEnabled}
                          onChange={(v: any) => { update({ grokOAuthCustomBaseUrlEnabled: v })}} />
                      </div>
                      {grokOAuthCustomBaseUrlEnabled ? <div className="space-y-2">
                          <input className="input"
                            type="text"
                            data-testid="grok-custom-base-url-input"
                            placeholder={t('admin.accounts.grokCustomBaseUrl.placeholder')}
                            value={grokOAuthBaseUrl ?? ''}
                            onChange={($event: any) => { update({ grokOAuthBaseUrl: $event.target.value })}} />
                          <GrokBaseUrlPresets onSelect={($event: any) => update({ grokOAuthBaseUrl: $event })} />
                        </div> : null}
                    </div> : null}
                  {headerOverrideCapable ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="mb-3 flex items-center justify-between">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.headerOverride.title')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.headerOverride.hint')}</p>
                        </div>
                        <Toggle modelValue={headerOverrideEnabled} onChange={(v: any) => { update({ headerOverrideEnabled: v })}} />
                      </div>
                      {headerOverrideEnabled ? <div className="space-y-3">
                          <div className="rounded-lg bg-blue-50/[0.15] p-3 dark:bg-blue-900/20">
                            <p className="text-xs text-blue-700 dark:text-blue-400">
                              <Icon className="mr-1 inline" name="exclamationCircle" size="sm" strokeWidth={2} />
                              {" "}
                              {t('admin.accounts.headerOverride.info')}
                            </p>
                          </div>
                          <HeaderOverrideEditor rows={headerOverrideRows}
                            allowVariables={headerOverrideAllowVariables}
                            onUpdateRows={($event: any) => update({ headerOverrideRows: $event })} />
                        </div> : null}
                    </div> : null}
                  {(props.account.platform === 'openai' || props.account.platform === 'grok' || props.account.platform === 'stepfun') && props.account.type === 'oauth' ? <div className="border-t border-[var(--surface-edge)] pt-4"
                      data-testid={props.account.platform === 'grok' ? 'grok-model-settings' : undefined}>
                      <label className="input-label">{t('admin.accounts.modelRestriction')}</label>
                      {isOpenAIModelRestrictionDisabled ? <div className="mb-3 rounded-lg bg-amber-50/[0.15] p-3 dark:bg-amber-900/20">
                          <p className="text-xs text-amber-700 dark:text-amber-400">{t('admin.accounts.openai.modelRestrictionDisabledByPassthrough')}</p>
                        </div> : <Fragment><div className={cls(props.account.platform === 'grok'
                    ? 'mb-4 flex gap-1 rounded-lg border border-[var(--surface-edge)] surface-inset p-1'
                    : 'mb-4 flex gap-2')}
                            data-testid={props.account.platform === 'grok' ? 'grok-model-mode-tabs' : undefined}>
                            <button className={cls(props.account.platform === 'grok'
                      ? [
                          'rounded-md px-3 py-2 text-sm font-medium transition-colors',
                          modelRestrictionMode === 'whitelist'
                            ? 'surface-card text-cyan-700 shadow-sm dark:text-cyan-300'
                            : 'surface-muted hover:text-gray-900 dark:hover:text-gray-100'
                        ]
                      : [
                          'flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-all',
                          modelRestrictionMode === 'whitelist'
                            ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                            : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400'
                        ])}
                              type="button"
                              onClick={() => update({ modelRestrictionMode: 'whitelist' })}
                              aria-pressed={props.account.platform === 'grok' ? modelRestrictionMode === 'whitelist' : undefined}>{t('admin.accounts.modelWhitelist')}</button>
                            <button className={cls(props.account.platform === 'grok'
                      ? [
                          'rounded-md px-3 py-2 text-sm font-medium transition-colors',
                          modelRestrictionMode === 'mapping'
                            ? 'surface-card text-purple-700 shadow-sm dark:text-purple-300'
                            : 'surface-muted hover:text-gray-900 dark:hover:text-gray-100'
                        ]
                      : [
                          'flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-all',
                          modelRestrictionMode === 'mapping'
                            ? 'bg-purple-100/[0.15] text-purple-700 dark:bg-purple-900/30 dark:text-purple-400'
                            : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400'
                        ])}
                              type="button"
                              onClick={() => update({ modelRestrictionMode: 'mapping' })}
                              aria-pressed={props.account.platform === 'grok' ? modelRestrictionMode === 'mapping' : undefined}>{t('admin.accounts.modelMapping')}</button>
                          </div>{props.account.platform === 'grok' ? <GrokModelDiagnosticsPanel diagnostics={grokDiagnostics}
                              loading={diagnosticsLoading}
                              dirty={grokDiagnosticsDirty}
                              refreshFailed={diagnosticsRefreshFailed}
                              canSync={Boolean(props.account.id)}
                              syncing={isGrokCatalogSyncing}
                              onSync={requestGrokCatalogSync}
                              key={'grok-diagnostics-' + props.account.id} /> : null}<ModelWhitelistSelector modelMappings={modelMappings}
                            platform={props.account?.platform || 'anthropic'}
                            accountId={props.account?.id}
                            showSyncButton={props.account.platform !== 'grok' || !props.account.id}
                            upstreamModels={grokUpstreamModels}
                            onUpstreamSyncFinished={refreshGrokDiagnostics}
                            modelValue={allowedModels}
                            onUpdateModelValue={(v: any) => { update({ allowedModels: v })}}
                            style={sty({ display: (modelRestrictionMode === 'whitelist') ? undefined : 'none' })}
                            ref={grokOAuthWhitelistRef} />{modelRestrictionMode === 'whitelist' ? <div>
                              <p className="text-xs text-gray-500 dark:text-gray-400">
                                {t('admin.accounts.selectedModels', { count: allowedModels.length })}
                                {" "}
                                {allowedModels.length === 0 && modelMappings.length === 0 ? <span>{t('admin.accounts.supportsAllModels')}</span> : null}
                              </p>
                            </div> : <div data-testid={props.account.platform === 'grok' ? 'grok-model-mapping-editor' : undefined}>
                              <div className={cls(props.account.platform === 'grok' ? 'mb-3' : 'mb-3 rounded-lg bg-purple-50/[0.15] p-3 dark:bg-purple-900/20')}>
                                <p className={cls(props.account.platform === 'grok' ? 'text-xs text-gray-500 dark:text-dark-400' : 'text-xs text-purple-700 dark:text-purple-400')}>{t('admin.accounts.mapRequestModels')}</p>
                              </div>
                              {props.account.platform === 'grok' ? <div className="mb-1.5 grid grid-cols-[minmax(0,1fr)_1rem_minmax(0,1.2fr)_2rem] gap-1.5 text-xs text-gray-500 dark:text-dark-400 sm:gap-2">
                                  <span>{t('admin.accounts.grokModelDiagnostics.requestColumn')}</span>
                                  <span></span>
                                  <span>{t('admin.accounts.grokModelDiagnostics.targetColumn')}</span>
                                </div> : null}
                              {modelMappings.length > 0 ? <div className="mb-3 space-y-2">
                                  {modelMappings.map((mapping, index) => (<div className={cls(props.account.platform === 'grok'
                        ? 'grid grid-cols-[minmax(0,1fr)_1rem_minmax(0,1.2fr)_2rem] items-center gap-1.5 sm:gap-2'
                        : 'flex items-center gap-2')}
                                      data-testid={props.account.platform === 'grok' ? 'grok-model-mapping-row' : undefined}
                                      key={'oauth-' + getModelMappingKey(mapping)}>
                                      <input className={cls(props.account.platform === 'grok' ? 'input min-w-0 w-full font-mono text-xs' : 'input flex-1')}
                                        type="text"
                                        aria-label={props.account.platform === 'grok' ? t('admin.accounts.grokModelDiagnostics.mappingFromAria', { index: index + 1 }) : undefined}
                                        placeholder={t('admin.accounts.requestModel')}
                                        value={mapping.from ?? ''}
                                        onChange={($event: any) => { mapping.from = $event.target.value; update({ modelMappings: [...stateRef.current.modelMappings] }) }} />
                                      {props.account.platform === 'grok' ? <Icon className="w-4 shrink-0 text-gray-400" name="arrowRight" size="sm" aria-hidden="true" /> : <svg className="h-4 w-4 shrink-0 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3"></path>
                                        </svg>}
                                      <input className={cls(props.account.platform === 'grok' ? 'input min-w-0 w-full font-mono text-xs' : 'input flex-1')}
                                        type="text"
                                        aria-label={props.account.platform === 'grok' ? t('admin.accounts.grokModelDiagnostics.mappingTargetAria', { index: index + 1 }) : undefined}
                                        placeholder={t('admin.accounts.actualModel')}
                                        value={mapping.to ?? ''}
                                        onChange={($event: any) => { mapping.to = $event.target.value; update({ modelMappings: [...stateRef.current.modelMappings] }) }} />
                                      <button className={cls(props.account.platform === 'grok'
                          ? 'rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 focus-visible:ring-2 focus-visible:ring-primary-500 dark:text-gray-400 dark:hover:bg-dark-700'
                          : 'rounded-lg p-2 text-red-500 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20')}
                                        type="button"
                                        onClick={() => removeModelMapping(index)}
                                        aria-label={props.account.platform === 'grok' ? t('admin.accounts.grokModelDiagnostics.removeMappingAria', { index: index + 1 }) : undefined}>
                                        {props.account.platform === 'grok' ? <Icon name="trash" size="sm" aria-hidden="true" /> : <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round"
                                              strokeLinejoin="round"
                                              strokeWidth="2"
                                              d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path>
                                          </svg>}
                                      </button>
                                    </div>))}
                                </div> : null}
                              <button className={cls(props.account.platform === 'grok'
                      ? 'mb-3 inline-flex items-center gap-1 py-2 text-xs text-primary-700 dark:text-primary-300'
                      : 'mb-3 w-full rounded-lg border-2 border-dashed border-[var(--surface-edge)] px-4 py-2 text-gray-600 transition-colors hover:border-gray-400 hover:text-gray-700 dark:text-gray-400 dark:hover:border-dark-400 dark:hover:text-gray-300')}
                                type="button"
                                onClick={addModelMapping}
                                data-testid={props.account.platform === 'grok' ? 'grok-model-mapping-add' : undefined}>{" + "}{t('admin.accounts.addMapping')}</button>
                              <div className="flex flex-wrap gap-2">
                                {presetMappings.map((preset) => (<button className={cls(['rounded-lg px-3 py-1 text-xs transition-colors', preset.color])}
                                    type="button"
                                    onClick={() => addPresetMapping(preset.from, preset.to)}
                                    key={'oauth-' + preset.label}>{" + "}{preset.label}</button>))}
                              </div>
                            </div>}</Fragment>}
                    </div> : null}
                  {props.account.type === 'upstream' ? <div className="space-y-4">
                      <div>
                        <label className="input-label">{t('admin.accounts.upstream.baseUrl')}</label>
                        <input className="input"
                          type="text"
                          placeholder="https://cloudcode-pa.googleapis.com"
                          value={editBaseUrl ?? ''}
                          onChange={($event: any) => { update({ editBaseUrl: $event.target.value })}} />
                        <p className="input-hint">{t('admin.accounts.upstream.baseUrlHint')}</p>
                      </div>
                      <div>
                        <label className="input-label">{t('admin.accounts.upstream.apiKey')}</label>
                        <input className="input font-mono"
                          type="password"
                          placeholder="sk-..."
                          value={editApiKey ?? ''}
                          onChange={($event: any) => { update({ editApiKey: $event.target.value })}} />
                        <p className="input-hint">{t('admin.accounts.leaveEmptyToKeep')}</p>
                      </div>
                    </div> : null}
                  {(props.account.platform === 'gemini' || props.account.platform === 'anthropic') && props.account.type === 'service_account' ? <div className="space-y-4">
                      {isVertexAPIKeyMode ? <div>
                          <label className="input-label">API Key</label>
                          <input className="input font-mono"
                            type="password"
                            data-testid="edit-vertex-api-key-input"
                            placeholder={t('admin.accounts.leaveEmptyToKeep')}
                            value={editVertexApiKey ?? ''}
                            onChange={($event: any) => { update({ editVertexApiKey: $event.target.value })}} />
                          <p className="input-hint">{t('admin.accounts.vertexApiKeyHint')}</p>
                        </div> : null}
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        {isVertexAPIKeyMode ? <div>
                            <label className="input-label">Project ID</label>
                            <input className="input font-mono"
                              type="text"
                              data-testid="edit-vertex-api-key-project-id-input"
                              placeholder={t('admin.accounts.vertexApiKeyProjectIdPlaceholder')}
                              value={editVertexProjectId ?? ''}
                              onChange={($event: any) => { update({ editVertexProjectId: $event.target.value })}} />
                            <p className="input-hint">{t('admin.accounts.vertexApiKeyProjectIdHint')}</p>
                          </div> : <div>
                            <label className="input-label">Project ID</label>
                            <input className="input font-mono"
                              type="text"
                              readOnly
                              placeholder={t('admin.accounts.vertexProjectIdPlaceholder')}
                              value={editVertexProjectId ?? ''}
                              onChange={($event: any) => { update({ editVertexProjectId: $event.target.value })}} />
                            <p className="input-hint">{t('admin.accounts.vertexSaJsonEditHint')}</p>
                          </div>}
                        {!isVertexAPIKeyMode || editVertexProjectId.trim() ? <div>
                            <label className="input-label">Location</label>
                            <Select aria-required="true"
                              triggerClass="font-mono"
                              searchable={false}
                              options={VERTEX_LOCATION_OPTIONS.flatMap(group => [{ value: 'group:' + group.label, label: group.label, kind: 'group', disabled: true }, ...group.options.map(option => ({ value: option.value, label: option.label }))])}
                              value={editVertexLocation}
                              onChange={(v: any) => { update({ editVertexLocation: v })}} />
                            <p className="input-hint">{t('admin.accounts.vertexLocationHint')}</p>
                          </div> : null}
                      </div>
                      <div className="border-t border-[var(--surface-edge)] pt-4">
                        <label className="input-label">{t('admin.accounts.modelRestriction')}</label>
                        <div className="mb-4 flex gap-2">
                          <button className={cls([
                      'flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-all',
                      modelRestrictionMode === 'whitelist'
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
                      modelRestrictionMode === 'mapping'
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
                        </div>
                        {modelRestrictionMode === 'whitelist' ? <div>
                            <ModelWhitelistSelector modelMappings={modelMappings}
                              platform={props.account?.platform || 'anthropic'}
                              accountId={props.account?.id}
                              modelValue={allowedModels}
                              onUpdateModelValue={(v: any) => { update({ allowedModels: v })}} />
                            <p className="text-xs surface-muted">
                              {t('admin.accounts.selectedModels', { count: allowedModels.length })}
                              {" "}
                              {allowedModels.length === 0 && modelMappings.length === 0 ? <span>{t('admin.accounts.supportsAllModels')}</span> : null}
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
                            {modelMappings.length > 0 ? <div className="mb-3 space-y-2">
                                {modelMappings.map((mapping, index) => (<div className="flex items-center gap-2" key={getModelMappingKey(mapping)}>
                                    <input className="input flex-1"
                                      type="text"
                                      placeholder={t('admin.accounts.requestModel')}
                                      value={mapping.from ?? ''}
                                      onChange={($event: any) => { mapping.from = $event.target.value; update({ modelMappings: [...stateRef.current.modelMappings] }) }} />
                                    <svg className="h-4 w-4 shrink-0 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3"></path>
                                    </svg>
                                    <input className="input flex-1"
                                      type="text"
                                      placeholder={t('admin.accounts.actualModel')}
                                      value={mapping.to ?? ''}
                                      onChange={($event: any) => { mapping.to = $event.target.value; update({ modelMappings: [...stateRef.current.modelMappings] }) }} />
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
                              {presetMappings.map((preset) => (<button className={cls(['rounded-lg px-3 py-1 text-xs transition-colors', preset.color])}
                                  type="button"
                                  onClick={() => addPresetMapping(preset.from, preset.to)}
                                  key={preset.label}>{" + "}{preset.label}</button>))}
                            </div>
                          </div>}
                      </div>
                    </div> : null}
                  {props.account.type === 'bedrock' ? <div className="space-y-4">
                      {!isBedrockAPIKeyMode ? <Fragment><div>
                            <label className="input-label">{t('admin.accounts.bedrockAccessKeyId')}</label>
                            <input className="input font-mono"
                              type="text"
                              placeholder="AKIA..."
                              value={editBedrockAccessKeyId ?? ''}
                              onChange={($event: any) => { update({ editBedrockAccessKeyId: $event.target.value })}} />
                          </div><div>
                            <label className="input-label">{t('admin.accounts.bedrockSecretAccessKey')}</label>
                            <input className="input font-mono"
                              type="password"
                              placeholder={t('admin.accounts.bedrockSecretKeyLeaveEmpty')}
                              value={editBedrockSecretAccessKey ?? ''}
                              onChange={($event: any) => { update({ editBedrockSecretAccessKey: $event.target.value })}} />
                            <p className="input-hint">{t('admin.accounts.bedrockSecretKeyLeaveEmpty')}</p>
                          </div><div>
                            <label className="input-label">{t('admin.accounts.bedrockSessionToken')}</label>
                            <input className="input font-mono"
                              type="password"
                              placeholder={t('admin.accounts.bedrockSecretKeyLeaveEmpty')}
                              value={editBedrockSessionToken ?? ''}
                              onChange={($event: any) => { update({ editBedrockSessionToken: $event.target.value })}} />
                            <p className="input-hint">{t('admin.accounts.bedrockSessionTokenHint')}</p>
                          </div></Fragment> : null}
                      {isBedrockAPIKeyMode ? <div>
                          <label className="input-label">{t('admin.accounts.bedrockApiKeyInput')}</label>
                          <input className="input font-mono"
                            type="password"
                            placeholder={t('admin.accounts.bedrockApiKeyLeaveEmpty')}
                            value={editBedrockApiKeyValue ?? ''}
                            onChange={($event: any) => { update({ editBedrockApiKeyValue: $event.target.value })}} />
                          <p className="input-hint">{t('admin.accounts.bedrockApiKeyLeaveEmpty')}</p>
                        </div> : null}
                      <div>
                        <label className="input-label">{t('admin.accounts.bedrockRegion')}</label>
                        <input className="input"
                          type="text"
                          placeholder="us-east-1"
                          value={editBedrockRegion ?? ''}
                          onChange={($event: any) => { update({ editBedrockRegion: $event.target.value })}} />
                        <p className="input-hint">{t('admin.accounts.bedrockRegionHint')}</p>
                      </div>
                      <div>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                            type="checkbox"
                            checked={Boolean(editBedrockForceGlobal)}
                            onChange={($event: any) => { update({ editBedrockForceGlobal: $event.target.checked }) }} />
                          <span className="text-sm surface-muted">{t('admin.accounts.bedrockForceGlobal')}</span>
                        </label>
                        <p className="input-hint mt-1">{t('admin.accounts.bedrockForceGlobalHint')}</p>
                      </div>
                      <div className="border-t border-[var(--surface-edge)] pt-4">
                        <label className="input-label">{t('admin.accounts.modelRestriction')}</label>
                        <div className="mb-4 flex gap-2">
                          <button className={cls([
                      'flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-all',
                      modelRestrictionMode === 'whitelist'
                        ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                        : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:bg-dark-500'
                    ])}
                            type="button"
                            onClick={() => update({ modelRestrictionMode: 'whitelist' })}>{t('admin.accounts.modelWhitelist')}</button>
                          <button className={cls([
                      'flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-all',
                      modelRestrictionMode === 'mapping'
                        ? 'bg-purple-100/[0.15] text-purple-700 dark:bg-purple-900/30 dark:text-purple-400'
                        : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:bg-dark-500'
                    ])}
                            type="button"
                            onClick={() => update({ modelRestrictionMode: 'mapping' })}>{t('admin.accounts.modelMapping')}</button>
                        </div>
                        {modelRestrictionMode === 'whitelist' ? <div>
                            <ModelWhitelistSelector modelMappings={modelMappings}
                              platform="anthropic"
                              modelValue={allowedModels}
                              onUpdateModelValue={(v: any) => { update({ allowedModels: v })}} />
                            <p className="text-xs surface-muted">
                              {t('admin.accounts.selectedModels', { count: allowedModels.length })}
                              {" "}
                              {allowedModels.length === 0 && modelMappings.length === 0 ? <span>{t('admin.accounts.supportsAllModels')}</span> : null}
                            </p>
                          </div> : <div className="space-y-3">
                            {modelMappings.map((mapping, index) => (<div className="flex items-center gap-2" key={getModelMappingKey(mapping)}>
                                <input className="input flex-1"
                                  type="text"
                                  placeholder={t('admin.accounts.fromModel')}
                                  value={mapping.from ?? ''}
                                  onChange={($event: any) => { mapping.from = $event.target.value; update({ modelMappings: [...stateRef.current.modelMappings] }) }} />
                                <span className="surface-muted">→</span>
                                <input className="input flex-1"
                                  type="text"
                                  placeholder={t('admin.accounts.toModel')}
                                  value={mapping.to ?? ''}
                                  onChange={($event: any) => { mapping.to = $event.target.value; update({ modelMappings: [...stateRef.current.modelMappings] }) }} />
                                <button className="text-red-500 hover:text-red-700 surface-control"
                                  type="button"
                                  onClick={() => update({ modelMappings: stateRef.current.modelMappings.filter((_, i) => i !== (index)) })}><Icon name="trash" size="sm" /></button>
                              </div>))}
                            <button className="btn btn-secondary text-sm"
                              type="button"
                              onClick={() => update({ modelMappings: [...stateRef.current.modelMappings, { from: '', to: '' }] })}>{" + "}{t('admin.accounts.addMapping')}</button>
                            <div className="flex flex-wrap gap-2">
                              {bedrockPresets.map((preset) => (<button className={cls(['rounded-lg px-3 py-1 text-xs transition-colors', preset.color])}
                                  type="button"
                                  onClick={() => update({ modelMappings: [...stateRef.current.modelMappings, { from: preset.from, to: preset.to }] })}
                                  key={preset.from}>{" + "}{preset.label}</button>))}
                            </div>
                          </div>}
                      </div>
                      <div className="border-t border-[var(--surface-edge)] pt-4">
                        <div className="mb-3 flex items-center justify-between">
                          <div>
                            <label className="input-label mb-0">{t('admin.accounts.poolMode')}</label>
                            <p className="mt-1 text-xs surface-muted">{t('admin.accounts.poolModeHint')}</p>
                          </div>
                          <Toggle modelValue={poolModeEnabled} onChange={(v: any) => { update({ poolModeEnabled: v })}} />
                        </div>
                        {poolModeEnabled ? <div className="rounded-lg bg-blue-50/[0.15] p-3 dark:bg-blue-900/20">
                            <p className="text-xs text-blue-700 dark:text-blue-400">
                              <Icon className="mr-1 inline" name="exclamationCircle" size="sm" strokeWidth={2} />
                              {" "}
                              {t('admin.accounts.poolModeInfo')}
                            </p>
                          </div> : null}
                        {poolModeEnabled ? <div className="mt-3">
                            <label className="input-label">{t('admin.accounts.poolModeRetryCount')}</label>
                            <input className="input"
                              type="number"
                              min="0"
                              max={MAX_POOL_MODE_RETRY_COUNT}
                              step="1"
                              value={poolModeRetryCount ?? ''}
                              onChange={($event: any) => { update({ poolModeRetryCount: Number($event.target.value) })}} />
                            <p className="mt-1 text-xs surface-muted">
                              {t('admin.accounts.poolModeRetryCountHint', {
                        default: DEFAULT_POOL_MODE_RETRY_COUNT,
                        max: MAX_POOL_MODE_RETRY_COUNT
                      })}
                            </p>
                          </div> : null}
                        {poolModeEnabled ? <div className="mt-3">
                            <label className="input-label">{t('admin.accounts.poolModeRetryStatusCodes')}</label>
                            <input className="input"
                              type="text"
                              placeholder={DEFAULT_POOL_MODE_RETRY_STATUS_CODES.join(', ')}
                              value={poolModeRetryStatusCodesInput ?? ''}
                              onChange={($event: any) => { update({ poolModeRetryStatusCodesInput: $event.target.value })}} />
                            <p className="mt-1 text-xs surface-muted">
                              {t('admin.accounts.poolModeRetryStatusCodesHint', { default: DEFAULT_POOL_MODE_RETRY_STATUS_CODES.join(', ') })}
                            </p>
                          </div> : null}
                      </div>
                    </div> : null}
                  {props.account.platform === 'antigravity' && props.account.type === 'oauth' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <label className="input-label">{t('admin.accounts.antigravityProjectIdLabel')}</label>
                      <input className="input font-mono"
                        data-testid="antigravity-project-id-input"
                        type="text"
                        placeholder={t('admin.accounts.antigravityProjectIdPlaceholder')}
                        value={antigravityProjectId ?? ''}
                        onChange={($event: any) => { update({ antigravityProjectId: $event.target.value })}} />
                      <p className="input-hint">{t('admin.accounts.antigravityProjectIdHint')}</p>
                    </div> : null}
                  {props.account.platform === 'antigravity' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <label className="input-label">{t('admin.accounts.modelRestriction')}</label>
                      <div>
                        <div className="mb-3 rounded-lg bg-purple-50/[0.15] p-3 dark:bg-purple-900/20">
                          <p className="text-xs text-purple-700 dark:text-purple-400">{t('admin.accounts.mapRequestModels')}</p>
                        </div>
                        <div className="mb-3 flex flex-wrap gap-2">
                          <button className="rounded-lg border border-primary-200 px-3 py-1.5 text-sm text-primary-600 hover:bg-primary-50/25 disabled:cursor-not-allowed disabled:opacity-60 dark:border-primary-800 dark:text-primary-400 dark:hover:bg-primary-900/30 surface-control"
                            type="button"
                            onClick={syncAntigravityUpstreamModels}
                            disabled={isSyncingAntigravityUpstream || !props.account?.id}>
                            {isSyncingAntigravityUpstream ? t('admin.accounts.syncUpstreamModelsLoading') : t('admin.accounts.syncUpstreamModels')}
                          </button>
                        </div>
                        {antigravityModelMappings.length > 0 ? <div className="mb-3 space-y-2">
                            {antigravityModelMappings.map((mapping, index) => (<div className="space-y-1" key={getAntigravityModelMappingKey(mapping)}>
                                <div className="flex items-center gap-2">
                                  <input className={cls([
                          'input flex-1',
                          !isValidWildcardPattern(mapping.from) ? 'border-red-500 dark:border-red-500' : '',
                          mapping.to.includes('*') ? '' : ''
                        ])}
                                    type="text"
                                    placeholder={t('admin.accounts.requestModel')}
                                    value={mapping.from ?? ''}
                                    onChange={($event: any) => { mapping.from = $event.target.value; update({ antigravityModelMappings: [...stateRef.current.antigravityModelMappings] }) }} />
                                  <svg className="h-4 w-4 shrink-0 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3"></path>
                                  </svg>
                                  <input className={cls([
                          'input flex-1',
                          mapping.to.includes('*') ? 'border-red-500 dark:border-red-500' : ''
                        ])}
                                    type="text"
                                    placeholder={t('admin.accounts.actualModel')}
                                    value={mapping.to ?? ''}
                                    onChange={($event: any) => { mapping.to = $event.target.value; update({ antigravityModelMappings: [...stateRef.current.antigravityModelMappings] }) }} />
                                  <button className="rounded-lg p-2 text-red-500 transition-colors hover:bg-red-50/25 hover:text-red-600 dark:hover:bg-red-900/20 surface-control"
                                    type="button"
                                    onClick={() => removeAntigravityModelMapping(index)}>
                                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth="2"
                                        d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path>
                                    </svg>
                                  </button>
                                </div>
                                {!isValidWildcardPattern(mapping.from) ? <p className="text-xs text-red-500">{t('admin.accounts.wildcardOnlyAtEnd')}</p> : null}
                                {mapping.to.includes('*') ? <p className="text-xs text-red-500">{t('admin.accounts.targetNoWildcard')}</p> : null}
                              </div>))}
                          </div> : null}
                        <button className="mb-3 w-full rounded-lg border-2 border-dashed border-[var(--surface-edge)] px-4 py-2 transition-colors hover:border-gray-400 hover:text-gray-700 dark:hover:border-dark-400 dark:hover:text-gray-300 surface-control surface-muted"
                          type="button"
                          onClick={addAntigravityModelMapping}>
                          <svg className="mr-1 inline h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"></path>
                          </svg>
                          {" "}
                          {t('admin.accounts.addMapping')}
                        </button>
                        <div className="flex flex-wrap gap-2">
                          {antigravityPresetMappings.map((preset) => (<button className={cls(['rounded-lg px-3 py-1 text-xs transition-colors', preset.color])}
                              type="button"
                              onClick={() => addAntigravityPresetMapping(preset.from, preset.to)}
                              key={preset.label}>{" + "}{preset.label}</button>))}
                        </div>
                      </div>
                    </div> : null}
                  <div className="border-t border-[var(--surface-edge)] pt-4 space-y-4">
                    <div className="mb-3 flex items-center justify-between">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.tempUnschedulable.title')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.tempUnschedulable.hint')}</p>
                      </div>
                      <Toggle modelValue={tempUnschedEnabled} onChange={(v: any) => { update({ tempUnschedEnabled: v })}} />
                    </div>
                    {tempUnschedEnabled ? <div className="space-y-3">
                        <div className="rounded-lg bg-blue-50/[0.15] p-3 dark:bg-blue-900/20">
                          <p className="text-xs text-blue-700 dark:text-blue-400">
                            <Icon className="mr-1 inline" name="exclamationTriangle" size="sm" strokeWidth={2} />
                            {" "}
                            {t('admin.accounts.tempUnschedulable.notice')}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {tempUnschedPresets.map((preset) => (<button className="rounded-lg px-3 py-1.5 text-xs font-medium transition-colors hover:surface-hover dark:hover:bg-dark-500 surface-control surface-muted"
                              type="button"
                              onClick={() => addTempUnschedRule(preset.rule)}
                              key={preset.label}>{" + "}{preset.label}</button>))}
                        </div>
                        {tempUnschedRules.length > 0 ? <div className="space-y-3">
                            {tempUnschedRules.map((rule, index) => (<div className="rounded-lg border border-[var(--surface-edge)] p-3" key={getTempUnschedRuleKey(rule)}>
                                <div className="mb-2 flex items-center justify-between">
                                  <span className="text-xs font-medium surface-muted">{t('admin.accounts.tempUnschedulable.ruleIndex', { index: index + 1 })}</span>
                                  <div className="flex items-center gap-2">
                                    <button className="rounded p-1 transition-colors hover:text-gray-600 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:text-gray-200 surface-control surface-muted"
                                      type="button"
                                      disabled={index === 0}
                                      onClick={() => moveTempUnschedRule(index, -1)}><Icon name="chevronUp" size="sm" strokeWidth={2} /></button>
                                    <button className="rounded p-1 transition-colors hover:text-gray-600 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:text-gray-200 surface-control surface-muted"
                                      type="button"
                                      disabled={index === tempUnschedRules.length - 1}
                                      onClick={() => moveTempUnschedRule(index, 1)}>
                                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"></path>
                                      </svg>
                                    </button>
                                    <button className="rounded p-1 text-red-500 transition-colors hover:text-red-600 surface-control"
                                      type="button"
                                      onClick={() => removeTempUnschedRule(index)}><Icon name="x" size="sm" strokeWidth={2} /></button>
                                  </div>
                                </div>
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                  <div>
                                    <label className="input-label">{t('admin.accounts.tempUnschedulable.errorCode')}</label>
                                    <input className="input"
                                      type="number"
                                      min="100"
                                      max="599"
                                      placeholder={t('admin.accounts.tempUnschedulable.errorCodePlaceholder')}
                                      value={rule.error_code ?? ''}
                                      onChange={($event: any) => { update({ tempUnschedRules: stateRef.current.tempUnschedRules.map((item, i) => i === index ? { ...item, error_code: Number($event.target.value) } : item) })}} />
                                  </div>
                                  <div>
                                    <label className="input-label">{t('admin.accounts.tempUnschedulable.durationMinutes')}</label>
                                    <input className="input"
                                      type="number"
                                      min="1"
                                      placeholder={t('admin.accounts.tempUnschedulable.durationPlaceholder')}
                                      value={rule.duration_minutes ?? ''}
                                      onChange={($event: any) => { update({ tempUnschedRules: stateRef.current.tempUnschedRules.map((item, i) => i === index ? { ...item, duration_minutes: Number($event.target.value) } : item) })}} />
                                  </div>
                                  <div className="sm:col-span-2">
                                    <label className="input-label">{t('admin.accounts.tempUnschedulable.scope')}</label>
                                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                                      role="radiogroup"
                                      aria-label={t('admin.accounts.tempUnschedulable.scope')}>
                                      {tempUnschedScopeOptions.map((option) => (<button className={cls([
                              'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                              rule.scope === option.value
                                ? 'border-primary-500 bg-primary-50/[0.15] dark:bg-primary-900/20'
                                : 'border-[var(--surface-edge)] hover:border-gray-400 dark:hover:border-gray-600'
                            ])}
                                          type="button"
                                          role="radio"
                                          aria-checked={rule.scope === option.value}
                                          data-testid={`temp-unsched-scope-${option.value}`}
                                          onClick={() => update({ tempUnschedRules: stateRef.current.tempUnschedRules.map((item, i) => i === index ? { ...item, scope: option.value } : item) })}
                                          key={option.value}>
                                          <span className={cls([
                                'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2',
                                rule.scope === option.value ? 'border-primary-500' : 'border-[var(--surface-edge)]'
                              ])}>
                                            {rule.scope === option.value ? <span className="console-data-mark h-1.5 w-1.5 rounded-full bg-primary-500"></span> : null}
                                          </span>
                                          <span>
                                            <span className="block text-sm font-medium text-gray-900 dark:text-white">{option.label}</span>
                                            <span className="text-xs surface-muted">{option.description}</span>
                                          </span>
                                        </button>))}
                                    </div>
                                    <p className="input-hint">{t('admin.accounts.tempUnschedulable.scopeHint')}</p>
                                  </div>
                                  <div className="sm:col-span-2">
                                    <label className="input-label">{t('admin.accounts.tempUnschedulable.keywords')}</label>
                                    <input className="input"
                                      type="text"
                                      placeholder={t('admin.accounts.tempUnschedulable.keywordsPlaceholder')}
                                      value={rule.keywords ?? ''}
                                      onChange={($event: any) => { update({ tempUnschedRules: stateRef.current.tempUnschedRules.map((item, i) => i === index ? { ...item, keywords: $event.target.value } : item) })}} />
                                    <p className="input-hint">{t('admin.accounts.tempUnschedulable.keywordsHint')}</p>
                                  </div>
                                  <div className="sm:col-span-2">
                                    <label className="input-label">{t('admin.accounts.tempUnschedulable.description')}</label>
                                    <input className="input"
                                      type="text"
                                      placeholder={t('admin.accounts.tempUnschedulable.descriptionPlaceholder')}
                                      value={rule.description ?? ''}
                                      onChange={($event: any) => { update({ tempUnschedRules: stateRef.current.tempUnschedRules.map((item, i) => i === index ? { ...item, description: $event.target.value } : item) })}} />
                                  </div>
                                </div>
                              </div>))}
                          </div> : null}
                        <button className="w-full rounded-lg border-2 border-dashed border-[var(--surface-edge)] px-4 py-2 text-sm transition-colors hover:border-gray-400 hover:text-gray-700 dark:hover:border-dark-400 dark:hover:text-gray-300 surface-control surface-muted"
                          type="button"
                          onClick={() => addTempUnschedRule()}>
                          <svg className="mr-1 inline h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"></path>
                          </svg>
                          {" "}
                          {t('admin.accounts.tempUnschedulable.addRule')}
                        </button>
                      </div> : null}
                  </div>
                  {supportsAccountSchedulingThresholdOverride ? <div className="border-t border-[var(--surface-edge)] pt-4" data-testid="account-scheduling-threshold-section">
                      <div className="mb-3 flex items-center justify-between">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.accountSchedulingThresholdOverride')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.accountSchedulingThresholdOverrideHint')}</p>
                        </div>
                        <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                          data-testid="account-scheduling-threshold-override-enabled"
                          type="checkbox"
                          checked={Boolean(accountSchedulingThresholdOverrideEnabled)}
                          onChange={($event: any) => { update({ accountSchedulingThresholdOverrideEnabled: $event.target.checked }) }} />
                      </div>
                      {accountSchedulingThresholdOverrideEnabled ? <div>
                          <label className="input-label">{t('admin.accounts.accountSchedulingThresholdOverrideValue')}</label>
                          <input className="input"
                            data-testid="account-scheduling-threshold-override-value"
                            type="number"
                            min="1"
                            max="100"
                            value={accountSchedulingThresholdOverrideValue ?? ''}
                            onChange={($event: any) => { update({ accountSchedulingThresholdOverrideValue: Number($event.target.value) })}} />
                          <p className="input-hint">{t('admin.accounts.accountSchedulingThresholdOverrideDisabledHint')}</p>
                        </div> : null}
                    </div> : null}
                  {props.account?.platform === 'anthropic' || props.account?.platform === 'antigravity' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.interceptWarmupRequests')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.interceptWarmupRequestsDesc')}</p>
                        </div>
                        <Toggle modelValue={interceptWarmupRequests} onChange={(v: any) => { update({ interceptWarmupRequests: v })}} />
                      </div>
                    </div> : null}
                  {!isSparkShadow ? <div>
                      <label className="input-label">{t('admin.accounts.proxy')}</label>
                      <ProxySelector proxies={props.proxies} modelValue={form.proxy_id} onUpdateModelValue={(v: any) => { updateForm({ proxy_id: v })}} />
                    </div> : null}
                  <UpstreamRequestIdHeaderField platform={props.account.platform}
                    type={props.account.type}
                    modelValue={upstreamRequestIdHeader}
                    onUpdateModelValue={(v: any) => { update({ upstreamRequestIdHeader: v })}} />
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <label className="input-label">{t('admin.accounts.concurrency')}</label>
                      <input className="input"
                        type="number"
                        inputMode="numeric"
                        min="1"
                        step="1"
                        placeholder="1"
                        value={form.concurrency ?? ''}
                        onBlur={($event: any) => { updateForm({ concurrency: normalizePositiveIntOnBlur($event.target.value) })}}
                        onChange={($event: any) => { updateForm({ concurrency: $event.target.value === '' ? '' : Number($event.target.value) })}} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.accounts.loadFactor')}</label>
                      <input className="input"
                        type="number"
                        inputMode="numeric"
                        min="1"
                        step="1"
                        placeholder={String(resolvePositiveIntInput(form.concurrency, 1))}
                        value={form.load_factor ?? ''}
                        onBlur={($event: any) => { updateForm({ load_factor: resolveOptionalPositiveIntInput($event.target.value) })}}
                        onChange={($event: any) => { updateForm({ load_factor: $event.target.value === '' ? '' : Number($event.target.value) })}} />
                      <p className="input-hint">{t('admin.accounts.loadFactorHint')}</p>
                    </div>
                    <div>
                      <label className="input-label">{t('admin.accounts.priority')}</label>
                      <input className="input"
                        type="number"
                        inputMode="numeric"
                        min="1"
                        step="1"
                        placeholder="1"
                        data-tour="account-form-priority"
                        value={form.priority ?? ''}
                        onBlur={($event: any) => { updateForm({ priority: normalizePositiveIntOnBlur($event.target.value) })}}
                        onChange={($event: any) => { updateForm({ priority: $event.target.value === '' ? '' : Number($event.target.value) })}} />
                      <p className="input-hint">{t('admin.accounts.priorityHint')}</p>
                    </div>
                    <div>
                      <label className="input-label">{t('admin.accounts.billingRateMultiplier')}</label>
                      <input className="input disabled:cursor-not-allowed disabled:opacity-60"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.001"
                        placeholder="1"
                        data-testid="account-rate-multiplier"
                        value={form.rate_multiplier ?? ''}
                        onBlur={($event: any) => { updateForm({ rate_multiplier: normalizeNonNegativeNumberOnBlur($event.target.value) })}}
                        onChange={($event: any) => { updateForm({ rate_multiplier: $event.target.value === '' ? '' : Number($event.target.value) })}} />
                      <p className="input-hint">{t('admin.accounts.billingRateMultiplierHint')}</p>
                    </div>
                  </div>
                  <div className="border-t border-[var(--surface-edge)] pt-4">
                    <label className="input-label">{t('admin.accounts.expiresAt')}</label>
                    <DateTimePicker className="input"
                      aria-label={t('admin.accounts.expiresAt')}
                      type="datetime-local"
                      value={expiresAtInput}
                      onChange={(v: any) => { setExpiresAtInput(v)}} />
                    <div className="mt-2 flex gap-2">
                      <button className="btn btn-secondary btn-sm"
                        type="button"
                        onClick={() => updateForm({ expires_at: getAccountExpiryTimestamp(1) })}>{t('payment.oneMonth')}</button>
                      <button className="btn btn-secondary btn-sm"
                        type="button"
                        onClick={() => updateForm({ expires_at: getAccountExpiryTimestamp(12) })}>{t('payment.oneYear')}</button>
                    </div>
                    <p className="input-hint">
                      {t('admin.accounts.expiresAtHint')}
                      {" "}
                      {t('admin.accounts.expiresAtTimezoneHint', { timezone: browserTimeZone })}
                    </p>
                  </div>
                  {props.account?.platform === 'openai' && (props.account?.type === 'oauth' || props.account?.type === 'setup-token' || props.account?.type === 'apikey') ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.openai.oauthPassthrough')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.oauthPassthroughDesc')}</p>
                        </div>
                        <Toggle data-testid="edit-openai-passthrough-toggle"
                          aria-label={t('admin.accounts.openai.oauthPassthrough')}
                          modelValue={openaiPassthroughEnabled}
                          onChange={(v: any) => { update({ openaiPassthroughEnabled: v })}} />
                      </div>
                      {openaiPassthroughEnabled ? <label className="mt-3 flex items-start gap-2">
                          <input className="mt-1 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                            type="checkbox"
                            data-testid="edit-openai-passthrough-model-filter"
                            checked={Boolean(openaiPassthroughModelFilterEnabled)}
                            onChange={($event: any) => { update({ openaiPassthroughModelFilterEnabled: $event.target.checked }) }} />
                          <span className="text-sm">
                            {t('admin.accounts.openai.passthroughModelFilter')}
                            {" "}
                            <span className="mt-1 block text-xs text-gray-500 dark:text-gray-400">{t('admin.accounts.openai.passthroughModelFilterDesc')}</span>
                          </span>
                        </label> : null}
                    </div> : null}
                  {props.account?.platform === 'openai' && !isSparkShadow ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <label className="input-label" htmlFor="edit-openai-account-user-agent">{t('admin.accounts.openai.accountUserAgent')}</label>
                      <input className="input"
                        id="edit-openai-account-user-agent"
                        type="text"
                        maxLength={512}
                        data-testid="edit-openai-account-user-agent"
                        placeholder={t('admin.accounts.openai.accountUserAgentPlaceholder')}
                        value={openaiAccountUserAgent ?? ''}
                        onChange={($event: any) => { update({ openaiAccountUserAgent: $event.target.value })}} />
                      <p className="input-hint">{t('admin.accounts.openai.accountUserAgentDesc')}</p>
                    </div> : null}
                  {props.account ? <CodexCLIEditor account={props.account} active={props.show} disabled={submitting} ref={codexCLIEditor} /> : null}
                  {props.account?.platform === 'openai' && props.account?.type === 'oauth' && !isSparkShadow ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.openai.oauthSessionSharing')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.oauthSessionSharingDesc')}</p>
                        </div>
                        <Toggle modelValue={openaiOAuthSessionSharingEnabled}
                          onChange={(v: any) => { update({ openaiOAuthSessionSharingEnabled: v })}} />
                      </div>
                      {openaiOAuthSessionSharingEnabled ? <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{t('admin.accounts.openai.oauthSessionSharingGroupsHint')}</p> : null}
                    </div> : null}
                  {props.account?.platform === 'openai' && props.account?.type === 'oauth' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.openai.flattenNamespaces')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.flattenNamespacesDesc')}</p>
                        </div>
                        <Toggle data-testid="edit-openai-flatten-namespaces-toggle"
                          modelValue={openaiFlattenNamespacesEnabled}
                          onChange={(v: any) => { update({ openaiFlattenNamespacesEnabled: v })}} />
                      </div>
                    </div> : null}
                  {props.account?.platform === 'openai' && (props.account?.type === 'oauth' || codexCLITaskOnlyEnabled) ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.openai.codexCliTaskOnly')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.codexCliTaskOnlyDesc')}</p>
                          {!codexCLIBridgeEnabled ? <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">{t('admin.accounts.openai.codexCliTaskOnlyNeedsBridge')}</p> : null}
                        </div>
                        <Toggle disabled={!codexCLIBridgeEnabled && !codexCLITaskOnlyEnabled}
                          data-testid="codex-cli-task-only"
                          modelValue={codexCLITaskOnlyEnabled}
                          onChange={(v: any) => { update({ codexCLITaskOnlyEnabled: v })}} />
                      </div>
                    </div> : null}
                  {props.account?.platform === 'openai' && (props.account?.type === 'oauth' || props.account?.type === 'setup-token' || props.account?.type === 'apikey') ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="overflow-hidden rounded-lg border border-sky-100 bg-sky-50/60 shadow-sm dark:border-sky-900/50 dark:bg-sky-950/20">
                        <div className="flex items-start gap-3 px-4 py-3">
                          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md surface-inset text-sky-600 shadow-sm ring-1 ring-sky-100 dark:text-sky-300 dark:ring-sky-900/60"><Icon name="sparkles" size="sm" /></div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="input-label mb-0">{t('admin.accounts.openai.codexImageTool')}</label>
                              <span className={cls("rounded-md px-2 py-0.5 text-[11px] font-medium", codexImageToolBadgeClass)}>{codexImageToolBadgeLabel}</span>
                            </div>
                            <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-300">{t('admin.accounts.openai.codexImageToolDesc')}</p>
                          </div>
                        </div>
                        <div className="border-t border-sky-100 surface-inset p-2 dark:border-sky-900/50">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {codexImageToolOptions.map((option) => (<button className={cls([
                        'group flex min-h-[62px] items-start gap-2 rounded-lg border px-3 py-2 text-left transition-all',
                        codexImageToolMode === option.value
                          ? option.selectedCardClass
                          : 'border-transparent bg-transparent text-slate-600 hover:border-[var(--surface-edge)] hover:surface-hover dark:text-slate-300 dark:hover:border-dark-500 dark:hover:surface-hover'
                      ])}
                                type="button"
                                data-testid={`codex-image-tool-${option.value}`}
                                onClick={() => update({ codexImageToolMode: option.value })}
                                key={option.value}>
                                <span className={cls([
                          'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                          codexImageToolMode === option.value
                            ? option.selectedDotClass
                            : 'border-[var(--surface-edge)] text-transparent group-hover:border-gray-400'
                        ])}><Icon name="check" size="xs" strokeWidth={2} /></span>
                                <span className="min-w-0">
                                  <span className="block text-sm font-medium">{option.label}</span>
                                  <span className="mt-0.5 block text-xs leading-4 text-slate-500 dark:text-slate-400">{option.description}</span>
                                </span>
                              </button>))}
                          </div>
                        </div>
                      </div>
                    </div> : null}
                  {props.account?.platform === 'openai' && (props.account?.type === 'oauth' || props.account?.type === 'setup-token' || props.account?.type === 'apikey') ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.openai.wsMode')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.wsModeDesc')}</p>
                          {openAIWSModeHintKey ? <p className="mt-1 text-xs surface-muted">{t(openAIWSModeHintKey)}</p> : null}
                        </div>
                        <div className="w-52">
                          <Select data-testid="edit-openai-ws-mode-select"
                            options={openAIWSModeOptions}
                            value={openaiResponsesWebSocketV2Mode}
                            onChange={(v: any) => { setOpenaiResponsesWebSocketV2Mode(v)}} />
                        </div>
                      </div>
                    </div> : null}
                  {props.account?.platform === 'openai' && props.account?.type === 'apikey' ? <div className="space-y-4 border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.openai.responsesMode')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.responsesModeDesc')}</p>
                        </div>
                        <div className="w-56">
                          <Select options={openAIResponsesModeOptions}
                            disabled={!openAITextGenerationCapabilityEnabled}
                            data-testid="openai-responses-mode-select"
                            value={openAIResponsesMode}
                            onChange={(v: any) => { update({ openAIResponsesMode: v })}} />
                        </div>
                      </div>
                      {openAITextGenerationCapabilityEnabled ? <div className="rounded-lg surface-inset px-3 py-2 text-xs surface-muted"><span className="font-medium">{t(openAIResponsesStatusKey)}</span></div> : <div className="rounded-lg bg-amber-50/[0.15] px-3 py-2 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
                          data-testid="openai-responses-mode-not-applicable">{t('admin.accounts.openai.responsesModeTextDisabledHint')}</div>}
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.openai.imagesUrlToB64Json')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.imagesUrlToB64JsonDesc')}</p>
                        </div>
                        <Toggle data-testid="openai-images-url-to-b64-json-toggle"
                          modelValue={openAIImagesUrlToB64JsonEnabled}
                          onChange={(v: any) => { update({ openAIImagesUrlToB64JsonEnabled: v })}} />
                      </div>
                      <div>
                        <label className="input-label mb-2 block">{t('admin.accounts.openai.endpointCapabilities')}</label>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {openAIEndpointCapabilityOptions.map((option) => (<label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--surface-edge)] px-3 py-2 text-sm"
                              key={option.value}>
                              <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                                type="checkbox"
                                data-testid={`openai-endpoint-capability-${option.value}`}
                                checked={openAIEndpointCapabilities.includes(option.value)}
                                onChange={($event: any) => toggleOpenAIEndpointCapability(option.value, $event)} />
                              <span className="surface-muted">{option.label}</span>
                            </label>))}
                        </div>
                        <p className="input-hint">{t('admin.accounts.openai.endpointCapabilitiesDesc')}</p>
                      </div>
                    </div> : null}
                  {props.account?.platform === 'openai' ? <div className="space-y-4 border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.openai.imageGenerationEnabled')}</label>
                          <p className="input-hint">{t('admin.accounts.openai.imageGenerationEnabledDesc')}</p>
                        </div>
                        <Toggle aria-label={t('admin.accounts.openai.imageGenerationEnabled')}
                          data-testid="openai-image-generation-toggle"
                          modelValue={openAIImageGenerationEnabled}
                          onChange={(v: any) => { update({ openAIImageGenerationEnabled: v })}} />
                      </div>
                      {openAIImageGenerationEnabled ? <OpenAIImageSizeTiersField modelValue={openAIImageSizeTiers} onUpdateModelValue={(v: any) => { update({ openAIImageSizeTiers: v })}} /> : null}
                    </div> : null}
                  {props.account?.ollama_cloud_usage?.eligible ? <OllamaCloudUsageSettings account={props.account} onUpdated={handleOllamaCloudUsageUpdated} /> : null}
                  {props.account?.platform === 'anthropic' && props.account?.type === 'apikey' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.anthropic.apiKeyPassthrough')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.anthropic.apiKeyPassthroughDesc')}</p>
                        </div>
                        <Toggle modelValue={anthropicPassthroughEnabled} onChange={(v: any) => { update({ anthropicPassthroughEnabled: v })}} />
                      </div>
                    </div> : null}
                  {props.account?.platform === 'anthropic' && props.account?.type === 'apikey' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.anthropic.apiKeyAuthScheme')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.anthropic.apiKeyAuthSchemeDesc')}</p>
                        </div>
                        <Select className="w-52"
                          triggerClass="text-sm"
                          searchable={false}
                          options={[{ value: 'x_api_key', label: t('admin.accounts.anthropic.apiKeyAuthSchemeXApiKey') }, { value: 'authorization_bearer', label: t('admin.accounts.anthropic.apiKeyAuthSchemeBearer') }]}
                          value={anthropicAPIKeyAuthScheme}
                          onChange={(v: any) => { update({ anthropicAPIKeyAuthScheme: v })}} />
                      </div>
                    </div> : null}
                  {(props.account?.platform === 'anthropic' || props.account?.platform === 'openai') && props.account?.type === 'apikey' && webSearchGlobalEnabled ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.anthropic.webSearchEmulation')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.anthropic.webSearchEmulationDesc')}</p>
                        </div>
                        <Select className="w-32 shrink-0"
                          triggerClass="text-sm"
                          searchable={false}
                          options={[{ value: 'default', label: t('admin.accounts.anthropic.webSearchDefault') }, { value: 'enabled', label: t('admin.accounts.anthropic.webSearchEnabled') }, { value: 'disabled', label: t('admin.accounts.anthropic.webSearchDisabled') }]}
                          value={webSearchEmulationMode}
                          onChange={(v: any) => { update({ webSearchEmulationMode: v })}} />
                      </div>
                    </div> : null}
                  {props.account?.platform === 'anthropic' && (props.account?.type === 'apikey' || props.account?.type === 'bedrock') ? <div className="border-t border-[var(--surface-edge)] pt-4 space-y-4">
                      <div className="mb-3">
                        <h3 className="input-label mb-0 text-base font-semibold">{t('admin.accounts.quotaControl.title')}</h3>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaControl.hint')}</p>
                      </div>
                      <QuotaLimitCard totalLimit={editQuotaLimit}
                        dailyLimit={editQuotaDailyLimit}
                        weeklyLimit={editQuotaWeeklyLimit}
                        dailyResetMode={editDailyResetMode}
                        dailyResetHour={editDailyResetHour}
                        weeklyResetMode={editWeeklyResetMode}
                        weeklyResetDay={editWeeklyResetDay}
                        weeklyResetHour={editWeeklyResetHour}
                        resetTimezone={editResetTimezone}
                        quotaNotifyGlobalEnabled={quotaNotifyGlobalEnabled}
                        quotaNotifyDailyEnabled={quotaNotifyState.daily.enabled}
                        quotaNotifyDailyThreshold={quotaNotifyState.daily.threshold}
                        quotaNotifyDailyThresholdType={quotaNotifyState.daily.thresholdType}
                        quotaNotifyWeeklyEnabled={quotaNotifyState.weekly.enabled}
                        quotaNotifyWeeklyThreshold={quotaNotifyState.weekly.threshold}
                        quotaNotifyWeeklyThresholdType={quotaNotifyState.weekly.thresholdType}
                        quotaNotifyTotalEnabled={quotaNotifyState.total.enabled}
                        quotaNotifyTotalThreshold={quotaNotifyState.total.threshold}
                        quotaNotifyTotalThresholdType={quotaNotifyState.total.thresholdType}
                        onUpdateTotalLimit={($event: any) => update({ editQuotaLimit: $event })}
                        onUpdateDailyLimit={($event: any) => update({ editQuotaDailyLimit: $event })}
                        onUpdateWeeklyLimit={($event: any) => update({ editQuotaWeeklyLimit: $event })}
                        onUpdateDailyResetMode={($event: any) => update({ editDailyResetMode: $event })}
                        onUpdateDailyResetHour={($event: any) => update({ editDailyResetHour: $event })}
                        onUpdateWeeklyResetMode={($event: any) => update({ editWeeklyResetMode: $event })}
                        onUpdateWeeklyResetDay={($event: any) => update({ editWeeklyResetDay: $event })}
                        onUpdateWeeklyResetHour={($event: any) => update({ editWeeklyResetHour: $event })}
                        onUpdateResetTimezone={($event: any) => update({ editResetTimezone: $event })}
                        onUpdateQuotaNotifyDailyEnabled={($event: any) => setQuotaNotifyDim('daily', { enabled: $event })}
                        onUpdateQuotaNotifyDailyThreshold={($event: any) => setQuotaNotifyDim('daily', { threshold: $event })}
                        onUpdateQuotaNotifyDailyThresholdType={($event: any) => setQuotaNotifyDim('daily', { thresholdType: $event })}
                        onUpdateQuotaNotifyWeeklyEnabled={($event: any) => setQuotaNotifyDim('weekly', { enabled: $event })}
                        onUpdateQuotaNotifyWeeklyThreshold={($event: any) => setQuotaNotifyDim('weekly', { threshold: $event })}
                        onUpdateQuotaNotifyWeeklyThresholdType={($event: any) => setQuotaNotifyDim('weekly', { thresholdType: $event })}
                        onUpdateQuotaNotifyTotalEnabled={($event: any) => setQuotaNotifyDim('total', { enabled: $event })}
                        onUpdateQuotaNotifyTotalThreshold={($event: any) => setQuotaNotifyDim('total', { threshold: $event })}
                        onUpdateQuotaNotifyTotalThresholdType={($event: any) => setQuotaNotifyDim('total', { thresholdType: $event })} />
                    </div> : supportsAccountQuota(props.account?.type) ? <div className="border-t border-[var(--surface-edge)] pt-4 space-y-4">
                      <div className="mb-3">
                        <h3 className="input-label mb-0 text-base font-semibold">{t('admin.accounts.quotaControl.title')}</h3>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaLimitHint')}</p>
                      </div>
                      <QuotaLimitCard totalLimit={editQuotaLimit}
                        dailyLimit={editQuotaDailyLimit}
                        weeklyLimit={editQuotaWeeklyLimit}
                        dailyResetMode={editDailyResetMode}
                        dailyResetHour={editDailyResetHour}
                        weeklyResetMode={editWeeklyResetMode}
                        weeklyResetDay={editWeeklyResetDay}
                        weeklyResetHour={editWeeklyResetHour}
                        resetTimezone={editResetTimezone}
                        quotaNotifyGlobalEnabled={quotaNotifyGlobalEnabled}
                        quotaNotifyDailyEnabled={quotaNotifyState.daily.enabled}
                        quotaNotifyDailyThreshold={quotaNotifyState.daily.threshold}
                        quotaNotifyDailyThresholdType={quotaNotifyState.daily.thresholdType}
                        quotaNotifyWeeklyEnabled={quotaNotifyState.weekly.enabled}
                        quotaNotifyWeeklyThreshold={quotaNotifyState.weekly.threshold}
                        quotaNotifyWeeklyThresholdType={quotaNotifyState.weekly.thresholdType}
                        quotaNotifyTotalEnabled={quotaNotifyState.total.enabled}
                        quotaNotifyTotalThreshold={quotaNotifyState.total.threshold}
                        quotaNotifyTotalThresholdType={quotaNotifyState.total.thresholdType}
                        onUpdateTotalLimit={($event: any) => update({ editQuotaLimit: $event })}
                        onUpdateDailyLimit={($event: any) => update({ editQuotaDailyLimit: $event })}
                        onUpdateWeeklyLimit={($event: any) => update({ editQuotaWeeklyLimit: $event })}
                        onUpdateDailyResetMode={($event: any) => update({ editDailyResetMode: $event })}
                        onUpdateDailyResetHour={($event: any) => update({ editDailyResetHour: $event })}
                        onUpdateWeeklyResetMode={($event: any) => update({ editWeeklyResetMode: $event })}
                        onUpdateWeeklyResetDay={($event: any) => update({ editWeeklyResetDay: $event })}
                        onUpdateWeeklyResetHour={($event: any) => update({ editWeeklyResetHour: $event })}
                        onUpdateResetTimezone={($event: any) => update({ editResetTimezone: $event })}
                        onUpdateQuotaNotifyDailyEnabled={($event: any) => setQuotaNotifyDim('daily', { enabled: $event })}
                        onUpdateQuotaNotifyDailyThreshold={($event: any) => setQuotaNotifyDim('daily', { threshold: $event })}
                        onUpdateQuotaNotifyDailyThresholdType={($event: any) => setQuotaNotifyDim('daily', { thresholdType: $event })}
                        onUpdateQuotaNotifyWeeklyEnabled={($event: any) => setQuotaNotifyDim('weekly', { enabled: $event })}
                        onUpdateQuotaNotifyWeeklyThreshold={($event: any) => setQuotaNotifyDim('weekly', { threshold: $event })}
                        onUpdateQuotaNotifyWeeklyThresholdType={($event: any) => setQuotaNotifyDim('weekly', { thresholdType: $event })}
                        onUpdateQuotaNotifyTotalEnabled={($event: any) => setQuotaNotifyDim('total', { enabled: $event })}
                        onUpdateQuotaNotifyTotalThreshold={($event: any) => setQuotaNotifyDim('total', { threshold: $event })}
                        onUpdateQuotaNotifyTotalThresholdType={($event: any) => setQuotaNotifyDim('total', { thresholdType: $event })} />
                    </div> : null}
                  {props.account?.platform === 'openai' && !isSparkShadow && !hideAccountLongContextBilling && (props.account?.type === 'oauth' || props.account?.type === 'setup-token' || props.account?.type === 'apikey') ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.openai.longContextBilling')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.longContextBillingDesc')}</p>
                        </div>
                        <Toggle data-testid="openai-long-context-billing-toggle"
                          modelValue={openAILongContextBillingEnabled}
                          onChange={(v: any) => { update({ openAILongContextBillingEnabled: v })}} />
                      </div>
                    </div> : null}
                  {props.account?.platform === 'openai' && props.account?.type === 'apikey' ? <div className="border-t border-gray-200 pt-4 dark:border-dark-600">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <label className="input-label mb-0" id="edit-openai-ignore-default-service-tier-downgrade-label">{t('admin.accounts.openai.ignoreDefaultServiceTierDowngrade')}</label>
                          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t('admin.accounts.openai.ignoreDefaultServiceTierDowngradeDesc')}</p>
                        </div>
                        <button className={cls([
                    'relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden focus:ring-2 focus:ring-primary-500 focus:ring-offset-2',
                    'disabled:cursor-not-allowed disabled:opacity-50',
                    ignoreDefaultTierDowngrade ? 'bg-primary-600' : 'bg-gray-200 dark:bg-dark-600'
                  ])}
                          type="button"
                          data-testid="openai-ignore-default-service-tier-downgrade-toggle"
                          role="switch"
                          aria-labelledby="edit-openai-ignore-default-service-tier-downgrade-label"
                          disabled={!isCustomOpenAIBaseUrl(editBaseUrl)}
                          aria-checked={ignoreDefaultTierDowngrade}
                          onClick={() => update({ openAIIgnoreDefaultServiceTierDowngradeEnabled: !openAIIgnoreDefaultServiceTierDowngradeEnabled })}>
                          <span className={cls([
                      'pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out',
                      ignoreDefaultTierDowngrade ? 'translate-x-5' : 'translate-x-0'
                    ])}></span>
                        </button>
                      </div>
                      {isCustomOpenAIBaseUrl(editBaseUrl) && !openAIIgnoreDefaultServiceTierDowngradeEnabled ? <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
                          data-testid="openai-ignore-default-service-tier-downgrade-custom-base-url-hint">{t('admin.accounts.openai.ignoreDefaultServiceTierDowngradeCustomBaseUrlHint')}</p> : null}
                    </div> : null}
                  {props.account?.platform === 'openai' && (props.account?.type === 'oauth' || props.account?.type === 'setup-token') ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.openai.codexCLIOnly')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.codexCLIOnlyDesc')}</p>
                        </div>
                        <Toggle modelValue={codexCLIOnlyEnabled} onChange={(v: any) => { update({ codexCLIOnlyEnabled: v })}} />
                      </div>
                    </div> : null}
                  {props.account?.platform === 'openai' && props.account?.type === 'oauth' && !isSparkShadow ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <label className="input-label mb-0">{t('admin.accounts.openai.codexFingerprintMode')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.codexFingerprintModeDesc')}</p>
                        </div>
                        <div className="w-52 shrink-0">
                          <Select data-testid="edit-codex-fingerprint-mode-select"
                            options={codexFingerprintModeOptions}
                            value={codexFingerprintMode}
                            onChange={(v: any) => { update({ codexFingerprintMode: v })}} />
                        </div>
                      </div>
                    </div> : null}
                  {props.account?.platform === 'openai' && props.account?.type === 'oauth' && !isSparkShadow ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="space-y-2">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.openai.codexEnvironmentTimezone')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.codexEnvironmentTimezoneDesc')}</p>
                        </div>
                        <Select data-testid="edit-codex-environment-timezone-input"
                          options={codexTimezoneOptions}
                          searchable
                          value={codexEnvironmentTimezone}
                          onChange={(v: any) => { update({ codexEnvironmentTimezone: v })}} />
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.openai.codexEgressCountry')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.codexEgressCountryDesc')}</p>
                        </div>
                        <Select data-testid="edit-codex-egress-country-input"
                          options={codexEgressCountryOptions}
                          searchable
                          value={codexEgressCountry}
                          onChange={(v: any) => { update({ codexEgressCountry: v })}} />
                      </div>
                    </div> : null}
                  {props.account?.platform === 'openai' && props.account?.type === 'oauth' && !isSparkShadow ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <label className="input-label mb-0">{t('admin.accounts.openai.planType')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.planTypeDesc')}</p>
                        </div>
                        <div className="w-44 shrink-0">
                          <Select options={planTypeOptions} value={editPlanType} onChange={(v: any) => { update({ editPlanType: v })}} />
                        </div>
                      </div>
                    </div> : null}
                  {props.account?.platform === 'openai' && (props.account?.type === 'oauth' || props.account?.type === 'setup-token' || props.account?.type === 'apikey') ? <div className="border-t border-[var(--surface-edge)] pt-4 space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.openai.compactMode')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.compactModeDesc')}</p>
                        </div>
                        <div className="w-44">
                          <Select options={openAICompactModeOptions}
                            value={openAICompactMode}
                            onChange={(v: any) => { update({ openAICompactMode: v })}} />
                        </div>
                      </div>
                      <div className="rounded-lg surface-inset px-3 py-2 text-xs surface-muted">
                        <span className="font-medium">{t(openAICompactStatusKey)}</span>
                        {props.account?.extra?.openai_compact_checked_at ? <span className="ml-2 surface-muted">
                            {t('admin.accounts.openai.compactLastChecked')}
                            {": "}
                            {formatDateTime(new Date(String(props.account.extra.openai_compact_checked_at)))}
                          </span> : null}
                      </div>
                      <div>
                        <label className="input-label">{t('admin.accounts.openai.compactModelMapping')}</label>
                        <p className="input-hint">{t('admin.accounts.openai.compactModelMappingDesc')}</p>
                        {openAICompactModelMappings.length > 0 ? <div className="mb-3 space-y-2">
                            {openAICompactModelMappings.map((mapping, index) => (<div className="flex items-center gap-2" key={getOpenAICompactModelMappingKey(mapping)}>
                                <input className="input flex-1"
                                  type="text"
                                  placeholder={t('admin.accounts.fromModel')}
                                  value={mapping.from ?? ''}
                                  onChange={($event: any) => { mapping.from = $event.target.value; update({ openAICompactModelMappings: [...stateRef.current.openAICompactModelMappings] }) }} />
                                <span className="surface-muted">→</span>
                                <input className="input flex-1"
                                  type="text"
                                  placeholder={t('admin.accounts.toModel')}
                                  value={mapping.to ?? ''}
                                  onChange={($event: any) => { mapping.to = $event.target.value; update({ openAICompactModelMappings: [...stateRef.current.openAICompactModelMappings] }) }} />
                                <button className="text-red-500 hover:text-red-700 surface-control"
                                  type="button"
                                  onClick={() => removeOpenAICompactModelMapping(index)}><Icon name="trash" size="sm" /></button>
                              </div>))}
                          </div> : null}
                        <button className="btn btn-secondary text-sm" type="button" onClick={addOpenAICompactModelMapping}>{" + "}{t('admin.accounts.addMapping')}</button>
                      </div>
                    </div> : null}
                  <div>
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.autoPauseOnExpired')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.autoPauseOnExpiredDesc')}</p>
                      </div>
                      <Toggle modelValue={autoPauseOnExpired} onChange={(v: any) => { update({ autoPauseOnExpired: v })}} />
                    </div>
                  </div>
                  {props.account?.platform === 'openai' ? <div className="border-t border-[var(--surface-edge)] pt-4 space-y-4">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="input-label mb-0">{t('admin.accounts.autoPause5hDisabled')}</label>
                          <Toggle data-testid="auto-pause-5h-disabled"
                            modelValue={autoPause5hDisabled}
                            onChange={(v: any) => { update({ autoPause5hDisabled: v })}} />
                        </div>
                        <p className="input-hint">{t('admin.accounts.autoPauseDisabledHint')}</p>
                      </div>
                      <div>
                        <label className="input-label">{t('admin.accounts.autoPause5hThreshold')}</label>
                        <input className="input"
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          disabled={autoPause5hDisabled}
                          data-testid="auto-pause-5h-threshold"
                          value={autoPause5hThreshold ?? ''}
                          onChange={($event: any) => { update({ autoPause5hThreshold: Number($event.target.value) })}} />
                        <p className="input-hint">{t('admin.accounts.autoPauseThresholdHint')}</p>
                      </div>
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="input-label mb-0">{t('admin.accounts.autoPause7dDisabled')}</label>
                          <Toggle data-testid="auto-pause-7d-disabled"
                            modelValue={autoPause7dDisabled}
                            onChange={(v: any) => { update({ autoPause7dDisabled: v })}} />
                        </div>
                        <p className="input-hint">{t('admin.accounts.autoPauseDisabledHint')}</p>
                      </div>
                      <div>
                        <label className="input-label">{t('admin.accounts.autoPause7dThreshold')}</label>
                        <input className="input"
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          disabled={autoPause7dDisabled}
                          data-testid="auto-pause-7d-threshold"
                          value={autoPause7dThreshold ?? ''}
                          onChange={($event: any) => { update({ autoPause7dThreshold: Number($event.target.value) })}} />
                        <p className="input-hint">{t('admin.accounts.autoPauseThresholdHint')}</p>
                      </div>
                    </div> : null}
                  {props.account?.platform === 'openai' && props.account?.type === 'oauth' && !isSparkShadow ? <div className="space-y-4 border-t border-[var(--surface-edge)] pt-4" data-testid="auto-reset-credit-settings">
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <label className="input-label mb-0">{t('admin.accounts.autoResetCredit.title')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.autoResetCredit.hint')}</p>
                        </div>
                        <Toggle data-testid="auto-reset-credit-enabled"
                          modelValue={autoResetCreditEnabled}
                          onChange={(v: any) => { update({ autoResetCreditEnabled: v })}} />
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <label className="mb-2 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                            <input className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500 dark:border-dark-500"
                              type="checkbox"
                              disabled={!autoResetCreditEnabled}
                              data-testid="auto-reset-credit-5h-condition"
                              checked={Boolean(autoResetCredit5hSelected)}
                              onChange={($event: any) => { update({ autoResetCredit5hSelected: $event.target.checked }) }} />
                            {" "}
                            {t('admin.accounts.autoResetCredit.condition5h')}
                          </label>
                          <label className="input-label">{t('admin.accounts.autoResetCredit.threshold5h')}</label>
                          <input className="input"
                            type="number"
                            min="0.1"
                            max="100"
                            step="0.1"
                            disabled={!autoResetCreditEnabled || !autoResetCredit5hSelected}
                            data-testid="auto-reset-credit-5h-threshold"
                            value={autoResetCredit5hThreshold ?? ''}
                            onChange={($event: any) => { update({ autoResetCredit5hThreshold: Number($event.target.value) })}} />
                        </div>
                        <div>
                          <label className="mb-2 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                            <input className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500 dark:border-dark-500"
                              type="checkbox"
                              disabled={!autoResetCreditEnabled}
                              data-testid="auto-reset-credit-7d-condition"
                              checked={Boolean(autoResetCredit7dSelected)}
                              onChange={($event: any) => { update({ autoResetCredit7dSelected: $event.target.checked }) }} />
                            {" "}
                            {t('admin.accounts.autoResetCredit.condition7d')}
                          </label>
                          <label className="input-label">{t('admin.accounts.autoResetCredit.threshold7d')}</label>
                          <input className="input"
                            type="number"
                            min="0.1"
                            max="100"
                            step="0.1"
                            disabled={!autoResetCreditEnabled || !autoResetCredit7dSelected}
                            data-testid="auto-reset-credit-7d-threshold"
                            value={autoResetCredit7dThreshold ?? ''}
                            onChange={($event: any) => { update({ autoResetCredit7dThreshold: Number($event.target.value) })}} />
                        </div>
                      </div>
                      <p className="input-hint">{t('admin.accounts.autoResetCredit.thresholdHint')}</p>
                    </div> : null}
                  {props.account?.platform === 'anthropic' && (props.account?.type === 'oauth' || props.account?.type === 'setup-token') ? <div className="border-t border-[var(--surface-edge)] pt-4 space-y-4">
                      <div className="mb-3">
                        <h3 className="input-label mb-0 text-base font-semibold">{t('admin.accounts.quotaControl.title')}</h3>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaControl.hint')}</p>
                      </div>
                      <div className="rounded-lg border border-[var(--surface-edge)] p-4">
                        <div className="mb-3 flex items-center justify-between">
                          <div>
                            <label className="input-label mb-0">{t('admin.accounts.quotaControl.windowCost.label')}</label>
                            <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaControl.windowCost.hint')}</p>
                          </div>
                          <Toggle modelValue={windowCostEnabled} onChange={(v: any) => { update({ windowCostEnabled: v })}} />
                        </div>
                        {windowCostEnabled ? <div className="grid grid-cols-2 gap-4">
                            <div>
                              <label className="input-label">{t('admin.accounts.quotaControl.windowCost.limit')}</label>
                              <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 surface-muted">$</span>
                                <input className="input pl-7"
                                  type="number"
                                  min="0"
                                  step="1"
                                  placeholder={t('admin.accounts.quotaControl.windowCost.limitPlaceholder')}
                                  value={windowCostLimit ?? ''}
                                  onChange={($event: any) => { update({ windowCostLimit: Number($event.target.value) })}} />
                              </div>
                              <p className="input-hint">{t('admin.accounts.quotaControl.windowCost.limitHint')}</p>
                            </div>
                            <div>
                              <label className="input-label">{t('admin.accounts.quotaControl.windowCost.stickyReserve')}</label>
                              <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 surface-muted">$</span>
                                <input className="input pl-7"
                                  type="number"
                                  min="0"
                                  step="1"
                                  placeholder={t('admin.accounts.quotaControl.windowCost.stickyReservePlaceholder')}
                                  value={windowCostStickyReserve ?? ''}
                                  onChange={($event: any) => { update({ windowCostStickyReserve: Number($event.target.value) })}} />
                              </div>
                              <p className="input-hint">{t('admin.accounts.quotaControl.windowCost.stickyReserveHint')}</p>
                            </div>
                          </div> : null}
                      </div>
                      <div className="rounded-lg border border-[var(--surface-edge)] p-4">
                        <div className="mb-3 flex items-center justify-between">
                          <div>
                            <label className="input-label mb-0">{t('admin.accounts.quotaControl.sessionLimit.label')}</label>
                            <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaControl.sessionLimit.hint')}</p>
                          </div>
                          <Toggle modelValue={sessionLimitEnabled} onChange={(v: any) => { update({ sessionLimitEnabled: v })}} />
                        </div>
                        {sessionLimitEnabled ? <div className="grid grid-cols-2 gap-4">
                            <div>
                              <label className="input-label">{t('admin.accounts.quotaControl.sessionLimit.maxSessions')}</label>
                              <input className="input"
                                type="number"
                                min="1"
                                step="1"
                                placeholder={t('admin.accounts.quotaControl.sessionLimit.maxSessionsPlaceholder')}
                                value={maxSessions ?? ''}
                                onChange={($event: any) => { update({ maxSessions: Number($event.target.value) })}} />
                              <p className="input-hint">{t('admin.accounts.quotaControl.sessionLimit.maxSessionsHint')}</p>
                            </div>
                            <div>
                              <label className="input-label">{t('admin.accounts.quotaControl.sessionLimit.idleTimeout')}</label>
                              <div className="relative">
                                <input className="input pr-12"
                                  type="number"
                                  min="1"
                                  step="1"
                                  placeholder={t('admin.accounts.quotaControl.sessionLimit.idleTimeoutPlaceholder')}
                                  value={sessionIdleTimeout ?? ''}
                                  onChange={($event: any) => { update({ sessionIdleTimeout: Number($event.target.value) })}} />
                                <span className="absolute right-3 top-1/2 -translate-y-1/2 surface-muted">{t('common.minutes')}</span>
                              </div>
                              <p className="input-hint">{t('admin.accounts.quotaControl.sessionLimit.idleTimeoutHint')}</p>
                            </div>
                          </div> : null}
                      </div>
                      <div className="rounded-lg border border-[var(--surface-edge)] p-4">
                        <div className="mb-3 flex items-center justify-between">
                          <div>
                            <label className="input-label mb-0">{t('admin.accounts.quotaControl.rpmLimit.label')}</label>
                            <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaControl.rpmLimit.hint')}</p>
                          </div>
                          <Toggle modelValue={rpmLimitEnabled} onChange={(v: any) => { update({ rpmLimitEnabled: v })}} />
                        </div>
                        {rpmLimitEnabled ? <div className="space-y-4">
                            <div>
                              <label className="input-label">{t('admin.accounts.quotaControl.rpmLimit.baseRpm')}</label>
                              <input className="input"
                                type="number"
                                min="1"
                                max="1000"
                                step="1"
                                placeholder={t('admin.accounts.quotaControl.rpmLimit.baseRpmPlaceholder')}
                                value={baseRpm ?? ''}
                                onChange={($event: any) => { update({ baseRpm: Number($event.target.value) })}} />
                              <p className="input-hint">{t('admin.accounts.quotaControl.rpmLimit.baseRpmHint')}</p>
                            </div>
                            <div>
                              <label className="input-label">{t('admin.accounts.quotaControl.rpmLimit.strategy')}</label>
                              <div className="flex gap-2">
                                <button className={cls([
                          'flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-all',
                          rpmStrategy === 'tiered'
                            ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                            : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:bg-dark-500'
                        ])}
                                  type="button"
                                  onClick={() => update({ rpmStrategy: 'tiered' })}>
                                  <div className="text-center">
                                    <div>{t('admin.accounts.quotaControl.rpmLimit.strategyTiered')}</div>
                                    <div className="mt-0.5 text-[10px] opacity-70">{t('admin.accounts.quotaControl.rpmLimit.strategyTieredHint')}</div>
                                  </div>
                                </button>
                                <button className={cls([
                          'flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-all',
                          rpmStrategy === 'sticky_exempt'
                            ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                            : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:bg-dark-500'
                        ])}
                                  type="button"
                                  onClick={() => update({ rpmStrategy: 'sticky_exempt' })}>
                                  <div className="text-center">
                                    <div>{t('admin.accounts.quotaControl.rpmLimit.strategyStickyExempt')}</div>
                                    <div className="mt-0.5 text-[10px] opacity-70">{t('admin.accounts.quotaControl.rpmLimit.strategyStickyExemptHint')}</div>
                                  </div>
                                </button>
                              </div>
                            </div>
                            {rpmStrategy === 'tiered' ? <div>
                                <label className="input-label">{t('admin.accounts.quotaControl.rpmLimit.stickyBuffer')}</label>
                                <input className="input"
                                  type="number"
                                  min="1"
                                  step="1"
                                  placeholder={t('admin.accounts.quotaControl.rpmLimit.stickyBufferPlaceholder')}
                                  value={rpmStickyBuffer ?? ''}
                                  onChange={($event: any) => { update({ rpmStickyBuffer: Number($event.target.value) })}} />
                                <p className="input-hint">{t('admin.accounts.quotaControl.rpmLimit.stickyBufferHint')}</p>
                              </div> : null}
                          </div> : null}
                        <div className="mt-4">
                          <label className="input-label">{t('admin.accounts.quotaControl.rpmLimit.userMsgQueue')}</label>
                          <p className="mt-1 text-xs mb-2 surface-muted">{t('admin.accounts.quotaControl.rpmLimit.userMsgQueueHint')}</p>
                          <div className="flex space-x-2">
                            {umqModeOptions.map((opt) => (<button className={cls([
                        'px-3 py-1.5 text-sm rounded-md border transition-colors',
                        userMsgQueueMode === opt.value
                          ? 'bg-primary-600 text-white border-primary-600'
                          : 'surface-inset surface-muted border-[var(--surface-edge)] hover:surface-hover dark:hover:surface-hover'
                      ])}
                                type="button"
                                onClick={() => update({ userMsgQueueMode: opt.value })}
                                key={opt.value}>{opt.label}</button>))}
                          </div>
                        </div>
                      </div>
                      <div className="rounded-lg border border-[var(--surface-edge)] p-4">
                        <div className="flex items-center justify-between">
                          <div>
                            <label className="input-label mb-0">{t('admin.accounts.quotaControl.sessionIdMasking.label')}</label>
                            <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaControl.sessionIdMasking.hint')}</p>
                          </div>
                          <Toggle modelValue={sessionIdMaskingEnabled} onChange={(v: any) => { update({ sessionIdMaskingEnabled: v })}} />
                        </div>
                      </div>
                      <div className="rounded-lg border border-[var(--surface-edge)] p-4">
                        <div className="flex items-center justify-between">
                          <div>
                            <label className="input-label mb-0">{t('admin.accounts.quotaControl.cacheTTLOverride.label')}</label>
                            <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaControl.cacheTTLOverride.hint')}</p>
                          </div>
                          <Toggle modelValue={cacheTTLOverrideEnabled} onChange={(v: any) => { update({ cacheTTLOverrideEnabled: v })}} />
                        </div>
                        {cacheTTLOverrideEnabled ? <div className="mt-3">
                            <label className="input-label text-xs">{t('admin.accounts.quotaControl.cacheTTLOverride.target')}</label>
                            <Select className="mt-1"
                              searchable={false}
                              options={[{ value: '5m', label: '5m' }, { value: '1h', label: '1h' }]}
                              value={cacheTTLOverrideTarget}
                              onChange={(v: any) => { update({ cacheTTLOverrideTarget: v })}} />
                            <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaControl.cacheTTLOverride.targetHint')}</p>
                          </div> : null}
                      </div>
                      <div className="rounded-lg border border-[var(--surface-edge)] p-4">
                        <div className="flex items-center justify-between">
                          <div>
                            <label className="input-label mb-0">{t('admin.accounts.quotaControl.customBaseUrl.label')}</label>
                            <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaControl.customBaseUrl.hint')}</p>
                          </div>
                          <Toggle modelValue={customBaseUrlEnabled} onChange={(v: any) => { update({ customBaseUrlEnabled: v })}} />
                        </div>
                        {customBaseUrlEnabled ? <div className="mt-3">
                            <input className="input"
                              type="text"
                              placeholder={t('admin.accounts.quotaControl.customBaseUrl.urlHint')}
                              value={customBaseUrl ?? ''}
                              onChange={($event: any) => { update({ customBaseUrl: $event.target.value })}} />
                          </div> : null}
                      </div>
                    </div> : null}
                  {tlsFingerprintEligible ? <div className="border-t border-[var(--surface-edge)] pt-4" data-testid="edit-tls-fingerprint">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.quotaControl.tlsFingerprint.label')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaControl.tlsFingerprint.hint')}</p>
                        </div>
                        <Toggle data-testid="edit-tls-fingerprint-toggle"
                          modelValue={tlsFingerprintEnabled}
                          onChange={(v: any) => { update({ tlsFingerprintEnabled: v })}} />
                      </div>
                      {tlsFingerprintEnabled ? <div className="mt-3">
                          <Select searchable={false}
                            options={tlsFingerprintProfileOptions}
                            value={tlsFingerprintProfileId}
                            onChange={(v: any) => { update({ tlsFingerprintProfileId: v })}} />
                        </div> : null}
                    </div> : null}
                  <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div>
                      <label className="input-label">{t('common.status')}</label>
                      <Select options={statusOptions} value={form.status} onChange={(v: any) => { updateForm({ status: v })}} />
                    </div>
                    {props.account?.platform === 'antigravity' ? <div className="flex items-center gap-2">
                        <label className="flex cursor-not-allowed items-center gap-2 opacity-60">
                          <input className="h-4 w-4 cursor-not-allowed rounded border-[var(--surface-edge)] text-primary-500 focus:ring-primary-500"
                            type="checkbox"
                            disabled
                            checked={Boolean(mixedScheduling)}
                            onChange={($event: any) => { update({ mixedScheduling: $event.target.checked }) }} />
                          <span className="text-sm font-medium surface-muted">{t('admin.accounts.mixedScheduling')}</span>
                        </label>
                        <HelpTooltip content={t('admin.accounts.mixedSchedulingTooltip')} widthClass="w-72" />
                      </div> : null}
                    {props.account?.platform === 'antigravity' ? <div className="mt-3 flex items-center gap-2">
                        <label className="flex cursor-pointer items-center gap-2">
                          <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-500 focus:ring-primary-500"
                            type="checkbox"
                            checked={Boolean(allowOverages)}
                            onChange={($event: any) => { update({ allowOverages: $event.target.checked }) }} />
                          <span className="text-sm font-medium surface-muted">{t('admin.accounts.allowOverages')}</span>
                        </label>
                        <HelpTooltip content={t('admin.accounts.allowOveragesTooltip')} widthClass="w-72" />
                      </div> : null}
                  </div>
                  <GroupSelector groups={selectableGroups}
                    platform={props.account?.platform}
                    mixedScheduling={mixedScheduling}
                    value={form.group_ids}
                    onChange={(v: any) => { updateForm({ group_ids: v })}} />
                </form> : null}
            </BaseDialog>
      <ConfirmDialog open={showMixedChannelWarning}
              title={t('admin.accounts.mixedChannelWarningTitle')}
              message={mixedChannelWarningMessageText}
              confirmText={t('common.confirm')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={handleMixedChannelConfirm}
              onClose={handleMixedChannelCancel} />
    </>
  )
}
