/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */
import { cls, sty } from '@/utils/classNames'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/stores/app'
import { Fragment, useEffect, useRef, useState } from 'react'
import OutboundIdentityEditor from './OutboundIdentityEditor'
import CodexCLICreateSettings from './CodexCLICreateSettings'
import type { IdentitySelection } from '@/api/admin/outboundIdentity'
import {
  claudeModels,
  getPresetMappingsByPlatform,
  getModelsByPlatform,
  commonErrorCodes,
  buildModelMappingObject,
  fetchAntigravityDefaultMappings,
  isValidWildcardPattern
} from '@/hooks/useModelWhitelist'
import { adminAPI } from '@/api/admin'
import { useQuotaNotifyState } from '@/lib/quotaNotifyState'
import {
  useAccountOAuth,
  type AddMethod,
  type AuthInputMethod
} from '@/lib/accountOAuth'
import { useOpenAIOAuth, type OpenAITokenInfo } from '@/lib/accountOAuth'
import { useGeminiOAuth } from '@/lib/accountOAuth'
import { useAntigravityOAuth } from '@/lib/accountOAuth'
import { useGrokOAuth } from '@/lib/accountOAuth'
import type {
  Proxy,
  AdminGroup,
  AccountPlatform,
  AccountType,
  CheckMixedChannelResponse,
  CreateAccountRequest,
  CodexSessionImportMessage,
  OpenAICompactMode,
  OpenAIResponsesMode,
  OpenAIEndpointCapability,
  TempUnschedulableScope
} from '@/types'
import StepFunUsageSettings from './StepFunUsageSettings'
import { getTimezoneOptions } from '@/utils/timezones'
import { getCountryOptions } from '@/utils/countries'
import UpstreamRequestIdHeaderField from '@/components/account/UpstreamRequestIdHeaderField'
import OpenAIImageSizeTiersField from '@/components/account/OpenAIImageSizeTiersField'
import {
  OPENAI_IMAGE_SIZE_TIERS,
  applyOpenAIImageSizeTiersToExtra,
  type OpenAIImageSizeTier
} from '@/components/account/openaiImageSizeTiers'
import QuotaLimitCard from '@/components/account/QuotaLimitCard'
import GrokBaseUrlPresets from '@/components/account/GrokBaseUrlPresets'
import CnBaseUrlPresets from '@/components/account/CnBaseUrlPresets'
import { applyExplicitCacheUpstreamCredentials, isOfficialGeminiBaseUrl } from '@/utils/geminiExplicitCache'
import OpenCodeGoProtocolRulesEditor from '@/components/account/OpenCodeGoProtocolRulesEditor'
import HeaderOverrideEditor from '@/components/account/HeaderOverrideEditor'
import { allSelectedGroupsEnableLongContextPricing } from '@/components/account/longContextBilling'
import {
  OPENAI_IGNORE_DEFAULT_SERVICE_TIER_DOWNGRADE_EXTRA_KEY,
  isCustomOpenAIBaseUrl
} from '@/components/account/openaiServiceTierBilling'
import {
  applyAntigravityProjectID,
  applyHeaderOverride,
  applyInterceptWarmup,
  applyOpenCodeGoProtocolRules,
  cloneOpenCodeGoProtocolRules,
  cnSupportsNativeResponses,
  defaultCNAdaptiveBaseUrls,
  defaultCNBaseUrl,
  defaultOpenCodeProtocolRules,
  defaultProviderProtocolRules,
  isCNProviderPlatform,
  isHeaderOverrideCapable,
  isMultiProtocolApiKeyPlatform,
  isStepFunPlanCNBase,
  stepFunUsageQueryMode,
  parseOllamaMonthlyCreditUsd,
  providerAccountModes,
  providerModeLabel,
  providerNativeProtocols,
  providerRoutesByModel,
  resolveProviderAccountMode,
  validateHeaderOverrideRows,
  type CnAccountMode,
  type CnApiProtocol,
  type CnNativeApiProtocol,
  type CnProviderPlatform,
  type HeaderOverrideRow,
  type OllamaCloudAccountMode,
  type OpenCodeAccountMode,
  type OpenCodeGoProtocolRule
} from '@/components/account/credentialsBuilder'
import { listPlatforms } from '@/constants/platformCatalog'
import {
  formatDateTimeLocalInput,
  getBrowserTimeZone,
  parseDateTimeLocalInput
} from '@/utils/format'
import { createStableObjectKeyResolver } from '@/utils/stableObjectKey'
import { supportsAccountQuota } from '@/utils/accountQuota'
import { getAccountExpiryTimestamp } from '@/components/account/accountExpiry'
import { VERTEX_LOCATION_OPTIONS } from '@/constants/account'
import {
  OPENAI_WS_MODE_CTX_POOL,
  OPENAI_WS_MODE_OFF,
  OPENAI_WS_MODE_PASSTHROUGH,
  OPENAI_WS_MODE_HTTP_BRIDGE,
  isOpenAIWSModeEnabled,
  resolveOpenAIWSModeHintKey,
  type OpenAIWSMode
} from '@/utils/openaiWsMode'
import {
  normalizeNonNegativeNumberOnBlur,
  normalizePositiveIntOnBlur,
  resolveNonNegativeNumberInput,
  resolveOptionalPositiveIntInput,
  resolvePositiveIntInput,
  type NumericInputValue
} from '@/utils/numberInput'
import OAuthAuthorizationFlow from './OAuthAuthorizationFlow'
import CNOAuthPanel from './CNOAuthPanel'
import { isCNOAuthPlatform } from '@/api/admin/cnOAuth'
import ZhipuLinkPanel from './ZhipuLinkPanel'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import { Icon } from '@/components/common/Icon'
import { PlatformIcon } from '@/components/common/PlatformIcon'
import { HelpTooltip } from '@/components/common/HelpTooltip'
import { Select } from '@/components/common/Select'
import ModelWhitelistSelector from '@/components/account/ModelWhitelistSelector'
import { Toggle } from '@/components/common/Toggle'
import ProxySelector from '@/components/common/ProxySelector'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import { GroupSelector } from '@/components/common/GroupSelector'
import { ConfirmDialog } from '@/components/common/overlay'

interface OAuthFlowExposed {
  authCode: string
  oauthState: string
  projectId: string
  sessionKey: string
  refreshToken: string
  sessionToken: string
  codexSession: string
  codexPAT: string
  ssoCookie: string
  inputMethod: AuthInputMethod
  reset: () => void
}

interface CodexCLICreateSettingsHandle {
  prepareCreate(): { enabled: boolean; config_toml: string } | null
}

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

type CodexFingerprintMode = 'off' | 'device' | 'session' | 'full'

type AnthropicAPIKeyAuthScheme = 'x_api_key' | 'authorization_bearer'

interface Props {
  show: boolean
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
    codexCLIBridgeEnabled: false,
    codexCLITaskOnlyEnabled: false,
    codexCLIConfigTOML: '',
    codexCLIDraftTouched: false,
    oauthInputMethod: ('manual') as unknown as AuthInputMethod,
    oauthAuthCodeVersion: 0,
    openaiDeviceCode: (null) as unknown as {
      session_id: string
      user_code: string
      verification_url: string
      interval_seconds: number
    } | null,
    openaiDeviceCodePolling: false,
    step: 1,
    submitting: false,
    accountCategory: ('oauth-based') as unknown as 'oauth-based' | 'apikey' | 'bedrock' | 'service_account',
    addMethod: ('oauth') as unknown as AddMethod,
    apiKeyBaseUrl: 'https://api.anthropic.com',
    stepFunUsageQuery: ('') as unknown as ReturnType<typeof stepFunUsageQueryMode>,
    apiKeyValue: '',
    stepFunOAuthSession: (undefined) as unknown as string | undefined,
    accountMode: ('payg') as unknown as string,
    openCodeAccountMode: ('zen') as unknown as OpenCodeAccountMode,
    ollamaAccountMode: ('ollama_legacy') as unknown as OllamaCloudAccountMode,
    ollamaMonthlyCreditUsdInput: '60',
    apiProtocol: ('adaptive') as unknown as CnApiProtocol,
    openCodeGoProtocolRules: (cloneOpenCodeGoProtocolRules(defaultOpenCodeProtocolRules('zen'))) as unknown as OpenCodeGoProtocolRule[],
    zhipuOrganization: '',
    zhipuProject: '',
    adaptiveBaseUrls: ({
      chat_completions: '',
      anthropic: '',
      responses: ''
    }) as unknown as Record<CnNativeApiProtocol, string>,
    editQuotaLimit: (null) as unknown as number | null,
    editQuotaDailyLimit: (null) as unknown as number | null,
    editQuotaWeeklyLimit: (null) as unknown as number | null,
    editDailyResetMode: (null) as unknown as 'rolling' | 'fixed' | null,
    editDailyResetHour: (null) as unknown as number | null,
    editWeeklyResetMode: (null) as unknown as 'rolling' | 'fixed' | null,
    editWeeklyResetDay: (null) as unknown as number | null,
    editWeeklyResetHour: (null) as unknown as number | null,
    editResetTimezone: (null) as unknown as string | null,
    modelMappings: ([]) as unknown as ModelMapping[],
    openAICompactModelMappings: ([]) as unknown as ModelMapping[],
    modelRestrictionMode: ('whitelist') as unknown as 'whitelist' | 'mapping',
    allowedModels: ([]) as unknown as string[],
    upstreamModelsPreviewed: false,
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
    interceptWarmupRequests: false,
    autoPauseOnExpired: true,
    openaiPassthroughEnabled: false,
    openaiAccountUserAgent: '',
    outboundIdentitySelection: (null) as unknown as IdentitySelection | null,
    openaiOAuthSessionSharingEnabled: false,
    openaiPassthroughModelFilterEnabled: false,
    openaiFlattenNamespacesEnabled: false,
    openAILongContextBillingEnabled: false,
    openAIIgnoreDefaultServiceTierDowngradeEnabled: false,
    openAILongContextBillingTouched: false,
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
    codexFingerprintMode: ('device') as unknown as CodexFingerprintMode,
    codexEnvironmentTimezone: '',
    codexEgressCountry: '',
    anthropicPassthroughEnabled: false,
    anthropicAPIKeyAuthScheme: ('x_api_key') as unknown as AnthropicAPIKeyAuthScheme,
    webSearchEmulationMode: 'default',
    webSearchGlobalEnabled: false,
    mixedScheduling: false,
    allowOverages: false,
    antigravityAccountType: ('oauth') as unknown as 'oauth' | 'upstream',
    antigravityProjectId: '',
    upstreamBaseUrl: '',
    upstreamApiKey: '',
    antigravityModelRestrictionMode: ('whitelist') as unknown as 'whitelist' | 'mapping',
    antigravityWhitelistModels: ([]) as unknown as string[],
    antigravityModelMappings: ([]) as unknown as ModelMapping[],
    bedrockAuthMode: ('sigv4') as unknown as 'sigv4' | 'apikey',
    bedrockAccessKeyId: '',
    bedrockSecretAccessKey: '',
    bedrockSessionToken: '',
    bedrockRegion: 'us-east-1',
    bedrockForceGlobal: false,
    bedrockApiKeyValue: '',
    vertexServiceAccountJson: '',
    vertexProjectId: '',
    vertexClientEmail: '',
    vertexLocation: 'global',
    vertexServiceAccountDragActive: false,
    vertexAuthMode: ('service_account') as unknown as 'service_account' | 'apikey',
    vertexApiKey: '',
    tempUnschedEnabled: false,
    tempUnschedRules: ([]) as unknown as TempUnschedRuleForm[],
    geminiOAuthType: ('google_one') as unknown as 'code_assist' | 'google_one' | 'ai_studio',
    geminiAIStudioOAuthEnabled: false,
    showMixedChannelWarning: false,
    mixedChannelWarningDetails: (null) as unknown as { groupName: string; currentPlatform: string; otherPlatform: string } | null,
    mixedChannelWarningRawMessage: '',
    mixedChannelWarningAction: (null) as unknown as (() => Promise<void>) | null,
    antigravityMixedChannelConfirmed: false,
    showAdvancedOAuth: false,
    showGeminiHelpDialog: false,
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
    tlsFingerprintLoadFailed: false,
    sessionIdMaskingEnabled: false,
    cacheTTLOverrideEnabled: false,
    cacheTTLOverrideTarget: ('5m') as unknown as string,
    customBaseUrlEnabled: false,
    customBaseUrl: '',
    geminiTierGoogleOne: ('google_one_free') as unknown as 'google_one_free' | 'google_ai_pro' | 'google_ai_ultra',
    geminiTierGcp: ('gcp_standard') as unknown as 'gcp_standard' | 'gcp_enterprise',
    geminiTierAIStudio: ('aistudio_free') as unknown as 'aistudio_free' | 'aistudio_paid',
    form: {
      name: '',
      notes: '',
      platform: 'anthropic' as AccountPlatform,
      type: 'oauth' as AccountType, // Will be 'oauth', 'setup-token', or 'apikey'
      credentials: {} as Record<string, unknown>,
      proxy_id: null as number | null,
      concurrency: 10 as NumericInputValue,
      load_factor: null as NumericInputValue,
      priority: 1 as NumericInputValue,
      rate_multiplier: 1 as NumericInputValue,
      group_ids: [] as number[],
      expires_at: null as number | null
    },
  }
}

type CreateAccountModalState = ReturnType<typeof createInitialState>

export function useCreateAccountModalController(props: Props) {
  const propsRef = useRef(props)
  propsRef.current = props
  const { t, i18n } = useTranslation()
  const locale = i18n?.resolvedLanguage || i18n?.language || 'en'
  const [state, setState] = useState(createInitialState)
  const stateRef = useRef(state)
  stateRef.current = state
  const update = (patch: Partial<CreateAccountModalState>) => {
    const next = { ...stateRef.current, ...patch }
    stateRef.current = next
    setState(next)
  }
  const updateForm = (patch: any) => update({ form: { ...stateRef.current.form, ...patch } })
  const { codexCLIBridgeEnabled, codexCLITaskOnlyEnabled, codexCLIConfigTOML, oauthAuthCodeVersion, openaiDeviceCode, openaiDeviceCodePolling, step, submitting, accountCategory, addMethod, apiKeyBaseUrl, stepFunUsageQuery, apiKeyValue, stepFunOAuthSession, accountMode, openCodeAccountMode, ollamaAccountMode, ollamaMonthlyCreditUsdInput, apiProtocol, openCodeGoProtocolRules, zhipuOrganization, zhipuProject, adaptiveBaseUrls, editQuotaLimit, editQuotaDailyLimit, editQuotaWeeklyLimit, editDailyResetMode, editDailyResetHour, editWeeklyResetMode, editWeeklyResetDay, editWeeklyResetHour, editResetTimezone, modelMappings, openAICompactModelMappings, modelRestrictionMode, allowedModels, poolModeEnabled, explicitCacheUpstreamEnabled, explicitCacheUpstreamMaxTTL, poolModeRetryCount, poolModeRetryStatusCodesInput, customErrorCodesEnabled, selectedErrorCodes, customErrorCodeInput, headerOverrideEnabled, headerOverrideRows, grokOAuthCustomBaseUrlEnabled, grokOAuthBaseUrl, interceptWarmupRequests, autoPauseOnExpired, openaiPassthroughEnabled, openaiAccountUserAgent, outboundIdentitySelection, openaiOAuthSessionSharingEnabled, openaiPassthroughModelFilterEnabled, openaiFlattenNamespacesEnabled, openAILongContextBillingEnabled, openAIIgnoreDefaultServiceTierDowngradeEnabled, openAICompactMode, openAIResponsesMode, upstreamRequestIdHeader, openAIImagesUrlToB64JsonEnabled, openAIImageGenerationEnabled, openAIImageSizeTiers, openAIEndpointCapabilities, openaiOAuthResponsesWebSocketV2Mode, openaiAPIKeyResponsesWebSocketV2Mode, codexCLIOnlyEnabled, codexFingerprintMode, codexEnvironmentTimezone, codexEgressCountry, anthropicPassthroughEnabled, anthropicAPIKeyAuthScheme, webSearchEmulationMode, webSearchGlobalEnabled, mixedScheduling, allowOverages, antigravityAccountType, antigravityProjectId, upstreamBaseUrl, upstreamApiKey, antigravityModelMappings, bedrockAuthMode, bedrockAccessKeyId, bedrockSecretAccessKey, bedrockSessionToken, bedrockRegion, bedrockForceGlobal, bedrockApiKeyValue, vertexProjectId, vertexClientEmail, vertexLocation, vertexServiceAccountDragActive, vertexAuthMode, vertexApiKey, tempUnschedEnabled, tempUnschedRules, geminiOAuthType, geminiAIStudioOAuthEnabled, showMixedChannelWarning, mixedChannelWarningDetails, mixedChannelWarningRawMessage, showAdvancedOAuth, showGeminiHelpDialog, windowCostEnabled, windowCostLimit, windowCostStickyReserve, sessionLimitEnabled, maxSessions, sessionIdleTimeout, rpmLimitEnabled, baseRpm, rpmStrategy, rpmStickyBuffer, userMsgQueueMode, tlsFingerprintEnabled, tlsFingerprintProfileId, tlsFingerprintProfiles, tlsFingerprintLoadFailed, sessionIdMaskingEnabled, cacheTTLOverrideEnabled, cacheTTLOverrideTarget, customBaseUrlEnabled, customBaseUrl, geminiTierGoogleOne, geminiTierGcp, geminiTierAIStudio, form } = state
  const codexCLICreateSettings = useRef<CodexCLICreateSettingsHandle | null>(null)
  const oauthFlowRef = useRef<OAuthFlowExposed | null>(null)
  const vertexServiceAccountFileInput = useRef<HTMLInputElement | null>(null)
  const openaiDeviceCodeGenerationRef = useRef(0)
  const oauthFlowGenerationRef = useRef(0)
  const createSubmissionOwnerRef = useRef<symbol | undefined>(undefined)
  const oauth = useAccountOAuth() // For Anthropic OAuth
  const openaiOAuth = useOpenAIOAuth() // For OpenAI OAuth
  const geminiOAuth = useGeminiOAuth() // For Gemini OAuth
  const antigravityOAuth = useAntigravityOAuth() // For Antigravity OAuth
  const grokOAuth = useGrokOAuth() // For Grok OAuth
    const {
      globalEnabled: quotaNotifyGlobalEnabled,
      state: quotaNotifyState,
      loadGlobalState: loadQuotaNotifyGlobal,
      writeToExtra: writeQuotaNotifyToExtra,
      setDim: setQuotaNotifyDim,
    } = useQuotaNotifyState()

  const setOpenaiResponsesWebSocketV2Mode = (mode: OpenAIWSMode) => {
        if (stateRef.current.form.platform === 'openai' && stateRef.current.accountCategory === 'apikey') {
          update({ openaiAPIKeyResponsesWebSocketV2Mode: mode })
          return
        }
        update({ openaiOAuthResponsesWebSocketV2Mode: mode })
      }
  const setExpiresAtInput = (value: string) => { updateForm({ expires_at: parseDateTimeLocal(value) }) }


    // Type for exposed OAuthAuthorizationFlow component
    // Note: defineExpose automatically unwraps refs, so we use the unwrapped types

    const browserTimeZone = getBrowserTimeZone()


    // Platform-specific hints for API Key type


    // Base URL / API Key 占位符：国产供应商随账号类型变化。


    const emit = (event: string, ...args: any[]) => { const handler = (propsRef.current as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }



    // OAuth hooks

    // Computed: current OAuth state for template binding




    // Refs
    const currentOAuthInputMethod = (): AuthInputMethod => {
      const childMethod = oauthFlowRef.current?.inputMethod
      return stateRef.current.oauthInputMethod === 'manual' ? (childMethod ?? stateRef.current.oauthInputMethod) : stateRef.current.oauthInputMethod
    }
    useEffect(() => () => {
      oauthFlowGenerationRef.current += 1
      openaiDeviceCodeGenerationRef.current += 1
    }, [])

    // Model mapping type

    // State

    // ── 国产供应商（Kimi / Zhipu / DeepSeek）账号类型、API 协议与端点 ──
    // 多协议供应商（国产厂商与走通用表单的供应商）的接入模式；OpenCode 用 openCodeAccountMode。
    // Ollama Cloud 双额度模式：legacy（5h/7d 滚动窗口）/ credits（月度美元信用池）。
    // credits 模式的月度信用额度录入（USD）；提交时解析，仅 credits 模式写入凭据。
    // API 协议决定转发端点与格式：cc=现有转换链，anthropic=原生直通（Claude Code），
    // responses=deepseek / kimi 原生 Responses 端点（Codex）。与账号类型正交。
    // 智谱团队版 Coding Plan：组织/项目 ID，写入 credentials 供额度探测切换团队端点
    // 有专属界面的多协议供应商：国产厂商、OpenCode 与 Ollama Cloud（双额度模式 + 月度信用额度）。
    function hasDedicatedMultiProtocolForm(platform: string): boolean {
      return isCNProviderPlatform(platform) || platform === 'opencode_go' || platform === 'ollama_cloud'
    }
    // 前端没有专属界面、走通用表单的多协议供应商：模式、协议、默认端点
    // 与分流规则全部来自平台清单中的 profile。
    // 按模型分流的供应商（OpenCode 等）：adaptive 账号携带 protocol_rules。
    function currentOpenCodeOrCNMode(): string {
      if (stateRef.current.form.platform === 'ollama_cloud') return stateRef.current.ollamaAccountMode
      return isOpenCodeGoPlatform ? stateRef.current.openCodeAccountMode : stateRef.current.accountMode
    }
    // CnBaseUrlPresets 的 platform prop 是平台字面量联合类型，模板里不能写
    // `as` 断言（其中的 `|` 会被 eslint 误判为 legacy filter 语法），经此 computed 传递。
    // 国产厂商的接入模式只有 payg / coding（selectCNPlatform 已按 profile 规范化）。
    const NATIVE_PROTOCOL_LABEL_KEYS: Record<CnNativeApiProtocol, string> = {
      chat_completions: 'chatCompletions',
      anthropic: 'anthropic',
      responses: 'responses'
    }
    // 当前平台与接入模式提供原生端点的协议（profile 中有默认基址的协议）。
    // 可选的协议档：adaptive 加上各原生协议（responses 仅 deepseek / kimi 等提供原生端点的供应商）。

    function resetAdaptiveBaseUrls(platform: string, mode: string) { update({ adaptiveBaseUrls: defaultCNAdaptiveBaseUrls(platform, mode) }) }
    // 当前选中平台的品牌色（选中卡片描边 / 图标底色），与 platformColors 取色一致。
    // 切换国产供应商平台：强制 apikey 类型，deepseek 无 coding 套餐故锁定 payg，
    // 协议回落 adaptive，并把 base url 重置为该平台默认端点。
    function selectCNPlatform(platform: CnProviderPlatform) {
      updateForm({ platform: platform })
      updateForm({ type: 'apikey' })
      update({ accountCategory: 'apikey' })
      update({ apiProtocol: platform === 'stepfun' ? 'chat_completions' : 'adaptive' })
      update({ accountMode: resolveProviderAccountMode(platform, stateRef.current.accountMode) })
      update({ apiKeyBaseUrl: defaultCNBaseUrl(platform, stateRef.current.accountMode, stateRef.current.apiProtocol) })
      resetAdaptiveBaseUrls(platform, stateRef.current.accountMode)
    }
    function selectOpenCodeGoPlatform() {
      updateForm({ platform: 'opencode_go' })
      updateForm({ type: 'apikey' })
      update({ accountCategory: 'apikey' })
      update({ apiProtocol: 'adaptive' })
      update({ openCodeAccountMode: 'zen' })
      update({ apiKeyBaseUrl: defaultCNBaseUrl('opencode_go', stateRef.current.openCodeAccountMode, 'adaptive') })
      resetAdaptiveBaseUrls('opencode_go', stateRef.current.openCodeAccountMode)
      update({ openCodeGoProtocolRules: cloneOpenCodeGoProtocolRules(defaultOpenCodeProtocolRules(stateRef.current.openCodeAccountMode)) })
    }
    function selectTypeSafePlatform() {
      updateForm({ platform: 'typesafe' })
      updateForm({ type: 'apikey' })
      update({ accountCategory: 'apikey' })
      update({ apiKeyBaseUrl: 'https://api.typesafe.ai' })
      update({ allowedModels: ['jev-latest'] })
    }
    // 切换到 Ollama Cloud：强制 apikey 类型，账号模式回落 legacy，协议回落 adaptive，
    // 端点重置为平台默认（两种额度模式共用端点）。
    function selectOllamaCloudPlatform() {
      updateForm({ platform: 'ollama_cloud' })
      updateForm({ type: 'apikey' })
      update({ accountCategory: 'apikey' })
      update({ apiProtocol: 'adaptive' })
      update({ ollamaAccountMode: 'ollama_legacy' })
      update({ apiKeyBaseUrl: defaultCNBaseUrl('ollama_cloud', stateRef.current.ollamaAccountMode, 'adaptive') })
      resetAdaptiveBaseUrls('ollama_cloud', stateRef.current.ollamaAccountMode)
      update({ modelRestrictionMode: 'whitelist' })
      update({ allowedModels: [...getModelsByPlatform('ollama_cloud')] })
    }
    function selectGenericMultiProtocolPlatform(platform: string) {
      updateForm({ platform: platform })
      updateForm({ type: 'apikey' })
      update({ accountCategory: 'apikey' })
      update({ apiProtocol: 'adaptive' })
      update({ accountMode: resolveProviderAccountMode(platform, undefined) })
      update({ apiKeyBaseUrl: defaultCNBaseUrl(platform, stateRef.current.accountMode, stateRef.current.apiProtocol) })
      resetAdaptiveBaseUrls(platform, stateRef.current.accountMode)
      update({ openCodeGoProtocolRules: cloneOpenCodeGoProtocolRules(defaultProviderProtocolRules(platform, stateRef.current.accountMode)) })
    }
    // 账号类型 / 协议变更时同步默认 base url。
    const watchPrev1 = useRef<any>(undefined)
    const watchStarted1 = useRef(false)
    useEffect(() => {
      const watchCurrent = stateRef.current.openCodeAccountMode
      if (!watchStarted1.current) {
        watchStarted1.current = true
        watchPrev1.current = watchCurrent
        return
      }
      const watchPrevious = watchPrev1.current
      watchPrev1.current = watchCurrent
      const mode = watchCurrent
      const previousMode = watchPrevious

      if (!isOpenCodeGoPlatform) return
      if (stateRef.current.apiProtocol === 'adaptive') {
        const previousDefaults = defaultCNAdaptiveBaseUrls('opencode_go', previousMode)
        const nextDefaults = defaultCNAdaptiveBaseUrls('opencode_go', mode)
        for (const item of cnAdaptiveProtocolOptions) {
          if (!stateRef.current.adaptiveBaseUrls[item.value] || stateRef.current.adaptiveBaseUrls[item.value] === previousDefaults[item.value]) {
            update({ adaptiveBaseUrls: { ...stateRef.current.adaptiveBaseUrls, [item.value]: nextDefaults[item.value] } })
          }
        }
        update({ apiKeyBaseUrl: stateRef.current.adaptiveBaseUrls.chat_completions })
      } else { update({ apiKeyBaseUrl: defaultCNBaseUrl('opencode_go', mode, stateRef.current.apiProtocol) }) }
      const previousRules = JSON.stringify(defaultOpenCodeProtocolRules(previousMode))
      if (JSON.stringify(stateRef.current.openCodeGoProtocolRules) === previousRules) { update({ openCodeGoProtocolRules: cloneOpenCodeGoProtocolRules(defaultOpenCodeProtocolRules(mode)) }) }
    
    }, [stateRef.current.openCodeAccountMode])
    const watchPrev2 = useRef<any>(undefined)
    const watchStarted2 = useRef(false)
    useEffect(() => {
      const watchCurrent = stateRef.current.accountMode
      if (!watchStarted2.current) {
        watchStarted2.current = true
        watchPrev2.current = watchCurrent
        return
      }
      const watchPrevious = watchPrev2.current
      watchPrev2.current = watchCurrent
      const mode = watchCurrent
      const previousMode = watchPrevious

      if (!isMultiProtocolPlatform || isOpenCodeGoPlatform) return
      if (routesByModel) {
        const previousRules = JSON.stringify(defaultProviderProtocolRules(stateRef.current.form.platform, previousMode))
        if (JSON.stringify(stateRef.current.openCodeGoProtocolRules) === previousRules) { update({ openCodeGoProtocolRules: cloneOpenCodeGoProtocolRules(defaultProviderProtocolRules(stateRef.current.form.platform, mode)) }) }
      }
      if (stateRef.current.apiProtocol === 'adaptive') {
        const previousDefaults = defaultCNAdaptiveBaseUrls(adaptivePresetPlatform, previousMode)
        const nextDefaults = defaultCNAdaptiveBaseUrls(adaptivePresetPlatform, mode)
        for (const item of cnAdaptiveProtocolOptions) {
          if (!stateRef.current.adaptiveBaseUrls[item.value] || stateRef.current.adaptiveBaseUrls[item.value] === previousDefaults[item.value]) {
            update({ adaptiveBaseUrls: { ...stateRef.current.adaptiveBaseUrls, [item.value]: nextDefaults[item.value] } })
          }
        }
        update({ apiKeyBaseUrl: stateRef.current.adaptiveBaseUrls.chat_completions })
        return
      }
      const stepGlobal = stateRef.current.form.platform === 'stepfun' && stateRef.current.apiKeyBaseUrl.startsWith('https://api.stepfun.ai/')
      update({ apiKeyBaseUrl: defaultCNBaseUrl(stateRef.current.form.platform, mode, stateRef.current.apiProtocol) })
      if (stepGlobal) update({ apiKeyBaseUrl: stateRef.current.apiKeyBaseUrl.replace('api.stepfun.com', 'api.stepfun.ai') })
    }, [stateRef.current.accountMode])
    const watchStarted3 = useRef(false)
    useEffect(() => {
      const watchCurrent = stateRef.current.apiProtocol
      if (!watchStarted3.current) {
        watchStarted3.current = true
        return
      }
      const protocol = watchCurrent

      if (!isMultiProtocolPlatform) return
      if (protocol === 'adaptive') {
        const defaults = defaultCNAdaptiveBaseUrls(adaptivePresetPlatform, currentOpenCodeOrCNMode())
        for (const item of cnAdaptiveProtocolOptions) {
          if (!stateRef.current.adaptiveBaseUrls[item.value]) update({ adaptiveBaseUrls: { ...stateRef.current.adaptiveBaseUrls, [item.value]: defaults[item.value] } })
        }
        update({ apiKeyBaseUrl: stateRef.current.adaptiveBaseUrls.chat_completions })
        return
      }
      update({ apiKeyBaseUrl: defaultCNBaseUrl(stateRef.current.form.platform, currentOpenCodeOrCNMode(), protocol) })
    
    }, [stateRef.current.apiProtocol])
    // 点击预设端点：同时回填 base url、账号类型与协议。
    function onCnPresetSelect(preset: { mode: CnAccountMode; protocol: CnApiProtocol; url: string }) {
      update({ accountMode: preset.mode })
      update({ apiProtocol: preset.protocol })
      update({ apiKeyBaseUrl: preset.url })
    }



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

    // Grok OAuth：自定义上游地址（base_url 仅改写转发端点，OAuth 授权/刷新不受影响）

    // Grok OAuth 三条创建路径（授权码/RT 批量/SSO 批量）共用的前置校验。
    // 授权码路径必须在兑换 code 之前调用，避免校验失败时白白消耗一次性授权码。
    const validateGrokOAuthUpstreamConfig = (): boolean => {
      if (stateRef.current.grokOAuthCustomBaseUrlEnabled) {
        const trimmed = stateRef.current.grokOAuthBaseUrl.trim()
        if (!trimmed) {
          useAppStore.getState().showError(t('admin.accounts.grokCustomBaseUrl.required'))
          return false
        }
        if (!/^https?:\/\//i.test(trimmed)) {
          useAppStore.getState().showError(t('admin.accounts.grokCustomBaseUrl.invalid'))
          return false
        }
      }
      if (stateRef.current.headerOverrideEnabled) {
        const headerError = validateHeaderOverrideRows(stateRef.current.headerOverrideRows, {
          allowVariables: headerOverrideAllowVariables
        })
        if (headerError) {
          useAppStore.getState().showError(t(`admin.accounts.headerOverride.${headerError}`))
          return false
        }
      }
      return true
    }

    // 把已通过校验的自定义上游地址与请求头覆写写入 credentials
    const applyGrokOAuthUpstreamConfig = (credentials: Record<string, unknown>) => {
      if (stateRef.current.grokOAuthCustomBaseUrlEnabled) {
        credentials.base_url = stateRef.current.grokOAuthBaseUrl.trim()
      }
      applyHeaderOverride(credentials, stateRef.current.headerOverrideEnabled, stateRef.current.headerOverrideRows, 'create')
    }
    // OpenAI Codex namespace 工具摊平兼容开关（仅 OAuth），缺省关闭即原样保留
    const watchStarted4 = useRef(false)
    useEffect(() => {
      if (!watchStarted4.current) {
        watchStarted4.current = true
        return
      }

      update({ openAIIgnoreDefaultServiceTierDowngradeEnabled: false })
    
    }, [stateRef.current.apiKeyBaseUrl])



    const toggleOpenAILongContextBilling = () => {
      update({ openAILongContextBillingEnabled: !stateRef.current.openAILongContextBillingEnabled })
      update({ openAILongContextBillingTouched: true })
    }

    // Load global feature states once
    useEffect(() => {
      adminAPI.settings.getWebSearchEmulationConfig().then(cfg => { update({ webSearchGlobalEnabled: cfg?.enabled === true && (cfg?.providers?.length ?? 0) > 0 }) }).catch(() => { update({ webSearchGlobalEnabled: false }) })
    }, [])

    useEffect(() => { loadQuotaNotifyGlobal() }, [])

    // Bedrock credentials
    const bedrockRegionOptions = [
      { value: 'group:US', label: 'US', kind: 'group' as const, disabled: true },
      { value: 'us-east-1', label: 'us-east-1 (N. Virginia)' },
      { value: 'us-east-2', label: 'us-east-2 (Ohio)' },
      { value: 'us-west-1', label: 'us-west-1 (N. California)' },
      { value: 'us-west-2', label: 'us-west-2 (Oregon)' },
      { value: 'us-gov-east-1', label: 'us-gov-east-1 (GovCloud US-East)' },
      { value: 'us-gov-west-1', label: 'us-gov-west-1 (GovCloud US-West)' },
      { value: 'group:Europe', label: 'Europe', kind: 'group' as const, disabled: true },
      { value: 'eu-west-1', label: 'eu-west-1 (Ireland)' },
      { value: 'eu-west-2', label: 'eu-west-2 (London)' },
      { value: 'eu-west-3', label: 'eu-west-3 (Paris)' },
      { value: 'eu-central-1', label: 'eu-central-1 (Frankfurt)' },
      { value: 'eu-central-2', label: 'eu-central-2 (Zurich)' },
      { value: 'eu-south-1', label: 'eu-south-1 (Milan)' },
      { value: 'eu-south-2', label: 'eu-south-2 (Spain)' },
      { value: 'eu-north-1', label: 'eu-north-1 (Stockholm)' },
      { value: 'group:Asia Pacific', label: 'Asia Pacific', kind: 'group' as const, disabled: true },
      { value: 'ap-northeast-1', label: 'ap-northeast-1 (Tokyo)' },
      { value: 'ap-northeast-2', label: 'ap-northeast-2 (Seoul)' },
      { value: 'ap-northeast-3', label: 'ap-northeast-3 (Osaka)' },
      { value: 'ap-south-1', label: 'ap-south-1 (Mumbai)' },
      { value: 'ap-south-2', label: 'ap-south-2 (Hyderabad)' },
      { value: 'ap-southeast-1', label: 'ap-southeast-1 (Singapore)' },
      { value: 'ap-southeast-2', label: 'ap-southeast-2 (Sydney)' },
      { value: 'group:Canada', label: 'Canada', kind: 'group' as const, disabled: true },
      { value: 'ca-central-1', label: 'ca-central-1 (Canada)' },
      { value: 'group:South America', label: 'South America', kind: 'group' as const, disabled: true },
      { value: 'sa-east-1', label: 'sa-east-1 (São Paulo)' }
    ]
    // API Key 认证只对 Gemini 平台开放，Anthropic 平台的 Vertex 账号始终使用 Service Account JSON。
    // 两种认证方式的 Project ID 来源不同（JSON 读取 / 手填），切换时清空凭证字段避免串用。
    const watchStarted5 = useRef(false)
    useEffect(() => {
      if (!watchStarted5.current) {
        watchStarted5.current = true
        return
      }

      update({ vertexServiceAccountJson: '' })
      update({ vertexProjectId: '' })
      update({ vertexClientEmail: '' })
      update({ vertexApiKey: '' })
    
    }, [stateRef.current.vertexAuthMode])
    const getModelMappingKeyRef = useRef<((item: ModelMapping) => string) | null>(null)
    if (!getModelMappingKeyRef.current) getModelMappingKeyRef.current = createStableObjectKeyResolver<ModelMapping>('create-model-mapping')
    const getModelMappingKey = getModelMappingKeyRef.current!
    const getOpenAICompactModelMappingKeyRef = useRef<((item: ModelMapping) => string) | null>(null)
    if (!getOpenAICompactModelMappingKeyRef.current) getOpenAICompactModelMappingKeyRef.current = createStableObjectKeyResolver<ModelMapping>('create-openai-compact-model-mapping')
    const getOpenAICompactModelMappingKey = getOpenAICompactModelMappingKeyRef.current!
    const getAntigravityModelMappingKeyRef = useRef<((item: ModelMapping) => string) | null>(null)
    if (!getAntigravityModelMappingKeyRef.current) getAntigravityModelMappingKeyRef.current = createStableObjectKeyResolver<ModelMapping>('create-antigravity-model-mapping')
    const getAntigravityModelMappingKey = getAntigravityModelMappingKeyRef.current!
    const getTempUnschedRuleKeyRef = useRef<((item: TempUnschedRuleForm) => string) | null>(null)
    if (!getTempUnschedRuleKeyRef.current) getTempUnschedRuleKeyRef.current = createStableObjectKeyResolver<TempUnschedRuleForm>('create-temp-unsched-rule')
    const getTempUnschedRuleKey = getTempUnschedRuleKeyRef.current!

    const normalizeOpenAIEndpointCapabilities = (values: OpenAIEndpointCapability[]) => {
      const allowed: OpenAIEndpointCapability[] = ['chat_completions', 'embeddings', 'seedance']
      const selected = allowed.filter((value) => values.includes(value))
      return selected.length > 0 ? selected : ['chat_completions', 'embeddings'] as OpenAIEndpointCapability[]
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

    function buildAntigravityExtra(): Record<string, unknown> | undefined {
      const extra: Record<string, unknown> = {}
      if (stateRef.current.mixedScheduling) extra.mixed_scheduling = true
      if (stateRef.current.allowOverages) extra.allow_overages = true
      return Object.keys(extra).length > 0 ? extra : undefined
    }

    const buildOpenAICompactModelMapping = () =>
      buildModelMappingObject('mapping', [], stateRef.current.openAICompactModelMappings)


    // Quota control state (Anthropic OAuth/SetupToken only)

    // Codex 出站可用的 OpenAI 账号默认启用官方 Codex CLI 兼容握手，与后端
    // Account.IsTLSFingerprintEnabled 的平台默认保持一致。
    const isCodexTLSPlatform = (platform: string, type: string | undefined) =>
      platform === 'openai' && (type === 'oauth' || type === 'setup-token' || type === 'apikey')

    // 指纹控件只对能发送专属 ClientHello 的账号出现：后端
    // Account.IsTLSFingerprintEligible 是同一份范围。


    // Gemini tier selection (used as fallback when auto-detection is unavailable/fails)







    const geminiQuotaDocs = {
      codeAssist: 'https://developers.google.com/gemini-code-assist/resources/quotas',
      aiStudio: 'https://ai.google.dev/pricing',
      vertex: 'https://cloud.google.com/vertex-ai/generative-ai/docs/quotas'
    }

    const geminiHelpLinks = {
      apiKey: 'https://aistudio.google.com/app/apikey',
      aiStudioPricing: 'https://ai.google.dev/pricing',
      gcpProject: 'https://console.cloud.google.com/welcome/new',
      geminiWebActivation: 'https://gemini.google.com/gems/create?hl=en-US&pli=1',
      countryCheck: 'https://policies.google.com/terms',
      countryChange: 'https://policies.google.com/country-association-form'
    }

    // Computed: current preset mappings based on platform


    // 身份上报变量仅 api_key 账号可用：OAuth 订阅上游不能收到网关用户身份


    // TLS 指纹选项依赖 form，必须放在 form 初始化之后求值。

    // 平台或账号类型切换时回到该平台的 TLS 默认值。
    const watchStarted6 = useRef(false)
    useEffect(() => {
      if (!watchStarted6.current) {
        watchStarted6.current = true
        return
      }

      update({ tlsFingerprintEnabled: isCodexTLSPlatform(stateRef.current.form.platform, stateRef.current.form.type) })
      update({ tlsFingerprintProfileId: null })
    
    }, [stateRef.current.form.platform, stateRef.current.form.type])

    // Helper to check if current type needs OAuth flow





    // Watchers
    const watchStarted7 = useRef(false)
    useEffect(() => {
      const watchCurrent = propsRef.current.show
      if (!watchStarted7.current) {
        watchStarted7.current = true
        return
      }
      const newVal = watchCurrent

        if (newVal) {
          // Load TLS fingerprint profiles
          adminAPI.tlsFingerprintProfiles.list()
            .then(profiles => {
              if (!Array.isArray(profiles)) throw new Error('Invalid TLS fingerprint profile list')
              update({ tlsFingerprintProfiles: profiles.map(p => ({ id: p.id, name: p.name })) })
              update({ tlsFingerprintLoadFailed: false })
            })
            .catch(() => {
              update({ tlsFingerprintProfiles: [] })
              update({ tlsFingerprintLoadFailed: true })
            })
          // Modal opened - fill related models
          update({ allowedModels: [...getModelsByPlatform(stateRef.current.form.platform)] })
          if (stateRef.current.form.platform === 'antigravity') {
            update({ antigravityModelRestrictionMode: 'mapping' })
            fetchAntigravityDefaultMappings().then(mappings => { update({ antigravityModelMappings: [...mappings] }) })
            update({ antigravityWhitelistModels: [] })
          } else {
            update({ antigravityWhitelistModels: [] })
            update({ antigravityModelMappings: [] })
            update({ antigravityModelRestrictionMode: 'mapping' })
          }
        } else {
          resetForm()
        }
      
    }, [propsRef.current.show])

    // Sync form.type based on accountCategory, addMethod, and platform-specific type
    const watchStarted8 = useRef(false)
    useEffect(() => {
      const watchCurrent = [stateRef.current.accountCategory, stateRef.current.addMethod, stateRef.current.antigravityAccountType, stateRef.current.form.platform] as const
      if (!watchStarted8.current) {
        watchStarted8.current = true
      }
      const [category, method, agType] = watchCurrent

        // Antigravity upstream 类型（实际创建为 apikey）
        if (stateRef.current.form.platform === 'antigravity' && agType === 'upstream') {
          updateForm({ type: 'apikey' })
          return
        }
        // Bedrock 类型
        if (stateRef.current.form.platform === 'anthropic' && category === 'bedrock') {
          updateForm({ type: 'bedrock' as AccountType })
          return
        }
        if ((stateRef.current.form.platform === 'gemini' || stateRef.current.form.platform === 'anthropic') && category === 'service_account') { updateForm({ type: 'service_account' as AccountType }) } else if (category === 'oauth-based') { updateForm({ type: stateRef.current.form.platform === 'anthropic' ? method as AccountType : 'oauth' }) } else { updateForm({ type: 'apikey' }) }
      
    }, [stateRef.current.accountCategory, stateRef.current.addMethod, stateRef.current.antigravityAccountType, stateRef.current.form.platform])

    // Reset platform-specific settings when platform changes
    const watchStarted9 = useRef(false)
    useEffect(() => {
      const watchCurrent = stateRef.current.form.platform
      if (!watchStarted9.current) {
        watchStarted9.current = true
        return
      }
      const newPlatform = watchCurrent

        oauthFlowGenerationRef.current += 1
        update({ oauthInputMethod: 'manual' })
        openaiDeviceCodeGenerationRef.current += 1
        update({ openaiDeviceCode: null })
        update({ openaiDeviceCodePolling: false })
        if (isMultiProtocolApiKeyPlatform(newPlatform)) { update({ apiKeyBaseUrl: defaultCNBaseUrl(newPlatform, currentOpenCodeOrCNMode(), stateRef.current.apiProtocol) }) } else {
          update({ apiKeyBaseUrl: (newPlatform === 'openai')
              ? 'https://api.openai.com'
              : newPlatform === 'gemini'
                ? 'https://generativelanguage.googleapis.com'
                : newPlatform === 'grok'
                  ? 'https://api.x.ai/v1'
                  : newPlatform === 'typesafe'
                    ? 'https://api.typesafe.ai'
                  : 'https://api.anthropic.com' })
        }
        // Clear model-related settings
        update({ stepFunOAuthSession: undefined })
        update({ allowedModels: [] })
        update({ upstreamModelsPreviewed: false })
        update({ modelMappings: [] })
        if (newPlatform === 'typesafe') {
          update({ accountCategory: 'apikey' })
          update({ modelRestrictionMode: 'whitelist' })
          update({ allowedModels: ['jev-latest'] })
        }
        if (newPlatform === 'ollama_cloud') {
          // Ollama Cloud 后端保存期门禁拒绝空映射且无白名单的账号（防静默零计费），
          // 默认预填平台已定价模型白名单，使默认建号路径直接满足保存期门禁。
          update({ modelRestrictionMode: 'whitelist' })
          update({ allowedModels: [...getModelsByPlatform('ollama_cloud')] })
        }
        // Antigravity: 默认使用映射模式并填充默认映射
        if (newPlatform === 'antigravity') {
          update({ antigravityModelRestrictionMode: 'mapping' })
          fetchAntigravityDefaultMappings().then(mappings => { update({ antigravityModelMappings: [...mappings] }) })
          update({ antigravityWhitelistModels: [] })
          update({ accountCategory: 'oauth-based' })
          update({ antigravityAccountType: 'oauth' })
        } else {
          update({ allowOverages: false })
          update({ antigravityProjectId: '' })
          update({ antigravityWhitelistModels: [] })
          update({ antigravityModelMappings: [] })
          update({ antigravityModelRestrictionMode: 'mapping' })
        }
        if (newPlatform === 'grok') {
          update({ accountCategory: 'oauth-based' })
          update({ addMethod: 'oauth' })
          update({ modelRestrictionMode: 'mapping' })
          updateForm({ concurrency: 1 })
          updateForm({ load_factor: null })
        }
        if (newPlatform !== 'gemini' && newPlatform !== 'anthropic' && stateRef.current.accountCategory === 'service_account') { update({ accountCategory: 'oauth-based' }) }
        if (newPlatform !== 'anthropic' && stateRef.current.accountCategory === 'bedrock') { update({ accountCategory: 'oauth-based' }) }
        // Reset Bedrock fields when switching platforms
        update({ bedrockAccessKeyId: '' })
        update({ bedrockSecretAccessKey: '' })
        update({ bedrockSessionToken: '' })
        update({ bedrockRegion: 'us-east-1' })
        update({ bedrockForceGlobal: false })
        update({ bedrockAuthMode: 'sigv4' })
        update({ bedrockApiKeyValue: '' })
        update({ vertexServiceAccountJson: '' })
        update({ vertexProjectId: '' })
        update({ vertexClientEmail: '' })
        update({ vertexLocation: 'global' })
        update({ vertexAuthMode: 'service_account' })
        update({ vertexApiKey: '' })
        if (newPlatform !== 'anthropic' && newPlatform !== 'antigravity') { update({ interceptWarmupRequests: false }) }
        if (newPlatform !== 'openai') {
          update({ openaiPassthroughEnabled: false })
          update({ openaiPassthroughModelFilterEnabled: false })
          update({ openaiFlattenNamespacesEnabled: false })
          update({ openAIIgnoreDefaultServiceTierDowngradeEnabled: false })
          update({ openAIEndpointCapabilities: ['chat_completions', 'embeddings'] })
          update({ openaiOAuthResponsesWebSocketV2Mode: OPENAI_WS_MODE_OFF })
          update({ openaiAPIKeyResponsesWebSocketV2Mode: OPENAI_WS_MODE_OFF })
          update({ codexCLIOnlyEnabled: false })
        }
        if (newPlatform !== 'anthropic') {
          update({ anthropicPassthroughEnabled: false })
          update({ anthropicAPIKeyAuthScheme: 'x_api_key' })
          update({ webSearchEmulationMode: 'default' })
        }
        // 请求头覆写为平台相关配置（常用头集合不同），切换平台时清空，
        // 避免上一平台的配置行被提交到新平台账号
        update({ headerOverrideEnabled: false })
        update({ headerOverrideRows: [] })
        update({ openAIImagesUrlToB64JsonEnabled: false })
        update({ openAIImageGenerationEnabled: true })
        update({ openAIImageSizeTiers: [...OPENAI_IMAGE_SIZE_TIERS] })
        update({ grokOAuthCustomBaseUrlEnabled: false })
        update({ grokOAuthBaseUrl: '' })
        oauth.resetState()
        openaiOAuth.resetState()

        geminiOAuth.resetState()
        antigravityOAuth.resetState()
        grokOAuth.resetState()
      
    }, [stateRef.current.form.platform])

    const watchStarted10 = useRef(false)
    useEffect(() => {
      if (!watchStarted10.current) {
        watchStarted10.current = true
        return
      }

      oauthFlowGenerationRef.current += 1
      openaiOAuth.resetState()
      grokOAuth.resetState()
      openaiDeviceCodeGenerationRef.current += 1
      update({ openaiDeviceCode: null })
      update({ openaiDeviceCodePolling: false })
    
    }, [stateRef.current.form.proxy_id])

    // Gemini AI Studio OAuth availability (requires operator-configured OAuth client)
    const watchStarted11 = useRef(false)
    useEffect(() => {
      const watchCurrent = [stateRef.current.accountCategory, stateRef.current.form.platform] as const
      if (!watchStarted11.current) {
        watchStarted11.current = true
        return
      }
      const [category, platform] = watchCurrent

        if (platform === 'openai' && category !== 'oauth-based') { update({ codexCLIOnlyEnabled: false }) }
        if (platform !== 'openai' || category !== 'apikey') { update({ openAIIgnoreDefaultServiceTierDowngradeEnabled: false }) }
        if (platform !== 'anthropic' || category !== 'apikey') {
          update({ anthropicPassthroughEnabled: false })
          update({ anthropicAPIKeyAuthScheme: 'x_api_key' })
          update({ webSearchEmulationMode: 'default' })
        }
      
    }, [stateRef.current.accountCategory, stateRef.current.form.platform])

    const watchStarted12 = useRef(false)
    useEffect(() => {
      const watchCurrent = [propsRef.current.show, stateRef.current.form.platform, stateRef.current.accountCategory] as const
      if (!watchStarted12.current) {
        watchStarted12.current = true
      }
      const [show, platform, category] = watchCurrent
      void (async () => {

        if (!show || platform !== 'gemini' || category !== 'oauth-based') {
          update({ geminiAIStudioOAuthEnabled: false })
          return
        }
        const caps = await geminiOAuth.getCapabilities()
        update({ geminiAIStudioOAuthEnabled: !!caps?.ai_studio_oauth_enabled })
        if (!stateRef.current.geminiAIStudioOAuthEnabled && stateRef.current.geminiOAuthType === 'ai_studio') { update({ geminiOAuthType: 'code_assist' }) }
      
      })()
    }, [propsRef.current.show, stateRef.current.form.platform, stateRef.current.accountCategory])

    const handleSelectGeminiOAuthType = (oauthType: 'code_assist' | 'google_one' | 'ai_studio') => {
      if (oauthType === 'ai_studio' && !stateRef.current.geminiAIStudioOAuthEnabled) {
        useAppStore.getState().showError(t('admin.accounts.oauth.gemini.aiStudioNotConfigured'))
        return
      }
      update({ geminiOAuthType: oauthType })
    }

    // Auto-fill related models when switching to whitelist mode or changing platform
    const watchStarted13 = useRef(false)
    useEffect(() => {
      const watchCurrent = [stateRef.current.modelRestrictionMode, stateRef.current.form.platform] as const
      if (!watchStarted13.current) {
        watchStarted13.current = true
        return
      }
      const [newMode] = watchCurrent

        if (newMode === 'whitelist') { update({ allowedModels: [...getModelsByPlatform(stateRef.current.form.platform)] }) }
      
    }, [stateRef.current.modelRestrictionMode, stateRef.current.form.platform])

    const watchStarted14 = useRef(false)
    useEffect(() => {
      const watchCurrent = [stateRef.current.antigravityModelRestrictionMode, stateRef.current.form.platform] as const
      if (!watchStarted14.current) {
        watchStarted14.current = true
        return
      }
      const [, platform] = watchCurrent

        if (platform !== 'antigravity') return
        // Antigravity 默认不做限制：白名单留空表示允许所有（包含未来新增模型）。
        // 如果需要快速填充常用模型，可在组件内点“填充相关模型”。
      
    }, [stateRef.current.antigravityModelRestrictionMode, stateRef.current.form.platform])

    // Model mapping helpers
    const addModelMapping = () => {
      update({ modelMappings: [...stateRef.current.modelMappings, { from: '', to: '' }] })
    }

    const addOpenAICompactModelMapping = () => {
      update({ openAICompactModelMappings: [...stateRef.current.openAICompactModelMappings, { from: '', to: '' }] })
    }

    const removeOpenAICompactModelMapping = (index: number) => {
      update({ openAICompactModelMappings: stateRef.current.openAICompactModelMappings.filter((_, i) => i !== (index)) })
    }

    const removeModelMapping = (index: number) => {
      update({ modelMappings: stateRef.current.modelMappings.filter((_, i) => i !== (index)) })
    }

    const addPresetMapping = (from: string, to: string) => {
      if (stateRef.current.modelMappings.some((m) => m.from === from)) {
        useAppStore.getState().showInfo(t('admin.accounts.mappingExists', { model: from }))
        return
      }
      update({ modelMappings: [...stateRef.current.modelMappings, { from, to }] })
    }

    const addAntigravityModelMapping = () => {
      update({ antigravityModelMappings: [...stateRef.current.antigravityModelMappings, { from: '', to: '' }] })
    }

    const removeAntigravityModelMapping = (index: number) => {
      update({ antigravityModelMappings: stateRef.current.antigravityModelMappings.filter((_, i) => i !== (index)) })
    }

    const addAntigravityPresetMapping = (from: string, to: string) => {
      if (stateRef.current.antigravityModelMappings.some((m) => m.from === from)) {
        useAppStore.getState().showInfo(t('admin.accounts.mappingExists', { model: from }))
        return
      }
      update({ antigravityModelMappings: [...stateRef.current.antigravityModelMappings, { from, to }] })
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

    const splitTempUnschedKeywords = (value: string) => {
      return value
        .split(/[,;]/)
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
    }

    const needsMixedChannelCheck = (platform: AccountPlatform) => platform === 'antigravity' || platform === 'anthropic'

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
      update({ mixedChannelWarningRawMessage: opts.message || opts.response?.message || t('admin.accounts.failedToCreate') })
      update({ mixedChannelWarningAction: opts.onConfirm })
      update({ showMixedChannelWarning: true })
    }

    const withAntigravityConfirmFlag = (payload: CreateAccountRequest): CreateAccountRequest => {
      const normalizedPayload = {
        ...payload,
        extra: withUpstreamRequestIdHeader(payload.extra)
      }
      if (needsMixedChannelCheck(payload.platform) && stateRef.current.antigravityMixedChannelConfirmed) {
        return {
          ...normalizedPayload,
          confirm_mixed_channel_risk: true
        }
      }
      const cloned = { ...normalizedPayload }
      delete cloned.confirm_mixed_channel_risk
      return cloned
    }

    const ensureAntigravityMixedChannelConfirmed = async (onConfirm: () => Promise<void>): Promise<boolean> => {
      if (!needsMixedChannelCheck(stateRef.current.form.platform)) {
        return true
      }
      if (stateRef.current.antigravityMixedChannelConfirmed) {
        return true
      }

      try {
        const result = await adminAPI.accounts.checkMixedChannelRisk({
          platform: stateRef.current.form.platform,
          group_ids: stateRef.current.form.group_ids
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
        useAppStore.getState().showError(error.response?.data?.message || error.response?.data?.detail || t('admin.accounts.failedToCreate'))
        return false
      }
    }

    const createAccountWithOutboundIdentity = (payload: CreateAccountRequest) => {
      const codexCLI = payload.platform === 'openai' && ['oauth', 'apikey'].includes(payload.type)
        ? codexCLICreateSettings.current?.prepareCreate() : null
      return adminAPI.accounts.create({
        ...payload,
        credentials: {
          ...payload.credentials,
          ...(codexCLI ? { codex_cli: codexCLI } : {}),
          ...(stateRef.current.outboundIdentitySelection ? { outbound_identity: stateRef.current.outboundIdentitySelection } : {})
        }
      })
    }

    const submitCreateAccount = async (payload: CreateAccountRequest, run = oauthFlowGenerationRef.current) => {
      if (run !== oauthFlowGenerationRef.current || stateRef.current.submitting) return
      const owner = Symbol('account-create')
      createSubmissionOwnerRef.current = owner
      const isCurrent = () => run === oauthFlowGenerationRef.current && createSubmissionOwnerRef.current === owner
      update({ submitting: true })
      try {
        const account = await createAccountWithOutboundIdentity(withAntigravityConfirmFlag(payload))
        if (!isCurrent()) return
        const modelMapping = payload.credentials.model_mapping
        const hasConcreteMappedTarget = payload.type === 'apikey' &&
          typeof modelMapping === 'object' &&
          modelMapping !== null &&
          Object.values(modelMapping).some((target) =>
            typeof target === 'string' && target.trim() !== '' && !target.includes('*')
          )
        if (stateRef.current.upstreamModelsPreviewed || hasConcreteMappedTarget) {
          try {
            const result = await adminAPI.accounts.syncUpstreamModels(account.id)
            if (!isCurrent()) return
            const warnings = result.warnings ?? []
            if (warnings.some(warning => warning.code === 'upstream_model_metadata_incomplete')) {
              useAppStore.getState().showWarning(t('admin.accounts.syncUpstreamModelsMetadataIncomplete'))
            } else if (warnings.some(warning => warning.code === 'upstream_model_metadata_partial')) {
              useAppStore.getState().showWarning(t('admin.accounts.syncUpstreamModelsMetadataPartial'))
            }
          } catch {
            if (!isCurrent()) return
            useAppStore.getState().showWarning(t('admin.accounts.syncUpstreamModelsFailed'))
          }
        }
        useAppStore.getState().showSuccess(t('admin.accounts.accountCreated'))
        emit('created')
        handleClose()
      } catch (error: any) {
        if (!isCurrent()) return
        if (error.response?.status === 409 && error.response?.data?.error === 'mixed_channel_warning' && needsMixedChannelCheck(stateRef.current.form.platform)) {
          openMixedChannelDialog({
            message: error.response?.data?.message,
            onConfirm: async () => {
              update({ antigravityMixedChannelConfirmed: true })
              await submitCreateAccount(payload, run)
            }
          })
          return
        }
        useAppStore.getState().showError(error.response?.data?.message || error.response?.data?.detail || t('admin.accounts.failedToCreate'))
      } finally {
        if (createSubmissionOwnerRef.current === owner) {
          createSubmissionOwnerRef.current = undefined
          update({ submitting: false })
        }
      }
    }

    // Methods
    const resetForm = () => {
      oauthFlowGenerationRef.current += 1
      update({ oauthInputMethod: 'manual' })
      createSubmissionOwnerRef.current = undefined
      update({ submitting: false })
      update({ step: 1 })
      updateForm({ name: '' })
      updateForm({ notes: '' })
      updateForm({ platform: 'anthropic' })
      updateForm({ type: 'oauth' })
      updateForm({ credentials: {} })
      updateForm({ proxy_id: null })
      updateForm({ concurrency: 10 })
      updateForm({ load_factor: null })
      updateForm({ priority: 1 })
      updateForm({ rate_multiplier: 1 })
      updateForm({ group_ids: [] })
      updateForm({ expires_at: null })
      update({ accountCategory: 'oauth-based' })
      update({ addMethod: 'oauth' })
      update({ accountMode: 'payg' })
      update({ openCodeAccountMode: 'zen' })
      update({ ollamaAccountMode: 'ollama_legacy' })
      update({ ollamaMonthlyCreditUsdInput: '60' })
      update({ apiProtocol: 'adaptive' })
      update({ openCodeGoProtocolRules: cloneOpenCodeGoProtocolRules(defaultOpenCodeProtocolRules('zen')) })
      update({ adaptiveBaseUrls: { chat_completions: '', anthropic: '', responses: '' } })
      update({ apiKeyBaseUrl: 'https://api.anthropic.com' })
      update({ stepFunUsageQuery: '' })
      update({ apiKeyValue: '' })
      update({ upstreamRequestIdHeader: '' })
      update({ editQuotaLimit: null })
      update({ editQuotaDailyLimit: null })
      update({ editQuotaWeeklyLimit: null })
      update({ editDailyResetMode: null })
      update({ editDailyResetHour: null })
      update({ editWeeklyResetMode: null })
      update({ editWeeklyResetDay: null })
      update({ editWeeklyResetHour: null })
      update({ editResetTimezone: null })
      update({ modelMappings: [] })
      update({ openAICompactModelMappings: [] })
      update({ modelRestrictionMode: 'whitelist' })
      update({ stepFunOAuthSession: undefined })
      update({ allowedModels: [...claudeModels] })

      update({ antigravityModelRestrictionMode: 'mapping' })
      update({ antigravityWhitelistModels: [] })
      fetchAntigravityDefaultMappings().then(mappings => { update({ antigravityModelMappings: [...mappings] }) })
      update({ poolModeEnabled: false })
      update({ poolModeRetryCount: DEFAULT_POOL_MODE_RETRY_COUNT })
      update({ poolModeRetryStatusCodesInput: '' })
      update({ explicitCacheUpstreamEnabled: false })
      update({ explicitCacheUpstreamMaxTTL: '' })
      update({ customErrorCodesEnabled: false })
      update({ selectedErrorCodes: [] })
      update({ customErrorCodeInput: null })
      update({ headerOverrideEnabled: false })
      update({ headerOverrideRows: [] })
      update({ openAIImagesUrlToB64JsonEnabled: false })
      update({ openAIImageSizeTiers: [...OPENAI_IMAGE_SIZE_TIERS] })
      update({ openAIImageGenerationEnabled: true })
      update({ grokOAuthCustomBaseUrlEnabled: false })
      update({ grokOAuthBaseUrl: '' })
      update({ interceptWarmupRequests: false })
      update({ autoPauseOnExpired: true })
      update({ openaiPassthroughEnabled: false })
      update({ openaiAccountUserAgent: '' })
      update({ outboundIdentitySelection: null })
      update({ codexCLIBridgeEnabled: false })
      update({ codexCLITaskOnlyEnabled: false })
      update({ codexCLIConfigTOML: '' })
      update({ codexCLIDraftTouched: false })
      update({ openaiOAuthSessionSharingEnabled: false })
      update({ openaiPassthroughModelFilterEnabled: false })
      update({ openaiFlattenNamespacesEnabled: false })
      update({ openAILongContextBillingEnabled: false })
      update({ openAILongContextBillingTouched: false })
      update({ openAIIgnoreDefaultServiceTierDowngradeEnabled: false })
      update({ openAICompactMode: 'auto' })
      update({ openAIResponsesMode: 'auto' })
      update({ openAIImagesUrlToB64JsonEnabled: false })
      update({ openAIEndpointCapabilities: ['chat_completions', 'embeddings'] })
      update({ openaiOAuthResponsesWebSocketV2Mode: OPENAI_WS_MODE_OFF })
      update({ openaiAPIKeyResponsesWebSocketV2Mode: OPENAI_WS_MODE_OFF })
      update({ codexCLIOnlyEnabled: false })
      update({ codexFingerprintMode: 'device' })
      update({ codexEnvironmentTimezone: '' })
      update({ codexEgressCountry: '' })
      update({ anthropicPassthroughEnabled: false })
      update({ anthropicAPIKeyAuthScheme: 'x_api_key' })
      update({ webSearchEmulationMode: 'default' })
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
      update({ allowOverages: false })
      update({ antigravityAccountType: 'oauth' })
      update({ antigravityProjectId: '' })
      update({ upstreamBaseUrl: '' })
      update({ upstreamApiKey: '' })
      update({ vertexServiceAccountJson: '' })
      update({ vertexProjectId: '' })
      update({ vertexClientEmail: '' })
      update({ vertexLocation: 'global' })
      update({ vertexAuthMode: 'service_account' })
      update({ vertexApiKey: '' })
      update({ tempUnschedEnabled: false })
      update({ tempUnschedRules: [] })
      update({ geminiOAuthType: 'code_assist' })
      update({ geminiTierGoogleOne: 'google_one_free' })
      update({ geminiTierGcp: 'gcp_standard' })
      update({ geminiTierAIStudio: 'aistudio_free' })
      oauth.resetState()
      openaiOAuth.resetState()
      geminiOAuth.resetState()
      antigravityOAuth.resetState()
      grokOAuth.resetState()
      oauthFlowRef.current?.reset()
      update({ antigravityMixedChannelConfirmed: false })
      update({ upstreamModelsPreviewed: false })
      clearMixedChannelDialog()
    }

    const handleClose = () => {
      oauthFlowGenerationRef.current += 1
      update({ oauthInputMethod: 'manual' })
      createSubmissionOwnerRef.current = undefined
      update({ submitting: false })
      openaiOAuth.resetState()
      grokOAuth.resetState()
      openaiDeviceCodeGenerationRef.current += 1
      update({ openaiDeviceCode: null })
      update({ openaiDeviceCodePolling: false })
      update({ antigravityMixedChannelConfirmed: false })
      clearMixedChannelDialog()
      emit('close')
    }

    const buildOpenAIExtra = (base?: Record<string, unknown>): Record<string, unknown> | undefined => {
      if (stateRef.current.form.platform !== 'openai') {
        return base
      }

      const extra: Record<string, unknown> = { ...(base || {}) }
      if (stateRef.current.accountCategory === 'oauth-based') {
        extra.openai_oauth_responses_websockets_v2_mode = stateRef.current.openaiOAuthResponsesWebSocketV2Mode
        extra.openai_oauth_responses_websockets_v2_enabled = isOpenAIWSModeEnabled(stateRef.current.openaiOAuthResponsesWebSocketV2Mode)
      } else if (stateRef.current.accountCategory === 'apikey') {
        extra.openai_apikey_responses_websockets_v2_mode = stateRef.current.openaiAPIKeyResponsesWebSocketV2Mode
        extra.openai_apikey_responses_websockets_v2_enabled = isOpenAIWSModeEnabled(stateRef.current.openaiAPIKeyResponsesWebSocketV2Mode)
      }
      // 清理兼容旧键，统一改用分类型开关。
      delete extra.responses_websockets_v2_enabled
      delete extra.openai_ws_enabled
      if (stateRef.current.openaiPassthroughEnabled) {
        extra.openai_passthrough = true
      } else {
        delete extra.openai_passthrough
        delete extra.openai_oauth_passthrough
      }
      if (stateRef.current.form.type === 'oauth' && stateRef.current.openaiOAuthSessionSharingEnabled) {
        extra.openai_oauth_session_policy = {
          enabled: true,
          allowed_group_ids: [...stateRef.current.form.group_ids]
        }
      } else {
        delete extra.openai_oauth_session_policy
      }
      if (stateRef.current.openaiPassthroughEnabled && stateRef.current.openaiPassthroughModelFilterEnabled) {
        extra.openai_passthrough_model_filter = true
      } else {
        delete extra.openai_passthrough_model_filter
      }
      // 缺省即保留 namespace，不写空值，避免 extra 里堆积默认项
      if (stateRef.current.form.type === 'oauth' && stateRef.current.openaiFlattenNamespacesEnabled) {
        extra.openai_responses_flatten_namespaces = true
      } else {
        delete extra.openai_responses_flatten_namespaces
      }
      extra.openai_long_context_billing_enabled = stateRef.current.openAILongContextBillingEnabled
      if (stateRef.current.accountCategory === 'apikey' && ignoreDefaultTierDowngrade) {
        extra[OPENAI_IGNORE_DEFAULT_SERVICE_TIER_DOWNGRADE_EXTRA_KEY] = true
      } else {
        delete extra[OPENAI_IGNORE_DEFAULT_SERVICE_TIER_DOWNGRADE_EXTRA_KEY]
      }

      if (stateRef.current.accountCategory === 'oauth-based' && stateRef.current.codexCLIOnlyEnabled) {
        extra.codex_cli_only = true
      } else {
        delete extra.codex_cli_only
      }
      delete extra.codex_cli_only_allowed_clients
      // The retired app-server exception must never be persisted by newly created accounts.
      delete extra.codex_cli_only_allow_app_server
      if (stateRef.current.form.type === 'oauth') {
        extra.codex_fingerprint_mode = stateRef.current.codexFingerprintMode
        const envTz = stateRef.current.codexEnvironmentTimezone.trim()
        if (envTz) {
          extra.codex_environment_timezone = envTz
        } else {
          // Empty means "follow the global default"; do not persist the key.
          delete extra.codex_environment_timezone
        }
        const egressCountry = stateRef.current.codexEgressCountry.trim().toUpperCase()
        if (egressCountry) {
          extra.egress_country = egressCountry
        } else {
          // Empty means "follow the global default"; do not persist the key.
          delete extra.egress_country
        }
      } else {
        delete extra.codex_fingerprint_mode
        delete extra.codex_environment_timezone
        delete extra.egress_country
      }
      if (stateRef.current.openAICompactMode !== 'auto') {
        extra.openai_compact_mode = stateRef.current.openAICompactMode
      } else {
        delete extra.openai_compact_mode
      }

      if (
        stateRef.current.accountCategory === 'apikey' &&
        openAITextGenerationCapabilityEnabled &&
        stateRef.current.openAIResponsesMode !== 'auto'
      ) {
        extra.openai_responses_mode = stateRef.current.openAIResponsesMode
      } else {
        delete extra.openai_responses_mode
      }

      if (stateRef.current.accountCategory === 'apikey' && stateRef.current.openAIImagesUrlToB64JsonEnabled) {
        extra.images_url_to_b64_json = true
      } else {
        delete extra.images_url_to_b64_json
      }
      applyOpenAIImageSizeTiersToExtra(extra, stateRef.current.openAIImageSizeTiers)
      if (!stateRef.current.openAIImageGenerationEnabled) {
        extra.openai_image_generation_enabled = false
      }

      return Object.keys(extra).length > 0 ? extra : undefined
    }

    const withUpstreamRequestIdHeader = (
      extra?: Record<string, unknown>
    ): Record<string, unknown> | undefined => {
      const name = stateRef.current.upstreamRequestIdHeader.trim()
      if (!name) {
        return extra
      }
      return { ...(extra || {}), upstream_request_id_header: name }
    }

    const buildOpenAICodexImportExtra = (): Record<string, unknown> | undefined => {
      const extra = buildOpenAIExtra()
      if (!extra) {
        return undefined
      }
      if (!stateRef.current.openAILongContextBillingTouched) {
        delete extra.openai_long_context_billing_enabled
      }
      return Object.keys(extra).length > 0 ? extra : undefined
    }

    const buildAnthropicExtra = (base?: Record<string, unknown>): Record<string, unknown> | undefined => {
      if (stateRef.current.form.platform !== 'anthropic' || stateRef.current.accountCategory !== 'apikey') {
        return base
      }

      const extra: Record<string, unknown> = { ...(base || {}) }
      if (stateRef.current.anthropicPassthroughEnabled) {
        extra.anthropic_passthrough = true
      } else {
        delete extra.anthropic_passthrough
      }
      if (stateRef.current.anthropicAPIKeyAuthScheme === 'authorization_bearer') {
        extra.anthropic_apikey_auth_scheme = 'authorization_bearer'
      } else {
        delete extra.anthropic_apikey_auth_scheme
      }
      if (stateRef.current.webSearchEmulationMode === 'default') {
        delete extra.web_search_emulation
      } else {
        extra.web_search_emulation = stateRef.current.webSearchEmulationMode
      }

      return Object.keys(extra).length > 0 ? extra : undefined
    }

    // Helper function to create account with mixed channel warning handling
    const doCreateAccount = async (payload: CreateAccountRequest) => {
      const run = oauthFlowGenerationRef.current
      const canContinue = await ensureAntigravityMixedChannelConfirmed(async () => {
        await submitCreateAccount(payload, run)
      })
      if (!canContinue || run !== oauthFlowGenerationRef.current) {
        return
      }
      await submitCreateAccount(payload, run)
    }

    // Handle mixed channel warning confirmation
    const handleMixedChannelConfirm = async () => {
      const action = stateRef.current.mixedChannelWarningAction
      if (!action) {
        clearMixedChannelDialog()
        return
      }
      clearMixedChannelDialog()
      await action()
    }

    const handleMixedChannelCancel = () => {
      clearMixedChannelDialog()
    }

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

    const applyVertexServiceAccountJson = (value: string) => {
      const raw = value.trim()
      if (!raw) {
        update({ vertexProjectId: '' })
        update({ vertexClientEmail: '' })
        return false
      }
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>
        const projectId = typeof parsed.project_id === 'string' ? parsed.project_id.trim() : ''
        const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : ''
        const privateKey = typeof parsed.private_key === 'string' ? parsed.private_key.trim() : ''
        if (!projectId || !clientEmail || !privateKey) {
          useAppStore.getState().showError(t('admin.accounts.vertexSaJsonMissingFields'))
          return false
        }
        update({ vertexProjectId: projectId })
        update({ vertexClientEmail: clientEmail })
        update({ vertexServiceAccountJson: JSON.stringify(parsed) })
        return true
      } catch {
        useAppStore.getState().showError(t('admin.accounts.vertexSaJsonInvalid'))
        return false
      }
    }

    const parseVertexServiceAccountJson = () => applyVertexServiceAccountJson(stateRef.current.vertexServiceAccountJson)

    const handleVertexServiceAccountFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
      const input = event.currentTarget
      const file = input.files?.[0]
      if (!file) return
      try {
        applyVertexServiceAccountJson(await file.text())
      } finally {
        input.value = ''
      }
    }

    const handleVertexServiceAccountDrop = async (event: React.DragEvent<HTMLDivElement>) => {
      update({ vertexServiceAccountDragActive: false })
      const file = event.dataTransfer?.files?.[0]
      if (!file) return
      applyVertexServiceAccountJson(await file.text())
    }

    const handleSubmit = async () => {
      if (stateRef.current.submitting) return
      // For OAuth-based type, handle OAuth flow (goes to step 2)
      if (isOAuthFlow) {
        if (!isGrokSSOInputMethod && !stateRef.current.form.name.trim()) {
          useAppStore.getState().showError(t('admin.accounts.pleaseEnterAccountName'))
          return
        }
        const canContinue = await ensureAntigravityMixedChannelConfirmed(async () => { update({ step: 2 }) })
        if (!canContinue) {
          return
        }
        update({ step: 2 })
        return
      }

      // For Bedrock type, create directly
      if (stateRef.current.form.platform === 'anthropic' && stateRef.current.accountCategory === 'bedrock') {
        if (!stateRef.current.form.name.trim()) {
          useAppStore.getState().showError(t('admin.accounts.pleaseEnterAccountName'))
          return
        }

        const credentials: Record<string, unknown> = {
          auth_mode: stateRef.current.bedrockAuthMode,
          aws_region: stateRef.current.bedrockRegion.trim() || 'us-east-1',
        }

        if (stateRef.current.bedrockAuthMode === 'sigv4') {
          if (!stateRef.current.bedrockAccessKeyId.trim()) {
            useAppStore.getState().showError(t('admin.accounts.bedrockAccessKeyIdRequired'))
            return
          }
          if (!stateRef.current.bedrockSecretAccessKey.trim()) {
            useAppStore.getState().showError(t('admin.accounts.bedrockSecretAccessKeyRequired'))
            return
          }
          credentials.aws_access_key_id = stateRef.current.bedrockAccessKeyId.trim()
          credentials.aws_secret_access_key = stateRef.current.bedrockSecretAccessKey.trim()
          if (stateRef.current.bedrockSessionToken.trim()) {
            credentials.aws_session_token = stateRef.current.bedrockSessionToken.trim()
          }
        } else {
          if (!stateRef.current.bedrockApiKeyValue.trim()) {
            useAppStore.getState().showError(t('admin.accounts.bedrockApiKeyRequired'))
            return
          }
          credentials.api_key = stateRef.current.bedrockApiKeyValue.trim()
        }

        if (stateRef.current.bedrockForceGlobal) {
          credentials.aws_force_global = 'true'
        }

        // Model mapping
        const modelMapping = buildModelMappingObject(
          stateRef.current.modelRestrictionMode, stateRef.current.allowedModels, stateRef.current.modelMappings
        )
        if (modelMapping) {
          credentials.model_mapping = modelMapping
        }

        // Pool mode
        if (stateRef.current.poolModeEnabled) {
          credentials.pool_mode = true
          credentials.pool_mode_retry_count = normalizePoolModeRetryCount(stateRef.current.poolModeRetryCount)
          const parsedRetryStatusCodes = parsePoolModeRetryStatusCodes(stateRef.current.poolModeRetryStatusCodesInput)
          if (parsedRetryStatusCodes.length > 0) {
            credentials.pool_mode_retry_status_codes = parsedRetryStatusCodes
          }
        }

        applyInterceptWarmup(credentials, stateRef.current.interceptWarmupRequests, 'create')

        await createAccountAndFinish('anthropic', 'bedrock' as AccountType, credentials)
        return
      }

      // For Antigravity upstream type, create directly
      if (stateRef.current.form.platform === 'antigravity' && stateRef.current.antigravityAccountType === 'upstream') {
        if (!stateRef.current.form.name.trim()) {
          useAppStore.getState().showError(t('admin.accounts.pleaseEnterAccountName'))
          return
        }
        if (!stateRef.current.upstreamBaseUrl.trim()) {
          useAppStore.getState().showError(t('admin.accounts.upstream.pleaseEnterBaseUrl'))
          return
        }
        if (!stateRef.current.upstreamApiKey.trim()) {
          useAppStore.getState().showError(t('admin.accounts.upstream.pleaseEnterApiKey'))
          return
        }

        // Build upstream credentials (and optional model restriction)
        const credentials: Record<string, unknown> = {
          base_url: stateRef.current.upstreamBaseUrl.trim(),
          api_key: stateRef.current.upstreamApiKey.trim()
        }

        // Antigravity 只使用映射模式
        const antigravityModelMapping = buildModelMappingObject(
          'mapping',
          [],
          stateRef.current.antigravityModelMappings
        )
        if (antigravityModelMapping) {
          credentials.model_mapping = antigravityModelMapping
        }

        applyInterceptWarmup(credentials, stateRef.current.interceptWarmupRequests, 'create')

        const extra = buildAntigravityExtra()
        await createAccountAndFinish(stateRef.current.form.platform, 'apikey', credentials, extra)
        return
      }

      if ((stateRef.current.form.platform === 'gemini' || stateRef.current.form.platform === 'anthropic') && stateRef.current.accountCategory === 'service_account') {
        if (!stateRef.current.form.name.trim()) {
          useAppStore.getState().showError(t('admin.accounts.pleaseEnterAccountName'))
          return
        }
        if (vertexUsesApiKey) {
          if (!stateRef.current.vertexApiKey.trim()) {
            useAppStore.getState().showError(t('admin.accounts.vertexApiKeyRequired'))
            return
          }
          const projectId = stateRef.current.vertexProjectId.trim()
          if (projectId && !stateRef.current.vertexLocation.trim()) {
            useAppStore.getState().showError(t('admin.accounts.vertexLocationRequired'))
            return
          }
          const credentials: Record<string, unknown> = {
            auth_mode: 'apikey',
            api_key: stateRef.current.vertexApiKey.trim(),
            location: stateRef.current.vertexLocation.trim() || 'global',
            tier_id: 'vertex'
          }
          if (projectId) {
            credentials.project_id = projectId
          }
          await createAccountAndFinish(stateRef.current.form.platform, 'service_account' as AccountType, credentials)
          return
        }
        if (!parseVertexServiceAccountJson()) {
          return
        }
        if (!stateRef.current.vertexLocation.trim()) {
          useAppStore.getState().showError(t('admin.accounts.vertexLocationRequired'))
          return
        }
        const credentials: Record<string, unknown> = {
          service_account_json: stateRef.current.vertexServiceAccountJson.trim(),
          project_id: stateRef.current.vertexProjectId.trim(),
          client_email: stateRef.current.vertexClientEmail.trim(),
          location: stateRef.current.vertexLocation.trim(),
          tier_id: 'vertex'
        }
        await createAccountAndFinish(stateRef.current.form.platform, 'service_account' as AccountType, credentials)
        return
      }

      // For apikey type, create directly
      if (!stateRef.current.form.name.trim()) {
        useAppStore.getState().showError(t('admin.accounts.pleaseEnterAccountName'))
        return
      }
      if (!stateRef.current.apiKeyValue.trim()) {
        useAppStore.getState().showError(t('admin.accounts.pleaseEnterApiKey'))
        return
      }

      // Determine default base URL based on platform
      const defaultBaseUrl =
        stateRef.current.form.platform === 'openai'
          ? 'https://api.openai.com'
          : stateRef.current.form.platform === 'gemini'
            ? 'https://generativelanguage.googleapis.com'
            : stateRef.current.form.platform === 'grok'
              ? 'https://api.x.ai/v1'
              : stateRef.current.form.platform === 'typesafe'
                ? 'https://api.typesafe.ai'
              : 'https://api.anthropic.com'

      // Build credentials with optional model mapping
      const credentials: Record<string, unknown> = {
        base_url: stateRef.current.apiKeyBaseUrl.trim() || defaultBaseUrl,
        api_key: stateRef.current.apiKeyValue.trim()
      }
      if (stateRef.current.form.platform === 'gemini' && isOfficialGeminiBaseUrl(stateRef.current.apiKeyBaseUrl)) {
        credentials.tier_id = stateRef.current.geminiTierAIStudio
      }

      // 多协议 API Key 供应商：账号模式 + 协议 + 对应端点写入凭据；后端按 account_mode 路由
      // 额度/余额探测，按 api_protocol 路由转发端点与格式。注意这些 apikey 平台走本函数的
      // 通用路径（直接 doCreateAccount），不经过 createAccountAndFinish。
      if (isMultiProtocolApiKeyPlatform(stateRef.current.form.platform)) {
        credentials.account_mode = currentOpenCodeOrCNMode()
        if (stateRef.current.form.platform === 'ollama_cloud' && stateRef.current.ollamaAccountMode === 'ollama_credits') {
          // Ollama Cloud credits 模式需同时录入月度信用额度（USD）作为分母。
          const monthlyCreditUsd = parseOllamaMonthlyCreditUsd(stateRef.current.ollamaMonthlyCreditUsdInput)
          if (monthlyCreditUsd === null) {
            useAppStore.getState().showError(t('admin.accounts.ollamaCloud.accountMode.monthlyCreditUsdInvalid'))
            return
          }
          credentials.monthly_credit_usd = monthlyCreditUsd
        }
        credentials.api_protocol = stateRef.current.apiProtocol
        if (stateRef.current.form.platform === 'stepfun') credentials.region = String(credentials.base_url).startsWith('https://api.stepfun.ai/') ? 'global' : 'cn'
        if (stateRef.current.apiProtocol === 'adaptive') {
          const defaults = defaultCNAdaptiveBaseUrls(stateRef.current.form.platform, currentOpenCodeOrCNMode())
          const protocolBaseUrls: Record<string, string> = {}
          for (const item of cnAdaptiveProtocolOptions) {
            protocolBaseUrls[item.value] = (stateRef.current.adaptiveBaseUrls[item.value] || defaults[item.value]).trim()
          }
          credentials.api_base_urls = protocolBaseUrls
          credentials.base_url = protocolBaseUrls.chat_completions
        }
        const resolvedCNBase = (
          stateRef.current.apiKeyBaseUrl.trim() || defaultCNBaseUrl(stateRef.current.form.platform, currentOpenCodeOrCNMode(), stateRef.current.apiProtocol)
        ).trim()
        if (stateRef.current.apiProtocol !== 'adaptive' && resolvedCNBase) {
          credentials.base_url = resolvedCNBase
        }
        if (stateRef.current.form.platform === 'stepfun' && isStepFunPlanCNBase(String(credentials.base_url)) && stateRef.current.stepFunUsageQuery) {
          credentials.stepfun_usage_query = stateRef.current.stepFunUsageQuery
        }
        // 智谱团队版 Coding Plan：组织/项目 ID 写入凭据（非空才写）
        if (stateRef.current.form.platform === 'zhipu' && stateRef.current.accountMode === 'coding') {
          if (stateRef.current.zhipuOrganization.trim()) credentials.zhipu_organization = stateRef.current.zhipuOrganization.trim()
          if (stateRef.current.zhipuProject.trim()) credentials.zhipu_project = stateRef.current.zhipuProject.trim()
        }
        if (providerRoutesByModel(stateRef.current.form.platform)) {
          applyOpenCodeGoProtocolRules(credentials, stateRef.current.openCodeGoProtocolRules, 'create')
        }
      }

      // Add model mapping if configured（OpenAI 开启自动透传时不应用）
      if (!isOpenAIModelRestrictionDisabled) {
        const modelMapping = buildModelMappingObject(stateRef.current.modelRestrictionMode, stateRef.current.allowedModels, stateRef.current.modelMappings)
        if (modelMapping) {
          credentials.model_mapping = modelMapping
        }
      }
      if (stateRef.current.form.platform === 'openai') {
        applyOpenAIEndpointCapabilities(credentials)
        const compactModelMapping = buildOpenAICompactModelMapping()
        if (compactModelMapping) {
          credentials.compact_model_mapping = compactModelMapping
        }
      }

      // Add pool mode if enabled
      if (stateRef.current.poolModeEnabled) {
        credentials.pool_mode = true
        credentials.pool_mode_retry_count = normalizePoolModeRetryCount(stateRef.current.poolModeRetryCount)
        const parsedRetryStatusCodes = parsePoolModeRetryStatusCodes(stateRef.current.poolModeRetryStatusCodesInput)
        if (parsedRetryStatusCodes.length > 0) {
          credentials.pool_mode_retry_status_codes = parsedRetryStatusCodes
        }
      }

      applyExplicitCacheUpstreamCredentials(
        credentials,
        stateRef.current.form.platform === 'gemini' && !isOfficialGeminiBaseUrl(stateRef.current.apiKeyBaseUrl) && stateRef.current.explicitCacheUpstreamEnabled,
        stateRef.current.explicitCacheUpstreamMaxTTL
      )

      // Add custom error codes if enabled
      if (stateRef.current.customErrorCodesEnabled) {
        credentials.custom_error_codes_enabled = true
        credentials.custom_error_codes = [...stateRef.current.selectedErrorCodes]
      }

      // Add header override if enabled for this API-key platform
      if (isHeaderOverrideCapable(stateRef.current.form.platform, 'apikey')) {
        if (stateRef.current.headerOverrideEnabled) {
          const headerError = validateHeaderOverrideRows(stateRef.current.headerOverrideRows, {
          allowVariables: headerOverrideAllowVariables
        })
          if (headerError) {
            useAppStore.getState().showError(t(`admin.accounts.headerOverride.${headerError}`))
            return
          }
        }
        applyHeaderOverride(credentials, stateRef.current.headerOverrideEnabled, stateRef.current.headerOverrideRows, 'create')
      }

      applyInterceptWarmup(credentials, stateRef.current.interceptWarmupRequests, 'create')
      if (!applyTempUnschedConfig(credentials)) {
        return
      }

      updateForm({ credentials: credentials })
      if (stateRef.current.form.platform === 'openai') {
        applyOpenAIAccountUserAgent(credentials)
      }
      const extra = buildAnthropicExtra(buildOpenAIExtra())

      await doCreateAccount({
        ...stateRef.current.form,
        concurrency: resolvedConcurrency,
        load_factor: resolvedLoadFactor ?? undefined,
        priority: resolvedPriority,
        rate_multiplier: resolvedRateMultiplier,
        group_ids: stateRef.current.form.group_ids,
        extra,
        auto_pause_on_expired: stateRef.current.autoPauseOnExpired
      })
    }

    const goBackToBasicInfo = () => {
      oauthFlowGenerationRef.current += 1
      update({ oauthInputMethod: 'manual' })
      createSubmissionOwnerRef.current = undefined
      update({ submitting: false })
      openaiDeviceCodeGenerationRef.current += 1
      update({ openaiDeviceCode: null })
      update({ openaiDeviceCodePolling: false })
      update({ step: 1 })
      oauth.resetState()
      openaiOAuth.resetState()
      geminiOAuth.resetState()
      antigravityOAuth.resetState()
      grokOAuth.resetState()
      oauthFlowRef.current?.reset()
    }

    const handleGenerateUrl = async () => {
      oauthFlowGenerationRef.current += 1
      if (stateRef.current.form.platform === 'openai') {
        await openaiOAuth.generateAuthUrl(stateRef.current.form.proxy_id)
      } else if (stateRef.current.form.platform === 'gemini') {
        await geminiOAuth.generateAuthUrl(
          stateRef.current.form.proxy_id,
          oauthFlowRef.current?.projectId,
          stateRef.current.geminiOAuthType,
          geminiSelectedTier
        )
      } else if (stateRef.current.form.platform === 'antigravity') {
        await antigravityOAuth.generateAuthUrl(stateRef.current.form.proxy_id)
      } else if (stateRef.current.form.platform === 'grok') {
        await grokOAuth.generateAuthUrl(stateRef.current.form.proxy_id)
      } else {
        await oauth.generateAuthUrl(stateRef.current.addMethod, stateRef.current.form.proxy_id)
      }
    }

    const handleValidateRefreshToken = (rt: string) => {
      if (stateRef.current.form.platform === 'openai') {
        handleOpenAIValidateRT(rt)
      } else if (stateRef.current.form.platform === 'antigravity') {
        handleAntigravityValidateRT(rt)
      } else if (stateRef.current.form.platform === 'grok') {
        handleGrokValidateRT(rt)
      }
    }

    const handleValidateSessionToken = (_sessionToken: string) => {
      // Session token validation removed
    }

    const formatDateTimeLocal = formatDateTimeLocalInput
    const parseDateTimeLocal = parseDateTimeLocalInput

    // Create account and handle success/failure
    const createAccountAndFinish = async (
      platform: AccountPlatform,
      type: AccountType,
      credentials: Record<string, unknown>,
      extra?: Record<string, unknown>
    ) => {
        if (platform === 'openai') {
            applyOpenAIAccountUserAgent(credentials)
        }
      if (!applyTempUnschedConfig(credentials)) {
        return
      }
      // Inject quota limits for apikey/bedrock/service_account accounts
      let finalExtra = extra
      if (supportsAccountQuota(type)) {
        const quotaExtra: Record<string, unknown> = { ...(extra || {}) }
        if (stateRef.current.editQuotaLimit != null && stateRef.current.editQuotaLimit > 0) {
          quotaExtra.quota_limit = stateRef.current.editQuotaLimit
        }
        if (stateRef.current.editQuotaDailyLimit != null && stateRef.current.editQuotaDailyLimit > 0) {
          quotaExtra.quota_daily_limit = stateRef.current.editQuotaDailyLimit
        }
        if (stateRef.current.editQuotaWeeklyLimit != null && stateRef.current.editQuotaWeeklyLimit > 0) {
          quotaExtra.quota_weekly_limit = stateRef.current.editQuotaWeeklyLimit
        }
        // Quota reset mode config
        if (stateRef.current.editDailyResetMode === 'fixed') {
          quotaExtra.quota_daily_reset_mode = 'fixed'
          quotaExtra.quota_daily_reset_hour = stateRef.current.editDailyResetHour ?? 0
        }
        if (stateRef.current.editWeeklyResetMode === 'fixed') {
          quotaExtra.quota_weekly_reset_mode = 'fixed'
          quotaExtra.quota_weekly_reset_day = stateRef.current.editWeeklyResetDay ?? 1
          quotaExtra.quota_weekly_reset_hour = stateRef.current.editWeeklyResetHour ?? 0
        }
        if (stateRef.current.editDailyResetMode === 'fixed' || stateRef.current.editWeeklyResetMode === 'fixed') {
          quotaExtra.quota_reset_timezone = stateRef.current.editResetTimezone || 'UTC'
        }
        // Quota notify config
        writeQuotaNotifyToExtra(quotaExtra, 'create')
        if (Object.keys(quotaExtra).length > 0) {
          finalExtra = quotaExtra
        }
      }
      if (platform === 'openai') {
        if (type === 'apikey') {
          applyOpenAIEndpointCapabilities(credentials)
        }
        const compactModelMapping = buildOpenAICompactModelMapping()
        if (compactModelMapping) {
          credentials.compact_model_mapping = compactModelMapping
        } else {
          delete credentials.compact_model_mapping
        }
      }
      if (platform === 'grok') {
        if (!credentials.base_url) {
          credentials.base_url = stateRef.current.apiKeyBaseUrl.trim() || 'https://api.x.ai/v1'
        }
        const modelMapping = buildModelMappingObject(stateRef.current.modelRestrictionMode, stateRef.current.allowedModels, stateRef.current.modelMappings)
        if (modelMapping) {
          credentials.model_mapping = modelMapping
        } else {
          delete credentials.model_mapping
        }
      }
      await doCreateAccount({
        name: stateRef.current.form.name,
        notes: stateRef.current.form.notes,
        platform,
        type,
        credentials,
        extra: finalExtra,
        proxy_id: stateRef.current.form.proxy_id,
        concurrency: resolvedConcurrency,
        load_factor: resolvedLoadFactor ?? undefined,
        priority: resolvedPriority,
        rate_multiplier: resolvedRateMultiplier,
        group_ids: stateRef.current.form.group_ids,
        expires_at: stateRef.current.form.expires_at,
        auto_pause_on_expired: stateRef.current.autoPauseOnExpired
      })
    }

    const applyOpenAIAccountUserAgent = (credentials: Record<string, unknown>) => {
      const userAgent = stateRef.current.openaiAccountUserAgent.trim()
      if (userAgent) {
        credentials.user_agent = userAgent
      } else {
        delete credentials.user_agent
      }
    }

    // Grok 手动 RT 批量验证和创建
    const handleGrokValidateRT = async (refreshTokenInput: string) => {
      const run = ++oauthFlowGenerationRef.current
      if (!refreshTokenInput.trim()) return

      const refreshTokens = refreshTokenInput
        .split('\n')
        .map((rt) => rt.trim())
        .filter((rt) => rt)

      if (refreshTokens.length === 0) {
        {
          const __oauthError = t('admin.accounts.oauth.grok.pleaseEnterRefreshToken')
          grokOAuth.setError(__oauthError)
        }
        return
      }
      if (!validateGrokOAuthUpstreamConfig()) return

      grokOAuth.setLoading(true)
      {
        const __oauthError = ''
        grokOAuth.setError(__oauthError)
      }

      let successCount = 0
      let failedCount = 0
      const errors: string[] = []

      try {
        for (let i = 0; i < refreshTokens.length; i++) {
          try {
            const tokenInfo = await grokOAuth.validateRefreshToken(refreshTokens[i], stateRef.current.form.proxy_id)
            if (run !== oauthFlowGenerationRef.current) return
            if (!tokenInfo) {
              failedCount++
              errors.push(`#${i + 1}: ${grokOAuth.error || 'Validation failed'}`)
              {
                const __oauthError = ''
                grokOAuth.setError(__oauthError)
              }
              continue
            }

            const credentials = grokOAuth.buildCredentials(tokenInfo)
            applyGrokOAuthUpstreamConfig(credentials)
            const extra = grokOAuth.buildExtraInfo(tokenInfo)
            const accountName = refreshTokens.length > 1 ? `${stateRef.current.form.name || tokenInfo.email || 'Grok OAuth Account'} #${i + 1}` : (stateRef.current.form.name || tokenInfo.email || 'Grok OAuth Account')

            const modelMapping = buildModelMappingObject(stateRef.current.modelRestrictionMode, stateRef.current.allowedModels, stateRef.current.modelMappings)
            if (modelMapping) {
              credentials.model_mapping = modelMapping
            }
            if (!applyTempUnschedConfig(credentials)) {
              return
            }

            await createAccountWithOutboundIdentity({
              name: accountName,
              notes: stateRef.current.form.notes,
              platform: 'grok',
              type: 'oauth',
              credentials,
              extra: withUpstreamRequestIdHeader(extra),
              proxy_id: stateRef.current.form.proxy_id,
              concurrency: resolvedConcurrency,
              load_factor: resolvedLoadFactor ?? undefined,
              priority: resolvedPriority,
              rate_multiplier: resolvedRateMultiplier,
              group_ids: stateRef.current.form.group_ids,
              expires_at: stateRef.current.form.expires_at,
              auto_pause_on_expired: stateRef.current.autoPauseOnExpired
            })
            if (run !== oauthFlowGenerationRef.current) return
            successCount++
          } catch (error: any) {
            if (run !== oauthFlowGenerationRef.current) return
            failedCount++
            const errMsg = error.response?.data?.detail || error.message || 'Unknown error'
            errors.push(`#${i + 1}: ${errMsg}`)
          }
        }

        if (successCount > 0 && failedCount === 0) {
          useAppStore.getState().showSuccess(
            refreshTokens.length > 1
              ? t('admin.accounts.oauth.batchSuccess', { count: successCount })
              : t('admin.accounts.accountCreated')
          )
          emit('created')
          handleClose()
        } else if (successCount > 0) {
          useAppStore.getState().showWarning(t('admin.accounts.oauth.batchPartialSuccess', { success: successCount, failed: failedCount }))
          {
            const __oauthError = errors.join('\n')
            grokOAuth.setError(__oauthError)
          }
          emit('created')
        } else {
          {
            const __oauthError = errors.join('\n')
            grokOAuth.setError(__oauthError)
          }
          useAppStore.getState().showError(t('admin.accounts.oauth.batchFailed'))
        }
      } finally {
        if (run === oauthFlowGenerationRef.current) grokOAuth.setLoading(false)
      }
    }

    const handleGrokImportSSO = async (ssoInput: string) => {
      const run = ++oauthFlowGenerationRef.current
      // Align with OpenAI/Grok RT batch import: one token per line, no client-side dedupe.
      const ssoTokens = ssoInput
        .split('\n')
        .map((token) => token.trim())
        .filter((token) => token)
      if (ssoTokens.length === 0) return
      if (!validateGrokOAuthUpstreamConfig()) return

      grokOAuth.setLoading(true)
      {
        const __oauthError = ''
        grokOAuth.setError(__oauthError)
      }

      const credentials: Record<string, unknown> = {}
      applyGrokOAuthUpstreamConfig(credentials)
      const modelMapping = buildModelMappingObject(stateRef.current.modelRestrictionMode, stateRef.current.allowedModels, stateRef.current.modelMappings)
      if (modelMapping) {
        credentials.model_mapping = modelMapping
      }
      if (!applyTempUnschedConfig(credentials)) {
        grokOAuth.setLoading(false)
        return
      }

      try {
        const result = await adminAPI.grok.createFromSSO({
          sso_tokens: ssoTokens,
          name: stateRef.current.form.name || undefined,
          notes: stateRef.current.form.notes || undefined,
          proxy_id: stateRef.current.form.proxy_id,
          group_ids: stateRef.current.form.group_ids,
          credentials,
          concurrency: resolvedConcurrency,
          load_factor: resolvedLoadFactor ?? undefined,
          priority: resolvedPriority,
          rate_multiplier: resolvedRateMultiplier,
          expires_at: stateRef.current.form.expires_at,
          auto_pause_on_expired: stateRef.current.autoPauseOnExpired
        })
        if (run !== oauthFlowGenerationRef.current) return

        const successCount = result.created?.length || 0
        const failedCount = result.failed?.length || 0
        if (successCount > 0 && failedCount === 0) {
          useAppStore.getState().showSuccess(
            ssoTokens.length > 1
              ? t('admin.accounts.oauth.batchSuccess', { count: successCount })
              : t('admin.accounts.accountCreated')
          )
          emit('created')
          handleClose()
        } else if (successCount > 0 && failedCount > 0) {
          // Same as OpenAI/Grok RT: keep input, show failures, refresh list.
          useAppStore.getState().showWarning(
            t('admin.accounts.oauth.batchPartialSuccess', { success: successCount, failed: failedCount })
          )
          {
            const __oauthError = (result.failed || [])
            .map((item) => `#${item.index}: ${item.error || 'Unknown error'}`)
            .join('\n')
            grokOAuth.setError(__oauthError)
          }
          emit('created')
        } else {
          {
            const __oauthError = (result.failed || [])
            .map((item) => `#${item.index}: ${item.error || 'Unknown error'}`)
            .join('\n') || t('admin.accounts.oauth.grok.failedToConvertSSO')
            grokOAuth.setError(__oauthError)
          }
          useAppStore.getState().showError(t('admin.accounts.oauth.batchFailed'))
        }
      } catch (error: any) {
        if (run !== oauthFlowGenerationRef.current) return
        {
          const __oauthError = error.response?.data?.detail || error.message || t('admin.accounts.oauth.grok.failedToConvertSSO')
          grokOAuth.setError(__oauthError)
          useAppStore.getState().showError(__oauthError)
        }
      } finally {
        if (run === oauthFlowGenerationRef.current) grokOAuth.setLoading(false)
      }
    }

    /**
     * Grok password login: each line is email----password.
     * Password is only used for the authorize API call; buildCredentials never stores it.
     */
    const handleGrokAuthorizePassword = async (emailPasswordInput: string) => {
      const run = ++oauthFlowGenerationRef.current
      if (!emailPasswordInput.trim()) return
      if (!validateGrokOAuthUpstreamConfig()) return

      const lines = emailPasswordInput
        .split('\n')
        // Keep the password portion byte-for-byte; trim is only for determining
        // whether this textarea line is blank.
        .filter((line) => line.trim() && line.includes('----'))

      if (lines.length === 0) {
        {
          const __oauthError = t(
          'admin.accounts.oauth.grok.pleaseEnterPassword',
          'Please enter email----password (one per line)'
        )
          grokOAuth.setError(__oauthError)
        }
        return
      }

      grokOAuth.setLoading(true)
      {
        const __oauthError = ''
        grokOAuth.setError(__oauthError)
      }

      let successCount = 0
      let failedCount = 0
      const errors: string[] = []

      try {
        for (let i = 0; i < lines.length; i++) {
          try {
            const tokenInfo = await grokOAuth.authorizePassword(lines[i], stateRef.current.form.proxy_id)
            if (run !== oauthFlowGenerationRef.current) return
            if (!tokenInfo) {
              failedCount++
              errors.push(`#${i + 1}: ${grokOAuth.error || 'Authorization failed'}`)
              {
                const __oauthError = ''
                grokOAuth.setError(__oauthError)
              }
              continue
            }

            const credentials = grokOAuth.buildCredentials(tokenInfo)
            applyGrokOAuthUpstreamConfig(credentials)
            const extra = grokOAuth.buildExtraInfo(tokenInfo)
            const accountName =
              lines.length > 1
                ? `${stateRef.current.form.name || tokenInfo.email || 'Grok OAuth Account'} #${i + 1}`
                : stateRef.current.form.name || tokenInfo.email || 'Grok OAuth Account'

            const modelMapping = buildModelMappingObject(
              stateRef.current.modelRestrictionMode,
              stateRef.current.allowedModels,
              stateRef.current.modelMappings
            )
            if (modelMapping) {
              credentials.model_mapping = modelMapping
            }
            if (!applyTempUnschedConfig(credentials)) {
              return
            }

            await createAccountWithOutboundIdentity({
              name: accountName,
              notes: stateRef.current.form.notes,
              platform: 'grok',
              type: 'oauth',
              credentials,
              extra: withUpstreamRequestIdHeader(extra),
              proxy_id: stateRef.current.form.proxy_id,
              concurrency: resolvedConcurrency,
              load_factor: resolvedLoadFactor ?? undefined,
              priority: resolvedPriority,
              rate_multiplier: resolvedRateMultiplier,
              group_ids: stateRef.current.form.group_ids,
              expires_at: stateRef.current.form.expires_at,
              auto_pause_on_expired: stateRef.current.autoPauseOnExpired
            })
            if (run !== oauthFlowGenerationRef.current) return
            successCount++
          } catch (error: any) {
            if (run !== oauthFlowGenerationRef.current) return
            failedCount++
            const errMsg = error.response?.data?.detail || error.message || 'Unknown error'
            errors.push(`#${i + 1}: ${errMsg}`)
          }
        }

        if (successCount > 0 && failedCount === 0) {
          useAppStore.getState().showSuccess(
            lines.length > 1
              ? t('admin.accounts.oauth.batchSuccess', { count: successCount })
              : t('admin.accounts.accountCreated')
          )
          emit('created')
          handleClose()
        } else if (successCount > 0) {
          useAppStore.getState().showWarning(
            t('admin.accounts.oauth.batchPartialSuccess', {
              success: successCount,
              failed: failedCount
            })
          )
          {
            const __oauthError = errors.join('\n')
            grokOAuth.setError(__oauthError)
          }
          emit('created')
        } else {
          {
            const __oauthError = errors.join('\n')
            grokOAuth.setError(__oauthError)
          }
          useAppStore.getState().showError(t('admin.accounts.oauth.batchFailed'))
        }
      } finally {
        if (run === oauthFlowGenerationRef.current) grokOAuth.setLoading(false)
      }
    }

    // OpenAI OAuth 授权码兑换
    const createOpenAIAccountFromTokenInfo = async (tokenInfo: OpenAITokenInfo) => {
      const run = oauthFlowGenerationRef.current
      const oauthClient = openaiOAuth
      oauthClient.setLoading(true)
      {
        const __oauthError = ''
        oauthClient.setError(__oauthError)
      }
      try {
        const credentials = oauthClient.buildCredentials(tokenInfo)
        applyOpenAIAccountUserAgent(credentials)
        const oauthExtra = oauthClient.buildExtraInfo(tokenInfo) as Record<string, unknown> | undefined
        const extra = buildOpenAIExtra(oauthExtra)
        const shouldCreateOpenAI = stateRef.current.form.platform === 'openai'

        // Add model mapping for OpenAI OAuth accounts（透传模式下不应用）
        if (shouldCreateOpenAI && !isOpenAIModelRestrictionDisabled) {
          const modelMapping = buildModelMappingObject(stateRef.current.modelRestrictionMode, stateRef.current.allowedModels, stateRef.current.modelMappings)
          if (modelMapping) {
            credentials.model_mapping = modelMapping
          }
        }
        if (shouldCreateOpenAI) {
          const compactModelMapping = buildOpenAICompactModelMapping()
          if (compactModelMapping) {
            credentials.compact_model_mapping = compactModelMapping
          }
        }

        // 应用临时不可调度配置
        if (!applyTempUnschedConfig(credentials)) {
          return
        }

        if (shouldCreateOpenAI) {
          await createAccountWithOutboundIdentity({
            name: stateRef.current.form.name,
            notes: stateRef.current.form.notes,
            platform: 'openai',
            type: 'oauth',
            credentials,
            extra: withUpstreamRequestIdHeader(extra),
            proxy_id: stateRef.current.form.proxy_id,
            concurrency: resolvedConcurrency,
            load_factor: resolvedLoadFactor ?? undefined,
            priority: resolvedPriority,
            rate_multiplier: resolvedRateMultiplier,
            group_ids: stateRef.current.form.group_ids,
            expires_at: stateRef.current.form.expires_at,
            auto_pause_on_expired: stateRef.current.autoPauseOnExpired
          })
          if (run !== oauthFlowGenerationRef.current) return
          useAppStore.getState().showSuccess(t('admin.accounts.accountCreated'))
        }

        if (run !== oauthFlowGenerationRef.current) return
        emit('created')
        handleClose()
      } catch (error: any) {
        if (run !== oauthFlowGenerationRef.current) return
        {
          const __oauthError = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
          oauthClient.setError(__oauthError)
          useAppStore.getState().showError(__oauthError)
        }
      } finally {
        if (run === oauthFlowGenerationRef.current) oauthClient.setLoading(false)
      }
    }

    // The link panel creates the account server-side, so the modal only reports
    // success and closes, matching every other created-account path.
    const handleZhipuLinkCreated = () => {
      useAppStore.getState().showSuccess(t('admin.accounts.accountCreated'))
      emit('created')
      handleClose()
    }

    const handleOpenAIExchange = async (authCode: string) => {
      const oauthClient = openaiOAuth
      if (!authCode.trim() || !oauthClient.sessionId) return
      const stateToUse = (oauthFlowRef.current?.oauthState || oauthClient.oauthState || '').trim()
      if (!stateToUse) {
        {
          const __oauthError = t('admin.accounts.oauth.authFailed')
          oauthClient.setError(__oauthError)
          useAppStore.getState().showError(__oauthError)
        }
        return
      }
      const tokenInfo = await oauthClient.exchangeAuthCode(
        authCode.trim(),
        oauthClient.sessionId,
        stateToUse,
        stateRef.current.form.proxy_id
      )
      if (!tokenInfo) return
      await createOpenAIAccountFromTokenInfo(tokenInfo)
    }

    const handleStartOpenAIDeviceCode = async () => {
      const generation = ++openaiDeviceCodeGenerationRef.current
      update({ openaiDeviceCodePolling: false })
      const started = await openaiOAuth.startDeviceCode(stateRef.current.form.proxy_id)
      if (!started || generation !== openaiDeviceCodeGenerationRef.current) return
      update({ openaiDeviceCode: started })
      update({ openaiDeviceCodePolling: true })
      const intervalMs = Math.max(1, started.interval_seconds || 5) * 1000
      const startedAt = Date.now()
      const timeoutMs = 15 * 60 * 1000
      while (generation === openaiDeviceCodeGenerationRef.current) {
        const result = await openaiOAuth.pollDeviceCode(started.session_id)
        if (generation !== openaiDeviceCodeGenerationRef.current) return
        if (!result) {
          update({ openaiDeviceCodePolling: false })
          return
        }
        if ('pending' in result && result.pending) {
          if (Date.now() - startedAt >= timeoutMs) {
            update({ openaiDeviceCodePolling: false })
            useAppStore.getState().showError(t('admin.accounts.oauth.openai.deviceCodeTimeout'))
            return
          }
          await new Promise((resolve) => setTimeout(resolve, intervalMs))
          continue
        }
        update({ openaiDeviceCodePolling: false })
        await createOpenAIAccountFromTokenInfo(result as OpenAITokenInfo)
        return
      }
    }

    // OpenAI 手动 RT 批量验证和创建
    // OpenAI Mobile RT client_id
    const OPENAI_MOBILE_RT_CLIENT_ID = 'app_LlGpXReQgckcGGUo2JrYvtJK'

    const buildOpenAICodexImportCredentialExtras = (includeCLI = false): Record<string, unknown> | null => {
      const credentials: Record<string, unknown> = {}

      if (includeCLI && stateRef.current.codexCLIDraftTouched && codexCLICreateSettings.current) {
        try {
          const codexCLI = codexCLICreateSettings.current.prepareCreate()
          if (codexCLI) credentials.codex_cli = codexCLI
        } catch (error) {
          useAppStore.getState().showError(error instanceof Error ? error.message : t('codexCli.account.runtimeUnavailable'))
          return null
        }
      }
        applyOpenAIAccountUserAgent(credentials)
      if (!isOpenAIModelRestrictionDisabled) {
        const modelMapping = buildModelMappingObject(stateRef.current.modelRestrictionMode, stateRef.current.allowedModels, stateRef.current.modelMappings)
        if (modelMapping) {
          credentials.model_mapping = modelMapping
        }
      }

      const compactModelMapping = buildOpenAICompactModelMapping()
      if (compactModelMapping) {
        credentials.compact_model_mapping = compactModelMapping
      }

      if (!applyTempUnschedConfig(credentials)) {
        return null
      }
      return credentials
    }

    const formatCodexImportMessages = (messages?: CodexSessionImportMessage[]) => {
      return (messages || [])
        .map((item) => {
          const name = item.name ? ` ${item.name}` : ''
          return `#${item.index}${name}: ${item.message}`
        })
        .join('\n')
    }

    const isAgentIdentityImportContent = (content: string) => {
      const isAgentIdentityValue = (value: unknown): boolean => {
        if (Array.isArray(value)) return value.length > 0 && value.every(isAgentIdentityValue)
        if (!value || typeof value !== 'object') return false
        const record = value as Record<string, unknown>
        const authMode = record.auth_mode ?? record.authMode
        const agentIdentity = record.agent_identity ?? record.agentIdentity
        return (typeof authMode === 'string' && authMode.toLowerCase() === 'agentidentity')
          || (!!agentIdentity && typeof agentIdentity === 'object')
      }

      try {
        return isAgentIdentityValue(JSON.parse(content))
      } catch {
        const lines = content.split('\n').map((line) => line.trim()).filter(Boolean)
        if (lines.length === 0) return false
        try {
          return lines.every((line) => isAgentIdentityValue(JSON.parse(line)))
        } catch {
          return false
        }
      }
    }

    const handleOpenAIImportCodexSession = async (content: string) => {
      const oauthClient = openaiOAuth
      const trimmed = content.trim()
      if (!trimmed) {
        {
          const __oauthError = t('admin.accounts.oauth.openai.codexSessionEmpty')
          oauthClient.setError(__oauthError)
        }
        return
      }
      if (currentOAuthInputMethod() === 'agent_identity' && !isAgentIdentityImportContent(trimmed)) {
        {
          const __oauthError = t('admin.accounts.oauth.openai.agentIdentityInvalid')
          oauthClient.setError(__oauthError)
        }
        return
      }

      const credentialExtras = buildOpenAICodexImportCredentialExtras(!isAgentIdentityImportContent(trimmed))
      if (credentialExtras === null) {
        return
      }

      oauthClient.setLoading(true)
      {
        const __oauthError = ''
        oauthClient.setError(__oauthError)
      }

      try {
        const extra = buildOpenAICodexImportExtra()
        const result = await adminAPI.accounts.importCodexSession({
          content: trimmed,
          name: stateRef.current.form.name,
          notes: stateRef.current.form.notes || null,
          proxy_id: stateRef.current.form.proxy_id,
          concurrency: resolvedConcurrency,
          load_factor: resolvedLoadFactor ?? undefined,
          priority: resolvedPriority,
          rate_multiplier: resolvedRateMultiplier,
          group_ids: stateRef.current.form.group_ids,
          expires_at: stateRef.current.form.expires_at,
          auto_pause_on_expired: stateRef.current.autoPauseOnExpired,
          credential_extras: Object.keys(credentialExtras).length > 0 ? credentialExtras : undefined,
          extra: withUpstreamRequestIdHeader(extra),
          update_existing: true
        })

        const successCount = result.created + result.updated
        const params = {
          created: result.created,
          updated: result.updated,
          skipped: result.skipped,
          failed: result.failed
        }

        if (successCount > 0 && result.failed === 0) {
          useAppStore.getState().showSuccess(t('admin.accounts.oauth.openai.codexSessionImportSuccess', params))
          emit('created')
          handleClose()
          return
        }

        const errorText = formatCodexImportMessages(result.errors)
        const warningText = formatCodexImportMessages(result.warnings)
        {
          const __oauthError = [errorText, warningText].filter(Boolean).join('\n')
          oauthClient.setError(__oauthError)
        }

        if (result.failed === 0) {
          useAppStore.getState().showWarning(t('admin.accounts.oauth.openai.codexSessionImportSuccess', params))
          return
        }

        if (successCount > 0) {
          useAppStore.getState().showWarning(t('admin.accounts.oauth.openai.codexSessionImportPartial', params))
          emit('created')
          return
        }

        useAppStore.getState().showError(t('admin.accounts.oauth.openai.codexSessionImportFailed'))
      } catch (error: any) {
        {
          const __oauthError = error.response?.data?.detail ||
          error.response?.data?.message ||
          error.message ||
          t('admin.accounts.oauth.openai.codexSessionImportFailed')
          oauthClient.setError(__oauthError)
          useAppStore.getState().showError(__oauthError)
        }
      } finally {
        oauthClient.setLoading(false)
      }
    }

    const handleOpenAIImportCodexPAT = async (accessToken: string) => {
      const oauthClient = openaiOAuth
      const trimmed = accessToken.trim()
      if (!trimmed) {
        {
          const __oauthError = t('admin.accounts.oauth.openai.codexPatEmpty')
          oauthClient.setError(__oauthError)
        }
        return
      }

      const credentialExtras = buildOpenAICodexImportCredentialExtras()
      if (credentialExtras === null) {
        return
      }

      oauthClient.setLoading(true)
      {
        const __oauthError = ''
        oauthClient.setError(__oauthError)
      }

      try {
        const extra = buildOpenAICodexImportExtra()
        await adminAPI.accounts.createOpenAICodexPAT({
          access_token: trimmed,
          name: stateRef.current.form.name,
          notes: stateRef.current.form.notes || null,
          proxy_id: stateRef.current.form.proxy_id,
          concurrency: resolvedConcurrency,
          load_factor: resolvedLoadFactor ?? undefined,
          priority: resolvedPriority,
          rate_multiplier: resolvedRateMultiplier,
          group_ids: stateRef.current.form.group_ids,
          expires_at: stateRef.current.form.expires_at,
          auto_pause_on_expired: stateRef.current.autoPauseOnExpired,
          credential_extras: Object.keys(credentialExtras).length > 0 ? credentialExtras : undefined,
          extra: withUpstreamRequestIdHeader(extra)
        })

        useAppStore.getState().showSuccess(t('admin.accounts.accountCreated'))
        emit('created')
        handleClose()
      } catch (error: any) {
        {
          const __oauthError = error.response?.data?.detail ||
          error.response?.data?.message ||
          error.message ||
          t('admin.accounts.oauth.openai.codexPatImportFailed')
          oauthClient.setError(__oauthError)
          useAppStore.getState().showError(__oauthError)
        }
      } finally {
        oauthClient.setLoading(false)
      }
    }

    // OpenAI RT 批量验证和创建（共享逻辑）
    const handleOpenAIBatchRT = async (refreshTokenInput: string, clientId?: string) => {
      const run = ++oauthFlowGenerationRef.current
      const oauthClient = openaiOAuth
      if (!refreshTokenInput.trim()) return

      const refreshTokens = refreshTokenInput
        .split('\n')
        .map((rt) => rt.trim())
        .filter((rt) => rt)

      if (refreshTokens.length === 0) {
        {
          const __oauthError = t('admin.accounts.oauth.openai.pleaseEnterRefreshToken')
          oauthClient.setError(__oauthError)
        }
        return
      }

      oauthClient.setLoading(true)
      {
        const __oauthError = ''
        oauthClient.setError(__oauthError)
      }

      let successCount = 0
      let failedCount = 0
      const errors: string[] = []
      const shouldCreateOpenAI = stateRef.current.form.platform === 'openai'

      try {
        for (let i = 0; i < refreshTokens.length; i++) {
          try {
            const tokenInfo = await oauthClient.validateRefreshToken(
              refreshTokens[i],
              stateRef.current.form.proxy_id,
              clientId
            )
            if (run !== oauthFlowGenerationRef.current) return
            if (!tokenInfo) {
              failedCount++
              errors.push(`#${i + 1}: ${oauthClient.error || 'Validation failed'}`)
              {
                const __oauthError = ''
                oauthClient.setError(__oauthError)
              }
              continue
            }

            const credentials = oauthClient.buildCredentials(tokenInfo)
            applyOpenAIAccountUserAgent(credentials)
            if (clientId) {
              credentials.client_id = clientId
            }
            const oauthExtra = oauthClient.buildExtraInfo(tokenInfo) as Record<string, unknown> | undefined
            const extra = buildOpenAIExtra(oauthExtra)

            // Add model mapping for OpenAI OAuth accounts（透传模式下不应用）
            if (shouldCreateOpenAI && !isOpenAIModelRestrictionDisabled) {
              const modelMapping = buildModelMappingObject(stateRef.current.modelRestrictionMode, stateRef.current.allowedModels, stateRef.current.modelMappings)
              if (modelMapping) {
                credentials.model_mapping = modelMapping
              }
            }
            if (shouldCreateOpenAI) {
              const compactModelMapping = buildOpenAICompactModelMapping()
              if (compactModelMapping) {
                credentials.compact_model_mapping = compactModelMapping
              }
            }

            // Generate account name; fallback to email if name is empty (ent schema requires NotEmpty)
            const baseName = stateRef.current.form.name || tokenInfo.email || 'OpenAI OAuth Account'
            const accountName = refreshTokens.length > 1 ? `${baseName} #${i + 1}` : baseName

            if (shouldCreateOpenAI) {
              await createAccountWithOutboundIdentity({
                name: accountName,
                notes: stateRef.current.form.notes,
                platform: 'openai',
                type: 'oauth',
                credentials,
                extra: withUpstreamRequestIdHeader(extra),
                proxy_id: stateRef.current.form.proxy_id,
                concurrency: resolvedConcurrency,
                load_factor: resolvedLoadFactor ?? undefined,
                priority: resolvedPriority,
                rate_multiplier: resolvedRateMultiplier,
                group_ids: stateRef.current.form.group_ids,
                expires_at: stateRef.current.form.expires_at,
                auto_pause_on_expired: stateRef.current.autoPauseOnExpired
              })
            }

            if (run !== oauthFlowGenerationRef.current) return
            successCount++
          } catch (error: any) {
            if (run !== oauthFlowGenerationRef.current) return
            failedCount++
            const errMsg = error.response?.data?.detail || error.message || 'Unknown error'
            errors.push(`#${i + 1}: ${errMsg}`)
          }
        }

        // Show results
        if (successCount > 0 && failedCount === 0) {
          useAppStore.getState().showSuccess(
            refreshTokens.length > 1
              ? t('admin.accounts.oauth.batchSuccess', { count: successCount })
              : t('admin.accounts.accountCreated')
          )
          emit('created')
          handleClose()
        } else if (successCount > 0 && failedCount > 0) {
          useAppStore.getState().showWarning(
            t('admin.accounts.oauth.batchPartialSuccess', { success: successCount, failed: failedCount })
          )
          {
            const __oauthError = errors.join('\n')
            oauthClient.setError(__oauthError)
          }
          emit('created')
        } else {
          {
            const __oauthError = errors.join('\n')
            oauthClient.setError(__oauthError)
          }
          useAppStore.getState().showError(t('admin.accounts.oauth.batchFailed'))
        }
      } finally {
        if (run === oauthFlowGenerationRef.current) oauthClient.setLoading(false)
      }
    }

    // 手动输入 RT（Codex CLI client_id，默认）
    const handleOpenAIValidateRT = (rt: string) => handleOpenAIBatchRT(rt)

    // 手动输入 Mobile RT
    const handleOpenAIValidateMobileRT = (rt: string) => handleOpenAIBatchRT(rt, OPENAI_MOBILE_RT_CLIENT_ID)

    // Antigravity 手动 RT 批量验证和创建
    const handleAntigravityValidateRT = async (refreshTokenInput: string) => {
      if (!refreshTokenInput.trim()) return

      // Parse multiple refresh tokens (one per line)
      const refreshTokens = refreshTokenInput
        .split('\n')
        .map((rt) => rt.trim())
        .filter((rt) => rt)

      if (refreshTokens.length === 0) {
        {
          const __oauthError = t('admin.accounts.oauth.antigravity.pleaseEnterRefreshToken')
          antigravityOAuth.setError(__oauthError)
        }
        return
      }

      antigravityOAuth.setLoading(true)
      {
        const __oauthError = ''
        antigravityOAuth.setError(__oauthError)
      }

      let successCount = 0
      let failedCount = 0
      const errors: string[] = []

      try {
        for (let i = 0; i < refreshTokens.length; i++) {
          try {
            const tokenInfo = await antigravityOAuth.validateRefreshToken(
              refreshTokens[i],
              stateRef.current.form.proxy_id
            )
            if (!tokenInfo) {
              failedCount++
              errors.push(`#${i + 1}: ${antigravityOAuth.error || 'Validation failed'}`)
              {
                const __oauthError = ''
                antigravityOAuth.setError(__oauthError)
              }
              continue
            }

            const credentials = antigravityOAuth.buildCredentials(tokenInfo, refreshTokens[i])
            applyAntigravityProjectID(credentials, stateRef.current.antigravityProjectId, 'create')

            // Generate account name with index for batch
            const accountName = refreshTokens.length > 1 ? `${stateRef.current.form.name} #${i + 1}` : stateRef.current.form.name

            // Note: Antigravity doesn't have buildExtraInfo, so we pass empty extra or rely on credentials
            const createPayload = withAntigravityConfirmFlag({
              name: accountName,
              notes: stateRef.current.form.notes,
              platform: 'antigravity',
              type: 'oauth',
              credentials,
              extra: {},
              proxy_id: stateRef.current.form.proxy_id,
              concurrency: resolvedConcurrency,
              load_factor: resolvedLoadFactor ?? undefined,
              priority: resolvedPriority,
              rate_multiplier: resolvedRateMultiplier,
              group_ids: stateRef.current.form.group_ids,
              expires_at: stateRef.current.form.expires_at,
              auto_pause_on_expired: stateRef.current.autoPauseOnExpired
            })
            await createAccountWithOutboundIdentity(createPayload)
            successCount++
          } catch (error: any) {
            failedCount++
            const errMsg = error.response?.data?.detail || error.message || 'Unknown error'
            errors.push(`#${i + 1}: ${errMsg}`)
          }
        }

        // Show results
        if (successCount > 0 && failedCount === 0) {
          useAppStore.getState().showSuccess(
            refreshTokens.length > 1
              ? t('admin.accounts.oauth.batchSuccess', { count: successCount })
              : t('admin.accounts.accountCreated')
          )
          emit('created')
          handleClose()
        } else if (successCount > 0 && failedCount > 0) {
          useAppStore.getState().showWarning(
            t('admin.accounts.oauth.batchPartialSuccess', { success: successCount, failed: failedCount })
          )
          {
            const __oauthError = errors.join('\n')
            antigravityOAuth.setError(__oauthError)
          }
          emit('created')
        } else {
          {
            const __oauthError = errors.join('\n')
            antigravityOAuth.setError(__oauthError)
          }
          useAppStore.getState().showError(t('admin.accounts.oauth.batchFailed'))
        }
      } finally {
        antigravityOAuth.setLoading(false)
      }
    }

    // Gemini OAuth 授权码兑换
    const handleGeminiExchange = async (authCode: string) => {
      if (!authCode.trim() || !geminiOAuth.sessionId) return

      geminiOAuth.setLoading(true)
      {
        const __oauthError = ''
        geminiOAuth.setError(__oauthError)
      }

      try {
        const stateFromInput = oauthFlowRef.current?.oauthState || ''
        const stateToUse = stateFromInput || geminiOAuth.state
        if (!stateToUse) {
          {
            const __oauthError = t('admin.accounts.oauth.authFailed')
            geminiOAuth.setError(__oauthError)
            useAppStore.getState().showError(__oauthError)
          }
          return
        }

        const tokenInfo = await geminiOAuth.exchangeAuthCode({
          code: authCode.trim(),
          sessionId: geminiOAuth.sessionId,
          state: stateToUse,
          proxyId: stateRef.current.form.proxy_id,
          oauthType: stateRef.current.geminiOAuthType,
          tierId: geminiSelectedTier
        })
        if (!tokenInfo) return

        const credentials = geminiOAuth.buildCredentials(tokenInfo)
        const extra = geminiOAuth.buildExtraInfo(tokenInfo)
        await createAccountAndFinish('gemini', 'oauth', credentials, extra)
      } catch (error: any) {
        {
          const __oauthError = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
          geminiOAuth.setError(__oauthError)
          useAppStore.getState().showError(__oauthError)
        }
      } finally {
        geminiOAuth.setLoading(false)
      }
    }

    // Antigravity OAuth 授权码兑换
    const handleAntigravityExchange = async (authCode: string) => {
      if (!authCode.trim() || !antigravityOAuth.sessionId) return

      antigravityOAuth.setLoading(true)
      {
        const __oauthError = ''
        antigravityOAuth.setError(__oauthError)
      }

      try {
        const stateFromInput = oauthFlowRef.current?.oauthState || ''
        const stateToUse = stateFromInput || antigravityOAuth.state
        if (!stateToUse) {
          {
            const __oauthError = t('admin.accounts.oauth.authFailed')
            antigravityOAuth.setError(__oauthError)
            useAppStore.getState().showError(__oauthError)
          }
          return
        }

        const tokenInfo = await antigravityOAuth.exchangeAuthCode({
          code: authCode.trim(),
          sessionId: antigravityOAuth.sessionId,
          state: stateToUse,
          proxyId: stateRef.current.form.proxy_id
        })
            if (!tokenInfo) return

            const credentials = antigravityOAuth.buildCredentials(tokenInfo)
            applyAntigravityProjectID(credentials, stateRef.current.antigravityProjectId, 'create')
            applyInterceptWarmup(credentials, stateRef.current.interceptWarmupRequests, 'create')
            // Antigravity 只使用映射模式
            const antigravityModelMapping = buildModelMappingObject(
                'mapping',
                [],
                stateRef.current.antigravityModelMappings
            )
            if (antigravityModelMapping) {
                credentials.model_mapping = antigravityModelMapping
            }
            const extra = buildAntigravityExtra()
            await createAccountAndFinish('antigravity', 'oauth', credentials, extra)
      } catch (error: any) {
        {
          const __oauthError = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
          antigravityOAuth.setError(__oauthError)
          useAppStore.getState().showError(__oauthError)
        }
      } finally {
        antigravityOAuth.setLoading(false)
      }
    }

    // Grok OAuth 授权码兑换
    const handleGrokExchange = async (authCode: string) => {
      const run = ++oauthFlowGenerationRef.current
      if (!authCode.trim() || !grokOAuth.sessionId) return
      if (!validateGrokOAuthUpstreamConfig()) return

      grokOAuth.setLoading(true)
      {
        const __oauthError = ''
        grokOAuth.setError(__oauthError)
      }

      try {
        const stateFromInput = oauthFlowRef.current?.oauthState || ''
        const stateToUse = stateFromInput || grokOAuth.state
        if (!stateToUse) {
          {
            const __oauthError = t('admin.accounts.oauth.authFailed')
            grokOAuth.setError(__oauthError)
            useAppStore.getState().showError(__oauthError)
          }
          return
        }

        const tokenInfo = await grokOAuth.exchangeAuthCode({
          code: authCode.trim(),
          sessionId: grokOAuth.sessionId,
          state: stateToUse,
          proxyId: stateRef.current.form.proxy_id
        })
        if (!tokenInfo || run !== oauthFlowGenerationRef.current) return

        const credentials = grokOAuth.buildCredentials(tokenInfo)
        applyGrokOAuthUpstreamConfig(credentials)
        const extra = grokOAuth.buildExtraInfo(tokenInfo)
        await createAccountAndFinish('grok', 'oauth', credentials, extra)
      } catch (error: any) {
        if (run !== oauthFlowGenerationRef.current) return
        {
          const __oauthError = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
          grokOAuth.setError(__oauthError)
          useAppStore.getState().showError(__oauthError)
        }
      } finally {
        if (run === oauthFlowGenerationRef.current) grokOAuth.setLoading(false)
      }
    }

    // Anthropic OAuth 授权码兑换
    const handleAnthropicExchange = async (authCode: string) => {
      if (!authCode.trim() || !oauth.sessionId) return

      oauth.setLoading(true)
      {
        const __oauthError = ''
        oauth.setError(__oauthError)
      }

      try {
        const proxyConfig = stateRef.current.form.proxy_id ? { proxy_id: stateRef.current.form.proxy_id } : {}
        const endpoint =
          stateRef.current.addMethod === 'oauth'
            ? '/admin/accounts/exchange-code'
            : '/admin/accounts/exchange-setup-token-code'

        const tokenInfo = await adminAPI.accounts.exchangeCode(endpoint, {
          session_id: oauth.sessionId,
          code: authCode.trim(),
          ...proxyConfig
        })

        // Build extra with quota control settings
        const baseExtra = oauth.buildExtraInfo(tokenInfo) || {}
        const extra: Record<string, unknown> = { ...baseExtra }

        // Add window cost limit settings
        if (stateRef.current.windowCostEnabled && stateRef.current.windowCostLimit != null && stateRef.current.windowCostLimit > 0) {
          extra.window_cost_limit = stateRef.current.windowCostLimit
          extra.window_cost_sticky_reserve = stateRef.current.windowCostStickyReserve ?? 10
        }

        // Add session limit settings
        if (stateRef.current.sessionLimitEnabled && stateRef.current.maxSessions != null && stateRef.current.maxSessions > 0) {
          extra.max_sessions = stateRef.current.maxSessions
          extra.session_idle_timeout_minutes = stateRef.current.sessionIdleTimeout ?? 5
        }

        // Add RPM limit settings
        if (stateRef.current.rpmLimitEnabled) {
          const DEFAULT_BASE_RPM = 15
          extra.base_rpm = (stateRef.current.baseRpm != null && stateRef.current.baseRpm > 0)
            ? stateRef.current.baseRpm
            : DEFAULT_BASE_RPM
          extra.rpm_strategy = stateRef.current.rpmStrategy
          if (stateRef.current.rpmStickyBuffer != null && stateRef.current.rpmStickyBuffer > 0) {
            extra.rpm_sticky_buffer = stateRef.current.rpmStickyBuffer
          }
        }

        // UMQ mode（独立于 RPM）
        if (stateRef.current.userMsgQueueMode) {
          extra.user_msg_queue_mode = stateRef.current.userMsgQueueMode
        }

        // Add TLS fingerprint settings
        if (stateRef.current.tlsFingerprintEnabled) {
          extra.enable_tls_fingerprint = true
          if (stateRef.current.tlsFingerprintProfileId) {
            extra.tls_fingerprint_profile_id = stateRef.current.tlsFingerprintProfileId
          }
        } else if (isCodexTLSPlatform(stateRef.current.form.platform, stateRef.current.form.type)) {
          // OpenAI 账号默认开启官方 Codex CLI 兼容握手，关闭时必须显式写入 false，
          // 否则后端会回落到平台默认值。
          extra.enable_tls_fingerprint = false
        }

        // task 专用账号不参与普通 Responses/WS 调度。
        if (stateRef.current.codexCLITaskOnlyEnabled) {
          extra.codex_cli_task_only = true
        }

        // Add session ID masking settings
        if (stateRef.current.sessionIdMaskingEnabled) {
          extra.session_id_masking_enabled = true
        }

        // Add cache TTL override settings
        if (stateRef.current.cacheTTLOverrideEnabled) {
          extra.cache_ttl_override_enabled = true
          extra.cache_ttl_override_target = stateRef.current.cacheTTLOverrideTarget
        }

        // Add custom base URL settings
        if (stateRef.current.customBaseUrlEnabled && stateRef.current.customBaseUrl.trim()) {
          extra.custom_base_url_enabled = true
          extra.custom_base_url = stateRef.current.customBaseUrl.trim()
        }

        const credentials: Record<string, unknown> = { ...tokenInfo }
        applyInterceptWarmup(credentials, stateRef.current.interceptWarmupRequests, 'create')
        await createAccountAndFinish(stateRef.current.form.platform, stateRef.current.addMethod as AccountType, credentials, extra)
      } catch (error: any) {
        {
          const __oauthError = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
          oauth.setError(__oauthError)
          useAppStore.getState().showError(__oauthError)
        }
      } finally {
        oauth.setLoading(false)
      }
    }

    // 主入口：根据平台路由到对应处理函数
    const handleExchangeCode = async () => {
      const authCode = oauthFlowRef.current?.authCode || ''

      switch (stateRef.current.form.platform) {
        case 'openai':
          return handleOpenAIExchange(authCode)
        case 'gemini':
          return handleGeminiExchange(authCode)
        case 'antigravity':
          return handleAntigravityExchange(authCode)
        case 'grok':
          return handleGrokExchange(authCode)
        default:
          return handleAnthropicExchange(authCode)
      }
    }

    const handleCookieAuth = async (sessionKey: string) => {
      oauth.setLoading(true)
      {
        const __oauthError = ''
        oauth.setError(__oauthError)
      }

      try {
        const proxyConfig = stateRef.current.form.proxy_id ? { proxy_id: stateRef.current.form.proxy_id } : {}
        const keys = oauth.parseSessionKeys(sessionKey)

        if (keys.length === 0) {
          {
            const __oauthError = t('admin.accounts.oauth.pleaseEnterSessionKey')
            oauth.setError(__oauthError)
          }
          return
        }

        const tempUnschedPayload = stateRef.current.tempUnschedEnabled
          ? buildTempUnschedRules(stateRef.current.tempUnschedRules)
          : []
        if (stateRef.current.tempUnschedEnabled && tempUnschedPayload.length === 0) {
          useAppStore.getState().showError(t('admin.accounts.tempUnschedulable.rulesInvalid'))
          return
        }

        const endpoint =
          stateRef.current.addMethod === 'oauth'
            ? '/admin/accounts/cookie-auth'
            : '/admin/accounts/setup-token-cookie-auth'

        let successCount = 0
        let failedCount = 0
        const errors: string[] = []

        for (let i = 0; i < keys.length; i++) {
          try {
            const tokenInfo = await adminAPI.accounts.exchangeCode(endpoint, {
              session_id: '',
              code: keys[i],
              ...proxyConfig
            })

            // Build extra with quota control settings
            const baseExtra = oauth.buildExtraInfo(tokenInfo) || {}
            const extra: Record<string, unknown> = { ...baseExtra }

            // Add window cost limit settings
            if (stateRef.current.windowCostEnabled && stateRef.current.windowCostLimit != null && stateRef.current.windowCostLimit > 0) {
              extra.window_cost_limit = stateRef.current.windowCostLimit
              extra.window_cost_sticky_reserve = stateRef.current.windowCostStickyReserve ?? 10
            }

            // Add session limit settings
            if (stateRef.current.sessionLimitEnabled && stateRef.current.maxSessions != null && stateRef.current.maxSessions > 0) {
              extra.max_sessions = stateRef.current.maxSessions
              extra.session_idle_timeout_minutes = stateRef.current.sessionIdleTimeout ?? 5
            }

            // Add RPM limit settings
            if (stateRef.current.rpmLimitEnabled) {
              const DEFAULT_BASE_RPM = 15
              extra.base_rpm = (stateRef.current.baseRpm != null && stateRef.current.baseRpm > 0)
                ? stateRef.current.baseRpm
                : DEFAULT_BASE_RPM
              extra.rpm_strategy = stateRef.current.rpmStrategy
              if (stateRef.current.rpmStickyBuffer != null && stateRef.current.rpmStickyBuffer > 0) {
                extra.rpm_sticky_buffer = stateRef.current.rpmStickyBuffer
              }
            }

            // UMQ mode（独立于 RPM）
            if (stateRef.current.userMsgQueueMode) {
              extra.user_msg_queue_mode = stateRef.current.userMsgQueueMode
            }

            // Add TLS fingerprint settings
            if (stateRef.current.tlsFingerprintEnabled) {
              extra.enable_tls_fingerprint = true
              if (stateRef.current.tlsFingerprintProfileId) {
                extra.tls_fingerprint_profile_id = stateRef.current.tlsFingerprintProfileId
              }
            } else if (isCodexTLSPlatform(stateRef.current.form.platform, stateRef.current.form.type)) {
              // OpenAI 账号默认开启官方 Codex CLI 兼容握手，关闭时必须显式写入 false。
              extra.enable_tls_fingerprint = false
            }

            // task 专用账号不参与普通 Responses/WS 调度。
            if (stateRef.current.codexCLITaskOnlyEnabled) {
              extra.codex_cli_task_only = true
            }

            // Add session ID masking settings
            if (stateRef.current.sessionIdMaskingEnabled) {
              extra.session_id_masking_enabled = true
            }

            // Add cache TTL override settings
            if (stateRef.current.cacheTTLOverrideEnabled) {
              extra.cache_ttl_override_enabled = true
              extra.cache_ttl_override_target = stateRef.current.cacheTTLOverrideTarget
            }

            // Add custom base URL settings
            if (stateRef.current.customBaseUrlEnabled && stateRef.current.customBaseUrl.trim()) {
              extra.custom_base_url_enabled = true
              extra.custom_base_url = stateRef.current.customBaseUrl.trim()
            }

            const accountName = keys.length > 1 ? `${stateRef.current.form.name} #${i + 1}` : stateRef.current.form.name

            const credentials: Record<string, unknown> = { ...tokenInfo }
            applyInterceptWarmup(credentials, stateRef.current.interceptWarmupRequests, 'create')
            if (stateRef.current.tempUnschedEnabled) {
              credentials.temp_unschedulable_enabled = true
              credentials.temp_unschedulable_rules = tempUnschedPayload
            }

            await createAccountWithOutboundIdentity({
              name: accountName,
              notes: stateRef.current.form.notes,
              platform: stateRef.current.form.platform,
              type: stateRef.current.addMethod, // Use addMethod as type: 'oauth' or 'setup-token'
              credentials,
              extra: withUpstreamRequestIdHeader(extra),
              proxy_id: stateRef.current.form.proxy_id,
              concurrency: resolvedConcurrency,
              load_factor: resolvedLoadFactor ?? undefined,
              priority: resolvedPriority,
              rate_multiplier: resolvedRateMultiplier,
              group_ids: stateRef.current.form.group_ids,
              expires_at: stateRef.current.form.expires_at,
              auto_pause_on_expired: stateRef.current.autoPauseOnExpired
            })

            successCount++
          } catch (error: any) {
            failedCount++
            errors.push(
              t('admin.accounts.oauth.keyAuthFailed', {
                index: i + 1,
                error: error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
              })
            )
          }
        }

        if (successCount > 0) {
          useAppStore.getState().showSuccess(t('admin.accounts.oauth.successCreated', { count: successCount }))
          if (failedCount === 0) {
            emit('created')
            handleClose()
          } else {
            emit('created')
          }
        }

        if (failedCount > 0) {
          {
            const __oauthError = errors.join('\n')
            oauth.setError(__oauthError)
          }
        }
      } catch (error: any) {
        {
          const __oauthError = error.response?.data?.detail || t('admin.accounts.oauth.cookieAuthFailed')
          oauth.setError(__oauthError)
        }
      } finally {
        oauth.setLoading(false)
      }
    }


  const openaiResponsesWebSocketV2Mode = (() => {
        if (form.platform === 'openai' && accountCategory === 'apikey') {
          return openaiAPIKeyResponsesWebSocketV2Mode
        }
        return openaiOAuthResponsesWebSocketV2Mode
      })()
  const expiresAtInput = (() => formatDateTimeLocal(form.expires_at))()
  const oauthStepTitle = (() => {
      if (form.platform === 'openai') return t('admin.accounts.oauth.openai.title')
      if (form.platform === 'gemini') return t('admin.accounts.oauth.gemini.title')
      if (form.platform === 'antigravity') return t('admin.accounts.oauth.antigravity.title')
      if (form.platform === 'grok') return t('admin.accounts.oauth.grok.title')
      return t('admin.accounts.oauth.title')
    })()
  const baseUrlHint = (() => {
      if (form.platform === 'openai') return t('admin.accounts.openai.baseUrlHint')
      if (form.platform === 'gemini') return t('admin.accounts.gemini.baseUrlHint')
      if (form.platform === 'grok') return ''
      return t('admin.accounts.baseUrlHint')
    })()
  const isMultiProtocolPlatform = (() => isMultiProtocolApiKeyPlatform(form.platform))()
  const apiKeyHint = (() => {
      if (form.platform === 'openai') return t('admin.accounts.openai.apiKeyHint')
      if (form.platform === 'gemini') return t('admin.accounts.gemini.apiKeyHint')
      // Grok 与多协议供应商没有对应的说明文案；通用文案指 Claude Console Key。
      if (form.platform === 'grok' || isMultiProtocolPlatform) return ''
      return t('admin.accounts.apiKeyHint')
    })()
  const isOpenCodeGoPlatform = (() => form.platform === 'opencode_go')()
  const apiKeyBaseUrlPlaceholder = (() => {
      if (isMultiProtocolPlatform) {
        return defaultCNBaseUrl(form.platform, currentOpenCodeOrCNMode(), apiProtocol) || 'https://api.example.com'
      }
      switch (form.platform) {
        case 'openai':
          return 'https://api.openai.com'
        case 'gemini':
          return 'https://generativelanguage.googleapis.com'
        case 'grok':
          return 'https://api.x.ai/v1'
        case 'typesafe':
          return 'https://api.typesafe.ai'
        default:
          return 'https://api.anthropic.com'
      }
    })()
  const apiKeyValuePlaceholder = (() => {
      switch (form.platform) {
        case 'openai':
          return 'sk-proj-...'
        case 'gemini':
          return 'AQ.Ab...'
        case 'grok':
          return 'xai-...'
        case 'kimi':
          return 'sk-...'
        case 'zhipu':
          return '<api-key>.<secret>'
        case 'deepseek':
          return 'sk-...'
        case 'stepfun':
        case 'minimax':
        case 'opencode_go':
          return 'sk-...'
        case 'typesafe':
          return 'ts-...'
        default:
          return isMultiProtocolPlatform ? 'sk-...' : 'sk-ant-...'
      }
    })()
  const hideAccountLongContextBilling = (() => {
      return allSelectedGroupsEnableLongContextPricing(form.group_ids, propsRef.current.groups)
    })()
  const currentAuthUrl = (() => {
      if (form.platform === 'openai') return openaiOAuth.authUrl
      if (form.platform === 'gemini') return geminiOAuth.authUrl
      if (form.platform === 'antigravity') return antigravityOAuth.authUrl
      if (form.platform === 'grok') return grokOAuth.authUrl
      return oauth.authUrl
    })()
  const currentSessionId = (() => {
      if (form.platform === 'openai') return openaiOAuth.sessionId
      if (form.platform === 'gemini') return geminiOAuth.sessionId
      if (form.platform === 'antigravity') return antigravityOAuth.sessionId
      if (form.platform === 'grok') return grokOAuth.sessionId
      return oauth.sessionId
    })()
  const currentOAuthLoading = (() => {
      if (form.platform === 'openai') return openaiOAuth.loading
      if (form.platform === 'gemini') return geminiOAuth.loading
      if (form.platform === 'antigravity') return antigravityOAuth.loading
      if (form.platform === 'grok') return grokOAuth.loading
      return oauth.loading
    })()
  const currentOAuthError = (() => {
      if (form.platform === 'openai') return openaiOAuth.error
      if (form.platform === 'gemini') return geminiOAuth.error
      if (form.platform === 'antigravity') return antigravityOAuth.error
      if (form.platform === 'grok') return grokOAuth.error
      return oauth.error
    })()
  const isCNPlatform = (() => isCNProviderPlatform(form.platform))()
  const isGenericMultiProtocolPlatform = (() => isMultiProtocolPlatform && !hasDedicatedMultiProtocolForm(form.platform))()
  const extraMultiProtocolPlatforms = (() =>
      listPlatforms().filter(spec => !!spec.multi_protocol && !hasDedicatedMultiProtocolForm(spec.id)))()
  const genericAccountModes = (() => providerAccountModes(form.platform))()
  const routesByModel = (() => providerRoutesByModel(form.platform))()
  const cnPresetPlatform: CnProviderPlatform = (() => {
      if (isCNProviderPlatform(form.platform)) {
        return form.platform
      }
      return 'kimi'
    })()
  const cnPresetMode: CnAccountMode = (() => (accountMode === 'coding' ? 'coding' : 'payg'))()
  const adaptivePresetPlatform: string = (() => {
      if (isMultiProtocolPlatform) return form.platform
      return cnPresetPlatform
    })()
  const cnAdaptiveProtocolOptions: Array<{ value: CnNativeApiProtocol; labelKey: string }> = (() =>
      providerNativeProtocols(form.platform, currentOpenCodeOrCNMode()).map(value => ({
        value,
        labelKey: NATIVE_PROTOCOL_LABEL_KEYS[value]
      })))()
  const cnProtocolOptions: Array<{ value: CnApiProtocol; labelKey: string }> = (() => form.platform === 'stepfun' ? cnAdaptiveProtocolOptions : [
      { value: 'adaptive', labelKey: 'adaptive' },
      ...cnAdaptiveProtocolOptions
    ])()
  const cnAccentActiveClass = (() => {
      switch (form.platform) {
        case 'kimi':
          return 'border-pink-500 bg-pink-50/[0.15] dark:bg-pink-900/20'
        case 'zhipu':
          return 'border-indigo-500 bg-indigo-50/[0.15] dark:bg-indigo-900/20'
        case 'deepseek':
          return 'border-teal-500 bg-teal-50/[0.15] dark:bg-teal-900/20'
        case 'stepfun':
        case 'minimax':
          return 'border-rose-500 bg-rose-50/[0.15] dark:bg-rose-900/20'
        case 'opencode_go':
          return 'border-amber-500 bg-amber-50 dark:bg-amber-900/20'
        case 'ollama_cloud':
          return 'border-stone-500 bg-stone-50 dark:bg-stone-900/20'
        default:
          return 'border-primary-500 bg-primary-50/[0.15] dark:bg-primary-900/20'
      }
    })()
  const cnAccentIconClass = (() => {
      switch (form.platform) {
        case 'kimi':
          return 'bg-pink-500 text-white'
        case 'zhipu':
          return 'bg-indigo-500 text-white'
        case 'deepseek':
          return 'bg-teal-500 text-white'
        case 'stepfun':
        case 'minimax':
          return 'bg-rose-500 text-white'
        case 'opencode_go':
          return 'bg-amber-500 text-white'
        case 'ollama_cloud':
          return 'bg-stone-500 text-white'
        default:
          return 'bg-primary-500 text-white'
      }
    })()
  const syncPreviewCredentials = (() => {
      if (!apiKeyValue) return undefined
      const baseUrl = isMultiProtocolPlatform && apiProtocol === 'adaptive'
        ? adaptiveBaseUrls.chat_completions.trim() || apiKeyBaseUrl.trim()
        : apiKeyBaseUrl.trim()
      const modelMapping = buildModelMappingObject(
        modelRestrictionMode,
        allowedModels,
        modelMappings
      )
      return {
        platform: form.platform,
        type: form.type,
        base_url: baseUrl || undefined,
        api_key: apiKeyValue,
        ...(modelMapping ? { model_mapping: modelMapping } : {})
      }
    })()
  const ignoreDefaultTierDowngrade: boolean = (() =>
      isCustomOpenAIBaseUrl(apiKeyBaseUrl) && openAIIgnoreDefaultServiceTierDowngradeEnabled)()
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
  const antigravityPresetMappings = (() => getPresetMappingsByPlatform('antigravity'))()
  const bedrockPresets = (() => getPresetMappingsByPlatform('bedrock'))()
  const vertexUsesApiKey = (() => form.platform === 'gemini' && vertexAuthMode === 'apikey')()
  const openAICompactModeOptions = (() => [
      { value: 'auto', label: t('admin.accounts.openai.compactModeAuto') },
      { value: 'force_on', label: t('admin.accounts.openai.compactModeForceOn') },
      { value: 'force_off', label: t('admin.accounts.openai.compactModeForceOff') }
    ])()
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
      return t('admin.accounts.openai.capabilityTextAuto')
    })()
  const openAIEndpointCapabilityOptions: { value: OpenAIEndpointCapability; label: string }[] = (() => [
      { value: 'chat_completions', label: openAITextEndpointCapabilityLabel },
      { value: 'embeddings', label: t('admin.accounts.openai.capabilityEmbeddings') },
      { value: 'seedance', label: 'Seedance (Ark)' }
    ])()
  const openAITextGenerationCapabilityEnabled = (() =>
      openAIEndpointCapabilities.includes('chat_completions'))()
  const umqModeOptions = (() => [
      { value: '', label: t('admin.accounts.quotaControl.rpmLimit.umqModeOff') },
      { value: 'throttle', label: t('admin.accounts.quotaControl.rpmLimit.umqModeThrottle') },
      { value: 'serialize', label: t('admin.accounts.quotaControl.rpmLimit.umqModeSerialize') },
    ])()
  const tlsFingerprintEligible = (() =>
      (form.platform === 'anthropic' && (form.type === 'oauth' || form.type === 'setup-token'))
      || isCodexTLSPlatform(form.platform, form.type))()
  const geminiSelectedTier = (() => {
      if (form.platform !== 'gemini') return ''
      if (accountCategory === 'apikey') return geminiTierAIStudio
      switch (geminiOAuthType) {
        case 'google_one':
          return geminiTierGoogleOne
        case 'code_assist':
          return geminiTierGcp
        default:
          return geminiTierAIStudio
      }
    })()
  const openAIWSModeOptions = (() => [
      { value: OPENAI_WS_MODE_OFF, label: t('admin.accounts.openai.wsModeOff') },
      { value: OPENAI_WS_MODE_CTX_POOL, label: t('admin.accounts.openai.wsModeCtxPool') },
      { value: OPENAI_WS_MODE_PASSTHROUGH, label: t('admin.accounts.openai.wsModePassthrough') },
      { value: OPENAI_WS_MODE_HTTP_BRIDGE, label: t('admin.accounts.openai.wsModeHttpBridge') }
    ])()
  const openAIWSModeHintKey = (() =>
      resolveOpenAIWSModeHintKey(openaiResponsesWebSocketV2Mode))()
  const isOpenAIModelRestrictionDisabled = (() =>
      form.platform === 'openai' && openaiPassthroughEnabled && !openaiPassthroughModelFilterEnabled)()
  const mixedChannelWarningMessageText = (() => {
      if (mixedChannelWarningDetails) {
        return t('admin.accounts.mixedChannelWarning', mixedChannelWarningDetails)
      }
      return mixedChannelWarningRawMessage
    })()
  const presetMappings = (() => getPresetMappingsByPlatform(form.platform))()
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
  const headerOverrideAllowVariables = (() => form.type === 'apikey')()
  const resolvedConcurrency = (() => resolvePositiveIntInput(form.concurrency, 1))()
  const resolvedLoadFactor = (() => resolveOptionalPositiveIntInput(form.load_factor))()
  const resolvedPriority = (() => resolvePositiveIntInput(form.priority, 1))()
  const resolvedRateMultiplier = (() => resolveNonNegativeNumberInput(form.rate_multiplier, 1))()
  const tlsFingerprintProfileOptions = (() => {
      const codex = isCodexTLSPlatform(form.platform, form.type)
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
  const isOAuthFlow = (() => {
      // Antigravity upstream 类型不需要 OAuth 流程
      if (form.platform === 'antigravity' && antigravityAccountType === 'upstream') {
        return false
      }
      // Bedrock 类型不需要 OAuth 流程
      if (form.platform === 'anthropic' && accountCategory === 'bedrock') {
        return false
      }
      return accountCategory === 'oauth-based'
    })()
  const isGrokSSOInputMethod = (() => form.platform === 'grok' && currentOAuthInputMethod() === 'sso_cookie')()
  const isManualInputMethod = (() => {
      return currentOAuthInputMethod() === 'manual'
    })()
  const canExchangeCode = (() => {
      oauthAuthCodeVersion
      const authCode = oauthFlowRef.current?.authCode || ''
      if (form.platform === 'openai') {
        return authCode.trim() && openaiOAuth.sessionId && !openaiOAuth.loading
      }
      if (form.platform === 'gemini') {
        return authCode.trim() && geminiOAuth.sessionId && !geminiOAuth.loading
      }
      if (form.platform === 'antigravity') {
        return authCode.trim() && antigravityOAuth.sessionId && !antigravityOAuth.loading
      }
      if (form.platform === 'grok') {
        return authCode.trim() && grokOAuth.sessionId && !grokOAuth.loading
      }
      return authCode.trim() && oauth.sessionId && !oauth.loading
    })()

  return { t, i18n, locale, state, setState, stateRef, update, updateForm, codexCLIBridgeEnabled, codexCLITaskOnlyEnabled, codexCLIConfigTOML, oauthAuthCodeVersion, openaiDeviceCode, openaiDeviceCodePolling, step, submitting, accountCategory, addMethod, apiKeyBaseUrl, stepFunUsageQuery, apiKeyValue, stepFunOAuthSession, accountMode, openCodeAccountMode, ollamaAccountMode, ollamaMonthlyCreditUsdInput, apiProtocol, openCodeGoProtocolRules, zhipuOrganization, zhipuProject, adaptiveBaseUrls, editQuotaLimit, editQuotaDailyLimit, editQuotaWeeklyLimit, editDailyResetMode, editDailyResetHour, editWeeklyResetMode, editWeeklyResetDay, editWeeklyResetHour, editResetTimezone, modelMappings, openAICompactModelMappings, modelRestrictionMode, allowedModels, poolModeEnabled, explicitCacheUpstreamEnabled, explicitCacheUpstreamMaxTTL, poolModeRetryCount, poolModeRetryStatusCodesInput, customErrorCodesEnabled, selectedErrorCodes, customErrorCodeInput, headerOverrideEnabled, headerOverrideRows, grokOAuthCustomBaseUrlEnabled, grokOAuthBaseUrl, interceptWarmupRequests, autoPauseOnExpired, openaiPassthroughEnabled, openaiAccountUserAgent, outboundIdentitySelection, openaiOAuthSessionSharingEnabled, openaiPassthroughModelFilterEnabled, openaiFlattenNamespacesEnabled, openAILongContextBillingEnabled, openAIIgnoreDefaultServiceTierDowngradeEnabled, openAICompactMode, openAIResponsesMode, upstreamRequestIdHeader, openAIImagesUrlToB64JsonEnabled, openAIImageGenerationEnabled, openAIImageSizeTiers, openAIEndpointCapabilities, openaiOAuthResponsesWebSocketV2Mode, openaiAPIKeyResponsesWebSocketV2Mode, codexCLIOnlyEnabled, codexFingerprintMode, codexEnvironmentTimezone, codexEgressCountry, anthropicPassthroughEnabled, anthropicAPIKeyAuthScheme, webSearchEmulationMode, webSearchGlobalEnabled, mixedScheduling, allowOverages, antigravityAccountType, antigravityProjectId, upstreamBaseUrl, upstreamApiKey, antigravityModelMappings, bedrockAuthMode, bedrockAccessKeyId, bedrockSecretAccessKey, bedrockSessionToken, bedrockRegion, bedrockForceGlobal, bedrockApiKeyValue, vertexProjectId, vertexClientEmail, vertexLocation, vertexServiceAccountDragActive, vertexAuthMode, vertexApiKey, tempUnschedEnabled, tempUnschedRules, geminiOAuthType, geminiAIStudioOAuthEnabled, showMixedChannelWarning, mixedChannelWarningDetails, mixedChannelWarningRawMessage, showAdvancedOAuth, showGeminiHelpDialog, windowCostEnabled, windowCostLimit, windowCostStickyReserve, sessionLimitEnabled, maxSessions, sessionIdleTimeout, rpmLimitEnabled, baseRpm, rpmStrategy, rpmStickyBuffer, userMsgQueueMode, tlsFingerprintEnabled, tlsFingerprintProfileId, tlsFingerprintProfiles, tlsFingerprintLoadFailed, sessionIdMaskingEnabled, cacheTTLOverrideEnabled, cacheTTLOverrideTarget, customBaseUrlEnabled, customBaseUrl, geminiTierGoogleOne, geminiTierGcp, geminiTierAIStudio, form, codexCLICreateSettings, oauthFlowRef, vertexServiceAccountFileInput, openaiDeviceCodeGenerationRef, oauthFlowGenerationRef, createSubmissionOwnerRef, oauth, openaiOAuth, geminiOAuth, antigravityOAuth, grokOAuth, quotaNotifyGlobalEnabled, quotaNotifyState, loadQuotaNotifyGlobal, writeQuotaNotifyToExtra, setQuotaNotifyDim, setOpenaiResponsesWebSocketV2Mode, setExpiresAtInput, browserTimeZone, emit, currentOAuthInputMethod, hasDedicatedMultiProtocolForm, currentOpenCodeOrCNMode, NATIVE_PROTOCOL_LABEL_KEYS, resetAdaptiveBaseUrls, selectCNPlatform, selectOpenCodeGoPlatform, selectTypeSafePlatform, selectOllamaCloudPlatform, selectGenericMultiProtocolPlatform, watchPrev1, watchStarted1, watchPrev2, watchStarted2, watchStarted3, onCnPresetSelect, parsePoolModeRetryStatusCodes, validateGrokOAuthUpstreamConfig, applyGrokOAuthUpstreamConfig, watchStarted4, toggleOpenAILongContextBilling, bedrockRegionOptions, watchStarted5, getModelMappingKeyRef, getModelMappingKey, getOpenAICompactModelMappingKeyRef, getOpenAICompactModelMappingKey, getAntigravityModelMappingKeyRef, getAntigravityModelMappingKey, getTempUnschedRuleKeyRef, getTempUnschedRuleKey, normalizeOpenAIEndpointCapabilities, toggleOpenAIEndpointCapability, applyOpenAIEndpointCapabilities, buildAntigravityExtra, buildOpenAICompactModelMapping, isCodexTLSPlatform, geminiQuotaDocs, geminiHelpLinks, watchStarted6, watchStarted7, watchStarted8, watchStarted9, watchStarted10, watchStarted11, watchStarted12, handleSelectGeminiOAuthType, watchStarted13, watchStarted14, addModelMapping, addOpenAICompactModelMapping, removeOpenAICompactModelMapping, removeModelMapping, addPresetMapping, addAntigravityModelMapping, removeAntigravityModelMapping, addAntigravityPresetMapping, toggleErrorCode, addCustomErrorCode, removeErrorCode, addTempUnschedRule, removeTempUnschedRule, moveTempUnschedRule, buildTempUnschedRules, applyTempUnschedConfig, splitTempUnschedKeywords, needsMixedChannelCheck, buildMixedChannelDetails, clearMixedChannelDialog, openMixedChannelDialog, withAntigravityConfirmFlag, ensureAntigravityMixedChannelConfirmed, createAccountWithOutboundIdentity, submitCreateAccount, resetForm, handleClose, buildOpenAIExtra, withUpstreamRequestIdHeader, buildOpenAICodexImportExtra, buildAnthropicExtra, doCreateAccount, handleMixedChannelConfirm, handleMixedChannelCancel, normalizePoolModeRetryCount, applyVertexServiceAccountJson, parseVertexServiceAccountJson, handleVertexServiceAccountFile, handleVertexServiceAccountDrop, handleSubmit, goBackToBasicInfo, handleGenerateUrl, handleValidateRefreshToken, handleValidateSessionToken, formatDateTimeLocal, parseDateTimeLocal, createAccountAndFinish, applyOpenAIAccountUserAgent, handleGrokValidateRT, handleGrokImportSSO, handleGrokAuthorizePassword, createOpenAIAccountFromTokenInfo, handleZhipuLinkCreated, handleOpenAIExchange, handleStartOpenAIDeviceCode, OPENAI_MOBILE_RT_CLIENT_ID, buildOpenAICodexImportCredentialExtras, formatCodexImportMessages, isAgentIdentityImportContent, handleOpenAIImportCodexSession, handleOpenAIImportCodexPAT, handleOpenAIBatchRT, handleOpenAIValidateRT, handleOpenAIValidateMobileRT, handleAntigravityValidateRT, handleGeminiExchange, handleAntigravityExchange, handleGrokExchange, handleAnthropicExchange, handleExchangeCode, handleCookieAuth, openaiResponsesWebSocketV2Mode, expiresAtInput, oauthStepTitle, baseUrlHint, isMultiProtocolPlatform, apiKeyHint, isOpenCodeGoPlatform, apiKeyBaseUrlPlaceholder, apiKeyValuePlaceholder, hideAccountLongContextBilling, currentAuthUrl, currentSessionId, currentOAuthLoading, currentOAuthError, isCNPlatform, isGenericMultiProtocolPlatform, extraMultiProtocolPlatforms, genericAccountModes, routesByModel, cnPresetPlatform, cnPresetMode, adaptivePresetPlatform, cnAdaptiveProtocolOptions, cnProtocolOptions, cnAccentActiveClass, cnAccentIconClass, syncPreviewCredentials, ignoreDefaultTierDowngrade, codexTimezoneOptions, codexEgressCountryOptions, codexFingerprintModeOptions, antigravityPresetMappings, bedrockPresets, vertexUsesApiKey, openAICompactModeOptions, openAIResponsesModeOptions, openAITextEndpointCapabilityLabel, openAIEndpointCapabilityOptions, openAITextGenerationCapabilityEnabled, umqModeOptions, tlsFingerprintEligible, geminiSelectedTier, openAIWSModeOptions, openAIWSModeHintKey, isOpenAIModelRestrictionDisabled, mixedChannelWarningMessageText, presetMappings, tempUnschedScopeOptions, tempUnschedPresets, headerOverrideAllowVariables, resolvedConcurrency, resolvedLoadFactor, resolvedPriority, resolvedRateMultiplier, tlsFingerprintProfileOptions, isOAuthFlow, isGrokSSOInputMethod, isManualInputMethod, canExchangeCode }
}

type CreateAccountModalController = ReturnType<typeof useCreateAccountModalController>

export function CreateAccountModalView({ props, controller }: { props: Props; controller: CreateAccountModalController }) {
  const { t, stateRef, update, updateForm, codexCLIBridgeEnabled, codexCLITaskOnlyEnabled, codexCLIConfigTOML, openaiDeviceCode, openaiDeviceCodePolling, step, submitting, accountCategory, addMethod, apiKeyBaseUrl, stepFunUsageQuery, apiKeyValue, stepFunOAuthSession, accountMode, openCodeAccountMode, ollamaAccountMode, ollamaMonthlyCreditUsdInput, apiProtocol, openCodeGoProtocolRules, zhipuOrganization, zhipuProject, adaptiveBaseUrls, editQuotaLimit, editQuotaDailyLimit, editQuotaWeeklyLimit, editDailyResetMode, editDailyResetHour, editWeeklyResetMode, editWeeklyResetDay, editWeeklyResetHour, editResetTimezone, modelMappings, openAICompactModelMappings, modelRestrictionMode, allowedModels, poolModeEnabled, explicitCacheUpstreamEnabled, explicitCacheUpstreamMaxTTL, poolModeRetryCount, poolModeRetryStatusCodesInput, customErrorCodesEnabled, selectedErrorCodes, customErrorCodeInput, headerOverrideEnabled, headerOverrideRows, grokOAuthCustomBaseUrlEnabled, grokOAuthBaseUrl, interceptWarmupRequests, autoPauseOnExpired, openaiPassthroughEnabled, openaiAccountUserAgent, outboundIdentitySelection, openaiOAuthSessionSharingEnabled, openaiPassthroughModelFilterEnabled, openaiFlattenNamespacesEnabled, openAILongContextBillingEnabled, openAIIgnoreDefaultServiceTierDowngradeEnabled, openAICompactMode, openAIResponsesMode, upstreamRequestIdHeader, openAIImagesUrlToB64JsonEnabled, openAIImageGenerationEnabled, openAIImageSizeTiers, openAIEndpointCapabilities, codexCLIOnlyEnabled, codexFingerprintMode, codexEnvironmentTimezone, codexEgressCountry, anthropicPassthroughEnabled, anthropicAPIKeyAuthScheme, webSearchEmulationMode, webSearchGlobalEnabled, mixedScheduling, allowOverages, antigravityAccountType, antigravityProjectId, upstreamBaseUrl, upstreamApiKey, antigravityModelMappings, bedrockAuthMode, bedrockAccessKeyId, bedrockSecretAccessKey, bedrockSessionToken, bedrockRegion, bedrockForceGlobal, bedrockApiKeyValue, vertexProjectId, vertexClientEmail, vertexLocation, vertexServiceAccountDragActive, vertexAuthMode, vertexApiKey, tempUnschedEnabled, tempUnschedRules, geminiOAuthType, geminiAIStudioOAuthEnabled, showMixedChannelWarning, showAdvancedOAuth, showGeminiHelpDialog, windowCostEnabled, windowCostLimit, windowCostStickyReserve, sessionLimitEnabled, maxSessions, sessionIdleTimeout, rpmLimitEnabled, baseRpm, rpmStrategy, rpmStickyBuffer, userMsgQueueMode, tlsFingerprintEnabled, tlsFingerprintProfileId, tlsFingerprintLoadFailed, sessionIdMaskingEnabled, cacheTTLOverrideEnabled, cacheTTLOverrideTarget, customBaseUrlEnabled, customBaseUrl, geminiTierGoogleOne, geminiTierGcp, geminiTierAIStudio, form, codexCLICreateSettings, oauthFlowRef, vertexServiceAccountFileInput, quotaNotifyGlobalEnabled, quotaNotifyState, setQuotaNotifyDim, setOpenaiResponsesWebSocketV2Mode, setExpiresAtInput, browserTimeZone, currentOAuthInputMethod, currentOpenCodeOrCNMode, selectCNPlatform, selectOpenCodeGoPlatform, selectTypeSafePlatform, selectOllamaCloudPlatform, selectGenericMultiProtocolPlatform, onCnPresetSelect, toggleOpenAILongContextBilling, bedrockRegionOptions, getModelMappingKey, getOpenAICompactModelMappingKey, getAntigravityModelMappingKey, getTempUnschedRuleKey, toggleOpenAIEndpointCapability, geminiQuotaDocs, geminiHelpLinks, handleSelectGeminiOAuthType, addModelMapping, addOpenAICompactModelMapping, removeOpenAICompactModelMapping, removeModelMapping, addPresetMapping, addAntigravityModelMapping, removeAntigravityModelMapping, addAntigravityPresetMapping, toggleErrorCode, addCustomErrorCode, removeErrorCode, addTempUnschedRule, removeTempUnschedRule, moveTempUnschedRule, handleClose, handleMixedChannelConfirm, handleMixedChannelCancel, handleVertexServiceAccountFile, handleVertexServiceAccountDrop, handleSubmit, goBackToBasicInfo, handleGenerateUrl, handleValidateRefreshToken, handleValidateSessionToken, handleGrokImportSSO, handleGrokAuthorizePassword, handleZhipuLinkCreated, handleStartOpenAIDeviceCode, handleOpenAIImportCodexSession, handleOpenAIImportCodexPAT, handleOpenAIValidateMobileRT, handleExchangeCode, handleCookieAuth, openaiResponsesWebSocketV2Mode, expiresAtInput, oauthStepTitle, baseUrlHint, isMultiProtocolPlatform, apiKeyHint, isOpenCodeGoPlatform, apiKeyBaseUrlPlaceholder, apiKeyValuePlaceholder, hideAccountLongContextBilling, currentAuthUrl, currentSessionId, currentOAuthLoading, currentOAuthError, isCNPlatform, isGenericMultiProtocolPlatform, extraMultiProtocolPlatforms, genericAccountModes, routesByModel, cnPresetPlatform, cnPresetMode, cnAdaptiveProtocolOptions, cnProtocolOptions, cnAccentActiveClass, cnAccentIconClass, syncPreviewCredentials, ignoreDefaultTierDowngrade, codexTimezoneOptions, codexEgressCountryOptions, codexFingerprintModeOptions, antigravityPresetMappings, bedrockPresets, vertexUsesApiKey, openAICompactModeOptions, openAIResponsesModeOptions, openAIEndpointCapabilityOptions, openAITextGenerationCapabilityEnabled, umqModeOptions, tlsFingerprintEligible, openAIWSModeOptions, openAIWSModeHintKey, isOpenAIModelRestrictionDisabled, mixedChannelWarningMessageText, presetMappings, tempUnschedScopeOptions, tempUnschedPresets, headerOverrideAllowVariables, resolvedConcurrency, resolvedPriority, tlsFingerprintProfileOptions, isOAuthFlow, isGrokSSOInputMethod, isManualInputMethod, canExchangeCode } = controller

  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.accounts.createAccount')}
              width="wide"
              onClose={handleClose}
              footer={<Fragment>{step === 1 ? <div className="flex justify-end gap-3">
                    <button className="btn btn-secondary" onClick={handleClose} type="button">{t('common.cancel')}</button>
                    <button className="btn btn-primary"
                      type="submit"
                      form="create-account-form"
                      disabled={submitting}
                      data-tour="account-form-submit">
                      {submitting ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75"
                            fill="currentColor"
                            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg> : null}
                      {isOAuthFlow
                    ? t('common.next')
                    : submitting
                      ? t('admin.accounts.creating')
                      : t('common.create')}
                    </button>
                  </div> : <div className="flex justify-between gap-3">
                    <button className="btn btn-secondary" type="button" onClick={goBackToBasicInfo}>{t('common.back')}</button>
                    {isManualInputMethod ? <button className="btn btn-primary" type="button" disabled={!canExchangeCode} onClick={handleExchangeCode}>
                        {currentOAuthLoading ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                            <path className="opacity-75"
                              fill="currentColor"
                              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                          </svg> : null}
                        {currentOAuthLoading
                    ? t('admin.accounts.oauth.verifying')
                    : t('admin.accounts.oauth.completeAuth')}
                      </button> : null}
                  </div>}</Fragment>}>
              {isOAuthFlow ? <div className="mb-6 flex items-center justify-center">
                  <div className="flex items-center space-x-4">
                    <div className="flex items-center">
                      <div className={cls([
                    'flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold',
                    step >= 1 ? 'bg-primary-500 text-white' : 'surface-inset text-gray-500'
                  ])}>{" 1 "}</div>
                      <span className="ml-2 text-sm font-medium surface-muted">{t('admin.accounts.oauth.authMethod')}</span>
                    </div>
                    <div className="h-0.5 w-8 bg-gray-300 dark:bg-dark-600"></div>
                    <div className="flex items-center">
                      <div className={cls([
                    'flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold',
                    step >= 2 ? 'bg-primary-500 text-white' : 'surface-inset text-gray-500'
                  ])}>{" 2 "}</div>
                      <span className="ml-2 text-sm font-medium surface-muted">{oauthStepTitle}</span>
                    </div>
                  </div>
                </div> : null}
              <form className="space-y-5"
                id="create-account-form"
                onSubmit={($event: any) => { $event.preventDefault(); handleSubmit() }}
                style={sty({ display: (step === 1) ? undefined : 'none' })}>
                <OutboundIdentityEditor platform={form.platform}
                  accountType={form.type}
                  codexUserAgent={openaiAccountUserAgent}
                  modelValue={outboundIdentitySelection}
                  onUpdateModelValue={(v: any) => { update({ outboundIdentitySelection: v })}} />
                <div>
                  <label className="input-label">{t('admin.accounts.accountName')}</label>
                  <input className="input"
                    type="text"
                    required={!isGrokSSOInputMethod}
                    placeholder={t('admin.accounts.enterAccountName')}
                    data-tour="account-form-name"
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
                <div>
                  <label className="input-label">{t('admin.accounts.platform')}</label>
                  <div className="mt-2 flex flex-wrap rounded-lg surface-inset p-1" data-tour="account-form-platform">
                    <button className={cls([
                    'flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-all',
                    form.platform === 'anthropic'
                      ? 'surface-inset text-orange-600 shadow-sm dark:text-orange-400'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                  ])}
                      type="button"
                      onClick={() => updateForm({ platform: 'anthropic' })}><Icon name="sparkles" size="sm" />{" Anthropic "}</button>
                    <button className={cls([
                    'flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-all',
                    form.platform === 'openai'
                      ? 'surface-inset text-green-600 shadow-sm dark:text-green-400'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                  ])}
                      type="button"
                      onClick={() => updateForm({ platform: 'openai' })}>
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 13.5l10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75z"></path>
                      </svg>
                      {" OpenAI "}
                    </button>
                    <button className={cls([
                    'flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-all',
                    form.platform === 'gemini'
                      ? 'surface-inset text-blue-600 shadow-sm dark:text-blue-400'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                  ])}
                      type="button"
                      onClick={() => updateForm({ platform: 'gemini' })}>
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 2l1.5 6.5L20 10l-6.5 1.5L12 18l-1.5-6.5L4 10l6.5-1.5L12 2z"></path>
                      </svg>
                      {" Gemini "}
                    </button>
                    <button className={cls([
                    'flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-all',
                    form.platform === 'antigravity'
                      ? 'surface-inset text-purple-600 shadow-sm dark:text-purple-400'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                  ])}
                      type="button"
                      onClick={() => updateForm({ platform: 'antigravity' })}><Icon name="cloud" size="sm" />{" Antigravity "}</button>
                    <button className={cls([
                    'flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-all',
                    form.platform === 'grok'
                      ? 'surface-inset text-zinc-900 shadow-sm dark:text-zinc-100'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                  ])}
                      type="button"
                      onClick={() => updateForm({ platform: 'grok' })}><PlatformIcon platform="grok" size="sm" />{" Grok "}</button>
                    <button className={cls([
                    'flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-all',
                    form.platform === 'typesafe'
                      ? 'surface-inset text-sky-700 shadow-sm dark:text-sky-300'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                  ])}
                      type="button"
                      onClick={selectTypeSafePlatform}><PlatformIcon platform="typesafe" size="sm" />{" TypeSafe / Jev "}</button>
                  </div>
                  <div className="mt-2 flex flex-wrap rounded-lg surface-inset p-1" data-testid="platform-row-cn">
                    <button className={cls([
                    'flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-all',
                    form.platform === 'kimi'
                      ? 'surface-inset text-pink-600 shadow-sm dark:text-pink-400'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                  ])}
                      type="button"
                      onClick={() => selectCNPlatform('kimi')}><PlatformIcon platform="kimi" size="sm" />{" Kimi "}</button>
                    <button className={cls([
                    'flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-all',
                    form.platform === 'zhipu'
                      ? 'surface-inset text-indigo-600 shadow-sm dark:text-indigo-400'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                  ])}
                      type="button"
                      onClick={() => selectCNPlatform('zhipu')}><PlatformIcon platform="zhipu" size="sm" />{" Zhipu GLM "}</button>
                    <button className={cls([
                    'flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-all',
                    form.platform === 'deepseek'
                      ? 'surface-inset text-teal-600 shadow-sm dark:text-teal-400'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                  ])}
                      type="button"
                      onClick={() => selectCNPlatform('deepseek')}><PlatformIcon platform="deepseek" size="sm" />{" DeepSeek "}</button>
                    <button className={cls([
                    'flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-all',
                    form.platform === 'minimax'
                      ? 'surface-inset text-rose-600 shadow-sm dark:text-rose-400'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                  ])}
                      type="button"
                      onClick={() => selectCNPlatform('minimax')}><PlatformIcon platform="minimax" size="sm" />{" MiniMax "}</button>
                    <button className={cls([
                    'flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-all',
                    form.platform === 'stepfun'
                      ? 'surface-inset text-cyan-600 shadow-sm dark:text-cyan-400'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                  ])}
                      type="button"
                      onClick={() => selectCNPlatform('stepfun')}><PlatformIcon platform="stepfun" size="sm" />{" StepFun "}</button>
                  </div>
                  <div className="mt-2 flex flex-wrap rounded-lg surface-inset p-1" data-testid="platform-row-aggregators">
                    <button className={cls([
                    'flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-all',
                    form.platform === 'opencode_go'
                      ? 'surface-inset text-amber-700 shadow-sm dark:text-amber-300'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                  ])}
                      type="button"
                      data-testid="platform-button-opencode_go"
                      onClick={selectOpenCodeGoPlatform}><PlatformIcon platform="opencode_go" size="sm" />{" OpenCode "}</button>
                    {extraMultiProtocolPlatforms.map((spec) => (<button className={cls([
                    'flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-all',
                    form.platform === spec.id
                      ? 'surface-inset text-primary-600 shadow-sm dark:text-primary-400'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                  ])}
                        type="button"
                        data-testid={`platform-button-${spec.id}`}
                        onClick={() => selectGenericMultiProtocolPlatform(spec.id)}
                        key={spec.id}><PlatformIcon platform={spec.id} size="sm" />{" "}{spec.display_name}</button>))}
                    <button className={cls([
                    'flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2.5 text-sm font-medium transition-all',
                    form.platform === 'ollama_cloud'
                      ? 'bg-white text-stone-700 shadow-sm dark:bg-dark-600 dark:text-stone-300'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                  ])}
                      type="button"
                      onClick={selectOllamaCloudPlatform}><PlatformIcon platform="ollama_cloud" size="sm" />{" Ollama "}</button>
                  </div>
                </div>
                {form.platform === 'anthropic' ? <div>
                    <label className="input-label">{t('admin.accounts.accountType')}</label>
                    <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4" data-tour="account-form-type">
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    accountCategory === 'oauth-based'
                      ? 'border-orange-500 bg-orange-50/[0.15] dark:bg-orange-900/20'
                      : 'border-[var(--surface-edge)] hover:border-orange-300 dark:hover:border-orange-700'
                  ])}
                        type="button"
                        onClick={() => update({ accountCategory: 'oauth-based' })}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory === 'oauth-based'
                        ? 'bg-orange-500 text-white'
                        : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="sparkles" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.claudeCode')}</span>
                          <span className="text-xs surface-muted">{t('admin.accounts.oauthSetupToken')}</span>
                        </div>
                      </button>
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    accountCategory === 'apikey'
                      ? 'border-purple-500 bg-purple-50/[0.15] dark:bg-purple-900/20'
                      : 'border-[var(--surface-edge)] hover:border-purple-300 dark:hover:border-purple-700'
                  ])}
                        type="button"
                        onClick={() => update({ accountCategory: 'apikey' })}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory === 'apikey'
                        ? 'bg-purple-500 text-white'
                        : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="key" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.claudeConsole')}</span>
                          <span className="text-xs surface-muted">{t('admin.accounts.apiKey')}</span>
                        </div>
                      </button>
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    accountCategory === 'bedrock'
                      ? 'border-amber-500 bg-amber-50/[0.15] dark:bg-amber-900/20'
                      : 'border-[var(--surface-edge)] hover:border-amber-300 dark:hover:border-amber-700'
                  ])}
                        type="button"
                        onClick={() => update({ accountCategory: 'bedrock' })}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory === 'bedrock'
                        ? 'bg-amber-500 text-white'
                        : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="cloud" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.bedrockLabel')}</span>
                          <span className="text-xs surface-muted">{t('admin.accounts.bedrockDesc')}</span>
                        </div>
                      </button>
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    accountCategory === 'service_account'
                      ? 'border-sky-500 bg-sky-50/[0.15] dark:bg-sky-900/20'
                      : 'border-[var(--surface-edge)] hover:border-sky-300 dark:hover:border-sky-700'
                  ])}
                        type="button"
                        onClick={() => update({ accountCategory: 'service_account' })}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory === 'service_account'
                        ? 'bg-sky-500 text-white'
                        : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="cloud" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.vertexLabel')}</span>
                          <span className="text-xs surface-muted">{t('admin.accounts.vertexDesc')}</span>
                        </div>
                      </button>
                    </div>
                    {accountCategory === 'service_account' ? <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50/[0.15] px-3 py-2 text-xs text-sky-800 dark:border-sky-800/40 dark:bg-sky-900/20 dark:text-sky-200"><p>{t('admin.accounts.vertexAnthropicHint')}</p></div> : null}
                  </div> : null}
                {form.platform === 'openai' ? <div>
                    <label className="input-label">{t('admin.accounts.accountType')}</label>
                    <div className="mt-2 grid grid-cols-2 gap-3" data-tour="account-form-type">
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    accountCategory === 'oauth-based'
                      ? 'border-green-500 bg-green-50/[0.15] dark:bg-green-900/20'
                      : 'border-[var(--surface-edge)] hover:border-green-300 dark:hover:border-green-700'
                  ])}
                        type="button"
                        onClick={() => update({ accountCategory: 'oauth-based' })}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory === 'oauth-based'
                        ? 'bg-green-500 text-white'
                        : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="key" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">OAuth</span>
                          <span className="text-xs surface-muted">{t('admin.accounts.types.chatgptOauth')}</span>
                        </div>
                      </button>
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    accountCategory === 'apikey'
                      ? 'border-purple-500 bg-purple-50/[0.15] dark:bg-purple-900/20'
                      : 'border-[var(--surface-edge)] hover:border-purple-300 dark:hover:border-purple-700'
                  ])}
                        type="button"
                        onClick={() => update({ accountCategory: 'apikey' })}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory === 'apikey'
                        ? 'bg-purple-500 text-white'
                        : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="key" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">API Key</span>
                          <span className="text-xs surface-muted">{t('admin.accounts.types.responsesApi')}</span>
                        </div>
                      </button>
                    </div>
                  </div> : null}
                {form.platform === 'grok' ? <div>
                    <label className="input-label">{t('admin.accounts.accountType')}</label>
                    <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2" data-tour="account-form-type">
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    accountCategory === 'oauth-based'
                      ? 'border-zinc-800 bg-zinc-50 dark:bg-zinc-900/30'
                      : 'border-[var(--surface-edge)] hover:border-zinc-400 dark:hover:border-zinc-600'
                  ])}
                        type="button"
                        onClick={() => update({ accountCategory: 'oauth-based' })}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory === 'oauth-based'
                        ? 'bg-zinc-900 text-white'
                        : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><PlatformIcon platform="grok" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">OAuth</span>
                          <span className="text-xs surface-muted">{t('admin.accounts.types.grokOauth')}</span>
                        </div>
                      </button>
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    accountCategory === 'apikey'
                      ? 'border-purple-500 bg-purple-50/[0.15] dark:bg-purple-900/20'
                      : 'border-[var(--surface-edge)] hover:border-purple-300 dark:hover:border-purple-700'
                  ])}
                        type="button"
                        data-testid="grok-account-type-api-key"
                        onClick={() => update({ accountCategory: 'apikey' })}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory === 'apikey'
                        ? 'bg-purple-500 text-white'
                        : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="key" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">API Key</span>
                          <span className="text-xs surface-muted">{t('admin.accounts.types.responsesApi')}</span>
                        </div>
                      </button>
                    </div>
                  </div> : null}
                {isOpenCodeGoPlatform ? <div>
                    <label className="input-label">{t('admin.accounts.cnProviders.accountMode.title')}</label>
                    <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    openCodeAccountMode === 'zen'
                      ? cnAccentActiveClass
                      : 'border-[var(--surface-edge)] hover:border-gray-400 dark:hover:border-gray-600'
                  ])}
                        type="button"
                        onClick={() => update({ openCodeAccountMode: 'zen' })}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      openCodeAccountMode === 'zen' ? cnAccentIconClass : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="creditCard" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.opencodeGo.accountMode.zen')}</span>
                          <span className="text-xs surface-muted">{t('admin.accounts.opencodeGo.accountMode.zenDesc')}</span>
                        </div>
                      </button>
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    openCodeAccountMode === 'go'
                      ? cnAccentActiveClass
                      : 'border-[var(--surface-edge)] hover:border-gray-400 dark:hover:border-gray-600'
                  ])}
                        type="button"
                        onClick={() => update({ openCodeAccountMode: 'go' })}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      openCodeAccountMode === 'go' ? cnAccentIconClass : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="bolt" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.opencodeGo.accountMode.go')}</span>
                          <span className="text-xs surface-muted">{t('admin.accounts.opencodeGo.accountMode.goDesc')}</span>
                        </div>
                      </button>
                    </div>
                  </div> : null}
                {form.platform === 'ollama_cloud' ? <div>
                    <label className="input-label">{t('admin.accounts.ollamaCloud.accountMode.title')}</label>
                    <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    ollamaAccountMode === 'ollama_legacy'
                      ? cnAccentActiveClass
                      : 'border-gray-200 hover:border-gray-400 dark:border-dark-600 dark:hover:border-gray-600'
                  ])}
                        type="button"
                        onClick={() => update({ ollamaAccountMode: 'ollama_legacy' })}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      ollamaAccountMode === 'ollama_legacy'
                        ? cnAccentIconClass
                        : 'bg-gray-100 text-gray-500 dark:bg-dark-600 dark:text-gray-400'
                    ])}><Icon name="bolt" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.ollamaCloud.accountMode.legacy')}</span>
                          <span className="text-xs text-gray-500 dark:text-gray-400">{t('admin.accounts.ollamaCloud.accountMode.legacyDesc')}</span>
                        </div>
                      </button>
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    ollamaAccountMode === 'ollama_credits'
                      ? cnAccentActiveClass
                      : 'border-gray-200 hover:border-gray-400 dark:border-dark-600 dark:hover:border-gray-600'
                  ])}
                        type="button"
                        onClick={() => update({ ollamaAccountMode: 'ollama_credits' })}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      ollamaAccountMode === 'ollama_credits'
                        ? cnAccentIconClass
                        : 'bg-gray-100 text-gray-500 dark:bg-dark-600 dark:text-gray-400'
                    ])}><Icon name="creditCard" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.ollamaCloud.accountMode.credits')}</span>
                          <span className="text-xs text-gray-500 dark:text-gray-400">{t('admin.accounts.ollamaCloud.accountMode.creditsDesc')}</span>
                        </div>
                      </button>
                    </div>
                    {ollamaAccountMode === 'ollama_credits' ? <div className="mt-3">
                        <label className="input-label">{t('admin.accounts.ollamaCloud.accountMode.monthlyCreditUsd')}</label>
                        <input className="input"
                          type="number"
                          min="0"
                          step="any"
                          placeholder={t('admin.accounts.ollamaCloud.accountMode.monthlyCreditUsdPlaceholder')}
                          data-testid="ollama-monthly-credit-usd"
                          value={ollamaMonthlyCreditUsdInput ?? ''}
                          onChange={($event: any) => { update({ ollamaMonthlyCreditUsdInput: $event.target.value })}} />
                        <div className="mt-2 flex gap-2">
                          <button className="rounded-md border border-gray-200 px-3 py-1 text-xs font-medium text-gray-600 transition-all hover:border-stone-400 hover:text-stone-600 dark:border-dark-600 dark:text-gray-400 dark:hover:border-stone-500 dark:hover:text-stone-300"
                            type="button"
                            data-testid="ollama-credit-preset-60"
                            onClick={() => update({ ollamaMonthlyCreditUsdInput: '60' })}>{" 60 "}</button>
                          <button className="rounded-md border border-gray-200 px-3 py-1 text-xs font-medium text-gray-600 transition-all hover:border-stone-400 hover:text-stone-600 dark:border-dark-600 dark:text-gray-400 dark:hover:border-stone-500 dark:hover:text-stone-300"
                            type="button"
                            data-testid="ollama-credit-preset-300"
                            onClick={() => update({ ollamaMonthlyCreditUsdInput: '300' })}>{" 300 "}</button>
                        </div>
                      </div> : null}
                  </div> : null}
                {isGenericMultiProtocolPlatform && genericAccountModes.length > 1 ? <div data-testid="generic-account-mode">
                    <label className="input-label">{t('admin.accounts.cnProviders.accountMode.title')}</label>
                    <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {genericAccountModes.map((mode) => (<button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    accountMode === mode
                      ? cnAccentActiveClass
                      : 'border-[var(--surface-edge)] hover:border-gray-400 dark:hover:border-gray-600'
                  ])}
                          type="button"
                          onClick={() => update({ accountMode: mode })}
                          key={mode}>
                          <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountMode === mode ? cnAccentIconClass : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="creditCard" size="sm" /></div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">{providerModeLabel(mode, t)}</span>
                        </button>))}
                    </div>
                  </div> : null}
                {isCNPlatform && !isOpenCodeGoPlatform ? <div>
                    <label className="input-label">{t('admin.accounts.cnProviders.accountMode.title')}</label>
                    <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2" data-tour="account-form-mode">
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    accountMode === 'payg'
                      ? cnAccentActiveClass
                      : 'border-[var(--surface-edge)] hover:border-gray-400 dark:hover:border-gray-600'
                  ])}
                        type="button"
                        onClick={() => update({ accountMode: 'payg' })}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountMode === 'payg'
                        ? cnAccentIconClass
                        : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="creditCard" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.cnProviders.accountMode.payg')}</span>
                          <span className="text-xs surface-muted">{t('admin.accounts.cnProviders.accountMode.paygDesc')}</span>
                        </div>
                      </button>
                      {form.platform !== 'deepseek' ? <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    accountMode === 'coding'
                      ? cnAccentActiveClass
                      : 'border-[var(--surface-edge)] hover:border-gray-400 dark:hover:border-gray-600'
                  ])}
                          type="button"
                          onClick={() => update({ accountMode: 'coding' })}>
                          <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountMode === 'coding'
                        ? cnAccentIconClass
                        : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="bolt" size="sm" /></div>
                          <div>
                            <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.cnProviders.accountMode.coding')}</span>
                            <span className="text-xs surface-muted">{t('admin.accounts.cnProviders.accountMode.codingDesc')}</span>
                          </div>
                        </button> : null}
                    </div>
                  </div> : null}
                {isMultiProtocolPlatform ? <div className="mt-4">
                    <label className="input-label">{t('admin.accounts.cnProviders.apiProtocol.title')}</label>
                    <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
                      {cnProtocolOptions.map((opt) => (<button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    apiProtocol === opt.value
                      ? cnAccentActiveClass
                      : 'border-[var(--surface-edge)] hover:border-gray-400 dark:hover:border-gray-600'
                  ])}
                          type="button"
                          onClick={() => update({ apiProtocol: opt.value })}
                          key={opt.value}>
                          <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      apiProtocol === opt.value
                        ? cnAccentIconClass
                        : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}>
                            <Icon name={opt.value === 'adaptive' ? 'swap' : opt.value === 'anthropic' ? 'sparkles' : opt.value === 'responses' ? 'terminal' : 'chat'}
                              size="sm" />
                          </div>
                          <div>
                            <span className="block text-sm font-medium text-gray-900 dark:text-white">{t(`admin.accounts.cnProviders.apiProtocol.${opt.labelKey}`)}</span>
                            <span className="text-xs surface-muted">{t(`admin.accounts.cnProviders.apiProtocol.${opt.labelKey}Desc`)}</span>
                          </div>
                        </button>))}
                    </div>
                  </div> : null}
                {form.platform === 'zhipu' && accountMode === 'coding' ? <div className="mt-4">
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
                          value={zhipuOrganization ?? ''}
                          onChange={($event: any) => { update({ zhipuOrganization: $event.target.value })}} />
                      </div>
                      <div>
                        <label className="input-label">{t('admin.accounts.cnProviders.zhipuTeam.project')}</label>
                        <input className="input"
                          type="text"
                          placeholder={t('admin.accounts.cnProviders.zhipuTeam.projectPlaceholder')}
                          value={zhipuProject ?? ''}
                          onChange={($event: any) => { update({ zhipuProject: $event.target.value })}} />
                      </div>
                    </div>
                    <p className="input-hint mt-2">{t('admin.accounts.cnProviders.zhipuTeam.hint')}</p>
                  </div> : null}
                {isCNOAuthPlatform(form.platform) ? <CNOAuthPanel platform={form.platform}
                    proxyId={form.proxy_id ?? undefined}
                    accountInput={{ name: form.name, concurrency: resolvedConcurrency, priority: resolvedPriority, group_ids: form.group_ids, model_mapping: buildModelMappingObject(modelRestrictionMode, allowedModels, modelMappings) ?? undefined }}
                    onReadySession={($event: any) => update({ stepFunOAuthSession: form.platform === 'stepfun' ? $event : undefined })}
                    onCompleted={handleZhipuLinkCreated}
                    key={form.platform} /> : null}
                {form.platform === 'zhipu' ? <div className="mt-4"><ZhipuLinkPanel proxyId={form.proxy_id ?? undefined} onCreated={handleZhipuLinkCreated} /></div> : null}
                {form.platform === 'gemini' ? <div>
                    <div className="flex items-center justify-between">
                      <label className="input-label">{t('admin.accounts.accountType')}</label>
                      <button className="flex items-center gap-1 rounded px-2 py-1 text-xs text-blue-600 hover:bg-blue-50/25 dark:text-blue-400 dark:hover:bg-blue-900/20 surface-control"
                        type="button"
                        onClick={() => update({ showGeminiHelpDialog: true })}>
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                          <path strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M9.879 7.519c1.171-1.025 3.071-1.025 4.242 0 1.172 1.025 1.172 2.687 0 3.712-.203.179-.43.326-.67.442-.745.361-1.45.999-1.45 1.827v.75M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9 5.25h.008v.008H12v-.008z"></path>
                        </svg>
                        {" "}
                        {t('admin.accounts.gemini.helpButton')}
                      </button>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-3" data-tour="account-form-type">
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    accountCategory === 'oauth-based'
                      ? 'border-blue-500 bg-blue-50/[0.15] dark:bg-blue-900/20'
                      : 'border-[var(--surface-edge)] hover:border-blue-300 dark:hover:border-blue-700'
                  ])}
                        type="button"
                        onClick={() => update({ accountCategory: 'oauth-based' })}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory === 'oauth-based'
                        ? 'bg-blue-500 text-white'
                        : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="key" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.gemini.accountType.oauthTitle')}</span>
                          <span className="text-xs surface-muted">{t('admin.accounts.gemini.accountType.oauthDesc')}</span>
                        </div>
                      </button>
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    accountCategory === 'apikey'
                      ? 'border-purple-500 bg-purple-50/[0.15] dark:bg-purple-900/20'
                      : 'border-[var(--surface-edge)] hover:border-purple-300 dark:hover:border-purple-700'
                  ])}
                        type="button"
                        onClick={() => update({ accountCategory: 'apikey' })}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory === 'apikey'
                        ? 'bg-purple-500 text-white'
                        : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}>
                          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                            <path strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M15.75 5.25a3 3 0 013 3m3 0a6 6 0 01-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1721.75 8.25z"></path>
                          </svg>
                        </div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.gemini.accountType.apiKeyTitle')}</span>
                          <span className="text-xs surface-muted">{t('admin.accounts.gemini.accountType.apiKeyDesc')}</span>
                        </div>
                      </button>
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    accountCategory === 'service_account'
                      ? 'border-sky-500 bg-sky-50/[0.15] dark:bg-sky-900/20'
                      : 'border-[var(--surface-edge)] hover:border-sky-300 dark:hover:border-sky-700'
                  ])}
                        type="button"
                        onClick={() => update({ accountCategory: 'service_account' })}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory === 'service_account'
                        ? 'bg-sky-500 text-white'
                        : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="cloud" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.vertexLabel')}</span>
                          <span className="text-xs surface-muted">{t('admin.accounts.vertexGeminiDesc')}</span>
                        </div>
                      </button>
                    </div>
                    {accountCategory === 'apikey' && isOfficialGeminiBaseUrl(apiKeyBaseUrl) ? <div className="mt-3 rounded-lg border border-purple-200 bg-purple-50/[0.15] px-3 py-2 text-xs text-purple-800 dark:border-purple-800/40 dark:bg-purple-900/20 dark:text-purple-200"
                        data-testid="gemini-apikey-note">
                        <p>{t('admin.accounts.gemini.accountType.apiKeyNote')}</p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <a className="font-medium text-blue-600 hover:underline dark:text-blue-400"
                            href={geminiHelpLinks.apiKey}
                            target="_blank"
                            rel="noreferrer">{t('admin.accounts.gemini.accountType.apiKeyLink')}</a>
                        </div>
                      </div> : null}
                    {accountCategory === 'service_account' ? <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50/[0.15] px-3 py-2 text-xs text-sky-800 dark:border-sky-800/40 dark:bg-sky-900/20 dark:text-sky-200"><p>{t('admin.accounts.vertexGeminiHint')}</p></div> : null}
                    {accountCategory === 'oauth-based' ? <div className="mt-4">
                        <label className="input-label">{t('admin.accounts.oauth.gemini.oauthTypeLabel')}</label>
                        <div className="mt-2 grid grid-cols-2 gap-3">
                          <button className={cls([
                      'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                      geminiOAuthType === 'google_one'
                        ? 'border-purple-500 bg-purple-50/[0.15] dark:bg-purple-900/20'
                        : 'border-[var(--surface-edge)] hover:border-purple-300 dark:hover:border-purple-700'
                    ])}
                            type="button"
                            onClick={() => handleSelectGeminiOAuthType('google_one')}>
                            <div className={cls([
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                        geminiOAuthType === 'google_one'
                          ? 'bg-purple-500 text-white'
                          : 'surface-inset text-gray-500 dark:text-gray-400'
                      ])}><Icon name="user" size="sm" /></div>
                            <div className="min-w-0">
                              <span className="block text-sm font-medium text-gray-900 dark:text-white">{" Google One "}</span>
                              <span className="text-xs surface-muted">{t('admin.accounts.gemini.oauthType.googleOneDesc')}</span>
                              <div className="mt-2 flex flex-wrap gap-1">
                                <span className="rounded bg-purple-100/[0.15] px-2 py-0.5 text-[10px] font-semibold text-purple-700 dark:bg-purple-900/40 dark:text-purple-300">{t('admin.accounts.gemini.oauthType.badges.individuals')}</span>
                                <span className="rounded bg-emerald-100/[0.15] px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">{t('admin.accounts.gemini.oauthType.badges.noGcp')}</span>
                              </div>
                            </div>
                          </button>
                          <button className={cls([
                      'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                      geminiOAuthType === 'code_assist'
                        ? 'border-blue-500 bg-blue-50/[0.15] dark:bg-blue-900/20'
                        : 'border-[var(--surface-edge)] hover:border-blue-300 dark:hover:border-blue-700'
                    ])}
                            type="button"
                            onClick={() => handleSelectGeminiOAuthType('code_assist')}>
                            <div className={cls([
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                        geminiOAuthType === 'code_assist'
                          ? 'bg-blue-500 text-white'
                          : 'surface-inset text-gray-500 dark:text-gray-400'
                      ])}><Icon name="cloud" size="sm" /></div>
                            <div className="min-w-0">
                              <span className="block text-sm font-medium text-gray-900 dark:text-white">{" GCP Code Assist "}</span>
                              <span className="text-xs surface-muted">{t('admin.accounts.gemini.oauthType.codeAssistDesc')}</span>
                              <div className="mt-1 text-xs surface-muted">
                                {t('admin.accounts.gemini.oauthType.codeAssistRequirement')}
                                {" "}
                                <a className="ml-1 text-blue-600 hover:underline dark:text-blue-400"
                                  href={geminiHelpLinks.gcpProject}
                                  target="_blank"
                                  rel="noreferrer">{t('admin.accounts.gemini.oauthType.gcpProjectLink')}</a>
                              </div>
                              <div className="mt-2 flex flex-wrap gap-1">
                                <span className="rounded bg-blue-100/[0.15] px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">{t('admin.accounts.gemini.oauthType.badges.enterprise')}</span>
                                <span className="rounded bg-emerald-100/[0.15] px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">{t('admin.accounts.gemini.oauthType.badges.highConcurrency')}</span>
                              </div>
                            </div>
                          </button>
                        </div>
                        <div className="mt-3">
                          <button className="flex items-center gap-2 text-sm hover:text-gray-900 dark:hover:text-gray-200 surface-control surface-muted"
                            type="button"
                            onClick={() => update({ showAdvancedOAuth: !showAdvancedOAuth })}>
                            <svg className={cls(['h-4 w-4 transition-transform', showAdvancedOAuth ? 'rotate-90' : ''])}
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                              strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7"></path></svg>
                            <span>
                              {showAdvancedOAuth
                          ? t('admin.accounts.gemini.oauthType.hideAdvanced')
                          : t('admin.accounts.gemini.oauthType.showAdvanced')}
                            </span>
                          </button>
                        </div>
                        {showAdvancedOAuth ? <div className="mt-3 group relative">
                            <button className={cls([
                      'flex w-full items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                      !geminiAIStudioOAuthEnabled ? 'cursor-not-allowed opacity-60' : '',
                      geminiOAuthType === 'ai_studio'
                        ? 'border-amber-500 bg-amber-50/[0.15] dark:bg-amber-900/20'
                        : 'border-[var(--surface-edge)] hover:border-amber-300 dark:hover:border-amber-700'
                    ])}
                              type="button"
                              disabled={!geminiAIStudioOAuthEnabled}
                              onClick={() => handleSelectGeminiOAuthType('ai_studio')}>
                              <div className={cls([
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                        geminiOAuthType === 'ai_studio'
                          ? 'bg-amber-500 text-white'
                          : 'surface-inset text-gray-500 dark:text-gray-400'
                      ])}>
                                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                                  <path strokeLinecap="round"
                                    strokeLinejoin="round"
                                    d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z"></path>
                                </svg>
                              </div>
                              <div className="min-w-0">
                                <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.gemini.oauthType.customTitle')}</span>
                                <span className="text-xs surface-muted">{t('admin.accounts.gemini.oauthType.customDesc')}</span>
                                <div className="mt-1 text-xs surface-muted">{t('admin.accounts.gemini.oauthType.customRequirement')}</div>
                                <div className="mt-2 flex flex-wrap gap-1">
                                  <span className="rounded bg-amber-100/[0.15] px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">{t('admin.accounts.gemini.oauthType.badges.orgManaged')}</span>
                                  <span className="rounded bg-amber-100/[0.15] px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">{t('admin.accounts.gemini.oauthType.badges.adminRequired')}</span>
                                </div>
                              </div>
                              {!geminiAIStudioOAuthEnabled ? <span className="ml-auto shrink-0 rounded bg-amber-100/[0.15] px-2 py-0.5 text-xs text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">{t('admin.accounts.oauth.gemini.aiStudioNotConfiguredShort')}</span> : null}
                            </button>
                            {!geminiAIStudioOAuthEnabled ? <div className="pointer-events-none absolute right-0 top-full z-50 mt-2 w-80 rounded-[var(--surface-radius-panel)] border border-amber-200 bg-amber-50/[0.15] px-3 py-2 text-xs text-amber-800 opacity-0 shadow-lg transition-opacity group-hover:opacity-100 dark:border-amber-700 dark:bg-amber-900/40 dark:text-amber-200">{t('admin.accounts.oauth.gemini.aiStudioNotConfiguredTip')}</div> : null}
                          </div> : null}
                      </div> : null}
                    {accountCategory === 'oauth-based' ? <div className="mt-4" data-testid="gemini-oauth-tier">
                        <label className="input-label">{t('admin.accounts.gemini.tier.label')}</label>
                        <div className="mt-2">
                          {geminiOAuthType === 'google_one' ? <Select searchable={false}
                              options={[{ value: 'google_one_free', label: t('admin.accounts.gemini.tier.googleOne.free') }, { value: 'google_ai_pro', label: t('admin.accounts.gemini.tier.googleOne.pro') }, { value: 'google_ai_ultra', label: t('admin.accounts.gemini.tier.googleOne.ultra') }]}
                              value={geminiTierGoogleOne}
                              onChange={(v: any) => { update({ geminiTierGoogleOne: v })}} /> : geminiOAuthType === 'code_assist' ? <Select searchable={false}
                              options={[{ value: 'gcp_standard', label: t('admin.accounts.gemini.tier.gcp.standard') }, { value: 'gcp_enterprise', label: t('admin.accounts.gemini.tier.gcp.enterprise') }]}
                              value={geminiTierGcp}
                              onChange={(v: any) => { update({ geminiTierGcp: v })}} /> : <Select searchable={false}
                              options={[{ value: 'aistudio_free', label: t('admin.accounts.gemini.tier.aiStudio.free') }, { value: 'aistudio_paid', label: t('admin.accounts.gemini.tier.aiStudio.paid') }]}
                              value={geminiTierAIStudio}
                              onChange={(v: any) => { update({ geminiTierAIStudio: v })}} />}
                        </div>
                        <p className="input-hint">{t('admin.accounts.gemini.tier.hint')}</p>
                      </div> : null}
                  </div> : null}
                {form.platform === 'antigravity' ? <div>
                    <label className="input-label">{t('admin.accounts.accountType')}</label>
                    <div className="mt-2 grid grid-cols-2 gap-3">
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    antigravityAccountType === 'oauth'
                      ? 'border-purple-500 bg-purple-50/[0.15] dark:bg-purple-900/20'
                      : 'border-[var(--surface-edge)] hover:border-purple-300 dark:hover:border-purple-700'
                  ])}
                        type="button"
                        onClick={() => update({ antigravityAccountType: 'oauth' })}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      antigravityAccountType === 'oauth'
                        ? 'bg-purple-500 text-white'
                        : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="key" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">OAuth</span>
                          <span className="text-xs surface-muted">{t('admin.accounts.types.antigravityOauth')}</span>
                        </div>
                      </button>
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    antigravityAccountType === 'upstream'
                      ? 'border-purple-500 bg-purple-50/[0.15] dark:bg-purple-900/20'
                      : 'border-[var(--surface-edge)] hover:border-purple-300 dark:hover:border-purple-700'
                  ])}
                        type="button"
                        onClick={() => update({ antigravityAccountType: 'upstream' })}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      antigravityAccountType === 'upstream'
                        ? 'bg-purple-500 text-white'
                        : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="cloud" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">API Key</span>
                          <span className="text-xs surface-muted">{t('admin.accounts.types.antigravityApikey')}</span>
                        </div>
                      </button>
                    </div>
                  </div> : null}
                {form.platform === 'antigravity' && antigravityAccountType === 'oauth' ? <div>
                    <label className="input-label">{t('admin.accounts.antigravityProjectIdLabel')}</label>
                    <input className="input font-mono"
                      data-testid="antigravity-project-id-input"
                      type="text"
                      placeholder={t('admin.accounts.antigravityProjectIdPlaceholder')}
                      value={antigravityProjectId ?? ''}
                      onChange={($event: any) => { update({ antigravityProjectId: $event.target.value })}} />
                    <p className="input-hint">{t('admin.accounts.antigravityProjectIdHint')}</p>
                  </div> : null}
                {form.platform === 'antigravity' && antigravityAccountType === 'upstream' ? <div className="space-y-4">
                    <div>
                      <label className="input-label">{t('admin.accounts.upstream.baseUrl')}</label>
                      <input className="input"
                        type="text"
                        required
                        placeholder="https://cloudcode-pa.googleapis.com"
                        value={upstreamBaseUrl ?? ''}
                        onChange={($event: any) => { update({ upstreamBaseUrl: $event.target.value })}} />
                      <p className="input-hint">{t('admin.accounts.upstream.baseUrlHint')}</p>
                    </div>
                    <div>
                      <label className="input-label">{t('admin.accounts.upstream.apiKey')}</label>
                      <input className="input font-mono"
                        type="password"
                        required
                        placeholder="sk-..."
                        value={upstreamApiKey ?? ''}
                        onChange={($event: any) => { update({ upstreamApiKey: $event.target.value })}} />
                      <p className="input-hint">{t('admin.accounts.upstream.apiKeyHint')}</p>
                    </div>
                  </div> : null}
                {(form.platform === 'gemini' || form.platform === 'anthropic') && accountCategory === 'service_account' ? <div className="space-y-4">
                    {form.platform === 'gemini' ? <div>
                        <label className="input-label">{t('admin.accounts.vertexAuthMode')}</label>
                        <div className="mt-2 flex gap-4">
                          <label className="flex cursor-pointer items-center">
                            <input className="mr-2 text-primary-600 focus:ring-primary-500"
                              type="radio"
                              value="service_account"
                              checked={(vertexAuthMode === "service_account")}
                              onChange={() => { update({ vertexAuthMode: "service_account" })}} />
                            <span className="text-sm surface-muted">{t('admin.accounts.vertexAuthModeServiceAccount')}</span>
                          </label>
                          <label className="flex cursor-pointer items-center">
                            <input className="mr-2 text-primary-600 focus:ring-primary-500"
                              type="radio"
                              value="apikey"
                              data-testid="vertex-auth-mode-apikey"
                              checked={(vertexAuthMode === "apikey")}
                              onChange={() => { update({ vertexAuthMode: "apikey" })}} />
                            <span className="text-sm surface-muted">{t('admin.accounts.vertexAuthModeApiKey')}</span>
                          </label>
                        </div>
                      </div> : null}
                    {vertexUsesApiKey ? <Fragment><div>
                          <label className="input-label">API Key</label>
                          <input className="input font-mono"
                            type="password"
                            required
                            data-testid="vertex-api-key-input"
                            value={vertexApiKey ?? ''}
                            onChange={($event: any) => { update({ vertexApiKey: $event.target.value })}} />
                          <p className="input-hint">{t('admin.accounts.vertexApiKeyHint')}</p>
                        </div><div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <div>
                            <label className="input-label">Project ID</label>
                            <input className="input font-mono"
                              type="text"
                              data-testid="vertex-api-key-project-id-input"
                              placeholder={t('admin.accounts.vertexApiKeyProjectIdPlaceholder')}
                              value={vertexProjectId ?? ''}
                              onChange={($event: any) => { update({ vertexProjectId: $event.target.value })}} />
                            <p className="input-hint">{t('admin.accounts.vertexApiKeyProjectIdHint')}</p>
                          </div>
                          {vertexProjectId.trim() ? <div>
                              <label className="input-label">Location</label>
                              <Select aria-required="true"
                                triggerClass="font-mono"
                                searchable={false}
                                options={VERTEX_LOCATION_OPTIONS.flatMap(group => [{ value: 'group:' + group.label, label: group.label, kind: 'group' as const, disabled: true }, ...group.options.map(option => ({ value: option.value, label: option.label }))])}
                                value={vertexLocation}
                                onChange={(v: any) => { update({ vertexLocation: v })}} />
                              <p className="input-hint">{t('admin.accounts.vertexLocationHint')}</p>
                            </div> : null}
                        </div></Fragment> : <Fragment><div>
                          <label className="input-label">Service Account JSON</label>
                          <input className="hidden"
                            type="file"
                            accept="application/json,.json"
                            onChange={handleVertexServiceAccountFile}
                            ref={vertexServiceAccountFileInput} />
                          <div className={cls([
                      'rounded-lg border-2 border-dashed px-4 py-5 transition-colors',
                      vertexServiceAccountDragActive
                        ? 'border-sky-500 bg-sky-50/[0.15] dark:border-sky-500 dark:bg-sky-900/20'
                        : 'border-[var(--surface-edge)] surface-inset hover:border-sky-400 hover:bg-sky-50/60 dark:hover:border-sky-600 dark:hover:bg-sky-900/10'
                    ])}
                            onDragEnter={($event: any) => { $event.preventDefault(); update({ vertexServiceAccountDragActive: true })}}
                            onDragOver={($event: any) => { $event.preventDefault(); update({ vertexServiceAccountDragActive: true })}}
                            onDragLeave={($event: any) => { $event.preventDefault(); update({ vertexServiceAccountDragActive: false })}}
                            onDrop={($event: any) => { $event.preventDefault(); handleVertexServiceAccountDrop($event) }}>
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 text-sm font-medium text-gray-900 dark:text-white">
                                  <Icon name="upload" size="sm" />
                                  <span>
                                    {vertexClientEmail ? t('admin.accounts.vertexSaJsonLoaded') : t('admin.accounts.vertexSaJsonDrop')}
                                  </span>
                                </div>
                                <p className="mt-1 text-xs surface-muted">
                                  {vertexClientEmail ? t('admin.accounts.vertexSaJsonKeyHidden') : t('admin.accounts.vertexSaJsonDropHint')}
                                </p>
                              </div>
                              <button className="btn btn-secondary shrink-0"
                                type="button"
                                onClick={() => vertexServiceAccountFileInput.current?.click()}><Icon name="upload" size="sm" />{" "}{t('admin.accounts.vertexSaJsonSelectBtn')}</button>
                            </div>
                            {vertexClientEmail ? <div className="mt-3 rounded-lg border border-sky-200 surface-inset px-3 py-2 text-xs text-sky-900 dark:border-sky-800/50 dark:text-sky-200">
                                <div className="truncate">{"Project ID: "}<span className="font-mono">{vertexProjectId}</span></div>
                                <div className="truncate">{"Client Email: "}<span className="font-mono">{vertexClientEmail}</span></div>
                              </div> : null}
                          </div>
                          <p className="input-hint">{t('admin.accounts.vertexSaJsonUploadHint')}</p>
                        </div><div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <div>
                            <label className="input-label">Project ID</label>
                            <input className="input font-mono"
                              type="text"
                              readOnly
                              placeholder={t('admin.accounts.vertexProjectIdPlaceholder')}
                              value={vertexProjectId ?? ''}
                              onChange={($event: any) => { update({ vertexProjectId: $event.target.value })}} />
                          </div>
                          <div>
                            <label className="input-label">Location</label>
                            <Select aria-required="true"
                              triggerClass="font-mono"
                              searchable={false}
                              options={VERTEX_LOCATION_OPTIONS.flatMap(group => [{ value: 'group:' + group.label, label: group.label, kind: 'group' as const, disabled: true }, ...group.options.map(option => ({ value: option.value, label: option.label }))])}
                              value={vertexLocation}
                              onChange={(v: any) => { update({ vertexLocation: v })}} />
                            <p className="input-hint">{t('admin.accounts.vertexLocationHint')}</p>
                          </div>
                        </div></Fragment>}
                  </div> : null}
                {form.platform === 'antigravity' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <label className="input-label">{t('admin.accounts.modelRestriction')}</label>
                    <div>
                      <div className="mb-3 rounded-lg bg-purple-50/[0.15] p-3 dark:bg-purple-900/20">
                        <p className="text-xs text-purple-700 dark:text-purple-400">{t('admin.accounts.mapRequestModels')}</p>
                      </div>
                      {antigravityModelMappings.length > 0 ? <div className="mb-3 space-y-2">
                          {antigravityModelMappings.map((mapping, index) => (<div className="space-y-1" key={getAntigravityModelMappingKey(mapping)}>
                              <div className="flex items-center gap-2">
                                <input className={cls([
                          'input flex-1',
                          !isValidWildcardPattern(mapping.from) ? 'border-red-500 dark:border-red-500' : ''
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
                {form.platform === 'anthropic' && isOAuthFlow ? <div>
                    <label className="input-label">{t('admin.accounts.addMethod')}</label>
                    <div className="mt-2 flex gap-4">
                      <label className="flex cursor-pointer items-center">
                        <input className="mr-2 text-primary-600 focus:ring-primary-500"
                          type="radio"
                          value="oauth"
                          checked={(addMethod === "oauth")}
                          onChange={() => { update({ addMethod: "oauth" })}} />
                        <span className="text-sm surface-muted">{t('admin.accounts.types.oauth')}</span>
                      </label>
                      <label className="flex cursor-pointer items-center">
                        <input className="mr-2 text-primary-600 focus:ring-primary-500"
                          type="radio"
                          value="setup-token"
                          checked={(addMethod === "setup-token")}
                          onChange={() => { update({ addMethod: "setup-token" })}} />
                        <span className="text-sm surface-muted">{t('admin.accounts.setupTokenLongLived')}</span>
                      </label>
                    </div>
                  </div> : null}
                {form.type === 'apikey' && form.platform !== 'antigravity' ? <div className="space-y-4">
                    {!isMultiProtocolPlatform || apiProtocol !== 'adaptive' ? <div>
                        <label className="input-label">{t('admin.accounts.baseUrl')}</label>
                        <input className="input"
                          type="text"
                          placeholder={apiKeyBaseUrlPlaceholder}
                          value={apiKeyBaseUrl ?? ''}
                          onChange={($event: any) => { update({ apiKeyBaseUrl: $event.target.value })}} />
                        {baseUrlHint ? <p className="input-hint">{baseUrlHint}</p> : null}
                        {form.platform === 'grok' ? <GrokBaseUrlPresets className="mt-2" onSelect={($event: any) => update({ apiKeyBaseUrl: $event })} /> : null}
                        {isCNPlatform && !isOpenCodeGoPlatform ? <CnBaseUrlPresets className="mt-2"
                            platform={cnPresetPlatform}
                            mode={cnPresetMode}
                            protocol={apiProtocol}
                            currentUrl={apiKeyBaseUrl}
                            onSelect={onCnPresetSelect} /> : null}
                      </div> : <div>
                        <label className="input-label">{t('admin.accounts.cnProviders.apiProtocol.endpoints')}</label>
                        <div className="mt-2 space-y-3">
                          {cnAdaptiveProtocolOptions.map((item) => (<div key={item.value}>
                              <label className="mb-1 block text-xs font-medium surface-muted">{t(`admin.accounts.cnProviders.apiProtocol.${item.labelKey}`)}</label>
                              <input className="input"
                                type="text"
                                data-testid={`cn-adaptive-base-url-${item.value}`}
                                value={adaptiveBaseUrls[item.value] ?? ''}
                                onChange={($event: any) => { update({ adaptiveBaseUrls: { ...stateRef.current.adaptiveBaseUrls, [item.value]: $event.target.value } })}} />
                            </div>))}
                        </div>
                        {!cnSupportsNativeResponses(form.platform, currentOpenCodeOrCNMode()) ? <p className="input-hint">{t('admin.accounts.cnProviders.apiProtocol.responsesFallbackDesc')}</p> : null}
                      </div>}
                    {routesByModel && apiProtocol === 'adaptive' ? <OpenCodeGoProtocolRulesEditor platform={form.platform}
                        plan={currentOpenCodeOrCNMode()}
                        rows={openCodeGoProtocolRules}
                        onUpdateRows={(v: any) => { update({ openCodeGoProtocolRules: v })}} /> : null}
                    <div>
                      <label className="input-label">{t('admin.accounts.apiKeyRequired')}</label>
                      <input className="input font-mono"
                        type="password"
                        required
                        placeholder={apiKeyValuePlaceholder}
                        value={apiKeyValue ?? ''}
                        onChange={($event: any) => { update({ apiKeyValue: $event.target.value })}} />
                      {apiKeyHint ? <p className="input-hint">{apiKeyHint}</p> : null}
                    </div>
                    {form.platform === 'stepfun' && isStepFunPlanCNBase(apiKeyBaseUrl) ? <StepFunUsageSettings modelValue={stepFunUsageQuery} onUpdateModelValue={(v: any) => { update({ stepFunUsageQuery: v })}} /> : null}
                    {form.platform === 'gemini' && isOfficialGeminiBaseUrl(apiKeyBaseUrl) ? <div>
                        <label className="input-label">{t('admin.accounts.gemini.tier.label')}</label>
                        <Select data-testid="gemini-apikey-tier"
                          searchable={false}
                          options={[{ value: 'aistudio_free', label: t('admin.accounts.gemini.tier.aiStudio.free') }, { value: 'aistudio_paid', label: t('admin.accounts.gemini.tier.aiStudio.paid') }]}
                          value={geminiTierAIStudio}
                          onChange={(v: any) => { update({ geminiTierAIStudio: v })}} />
                        <p className="input-hint">{t('admin.accounts.gemini.tier.aiStudioHint')}</p>
                      </div> : null}
                    <div className="border-t border-[var(--surface-edge)] pt-4">
                      <label className="input-label">{t('admin.accounts.modelRestriction')}</label>
                      {isOpenAIModelRestrictionDisabled ? <div className="mb-3 rounded-lg bg-amber-50/[0.15] p-3 dark:bg-amber-900/20">
                          <p className="text-xs text-amber-700 dark:text-amber-400">{t('admin.accounts.openai.modelRestrictionDisabledByPassthrough')}</p>
                        </div> : <Fragment><div className="mb-4 flex gap-2">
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
                          </div>{modelRestrictionMode === 'whitelist' ? <div>
                              <ModelWhitelistSelector modelMappings={modelMappings}
                                platform={form.platform}
                                syncCredentials={syncPreviewCredentials}
                                oauthSessionId={stepFunOAuthSession}
                                onUpstreamSynced={() => update({ upstreamModelsPreviewed: true })}
                                modelValue={allowedModels}
                                onUpdateModelValue={(v: any) => { update({ allowedModels: v })}} />
                              <p className="text-xs surface-muted">
                                {t('admin.accounts.selectedModels', { count: allowedModels.length })}
                                {" "}
                                {allowedModels.length === 0 ? <span>{t('admin.accounts.supportsAllModels')}</span> : null}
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
                            </div>}</Fragment>}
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
                    {form.platform === 'gemini' && !isOfficialGeminiBaseUrl(apiKeyBaseUrl) ? <div className="border-t border-[var(--surface-edge)] pt-4" data-testid="explicit-cache-upstream-section">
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
                    {isHeaderOverrideCapable(form.platform, 'apikey') ? <div className="border-t border-[var(--surface-edge)] pt-4">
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
                  </div> : null}
                {form.platform === 'anthropic' && accountCategory === 'bedrock' ? <div className="space-y-4">
                    <div>
                      <label className="input-label">{t('admin.accounts.bedrockAuthMode')}</label>
                      <div className="mt-2 flex gap-4">
                        <label className="flex cursor-pointer items-center">
                          <input className="mr-2 text-primary-600 focus:ring-primary-500"
                            type="radio"
                            value="sigv4"
                            checked={(bedrockAuthMode === "sigv4")}
                            onChange={() => { update({ bedrockAuthMode: "sigv4" })}} />
                          <span className="text-sm surface-muted">{t('admin.accounts.bedrockAuthModeSigv4')}</span>
                        </label>
                        <label className="flex cursor-pointer items-center">
                          <input className="mr-2 text-primary-600 focus:ring-primary-500"
                            type="radio"
                            value="apikey"
                            checked={(bedrockAuthMode === "apikey")}
                            onChange={() => { update({ bedrockAuthMode: "apikey" })}} />
                          <span className="text-sm surface-muted">{t('admin.accounts.bedrockAuthModeApikey')}</span>
                        </label>
                      </div>
                    </div>
                    {bedrockAuthMode === 'sigv4' ? <Fragment><div>
                          <label className="input-label">{t('admin.accounts.bedrockAccessKeyId')}</label>
                          <input className="input font-mono"
                            type="text"
                            required
                            placeholder="AKIA..."
                            value={bedrockAccessKeyId ?? ''}
                            onChange={($event: any) => { update({ bedrockAccessKeyId: $event.target.value })}} />
                        </div><div>
                          <label className="input-label">{t('admin.accounts.bedrockSecretAccessKey')}</label>
                          <input className="input font-mono"
                            type="password"
                            required
                            value={bedrockSecretAccessKey ?? ''}
                            onChange={($event: any) => { update({ bedrockSecretAccessKey: $event.target.value })}} />
                        </div><div>
                          <label className="input-label">{t('admin.accounts.bedrockSessionToken')}</label>
                          <input className="input font-mono"
                            type="password"
                            value={bedrockSessionToken ?? ''}
                            onChange={($event: any) => { update({ bedrockSessionToken: $event.target.value })}} />
                          <p className="input-hint">{t('admin.accounts.bedrockSessionTokenHint')}</p>
                        </div></Fragment> : null}
                    {bedrockAuthMode === 'apikey' ? <div>
                        <label className="input-label">{t('admin.accounts.bedrockApiKeyInput')}</label>
                        <input className="input font-mono"
                          type="password"
                          required
                          value={bedrockApiKeyValue ?? ''}
                          onChange={($event: any) => { update({ bedrockApiKeyValue: $event.target.value })}} />
                      </div> : null}
                    <div>
                      <label className="input-label">{t('admin.accounts.bedrockRegion')}</label>
                      <Select searchable={false}
                        options={bedrockRegionOptions}
                        value={bedrockRegion}
                        onChange={(v: any) => { update({ bedrockRegion: v })}} />
                      <p className="input-hint">{t('admin.accounts.bedrockRegionHint')}</p>
                    </div>
                    <div>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                          type="checkbox"
                          checked={Boolean(bedrockForceGlobal)}
                          onChange={($event: any) => { update({ bedrockForceGlobal: $event.target.checked }) }} />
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
                            syncCredentials={syncPreviewCredentials}
                            onUpstreamSynced={() => update({ upstreamModelsPreviewed: true })}
                            modelValue={allowedModels}
                            onUpdateModelValue={(v: any) => { update({ allowedModels: v })}} />
                          <p className="text-xs surface-muted">
                            {t('admin.accounts.selectedModels', { count: allowedModels.length })}
                            {" "}
                            {allowedModels.length === 0 ? <span>{t('admin.accounts.supportsAllModels')}</span> : null}
                          </p>
                        </div> : <div className="space-y-3">
                          {modelMappings.map((mapping, index) => (<div className="flex items-center gap-2" key={index}>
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
                                onClick={() => addPresetMapping(preset.from, preset.to)}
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
                {form.platform === 'anthropic' && (form.type === 'apikey' || form.type === 'bedrock') ? <div className="border-t border-[var(--surface-edge)] pt-4 space-y-4">
                    <div className="mb-3">
                      <h3 className="input-label mb-0 text-base font-semibold">{t('admin.accounts.quotaControl.title')}</h3>
                      <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaControl.hint')}</p>
                    </div>
                    <QuotaLimitCard totalLimit={editQuotaLimit}
                      dailyLimit={editQuotaDailyLimit}
                      weeklyLimit={editQuotaWeeklyLimit}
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
                      dailyResetMode={editDailyResetMode}
                      dailyResetHour={editDailyResetHour}
                      weeklyResetMode={editWeeklyResetMode}
                      weeklyResetDay={editWeeklyResetDay}
                      weeklyResetHour={editWeeklyResetHour}
                      resetTimezone={editResetTimezone}
                      onUpdateTotalLimit={($event: any) => update({ editQuotaLimit: $event })}
                      onUpdateDailyLimit={($event: any) => update({ editQuotaDailyLimit: $event })}
                      onUpdateWeeklyLimit={($event: any) => update({ editQuotaWeeklyLimit: $event })}
                      onUpdateQuotaNotifyDailyEnabled={($event: any) => setQuotaNotifyDim('daily', { enabled: $event })}
                      onUpdateQuotaNotifyDailyThreshold={($event: any) => setQuotaNotifyDim('daily', { threshold: $event })}
                      onUpdateQuotaNotifyDailyThresholdType={($event: any) => setQuotaNotifyDim('daily', { thresholdType: $event })}
                      onUpdateQuotaNotifyWeeklyEnabled={($event: any) => setQuotaNotifyDim('weekly', { enabled: $event })}
                      onUpdateQuotaNotifyWeeklyThreshold={($event: any) => setQuotaNotifyDim('weekly', { threshold: $event })}
                      onUpdateQuotaNotifyWeeklyThresholdType={($event: any) => setQuotaNotifyDim('weekly', { thresholdType: $event })}
                      onUpdateQuotaNotifyTotalEnabled={($event: any) => setQuotaNotifyDim('total', { enabled: $event })}
                      onUpdateQuotaNotifyTotalThreshold={($event: any) => setQuotaNotifyDim('total', { threshold: $event })}
                      onUpdateQuotaNotifyTotalThresholdType={($event: any) => setQuotaNotifyDim('total', { thresholdType: $event })}
                      onUpdateDailyResetMode={($event: any) => update({ editDailyResetMode: $event })}
                      onUpdateDailyResetHour={($event: any) => update({ editDailyResetHour: $event })}
                      onUpdateWeeklyResetMode={($event: any) => update({ editWeeklyResetMode: $event })}
                      onUpdateWeeklyResetDay={($event: any) => update({ editWeeklyResetDay: $event })}
                      onUpdateWeeklyResetHour={($event: any) => update({ editWeeklyResetHour: $event })}
                      onUpdateResetTimezone={($event: any) => update({ editResetTimezone: $event })} />
                  </div> : supportsAccountQuota(form.type) ? <div className="border-t border-[var(--surface-edge)] pt-4 space-y-4">
                    <div className="mb-3">
                      <h3 className="input-label mb-0 text-base font-semibold">{t('admin.accounts.quotaControl.title')}</h3>
                      <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaLimitHint')}</p>
                    </div>
                    <QuotaLimitCard totalLimit={editQuotaLimit}
                      dailyLimit={editQuotaDailyLimit}
                      weeklyLimit={editQuotaWeeklyLimit}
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
                      dailyResetMode={editDailyResetMode}
                      dailyResetHour={editDailyResetHour}
                      weeklyResetMode={editWeeklyResetMode}
                      weeklyResetDay={editWeeklyResetDay}
                      weeklyResetHour={editWeeklyResetHour}
                      resetTimezone={editResetTimezone}
                      onUpdateTotalLimit={($event: any) => update({ editQuotaLimit: $event })}
                      onUpdateDailyLimit={($event: any) => update({ editQuotaDailyLimit: $event })}
                      onUpdateWeeklyLimit={($event: any) => update({ editQuotaWeeklyLimit: $event })}
                      onUpdateQuotaNotifyDailyEnabled={($event: any) => setQuotaNotifyDim('daily', { enabled: $event })}
                      onUpdateQuotaNotifyDailyThreshold={($event: any) => setQuotaNotifyDim('daily', { threshold: $event })}
                      onUpdateQuotaNotifyDailyThresholdType={($event: any) => setQuotaNotifyDim('daily', { thresholdType: $event })}
                      onUpdateQuotaNotifyWeeklyEnabled={($event: any) => setQuotaNotifyDim('weekly', { enabled: $event })}
                      onUpdateQuotaNotifyWeeklyThreshold={($event: any) => setQuotaNotifyDim('weekly', { threshold: $event })}
                      onUpdateQuotaNotifyWeeklyThresholdType={($event: any) => setQuotaNotifyDim('weekly', { thresholdType: $event })}
                      onUpdateQuotaNotifyTotalEnabled={($event: any) => setQuotaNotifyDim('total', { enabled: $event })}
                      onUpdateQuotaNotifyTotalThreshold={($event: any) => setQuotaNotifyDim('total', { threshold: $event })}
                      onUpdateQuotaNotifyTotalThresholdType={($event: any) => setQuotaNotifyDim('total', { thresholdType: $event })}
                      onUpdateDailyResetMode={($event: any) => update({ editDailyResetMode: $event })}
                      onUpdateDailyResetHour={($event: any) => update({ editDailyResetHour: $event })}
                      onUpdateWeeklyResetMode={($event: any) => update({ editWeeklyResetMode: $event })}
                      onUpdateWeeklyResetDay={($event: any) => update({ editWeeklyResetDay: $event })}
                      onUpdateWeeklyResetHour={($event: any) => update({ editWeeklyResetHour: $event })}
                      onUpdateResetTimezone={($event: any) => update({ editResetTimezone: $event })} />
                  </div> : null}
                {form.platform === 'grok' && isOAuthFlow ? <div className="border-t border-[var(--surface-edge)] pt-4">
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
                {form.platform === 'grok' && isOAuthFlow ? <div className="border-t border-[var(--surface-edge)] pt-4">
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
                {(form.platform === 'openai' || form.platform === 'grok') && isOAuthFlow ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <label className="input-label">{t('admin.accounts.modelRestriction')}</label>
                    {isOpenAIModelRestrictionDisabled ? <div className="mb-3 rounded-lg bg-amber-50/[0.15] p-3 dark:bg-amber-900/20">
                        <p className="text-xs text-amber-700 dark:text-amber-400">{t('admin.accounts.openai.modelRestrictionDisabledByPassthrough')}</p>
                      </div> : <Fragment><div className="mb-4 flex gap-2">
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
                        </div>{modelRestrictionMode === 'whitelist' ? <div>
                            <ModelWhitelistSelector modelMappings={modelMappings}
                              platform={form.platform}
                              syncCredentials={syncPreviewCredentials}
                              onUpstreamSynced={() => update({ upstreamModelsPreviewed: true })}
                              modelValue={allowedModels}
                              onUpdateModelValue={(v: any) => { update({ allowedModels: v })}} />
                            <p className="text-xs surface-muted">
                              {t('admin.accounts.selectedModels', { count: allowedModels.length })}
                              {" "}
                              {allowedModels.length === 0 ? <span>{t('admin.accounts.supportsAllModels')}</span> : null}
                            </p>
                          </div> : <div>
                            <div className="mb-3 rounded-lg bg-purple-50/[0.15] p-3 dark:bg-purple-900/20">
                              <p className="text-xs text-purple-700 dark:text-purple-400">{t('admin.accounts.mapRequestModels')}</p>
                            </div>
                            {modelMappings.length > 0 ? <div className="mb-3 space-y-2">
                                {modelMappings.map((mapping, index) => (<div className="flex items-center gap-2" key={'oauth-' + getModelMappingKey(mapping)}>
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
                              onClick={addModelMapping}>{" + "}{t('admin.accounts.addMapping')}</button>
                            <div className="flex flex-wrap gap-2">
                              {presetMappings.map((preset) => (<button className={cls(['rounded-lg px-3 py-1 text-xs transition-colors', preset.color])}
                                  type="button"
                                  onClick={() => addPresetMapping(preset.from, preset.to)}
                                  key={'oauth-' + preset.label}>{" + "}{preset.label}</button>))}
                            </div>
                          </div>}</Fragment>}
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
                {form.platform === 'anthropic' || form.platform === 'antigravity' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.interceptWarmupRequests')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.interceptWarmupRequestsDesc')}</p>
                      </div>
                      <Toggle modelValue={interceptWarmupRequests} onChange={(v: any) => { update({ interceptWarmupRequests: v })}} />
                    </div>
                  </div> : null}
                {form.platform === 'anthropic' && accountCategory === 'oauth-based' ? <div className="border-t border-[var(--surface-edge)] pt-4 space-y-4">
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
                {tlsFingerprintEligible ? <div className="border-t border-[var(--surface-edge)] pt-4" data-testid="create-tls-fingerprint">
                    {tlsFingerprintLoadFailed ? <p role="alert" className="mb-3 text-sm text-red-600">{t('admin.tlsFingerprintProfiles.loadFailed')}</p> : null}
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.quotaControl.tlsFingerprint.label')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaControl.tlsFingerprint.hint')}</p>
                      </div>
                      <Toggle data-testid="create-tls-fingerprint-toggle"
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
                <div>
                  <label className="input-label">{t('admin.accounts.proxy')}</label>
                  <ProxySelector proxies={props.proxies} modelValue={form.proxy_id} onUpdateModelValue={(v: any) => { updateForm({ proxy_id: v })}} />
                </div>
                <UpstreamRequestIdHeaderField platform={form.platform}
                  type={form.type}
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
                      placeholder={String(resolvedConcurrency)}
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
                    <input className="input"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.001"
                      placeholder="1"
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
                {form.platform === 'openai' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.openai.oauthPassthrough')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.oauthPassthroughDesc')}</p>
                      </div>
                      <Toggle data-testid="create-openai-passthrough-toggle"
                        aria-label={t('admin.accounts.openai.oauthPassthrough')}
                        modelValue={openaiPassthroughEnabled}
                        onChange={(v: any) => { update({ openaiPassthroughEnabled: v })}} />
                    </div>
                    {openaiPassthroughEnabled ? <label className="mt-3 flex items-start gap-2">
                        <input className="mt-1 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                          type="checkbox"
                          data-testid="create-openai-passthrough-model-filter"
                          checked={Boolean(openaiPassthroughModelFilterEnabled)}
                          onChange={($event: any) => { update({ openaiPassthroughModelFilterEnabled: $event.target.checked }) }} />
                        <span className="text-sm">
                          {t('admin.accounts.openai.passthroughModelFilter')}
                          {" "}
                          <span className="mt-1 block text-xs text-gray-500 dark:text-gray-400">{t('admin.accounts.openai.passthroughModelFilterDesc')}</span>
                        </span>
                      </label> : null}
                  </div> : null}
                {form.platform === 'openai' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <label className="input-label" htmlFor="create-openai-account-user-agent">{t('admin.accounts.openai.accountUserAgent')}</label>
                    <input className="input"
                      id="create-openai-account-user-agent"
                      type="text"
                      maxLength={512}
                      data-testid="create-openai-account-user-agent"
                      placeholder={t('admin.accounts.openai.accountUserAgentPlaceholder')}
                      value={openaiAccountUserAgent ?? ''}
                      onChange={($event: any) => { update({ openaiAccountUserAgent: $event.target.value })}} />
                    <p className="input-hint">{t('admin.accounts.openai.accountUserAgentDesc')}</p>
                  </div> : null}
                {form.platform === 'openai' && (accountCategory === 'apikey' || (accountCategory === 'oauth-based' && !['agent_identity', 'codex_pat'].includes(currentOAuthInputMethod()))) ? <CodexCLICreateSettings active={props.show}
                    enabled={codexCLIBridgeEnabled}
                    disabled={submitting || currentOAuthLoading}
                    onInitializeConfigToml={($event: any) => update({ codexCLIConfigTOML: $event })}
                    onUpdateEnabled={($event: any) => { update({ codexCLIDraftTouched: true }); update({ codexCLIBridgeEnabled: $event })}}
                    configToml={codexCLIConfigTOML}
                    onUpdateConfigToml={(v: any) => { update({ codexCLIDraftTouched: true }); update({ codexCLIConfigTOML: v })}}
                    ref={codexCLICreateSettings} /> : null}
                {form.platform === 'openai' && form.type === 'oauth' ? <div className="border-t border-[var(--surface-edge)] pt-4">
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
                {form.platform === 'openai' && form.type === 'oauth' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.openai.flattenNamespaces')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.flattenNamespacesDesc')}</p>
                      </div>
                      <Toggle data-testid="create-openai-flatten-namespaces-toggle"
                        modelValue={openaiFlattenNamespacesEnabled}
                        onChange={(v: any) => { update({ openaiFlattenNamespacesEnabled: v })}} />
                    </div>
                  </div> : null}
                {form.platform === 'openai' && accountCategory === 'oauth-based' && !['agent_identity', 'codex_pat'].includes(currentOAuthInputMethod()) ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.openai.codexCliTaskOnly')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.codexCliTaskOnlyDesc')}</p>
                        {!codexCLIBridgeEnabled ? <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">{t('admin.accounts.openai.codexCliTaskOnlyNeedsBridge')}</p> : null}
                      </div>
                      <Toggle disabled={!codexCLIBridgeEnabled}
                        data-testid="codex-cli-task-only"
                        modelValue={codexCLITaskOnlyEnabled}
                        onChange={(v: any) => { update({ codexCLITaskOnlyEnabled: v })}} />
                    </div>
                  </div> : null}
                {form.platform === 'openai' && (accountCategory === 'oauth-based' || accountCategory === 'apikey') ? <div className="border-t border-[var(--surface-edge)] pt-4" data-testid="create-openai-ws-mode">
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.openai.wsMode')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.wsModeDesc')}</p>
                        {openAIWSModeHintKey ? <p className="mt-1 text-xs surface-muted">{t(openAIWSModeHintKey)}</p> : null}
                      </div>
                      <div className="w-52">
                        <Select options={openAIWSModeOptions}
                          value={openaiResponsesWebSocketV2Mode}
                          onChange={(v: any) => { setOpenaiResponsesWebSocketV2Mode(v)}} />
                      </div>
                    </div>
                  </div> : null}
                {form.platform === 'anthropic' && accountCategory === 'apikey' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.anthropic.apiKeyPassthrough')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.anthropic.apiKeyPassthroughDesc')}</p>
                      </div>
                      <Toggle modelValue={anthropicPassthroughEnabled} onChange={(v: any) => { update({ anthropicPassthroughEnabled: v })}} />
                    </div>
                  </div> : null}
                {form.platform === 'anthropic' && accountCategory === 'apikey' ? <div className="border-t border-[var(--surface-edge)] pt-4">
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
                {form.platform === 'anthropic' && accountCategory === 'apikey' && webSearchGlobalEnabled ? <div className="border-t border-[var(--surface-edge)] pt-4">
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
                {form.platform === 'openai' && !hideAccountLongContextBilling && (accountCategory === 'oauth-based' || accountCategory === 'apikey') ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.openai.longContextBilling')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.longContextBillingDesc')}</p>
                      </div>
                      <Toggle modelValue={!!openAILongContextBillingEnabled}
                        onChange={toggleOpenAILongContextBilling}
                        data-testid="openai-long-context-billing-toggle" />
                    </div>
                  </div> : null}
                {form.platform === 'openai' && accountCategory === 'apikey' ? <div className="border-t border-gray-200 pt-4 dark:border-dark-600">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <label className="input-label mb-0" id="create-openai-ignore-default-service-tier-downgrade-label">{t('admin.accounts.openai.ignoreDefaultServiceTierDowngrade')}</label>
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
                        aria-labelledby="create-openai-ignore-default-service-tier-downgrade-label"
                        disabled={!isCustomOpenAIBaseUrl(apiKeyBaseUrl)}
                        aria-checked={ignoreDefaultTierDowngrade}
                        onClick={() => update({ openAIIgnoreDefaultServiceTierDowngradeEnabled: !openAIIgnoreDefaultServiceTierDowngradeEnabled })}>
                        <span className={cls([
                      'pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out',
                      ignoreDefaultTierDowngrade ? 'translate-x-5' : 'translate-x-0'
                    ])}></span>
                      </button>
                    </div>
                    {isCustomOpenAIBaseUrl(apiKeyBaseUrl) && !openAIIgnoreDefaultServiceTierDowngradeEnabled ? <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
                        data-testid="openai-ignore-default-service-tier-downgrade-custom-base-url-hint">{t('admin.accounts.openai.ignoreDefaultServiceTierDowngradeCustomBaseUrlHint')}</p> : null}
                  </div> : null}
                {form.platform === 'openai' && accountCategory === 'oauth-based' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.openai.codexCLIOnly')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.codexCLIOnlyDesc')}</p>
                      </div>
                      <Toggle modelValue={codexCLIOnlyEnabled} onChange={(v: any) => { update({ codexCLIOnlyEnabled: v })}} />
                    </div>
                  </div> : null}
                {form.platform === 'openai' && form.type === 'oauth' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <label className="input-label mb-0">{t('admin.accounts.openai.codexFingerprintMode')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.codexFingerprintModeDesc')}</p>
                      </div>
                      <div className="w-52 shrink-0">
                        <Select data-testid="create-codex-fingerprint-mode-select"
                          options={codexFingerprintModeOptions}
                          value={codexFingerprintMode}
                          onChange={(v: any) => { update({ codexFingerprintMode: v })}} />
                      </div>
                    </div>
                    <div className="mt-4 space-y-2">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.openai.codexEnvironmentTimezone')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.codexEnvironmentTimezoneDesc')}</p>
                      </div>
                      <Select data-testid="create-codex-environment-timezone-input"
                        options={codexTimezoneOptions}
                        searchable
                        value={codexEnvironmentTimezone}
                        onChange={(v: any) => { update({ codexEnvironmentTimezone: v })}} />
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.openai.codexEgressCountry')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.codexEgressCountryDesc')}</p>
                      </div>
                      <Select data-testid="create-codex-egress-country-input"
                        options={codexEgressCountryOptions}
                        searchable
                        value={codexEgressCountry}
                        onChange={(v: any) => { update({ codexEgressCountry: v })}} />
                    </div>
                  </div> : null}
                {form.platform === 'openai' && (accountCategory === 'oauth-based' || accountCategory === 'apikey') ? <div className="border-t border-[var(--surface-edge)] pt-4 space-y-4">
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
                {form.platform === 'openai' && accountCategory === 'apikey' ? <div className="space-y-4 border-t border-[var(--surface-edge)] pt-4">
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
                    {!openAITextGenerationCapabilityEnabled ? <p className="rounded-lg bg-amber-50/[0.15] px-3 py-2 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
                        data-testid="openai-responses-mode-not-applicable">{t('admin.accounts.openai.responsesModeTextDisabledHint')}</p> : null}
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
                {form.platform === 'openai' ? <div className="space-y-4 border-t border-[var(--surface-edge)] pt-4">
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
                <div>
                  <div className="flex items-center justify-between">
                    <div>
                      <label className="input-label mb-0">{t('admin.accounts.autoPauseOnExpired')}</label>
                      <p className="mt-1 text-xs surface-muted">{t('admin.accounts.autoPauseOnExpiredDesc')}</p>
                    </div>
                    <Toggle modelValue={autoPauseOnExpired} onChange={(v: any) => { update({ autoPauseOnExpired: v })}} />
                  </div>
                </div>
                <div className="border-t border-[var(--surface-edge)] pt-4">
                  {form.platform === 'antigravity' ? <div className="flex items-center gap-2">
                      <label className="flex cursor-pointer items-center gap-2">
                        <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-500 focus:ring-primary-500"
                          type="checkbox"
                          checked={Boolean(mixedScheduling)}
                          onChange={($event: any) => { update({ mixedScheduling: $event.target.checked }) }} />
                        <span className="text-sm font-medium surface-muted">{t('admin.accounts.mixedScheduling')}</span>
                      </label>
                      <HelpTooltip content={t('admin.accounts.mixedSchedulingTooltip')} widthClass="w-72" />
                    </div> : null}
                  {form.platform === 'antigravity' ? <div className="mt-3 flex items-center gap-2">
                      <label className="flex cursor-pointer items-center gap-2">
                        <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-500 focus:ring-primary-500"
                          type="checkbox"
                          checked={Boolean(allowOverages)}
                          onChange={($event: any) => { update({ allowOverages: $event.target.checked }) }} />
                        <span className="text-sm font-medium surface-muted">{t('admin.accounts.allowOverages')}</span>
                      </label>
                      <HelpTooltip content={t('admin.accounts.allowOveragesTooltip')} widthClass="w-72" />
                    </div> : null}
                  <GroupSelector groups={props.groups}
                    platform={form.platform}
                    mixedScheduling={mixedScheduling}
                    data-tour="account-form-groups"
                    value={form.group_ids}
                    onChange={(v: any) => { updateForm({ group_ids: v })}} />
                </div>
              </form>
              {step !== 1 ? <div className="space-y-5">
                  <OAuthAuthorizationFlow addMethod={form.platform === 'anthropic' ? addMethod : 'oauth'}
                    authUrl={currentAuthUrl}
                    sessionId={currentSessionId}
                    loading={currentOAuthLoading}
                    error={currentOAuthError}
                    showHelp={form.platform === 'anthropic'}
                    showProxyWarning={form.platform !== 'openai' && form.platform !== 'grok' && !!form.proxy_id}
                    allowMultiple={form.platform === 'anthropic'}
                    showCookieOption={form.platform === 'anthropic'}
                    showRefreshTokenOption={form.platform === 'openai' || form.platform === 'antigravity' || form.platform === 'grok'}
                    showMobileRefreshTokenOption={form.platform === 'openai'}
                    showSessionTokenOption={false}
                    showAccessTokenOption={false}
                    showCodexSessionImportOption={form.platform === 'openai'}
                    showAgentIdentityOption={form.platform === 'openai'}
                    showCodexPatOption={form.platform === 'openai'}
                    showSsoOption={form.platform === 'grok'}
                    showEmailPasswordOption={false}
                    showManualOption={true}
                    showDeviceCodeOption={form.platform === 'openai'}
                    deviceUserCode={openaiDeviceCode?.user_code || ''}
                    deviceVerificationUrl={openaiDeviceCode?.verification_url || ''}
                    deviceCodePolling={openaiDeviceCodePolling}
                    initialInputMethod={'manual'}
                    platform={form.platform}
                    showProjectId={geminiOAuthType === 'code_assist'}
                    onGenerateUrl={handleGenerateUrl}
                    onStartDeviceCode={handleStartOpenAIDeviceCode}
                    onCookieAuth={handleCookieAuth}
                    onValidateRefreshToken={handleValidateRefreshToken}
                    onValidateMobileRefreshToken={handleOpenAIValidateMobileRT}
                    onValidateSessionToken={handleValidateSessionToken}
                    onImportCodexSession={handleOpenAIImportCodexSession}
                    onImportCodexPat={handleOpenAIImportCodexPAT}
                    onImportSso={handleGrokImportSSO}
                    onAuthorizePassword={handleGrokAuthorizePassword}
                    onInputMethodChange={(method: AuthInputMethod) => { update({ oauthInputMethod: method })}}
                    onAuthCodeChange={() => { update({ oauthAuthCodeVersion: stateRef.current.oauthAuthCodeVersion + (1) })}}
                    ref={oauthFlowRef} />
                </div> : null}
            </BaseDialog>
      <BaseDialog open={showGeminiHelpDialog}
              title={t('admin.accounts.gemini.helpDialog.title')}
              width="wide"
              onClose={() => { update({ showGeminiHelpDialog: false })}}
              footer={<Fragment><div className="flex justify-end">
                  <button className="btn btn-primary" onClick={() => update({ showGeminiHelpDialog: false })} type="button">{t('common.close')}</button>
                </div></Fragment>}>
              <div className="space-y-6">
                <div>
                  <h3 className="mb-3 text-sm font-semibold text-gray-900 dark:text-white">{t('admin.accounts.gemini.setupGuide.title')}</h3>
                  <div className="space-y-4">
                    <div>
                      <p className="mb-2 text-sm font-medium surface-muted">{t('admin.accounts.gemini.setupGuide.checklistTitle')}</p>
                      <ul className="list-inside list-disc space-y-1 text-sm surface-muted">
                        <li>{t('admin.accounts.gemini.setupGuide.checklistItems.usIp')}</li>
                        <li>{t('admin.accounts.gemini.setupGuide.checklistItems.age')}</li>
                      </ul>
                    </div>
                    <div>
                      <p className="mb-2 text-sm font-medium surface-muted">{t('admin.accounts.gemini.setupGuide.activationTitle')}</p>
                      <ul className="list-inside list-disc space-y-1 text-sm surface-muted">
                        <li>{t('admin.accounts.gemini.setupGuide.activationItems.geminiWeb')}</li>
                        <li>{t('admin.accounts.gemini.setupGuide.activationItems.gcpProject')}</li>
                      </ul>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <a className="text-sm text-blue-600 hover:underline dark:text-blue-400"
                          href="https://policies.google.com/terms"
                          target="_blank"
                          rel="noreferrer">{t('admin.accounts.gemini.setupGuide.links.countryCheck')}</a>
                        <span className="surface-muted">·</span>
                        <a className="text-sm text-blue-600 hover:underline dark:text-blue-400"
                          href="https://policies.google.com/country-association-form"
                          target="_blank"
                          rel="noreferrer">{t('admin.accounts.gemini.setupGuide.links.countryChange')}</a>
                        <span className="surface-muted">·</span>
                        <a className="text-sm text-blue-600 hover:underline dark:text-blue-400"
                          href={"https://gemini.google.com/gems/create?hl=en-US&pli=1"}
                          target="_blank"
                          rel="noreferrer">{t('admin.accounts.gemini.setupGuide.links.geminiWebActivation')}</a>
                        <span className="surface-muted">·</span>
                        <a className="text-sm text-blue-600 hover:underline dark:text-blue-400"
                          href="https://console.cloud.google.com"
                          target="_blank"
                          rel="noreferrer">{t('admin.accounts.gemini.setupGuide.links.gcpProject')}</a>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="border-t border-[var(--surface-edge)] pt-6">
                  <h3 className="mb-3 text-sm font-semibold text-gray-900 dark:text-white">{t('admin.accounts.gemini.quotaPolicy.title')}</h3>
                  <p className="mb-4 text-xs text-amber-600 dark:text-amber-400">{t('admin.accounts.gemini.quotaPolicy.note')}</p>
                  <div className="record-table-scroll record-table-dialog-scroll table-container overflow-x-auto">
                    <table className="record-table w-full text-xs">
                      <thead>
                        <tr>
                          <th className="px-3 py-2 text-left font-medium surface-muted">{t('admin.accounts.gemini.quotaPolicy.columns.channel')}</th>
                          <th className="px-3 py-2 text-left font-medium surface-muted">{t('admin.accounts.gemini.quotaPolicy.columns.account')}</th>
                          <th className="px-3 py-2 text-left font-medium surface-muted">{t('admin.accounts.gemini.quotaPolicy.columns.limits')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--surface-edge)]">
                        <tr>
                          <td className="px-3 py-2 text-gray-900 dark:text-white">{t('admin.accounts.gemini.quotaPolicy.rows.googleOne.channel')}</td>
                          <td className="px-3 py-2 surface-muted">Free</td>
                          <td className="px-3 py-2 surface-muted">{t('admin.accounts.gemini.quotaPolicy.rows.googleOne.limitsFree')}</td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 text-gray-900 dark:text-white"></td>
                          <td className="px-3 py-2 surface-muted">Pro</td>
                          <td className="px-3 py-2 surface-muted">{t('admin.accounts.gemini.quotaPolicy.rows.googleOne.limitsPro')}</td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 text-gray-900 dark:text-white"></td>
                          <td className="px-3 py-2 surface-muted">Ultra</td>
                          <td className="px-3 py-2 surface-muted">{t('admin.accounts.gemini.quotaPolicy.rows.googleOne.limitsUltra')}</td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 text-gray-900 dark:text-white">{t('admin.accounts.gemini.quotaPolicy.rows.gcp.channel')}</td>
                          <td className="px-3 py-2 surface-muted">Standard</td>
                          <td className="px-3 py-2 surface-muted">{t('admin.accounts.gemini.quotaPolicy.rows.gcp.limitsStandard')}</td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 text-gray-900 dark:text-white"></td>
                          <td className="px-3 py-2 surface-muted">Enterprise</td>
                          <td className="px-3 py-2 surface-muted">{t('admin.accounts.gemini.quotaPolicy.rows.gcp.limitsEnterprise')}</td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 text-gray-900 dark:text-white">{t('admin.accounts.gemini.quotaPolicy.rows.aiStudio.channel')}</td>
                          <td className="px-3 py-2 surface-muted">Free</td>
                          <td className="px-3 py-2 surface-muted">{t('admin.accounts.gemini.quotaPolicy.rows.aiStudio.limitsFree')}</td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 text-gray-900 dark:text-white"></td>
                          <td className="px-3 py-2 surface-muted">Paid</td>
                          <td className="px-3 py-2 surface-muted">{t('admin.accounts.gemini.quotaPolicy.rows.aiStudio.limitsPaid')}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-3">
                    <a className="text-sm text-blue-600 hover:underline dark:text-blue-400"
                      href={geminiQuotaDocs.codeAssist}
                      target="_blank"
                      rel="noreferrer">{t('admin.accounts.gemini.quotaPolicy.docs.codeAssist')}</a>
                    <a className="text-sm text-blue-600 hover:underline dark:text-blue-400"
                      href={geminiQuotaDocs.aiStudio}
                      target="_blank"
                      rel="noreferrer">{t('admin.accounts.gemini.quotaPolicy.docs.aiStudio')}</a>
                    <a className="text-sm text-blue-600 hover:underline dark:text-blue-400"
                      href={geminiQuotaDocs.vertex}
                      target="_blank"
                      rel="noreferrer">{t('admin.accounts.gemini.quotaPolicy.docs.vertex')}</a>
                  </div>
                </div>
                <div className="border-t border-[var(--surface-edge)] pt-6">
                  <h3 className="mb-3 text-sm font-semibold text-gray-900 dark:text-white">{t('admin.accounts.gemini.helpDialog.apiKeySection')}</h3>
                  <div className="flex flex-wrap gap-3">
                    <a className="text-sm text-blue-600 hover:underline dark:text-blue-400"
                      href={geminiHelpLinks.apiKey}
                      target="_blank"
                      rel="noreferrer">{t('admin.accounts.gemini.accountType.apiKeyLink')}</a>
                    <a className="text-sm text-blue-600 hover:underline dark:text-blue-400"
                      href={geminiHelpLinks.aiStudioPricing}
                      target="_blank"
                      rel="noreferrer">{t('admin.accounts.gemini.accountType.quotaLink')}</a>
                  </div>
                </div>
              </div>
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

export default function CreateAccountModal(props: Props) {
  const controller = useCreateAccountModalController(props)
  return <CreateAccountModalView props={props} controller={controller} />
}