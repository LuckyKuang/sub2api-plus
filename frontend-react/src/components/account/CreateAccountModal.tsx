/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */
// Ported 1:1 from frontend/src/components/account/CreateAccountModal.vue
import { useSetup, ref, reactive, computed, watch, useI18n, cls, sty, vFor, toNumber, chkChecked, chkNext, looseEq, onScopeDispose } from '@/lib/vueCompat'
import { Fragment } from 'react'
const __refCache = new WeakMap<object, (el: any) => void>()
function __refSetter(refObj: any) { let fn = __refCache.get(refObj); if (!fn) { fn = (el: any) => { refObj.value = el }; __refCache.set(refObj, fn) } return fn }
import OutboundIdentityEditor from './OutboundIdentityEditor'
import CodexCLICreateSettings from './CodexCLICreateSettings'
import type { IdentitySelection } from '@/api/admin/outboundIdentity'
import { useAppStore } from '@/lib/vueCompatServices'
import {
  claudeModels,
  getPresetMappingsByPlatform,
  getModelsByPlatform,
  commonErrorCodes,
  buildModelMappingObject,
  fetchAntigravityDefaultMappings,
  isValidWildcardPattern
} from '@/composables/useModelWhitelist'
import { adminAPI } from '@/api/admin'
import { useQuotaNotifyState } from '@/lib/vueQuotaNotifyState'
import {
  useAccountOAuth,
  type AddMethod,
  type AuthInputMethod
} from '@/lib/vueAccountOAuth'
import { useOpenAIOAuth, type OpenAITokenInfo } from '@/lib/vueAccountOAuth'
import { useGeminiOAuth } from '@/lib/vueAccountOAuth'
import { useAntigravityOAuth } from '@/lib/vueAccountOAuth'
import { useGrokOAuth } from '@/lib/vueAccountOAuth'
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

export default function CreateAccountModal(props: Props) {
  const $s = useSetup(function useSetupState(props: Props) {


    // Type for exposed OAuthAuthorizationFlow component
    // Note: defineExpose automatically unwraps refs, so we use the unwrapped types

    const { t, locale } = useI18n()
    const browserTimeZone = getBrowserTimeZone()
    const codexCLICreateSettings = ref<CodexCLICreateSettingsHandle | null>(null)
    const codexCLIBridgeEnabled = ref(false)
    const codexCLITaskOnlyEnabled = ref(false)
    const codexCLIConfigTOML = ref('')
    const codexCLIDraftTouched = ref(false)

    const oauthStepTitle = computed(() => {
      if (form.platform === 'openai') return t('admin.accounts.oauth.openai.title')
      if (form.platform === 'gemini') return t('admin.accounts.oauth.gemini.title')
      if (form.platform === 'antigravity') return t('admin.accounts.oauth.antigravity.title')
      if (form.platform === 'grok') return t('admin.accounts.oauth.grok.title')
      return t('admin.accounts.oauth.title')
    })

    // Platform-specific hints for API Key type
    const baseUrlHint = computed(() => {
      if (form.platform === 'openai') return t('admin.accounts.openai.baseUrlHint')
      if (form.platform === 'gemini') return t('admin.accounts.gemini.baseUrlHint')
      if (form.platform === 'grok') return ''
      return t('admin.accounts.baseUrlHint')
    })

    const apiKeyHint = computed(() => {
      if (form.platform === 'openai') return t('admin.accounts.openai.apiKeyHint')
      if (form.platform === 'gemini') return t('admin.accounts.gemini.apiKeyHint')
      // Grok 与多协议供应商没有对应的说明文案；通用文案指 Claude Console Key。
      if (form.platform === 'grok' || isMultiProtocolPlatform.value) return ''
      return t('admin.accounts.apiKeyHint')
    })

    // Base URL / API Key 占位符：国产供应商随账号类型变化。
    const apiKeyBaseUrlPlaceholder = computed(() => {
      if (isMultiProtocolPlatform.value) {
        return defaultCNBaseUrl(form.platform, currentOpenCodeOrCNMode(), apiProtocol.value) || 'https://api.example.com'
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
    })

    const apiKeyValuePlaceholder = computed(() => {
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
          return isMultiProtocolPlatform.value ? 'sk-...' : 'sk-ant-...'
      }
    })

    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const appStore = useAppStore()

    const hideAccountLongContextBilling = computed(() => {
      return allSelectedGroupsEnableLongContextPricing(form.group_ids, props.groups)
    })

    // OAuth composables
    const oauth = useAccountOAuth() // For Anthropic OAuth
    const openaiOAuth = useOpenAIOAuth() // For OpenAI OAuth
    const geminiOAuth = useGeminiOAuth() // For Gemini OAuth
    const antigravityOAuth = useAntigravityOAuth() // For Antigravity OAuth
    const grokOAuth = useGrokOAuth() // For Grok OAuth

    // Computed: current OAuth state for template binding
    const currentAuthUrl = computed(() => {
      if (form.platform === 'openai') return openaiOAuth.authUrl.value
      if (form.platform === 'gemini') return geminiOAuth.authUrl.value
      if (form.platform === 'antigravity') return antigravityOAuth.authUrl.value
      if (form.platform === 'grok') return grokOAuth.authUrl.value
      return oauth.authUrl.value
    })

    const currentSessionId = computed(() => {
      if (form.platform === 'openai') return openaiOAuth.sessionId.value
      if (form.platform === 'gemini') return geminiOAuth.sessionId.value
      if (form.platform === 'antigravity') return antigravityOAuth.sessionId.value
      if (form.platform === 'grok') return grokOAuth.sessionId.value
      return oauth.sessionId.value
    })

    const currentOAuthLoading = computed(() => {
      if (form.platform === 'openai') return openaiOAuth.loading.value
      if (form.platform === 'gemini') return geminiOAuth.loading.value
      if (form.platform === 'antigravity') return antigravityOAuth.loading.value
      if (form.platform === 'grok') return grokOAuth.loading.value
      return oauth.loading.value
    })

    const currentOAuthError = computed(() => {
      if (form.platform === 'openai') return openaiOAuth.error.value
      if (form.platform === 'gemini') return geminiOAuth.error.value
      if (form.platform === 'antigravity') return antigravityOAuth.error.value
      if (form.platform === 'grok') return grokOAuth.error.value
      return oauth.error.value
    })

    // Refs
    const oauthFlowRef = ref<OAuthFlowExposed | null>(null)
    const oauthInputMethod = ref<AuthInputMethod>('manual')
    const oauthAuthCodeVersion = ref(0)
    const currentOAuthInputMethod = (): AuthInputMethod => {
      const childMethod = oauthFlowRef.value?.inputMethod
      return oauthInputMethod.value === 'manual' ? (childMethod ?? oauthInputMethod.value) : oauthInputMethod.value
    }
    const openaiDeviceCode = ref<{
      session_id: string
      user_code: string
      verification_url: string
      interval_seconds: number
    } | null>(null)
    const openaiDeviceCodePolling = ref(false)
    let openaiDeviceCodeGeneration = 0
    let oauthFlowGeneration = 0
    onScopeDispose(() => {
      oauthFlowGeneration += 1
      openaiDeviceCodeGeneration += 1
    })

    // Model mapping type

    // State
    const step = ref(1)
    const submitting = ref(false)
    let createSubmissionOwner: symbol | undefined
    const accountCategory = ref<'oauth-based' | 'apikey' | 'bedrock' | 'service_account'>('oauth-based') // UI selection for account category
    const addMethod = ref<AddMethod>('oauth') // For oauth-based: 'oauth' or 'setup-token'
    const apiKeyBaseUrl = ref('https://api.anthropic.com')
    const stepFunUsageQuery = ref<ReturnType<typeof stepFunUsageQueryMode>>('')
    const apiKeyValue = ref('')
    const stepFunOAuthSession = ref<string | undefined>(undefined)

    // ── 国产供应商（Kimi / Zhipu / DeepSeek）账号类型、API 协议与端点 ──
    // 多协议供应商（国产厂商与走通用表单的供应商）的接入模式；OpenCode 用 openCodeAccountMode。
    const accountMode = ref<string>('payg')
    const openCodeAccountMode = ref<OpenCodeAccountMode>('zen')
    // Ollama Cloud 双额度模式：legacy（5h/7d 滚动窗口）/ credits（月度美元信用池）。
    const ollamaAccountMode = ref<OllamaCloudAccountMode>('ollama_legacy')
    // credits 模式的月度信用额度录入（USD）；提交时解析，仅 credits 模式写入凭据。
    const ollamaMonthlyCreditUsdInput = ref('60')
    // API 协议决定转发端点与格式：cc=现有转换链，anthropic=原生直通（Claude Code），
    // responses=deepseek / kimi 原生 Responses 端点（Codex）。与账号类型正交。
    const apiProtocol = ref<CnApiProtocol>('adaptive')
    const openCodeGoProtocolRules = ref<OpenCodeGoProtocolRule[]>(
      cloneOpenCodeGoProtocolRules(defaultOpenCodeProtocolRules('zen'))
    )
    // 智谱团队版 Coding Plan：组织/项目 ID，写入 credentials 供额度探测切换团队端点
    const zhipuOrganization = ref('')
    const zhipuProject = ref('')
    const adaptiveBaseUrls = ref<Record<CnNativeApiProtocol, string>>({
      chat_completions: '',
      anthropic: '',
      responses: ''
    })
    const isCNPlatform = computed(() => isCNProviderPlatform(form.platform))
    const isOpenCodeGoPlatform = computed(() => form.platform === 'opencode_go')
    const isMultiProtocolPlatform = computed(() => isMultiProtocolApiKeyPlatform(form.platform))
    // 有专属界面的多协议供应商：国产厂商、OpenCode 与 Ollama Cloud（双额度模式 + 月度信用额度）。
    function hasDedicatedMultiProtocolForm(platform: string): boolean {
      return isCNProviderPlatform(platform) || platform === 'opencode_go' || platform === 'ollama_cloud'
    }
    // 前端没有专属界面、走通用表单的多协议供应商：模式、协议、默认端点
    // 与分流规则全部来自平台清单中的 profile。
    const isGenericMultiProtocolPlatform = computed(
      () => isMultiProtocolPlatform.value && !hasDedicatedMultiProtocolForm(form.platform)
    )
    const extraMultiProtocolPlatforms = computed(() =>
      listPlatforms().filter(spec => !!spec.multi_protocol && !hasDedicatedMultiProtocolForm(spec.id))
    )
    const genericAccountModes = computed(() => providerAccountModes(form.platform))
    // 按模型分流的供应商（OpenCode 等）：adaptive 账号携带 protocol_rules。
    const routesByModel = computed(() => providerRoutesByModel(form.platform))
    function currentOpenCodeOrCNMode(): string {
      if (form.platform === 'ollama_cloud') return ollamaAccountMode.value
      return isOpenCodeGoPlatform.value ? openCodeAccountMode.value : accountMode.value
    }
    // CnBaseUrlPresets 的 platform prop 是平台字面量联合类型，模板里不能写
    // `as` 断言（其中的 `|` 会被 eslint 误判为 Vue2 filter 语法），经此 computed 传递。
    const cnPresetPlatform = computed<CnProviderPlatform>(() => {
      if (isCNProviderPlatform(form.platform)) {
        return form.platform
      }
      return 'kimi'
    })
    // 国产厂商的接入模式只有 payg / coding（selectCNPlatform 已按 profile 规范化）。
    const cnPresetMode = computed<CnAccountMode>(() => (accountMode.value === 'coding' ? 'coding' : 'payg'))
    const adaptivePresetPlatform = computed<string>(() => {
      if (isMultiProtocolPlatform.value) return form.platform
      return cnPresetPlatform.value
    })
    const NATIVE_PROTOCOL_LABEL_KEYS: Record<CnNativeApiProtocol, string> = {
      chat_completions: 'chatCompletions',
      anthropic: 'anthropic',
      responses: 'responses'
    }
    // 当前平台与接入模式提供原生端点的协议（profile 中有默认基址的协议）。
    const cnAdaptiveProtocolOptions = computed<Array<{ value: CnNativeApiProtocol; labelKey: string }>>(() =>
      providerNativeProtocols(form.platform, currentOpenCodeOrCNMode()).map(value => ({
        value,
        labelKey: NATIVE_PROTOCOL_LABEL_KEYS[value]
      }))
    )
    // 可选的协议档：adaptive 加上各原生协议（responses 仅 deepseek / kimi 等提供原生端点的供应商）。
    const cnProtocolOptions = computed<Array<{ value: CnApiProtocol; labelKey: string }>>(() => form.platform === 'stepfun' ? cnAdaptiveProtocolOptions.value : [
      { value: 'adaptive', labelKey: 'adaptive' },
      ...cnAdaptiveProtocolOptions.value
    ])

    function resetAdaptiveBaseUrls(platform: string, mode: string) {
      adaptiveBaseUrls.value = defaultCNAdaptiveBaseUrls(platform, mode)
    }
    // 当前选中平台的品牌色（选中卡片描边 / 图标底色），与 platformColors 取色一致。
    const cnAccentActiveClass = computed(() => {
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
    })
    const cnAccentIconClass = computed(() => {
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
    })
    // 切换国产供应商平台：强制 apikey 类型，deepseek 无 coding 套餐故锁定 payg，
    // 协议回落 adaptive，并把 base url 重置为该平台默认端点。
    function selectCNPlatform(platform: CnProviderPlatform) {
      form.platform = platform
      form.type = 'apikey'
      accountCategory.value = 'apikey'
      apiProtocol.value = platform === 'stepfun' ? 'chat_completions' : 'adaptive'
      // deepseek 无 coding 套餐（profile 仅 payg）；从其他供应商切换来的未知模式回落默认模式。
      accountMode.value = resolveProviderAccountMode(platform, accountMode.value)
      apiKeyBaseUrl.value = defaultCNBaseUrl(platform, accountMode.value, apiProtocol.value)
      resetAdaptiveBaseUrls(platform, accountMode.value)
    }
    function selectOpenCodeGoPlatform() {
      form.platform = 'opencode_go'
      form.type = 'apikey'
      accountCategory.value = 'apikey'
      apiProtocol.value = 'adaptive'
      openCodeAccountMode.value = 'zen'
      apiKeyBaseUrl.value = defaultCNBaseUrl('opencode_go', openCodeAccountMode.value, 'adaptive')
      resetAdaptiveBaseUrls('opencode_go', openCodeAccountMode.value)
      openCodeGoProtocolRules.value = cloneOpenCodeGoProtocolRules(defaultOpenCodeProtocolRules(openCodeAccountMode.value))
    }
    function selectTypeSafePlatform() {
      form.platform = 'typesafe'
      form.type = 'apikey'
      accountCategory.value = 'apikey'
      apiKeyBaseUrl.value = 'https://api.typesafe.ai'
      allowedModels.value = ['jev-latest']
    }
    // 切换到 Ollama Cloud：强制 apikey 类型，账号模式回落 legacy，协议回落 adaptive，
    // 端点重置为平台默认（两种额度模式共用端点）。
    function selectOllamaCloudPlatform() {
      form.platform = 'ollama_cloud'
      form.type = 'apikey'
      accountCategory.value = 'apikey'
      apiProtocol.value = 'adaptive'
      ollamaAccountMode.value = 'ollama_legacy'
      apiKeyBaseUrl.value = defaultCNBaseUrl('ollama_cloud', ollamaAccountMode.value, 'adaptive')
      resetAdaptiveBaseUrls('ollama_cloud', ollamaAccountMode.value)
      modelRestrictionMode.value = 'whitelist'
      allowedModels.value = [...getModelsByPlatform('ollama_cloud')]
    }
    function selectGenericMultiProtocolPlatform(platform: string) {
      form.platform = platform
      form.type = 'apikey'
      accountCategory.value = 'apikey'
      apiProtocol.value = 'adaptive'
      accountMode.value = resolveProviderAccountMode(platform, undefined)
      apiKeyBaseUrl.value = defaultCNBaseUrl(platform, accountMode.value, apiProtocol.value)
      resetAdaptiveBaseUrls(platform, accountMode.value)
      openCodeGoProtocolRules.value = cloneOpenCodeGoProtocolRules(defaultProviderProtocolRules(platform, accountMode.value))
    }
    // 账号类型 / 协议变更时同步默认 base url。
    watch(openCodeAccountMode, (mode, previousMode) => {
      if (!isOpenCodeGoPlatform.value) return
      if (apiProtocol.value === 'adaptive') {
        const previousDefaults = defaultCNAdaptiveBaseUrls('opencode_go', previousMode)
        const nextDefaults = defaultCNAdaptiveBaseUrls('opencode_go', mode)
        for (const item of cnAdaptiveProtocolOptions.value) {
          if (!adaptiveBaseUrls.value[item.value] || adaptiveBaseUrls.value[item.value] === previousDefaults[item.value]) {
            adaptiveBaseUrls.value[item.value] = nextDefaults[item.value]
          }
        }
        apiKeyBaseUrl.value = adaptiveBaseUrls.value.chat_completions
      } else {
        apiKeyBaseUrl.value = defaultCNBaseUrl('opencode_go', mode, apiProtocol.value)
      }
      const previousRules = JSON.stringify(defaultOpenCodeProtocolRules(previousMode))
      if (JSON.stringify(openCodeGoProtocolRules.value) === previousRules) {
        openCodeGoProtocolRules.value = cloneOpenCodeGoProtocolRules(defaultOpenCodeProtocolRules(mode))
      }
    })
    watch(accountMode, (mode, previousMode) => {
      if (!isMultiProtocolPlatform.value || isOpenCodeGoPlatform.value) return
      if (routesByModel.value) {
        const previousRules = JSON.stringify(defaultProviderProtocolRules(form.platform, previousMode))
        if (JSON.stringify(openCodeGoProtocolRules.value) === previousRules) {
          openCodeGoProtocolRules.value = cloneOpenCodeGoProtocolRules(defaultProviderProtocolRules(form.platform, mode))
        }
      }
      if (apiProtocol.value === 'adaptive') {
        const previousDefaults = defaultCNAdaptiveBaseUrls(adaptivePresetPlatform.value, previousMode)
        const nextDefaults = defaultCNAdaptiveBaseUrls(adaptivePresetPlatform.value, mode)
        for (const item of cnAdaptiveProtocolOptions.value) {
          if (!adaptiveBaseUrls.value[item.value] || adaptiveBaseUrls.value[item.value] === previousDefaults[item.value]) {
            adaptiveBaseUrls.value[item.value] = nextDefaults[item.value]
          }
        }
        apiKeyBaseUrl.value = adaptiveBaseUrls.value.chat_completions
        return
      }
      const stepGlobal = form.platform === 'stepfun' && apiKeyBaseUrl.value.startsWith('https://api.stepfun.ai/')
      apiKeyBaseUrl.value = defaultCNBaseUrl(form.platform, mode, apiProtocol.value)
      if (stepGlobal) apiKeyBaseUrl.value = apiKeyBaseUrl.value.replace('api.stepfun.com', 'api.stepfun.ai')
    })
    watch(apiProtocol, (protocol) => {
      if (!isMultiProtocolPlatform.value) return
      if (protocol === 'adaptive') {
        const defaults = defaultCNAdaptiveBaseUrls(adaptivePresetPlatform.value, currentOpenCodeOrCNMode())
        for (const item of cnAdaptiveProtocolOptions.value) {
          if (!adaptiveBaseUrls.value[item.value]) adaptiveBaseUrls.value[item.value] = defaults[item.value]
        }
        apiKeyBaseUrl.value = adaptiveBaseUrls.value.chat_completions
        return
      }
      apiKeyBaseUrl.value = defaultCNBaseUrl(form.platform, currentOpenCodeOrCNMode(), protocol)
    })
    // 点击预设端点：同时回填 base url、账号类型与协议。
    function onCnPresetSelect(preset: { mode: CnAccountMode; protocol: CnApiProtocol; url: string }) {
      accountMode.value = preset.mode
      apiProtocol.value = preset.protocol
      apiKeyBaseUrl.value = preset.url
    }

    const syncPreviewCredentials = computed(() => {
      if (!apiKeyValue.value) return undefined
      const baseUrl = isMultiProtocolPlatform.value && apiProtocol.value === 'adaptive'
        ? adaptiveBaseUrls.value.chat_completions.trim() || apiKeyBaseUrl.value.trim()
        : apiKeyBaseUrl.value.trim()
      const modelMapping = buildModelMappingObject(
        modelRestrictionMode.value,
        allowedModels.value,
        modelMappings.value
      )
      return {
        platform: form.platform,
        type: form.type,
        base_url: baseUrl || undefined,
        api_key: apiKeyValue.value,
        ...(modelMapping ? { model_mapping: modelMapping } : {})
      }
    })

    const editQuotaLimit = ref<number | null>(null)
    const editQuotaDailyLimit = ref<number | null>(null)
    const editQuotaWeeklyLimit = ref<number | null>(null)
    const editDailyResetMode = ref<'rolling' | 'fixed' | null>(null)
    const editDailyResetHour = ref<number | null>(null)
    const editWeeklyResetMode = ref<'rolling' | 'fixed' | null>(null)
    const editWeeklyResetDay = ref<number | null>(null)
    const editWeeklyResetHour = ref<number | null>(null)
    const editResetTimezone = ref<string | null>(null)
    const modelMappings = ref<ModelMapping[]>([])
    const openAICompactModelMappings = ref<ModelMapping[]>([])
    const modelRestrictionMode = ref<'whitelist' | 'mapping'>('whitelist')
    const allowedModels = ref<string[]>([])
    const upstreamModelsPreviewed = ref(false)
    const DEFAULT_POOL_MODE_RETRY_COUNT = 3
    const MAX_POOL_MODE_RETRY_COUNT = 10
    const DEFAULT_POOL_MODE_RETRY_STATUS_CODES = [401, 403, 429]
    const poolModeEnabled = ref(false)
    const explicitCacheUpstreamEnabled = ref(false)
    const explicitCacheUpstreamMaxTTL = ref<string | number>('')
    const poolModeRetryCount = ref(DEFAULT_POOL_MODE_RETRY_COUNT)
    const poolModeRetryStatusCodesInput = ref('')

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
    const customErrorCodesEnabled = ref(false)
    const selectedErrorCodes = ref<number[]>([])
    const customErrorCodeInput = ref<number | null>(null)
    const headerOverrideEnabled = ref(false)
    const headerOverrideRows = ref<HeaderOverrideRow[]>([])

    // Grok OAuth：自定义上游地址（base_url 仅改写转发端点，OAuth 授权/刷新不受影响）
    const grokOAuthCustomBaseUrlEnabled = ref(false)
    const grokOAuthBaseUrl = ref('')

    // Grok OAuth 三条创建路径（授权码/RT 批量/SSO 批量）共用的前置校验。
    // 授权码路径必须在兑换 code 之前调用，避免校验失败时白白消耗一次性授权码。
    const validateGrokOAuthUpstreamConfig = (): boolean => {
      if (grokOAuthCustomBaseUrlEnabled.value) {
        const trimmed = grokOAuthBaseUrl.value.trim()
        if (!trimmed) {
          appStore.showError(t('admin.accounts.grokCustomBaseUrl.required'))
          return false
        }
        if (!/^https?:\/\//i.test(trimmed)) {
          appStore.showError(t('admin.accounts.grokCustomBaseUrl.invalid'))
          return false
        }
      }
      if (headerOverrideEnabled.value) {
        const headerError = validateHeaderOverrideRows(headerOverrideRows.value, {
          allowVariables: headerOverrideAllowVariables.value
        })
        if (headerError) {
          appStore.showError(t(`admin.accounts.headerOverride.${headerError}`))
          return false
        }
      }
      return true
    }

    // 把已通过校验的自定义上游地址与请求头覆写写入 credentials
    const applyGrokOAuthUpstreamConfig = (credentials: Record<string, unknown>) => {
      if (grokOAuthCustomBaseUrlEnabled.value) {
        credentials.base_url = grokOAuthBaseUrl.value.trim()
      }
      applyHeaderOverride(credentials, headerOverrideEnabled.value, headerOverrideRows.value, 'create')
    }
    const interceptWarmupRequests = ref(false)
    const autoPauseOnExpired = ref(true)
    const openaiPassthroughEnabled = ref(false)
    const openaiAccountUserAgent = ref('')
    const outboundIdentitySelection = ref<IdentitySelection | null>(null)
    const openaiOAuthSessionSharingEnabled = ref(false)
    const openaiPassthroughModelFilterEnabled = ref(false)
    // OpenAI Codex namespace 工具摊平兼容开关（仅 OAuth），缺省关闭即原样保留
    const openaiFlattenNamespacesEnabled = ref(false)
    const openAILongContextBillingEnabled = ref(false)
    const openAIIgnoreDefaultServiceTierDowngradeEnabled = ref(false)
    watch(apiKeyBaseUrl, () => {
      openAIIgnoreDefaultServiceTierDowngradeEnabled.value = false
    }, { flush: 'sync' })
    const ignoreDefaultTierDowngrade = computed<boolean>(() =>
      isCustomOpenAIBaseUrl(apiKeyBaseUrl.value) && openAIIgnoreDefaultServiceTierDowngradeEnabled.value
    )
    const openAILongContextBillingTouched = ref(false)
    const openAICompactMode = ref<OpenAICompactMode>('auto')
    const openAIResponsesMode = ref<OpenAIResponsesMode>('auto')
    const upstreamRequestIdHeader = ref('')
    const openAIImagesUrlToB64JsonEnabled = ref(false)
    const openAIImageGenerationEnabled = ref(true)
    const openAIImageSizeTiers = ref<OpenAIImageSizeTier[]>([...OPENAI_IMAGE_SIZE_TIERS])
    const openAIEndpointCapabilities = ref<OpenAIEndpointCapability[]>(['chat_completions', 'embeddings'])
    const openaiOAuthResponsesWebSocketV2Mode = ref<OpenAIWSMode>(OPENAI_WS_MODE_OFF)
    const openaiAPIKeyResponsesWebSocketV2Mode = ref<OpenAIWSMode>(OPENAI_WS_MODE_OFF)
    const codexCLIOnlyEnabled = ref(false)

    const codexFingerprintMode = ref<CodexFingerprintMode>('device')
    const codexEnvironmentTimezone = ref('')
    const codexEgressCountry = ref('')
    const codexTimezoneOptions = computed(() => [
      { label: t('admin.accounts.openai.codexEnvironmentTimezoneNone'), value: '' },
      ...getTimezoneOptions(),
    ])
    const codexEgressCountryOptions = computed(() => [
      { label: t('admin.accounts.openai.codexEgressCountryNone'), value: '' },
      ...getCountryOptions(locale?.value || 'en'),
    ])
    const codexFingerprintModeOptions = computed(() => [
      { value: 'off' as CodexFingerprintMode, label: t('admin.accounts.openai.codexFingerprintOff') },
      { value: 'device' as CodexFingerprintMode, label: t('admin.accounts.openai.codexFingerprintDevice') },
      { value: 'session' as CodexFingerprintMode, label: t('admin.accounts.openai.codexFingerprintSession') },
      { value: 'full' as CodexFingerprintMode, label: t('admin.accounts.openai.codexFingerprintFull') },
    ])

    const anthropicPassthroughEnabled = ref(false)
    const anthropicAPIKeyAuthScheme = ref<AnthropicAPIKeyAuthScheme>('x_api_key')
    const webSearchEmulationMode = ref('default')
    const webSearchGlobalEnabled = ref(false)

    const toggleOpenAILongContextBilling = () => {
      openAILongContextBillingEnabled.value = !openAILongContextBillingEnabled.value
      openAILongContextBillingTouched.value = true
    }
    const {
      globalEnabled: quotaNotifyGlobalEnabled,
      state: quotaNotifyState,
      loadGlobalState: loadQuotaNotifyGlobal,
      writeToExtra: writeQuotaNotifyToExtra,
    } = useQuotaNotifyState()

    // Load global feature states once
    adminAPI.settings.getWebSearchEmulationConfig().then(cfg => {
      webSearchGlobalEnabled.value = cfg?.enabled === true && (cfg?.providers?.length ?? 0) > 0
    }).catch(() => { webSearchGlobalEnabled.value = false })

    loadQuotaNotifyGlobal()
    const mixedScheduling = ref(false) // For antigravity accounts: enable mixed scheduling
    const allowOverages = ref(false) // For antigravity accounts: enable AI Credits overages
    const antigravityAccountType = ref<'oauth' | 'upstream'>('oauth') // For antigravity: oauth or upstream
    const antigravityProjectId = ref('')
    const upstreamBaseUrl = ref('') // For upstream type: base URL
    const upstreamApiKey = ref('') // For upstream type: API key
    const antigravityModelRestrictionMode = ref<'whitelist' | 'mapping'>('whitelist')
    const antigravityWhitelistModels = ref<string[]>([])
    const antigravityModelMappings = ref<ModelMapping[]>([])
    const antigravityPresetMappings = computed(() => getPresetMappingsByPlatform('antigravity'))
    const bedrockPresets = computed(() => getPresetMappingsByPlatform('bedrock'))

    // Bedrock credentials
    const bedrockAuthMode = ref<'sigv4' | 'apikey'>('sigv4')
    const bedrockAccessKeyId = ref('')
    const bedrockSecretAccessKey = ref('')
    const bedrockSessionToken = ref('')
    const bedrockRegion = ref('us-east-1')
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
    const bedrockForceGlobal = ref(false)
    const bedrockApiKeyValue = ref('')
    const vertexServiceAccountFileInput = ref<HTMLInputElement | null>(null)
    const vertexServiceAccountJson = ref('')
    const vertexProjectId = ref('')
    const vertexClientEmail = ref('')
    const vertexLocation = ref('global')
    const vertexServiceAccountDragActive = ref(false)
    const vertexAuthMode = ref<'service_account' | 'apikey'>('service_account')
    const vertexApiKey = ref('')
    // API Key 认证只对 Gemini 平台开放，Anthropic 平台的 Vertex 账号始终使用 Service Account JSON。
    const vertexUsesApiKey = computed(() => form.platform === 'gemini' && vertexAuthMode.value === 'apikey')
    // 两种认证方式的 Project ID 来源不同（JSON 读取 / 手填），切换时清空凭证字段避免串用。
    watch(vertexAuthMode, () => {
      vertexServiceAccountJson.value = ''
      vertexProjectId.value = ''
      vertexClientEmail.value = ''
      vertexApiKey.value = ''
    })
    const tempUnschedEnabled = ref(false)
    const tempUnschedRules = ref<TempUnschedRuleForm[]>([])
    const getModelMappingKey = createStableObjectKeyResolver<ModelMapping>('create-model-mapping')
    const getOpenAICompactModelMappingKey = createStableObjectKeyResolver<ModelMapping>('create-openai-compact-model-mapping')
    const getAntigravityModelMappingKey = createStableObjectKeyResolver<ModelMapping>('create-antigravity-model-mapping')
    const getTempUnschedRuleKey = createStableObjectKeyResolver<TempUnschedRuleForm>('create-temp-unsched-rule')
    const geminiOAuthType = ref<'code_assist' | 'google_one' | 'ai_studio'>('google_one')
    const geminiAIStudioOAuthEnabled = ref(false)
    const openAICompactModeOptions = computed(() => [
      { value: 'auto', label: t('admin.accounts.openai.compactModeAuto') },
      { value: 'force_on', label: t('admin.accounts.openai.compactModeForceOn') },
      { value: 'force_off', label: t('admin.accounts.openai.compactModeForceOff') }
    ])
    const openAIResponsesModeOptions = computed(() => [
      { value: 'auto', label: t('admin.accounts.openai.responsesModeAuto') },
      { value: 'force_responses', label: t('admin.accounts.openai.responsesModeForceResponses') },
      { value: 'force_chat_completions', label: t('admin.accounts.openai.responsesModeForceChatCompletions') }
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
    const openAIEndpointCapabilityOptions = computed<{ value: OpenAIEndpointCapability; label: string }[]>(() => [
      { value: 'chat_completions', label: openAITextEndpointCapabilityLabel.value },
      { value: 'embeddings', label: t('admin.accounts.openai.capabilityEmbeddings') },
      { value: 'seedance', label: 'Seedance (Ark)' }
    ])
    const openAITextGenerationCapabilityEnabled = computed(() =>
      openAIEndpointCapabilities.value.includes('chat_completions')
    )

    const normalizeOpenAIEndpointCapabilities = (values: OpenAIEndpointCapability[]) => {
      const allowed: OpenAIEndpointCapability[] = ['chat_completions', 'embeddings', 'seedance']
      const selected = allowed.filter((value) => values.includes(value))
      return selected.length > 0 ? selected : ['chat_completions', 'embeddings'] as OpenAIEndpointCapability[]
    }

    const toggleOpenAIEndpointCapability = (capability: OpenAIEndpointCapability, event?: Event) => {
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

    const applyOpenAIEndpointCapabilities = (credentials: Record<string, unknown>) => {
      const capabilities = normalizeOpenAIEndpointCapabilities(openAIEndpointCapabilities.value)
      if (capabilities.length === 2 && !capabilities.includes('seedance')) {
        delete credentials.openai_capabilities
        return
      }
      credentials.openai_capabilities = capabilities
    }

    function buildAntigravityExtra(): Record<string, unknown> | undefined {
      const extra: Record<string, unknown> = {}
      if (mixedScheduling.value) extra.mixed_scheduling = true
      if (allowOverages.value) extra.allow_overages = true
      return Object.keys(extra).length > 0 ? extra : undefined
    }

    const buildOpenAICompactModelMapping = () =>
      buildModelMappingObject('mapping', [], openAICompactModelMappings.value)

    const showMixedChannelWarning = ref(false)
    const mixedChannelWarningDetails = ref<{ groupName: string; currentPlatform: string; otherPlatform: string } | null>(
      null
    )
    const mixedChannelWarningRawMessage = ref('')
    const mixedChannelWarningAction = ref<(() => Promise<void>) | null>(null)
    const antigravityMixedChannelConfirmed = ref(false)
    const showAdvancedOAuth = ref(false)
    const showGeminiHelpDialog = ref(false)

    // Quota control state (Anthropic OAuth/SetupToken only)
    const windowCostEnabled = ref(false)
    const windowCostLimit = ref<number | null>(null)
    const windowCostStickyReserve = ref<number | null>(null)
    const sessionLimitEnabled = ref(false)
    const maxSessions = ref<number | null>(null)
    const sessionIdleTimeout = ref<number | null>(null)
    const rpmLimitEnabled = ref(false)
    const baseRpm = ref<number | null>(null)
    const rpmStrategy = ref<'tiered' | 'sticky_exempt'>('tiered')
    const rpmStickyBuffer = ref<number | null>(null)
    const userMsgQueueMode = ref('')
    const umqModeOptions = computed(() => [
      { value: '', label: t('admin.accounts.quotaControl.rpmLimit.umqModeOff') },
      { value: 'throttle', label: t('admin.accounts.quotaControl.rpmLimit.umqModeThrottle') },
      { value: 'serialize', label: t('admin.accounts.quotaControl.rpmLimit.umqModeSerialize') },
    ])
    const tlsFingerprintEnabled = ref(false)
    const tlsFingerprintProfileId = ref<number | null>(null)
    const tlsFingerprintProfiles = ref<{ id: number; name: string }[]>([])
    const tlsFingerprintLoadFailed = ref(false)

    // Codex 出站可用的 OpenAI 账号默认启用官方 Codex CLI 兼容握手，与后端
    // Account.IsTLSFingerprintEnabled 的平台默认保持一致。
    const isCodexTLSPlatform = (platform: string, type: string | undefined) =>
      platform === 'openai' && (type === 'oauth' || type === 'setup-token' || type === 'apikey')

    // 指纹控件只对能发送专属 ClientHello 的账号出现：后端
    // Account.IsTLSFingerprintEligible 是同一份范围。
    const tlsFingerprintEligible = computed(() =>
      (form.platform === 'anthropic' && (form.type === 'oauth' || form.type === 'setup-token'))
      || isCodexTLSPlatform(form.platform, form.type))

    const sessionIdMaskingEnabled = ref(false)
    const cacheTTLOverrideEnabled = ref(false)
    const cacheTTLOverrideTarget = ref<string>('5m')
    const customBaseUrlEnabled = ref(false)
    const customBaseUrl = ref('')

    // Gemini tier selection (used as fallback when auto-detection is unavailable/fails)
    const geminiTierGoogleOne = ref<'google_one_free' | 'google_ai_pro' | 'google_ai_ultra'>('google_one_free')
    const geminiTierGcp = ref<'gcp_standard' | 'gcp_enterprise'>('gcp_standard')
    const geminiTierAIStudio = ref<'aistudio_free' | 'aistudio_paid'>('aistudio_free')

    const geminiSelectedTier = computed(() => {
      if (form.platform !== 'gemini') return ''
      if (accountCategory.value === 'apikey') return geminiTierAIStudio.value
      switch (geminiOAuthType.value) {
        case 'google_one':
          return geminiTierGoogleOne.value
        case 'code_assist':
          return geminiTierGcp.value
        default:
          return geminiTierAIStudio.value
      }
    })

    const openAIWSModeOptions = computed(() => [
      { value: OPENAI_WS_MODE_OFF, label: t('admin.accounts.openai.wsModeOff') },
      { value: OPENAI_WS_MODE_CTX_POOL, label: t('admin.accounts.openai.wsModeCtxPool') },
      { value: OPENAI_WS_MODE_PASSTHROUGH, label: t('admin.accounts.openai.wsModePassthrough') },
      { value: OPENAI_WS_MODE_HTTP_BRIDGE, label: t('admin.accounts.openai.wsModeHttpBridge') }
    ])

    const openaiResponsesWebSocketV2Mode = computed({
      get: () => {
        if (form.platform === 'openai' && accountCategory.value === 'apikey') {
          return openaiAPIKeyResponsesWebSocketV2Mode.value
        }
        return openaiOAuthResponsesWebSocketV2Mode.value
      },
      set: (mode: OpenAIWSMode) => {
        if (form.platform === 'openai' && accountCategory.value === 'apikey') {
          openaiAPIKeyResponsesWebSocketV2Mode.value = mode
          return
        }
        openaiOAuthResponsesWebSocketV2Mode.value = mode
      }
    })

    const openAIWSModeHintKey = computed(() =>
      resolveOpenAIWSModeHintKey(openaiResponsesWebSocketV2Mode.value)
    )

    const isOpenAIModelRestrictionDisabled = computed(() =>
      form.platform === 'openai' && openaiPassthroughEnabled.value && !openaiPassthroughModelFilterEnabled.value
    )

    const mixedChannelWarningMessageText = computed(() => {
      if (mixedChannelWarningDetails.value) {
        return t('admin.accounts.mixedChannelWarning', mixedChannelWarningDetails.value)
      }
      return mixedChannelWarningRawMessage.value
    })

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
    const presetMappings = computed(() => getPresetMappingsByPlatform(form.platform))
    const tempUnschedScopeOptions = computed<Array<{ value: TempUnschedulableScope; label: string; description: string }>>(() => [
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
    ])

    const tempUnschedPresets = computed(() => [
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
    ])

    // 身份上报变量仅 api_key 账号可用：OAuth 订阅上游不能收到网关用户身份
    const headerOverrideAllowVariables = computed(() => form.type === 'apikey')

    const form = reactive({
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
    })
    const resolvedConcurrency = computed(() => resolvePositiveIntInput(form.concurrency, 1))
    const resolvedLoadFactor = computed(() => resolveOptionalPositiveIntInput(form.load_factor))
    const resolvedPriority = computed(() => resolvePositiveIntInput(form.priority, 1))
    const resolvedRateMultiplier = computed(() => resolveNonNegativeNumberInput(form.rate_multiplier, 1))

    // TLS 指纹选项依赖 form，必须放在 form 初始化之后求值。
    const tlsFingerprintProfileOptions = computed(() => {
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
      if (!codex && tlsFingerprintProfiles.value.length > 0) {
        options.push({ value: -1, label: t('admin.accounts.quotaControl.tlsFingerprint.randomProfile') })
      }
      for (const profile of tlsFingerprintProfiles.value) {
        options.push({ value: profile.id, label: profile.name })
      }
      return options
    })

    // 平台或账号类型切换时回到该平台的 TLS 默认值。
    watch([() => form.platform, () => form.type], () => {
      tlsFingerprintEnabled.value = isCodexTLSPlatform(form.platform, form.type)
      tlsFingerprintProfileId.value = null
    })

    // Helper to check if current type needs OAuth flow
    const isOAuthFlow = computed(() => {
      // Antigravity upstream 类型不需要 OAuth 流程
      if (form.platform === 'antigravity' && antigravityAccountType.value === 'upstream') {
        return false
      }
      // Bedrock 类型不需要 OAuth 流程
      if (form.platform === 'anthropic' && accountCategory.value === 'bedrock') {
        return false
      }
      return accountCategory.value === 'oauth-based'
    })

    const isGrokSSOInputMethod = computed(() => form.platform === 'grok' && currentOAuthInputMethod() === 'sso_cookie')

    const isManualInputMethod = computed(() => {
      return currentOAuthInputMethod() === 'manual'
    })

    const expiresAtInput = computed({
      get: () => formatDateTimeLocal(form.expires_at),
      set: (value: string) => {
        form.expires_at = parseDateTimeLocal(value)
      }
    })

    const canExchangeCode = computed(() => {
      oauthAuthCodeVersion.value
      const authCode = oauthFlowRef.value?.authCode || ''
      if (form.platform === 'openai') {
        return authCode.trim() && openaiOAuth.sessionId.value && !openaiOAuth.loading.value
      }
      if (form.platform === 'gemini') {
        return authCode.trim() && geminiOAuth.sessionId.value && !geminiOAuth.loading.value
      }
      if (form.platform === 'antigravity') {
        return authCode.trim() && antigravityOAuth.sessionId.value && !antigravityOAuth.loading.value
      }
      if (form.platform === 'grok') {
        return authCode.trim() && grokOAuth.sessionId.value && !grokOAuth.loading.value
      }
      return authCode.trim() && oauth.sessionId.value && !oauth.loading.value
    })

    // Watchers
    watch(
      () => props.show,
      (newVal) => {
        if (newVal) {
          // Load TLS fingerprint profiles
          adminAPI.tlsFingerprintProfiles.list()
            .then(profiles => {
              if (!Array.isArray(profiles)) throw new Error('Invalid TLS fingerprint profile list')
              tlsFingerprintProfiles.value = profiles.map(p => ({ id: p.id, name: p.name }))
              tlsFingerprintLoadFailed.value = false
            })
            .catch(() => {
              tlsFingerprintProfiles.value = []
              tlsFingerprintLoadFailed.value = true
            })
          // Modal opened - fill related models
          allowedModels.value = [...getModelsByPlatform(form.platform)]
          // Antigravity: 默认使用映射模式并填充默认映射
          if (form.platform === 'antigravity') {
            antigravityModelRestrictionMode.value = 'mapping'
            fetchAntigravityDefaultMappings().then(mappings => {
              antigravityModelMappings.value = [...mappings]
            })
            antigravityWhitelistModels.value = []
          } else {
            antigravityWhitelistModels.value = []
            antigravityModelMappings.value = []
            antigravityModelRestrictionMode.value = 'mapping'
          }
        } else {
          resetForm()
        }
      }
    )

    // Sync form.type based on accountCategory, addMethod, and platform-specific type
    watch(
      [accountCategory, addMethod, antigravityAccountType, () => form.platform],
      ([category, method, agType]) => {
        // Antigravity upstream 类型（实际创建为 apikey）
        if (form.platform === 'antigravity' && agType === 'upstream') {
          form.type = 'apikey'
          return
        }
        // Bedrock 类型
        if (form.platform === 'anthropic' && category === 'bedrock') {
          form.type = 'bedrock' as AccountType
          return
        }
        if ((form.platform === 'gemini' || form.platform === 'anthropic') && category === 'service_account') {
          form.type = 'service_account' as AccountType
        } else if (category === 'oauth-based') {
          form.type = form.platform === 'anthropic' ? method as AccountType : 'oauth'
        } else {
          form.type = 'apikey'
        }
      },
      { immediate: true }
    )

    // Reset platform-specific settings when platform changes
    watch(
      () => form.platform,
      (newPlatform) => {
        oauthFlowGeneration += 1
        oauthInputMethod.value = 'manual'
        openaiDeviceCodeGeneration += 1
        openaiDeviceCode.value = null
        openaiDeviceCodePolling.value = false
        // Reset base URL based on platform
        if (isMultiProtocolApiKeyPlatform(newPlatform)) {
          apiKeyBaseUrl.value = defaultCNBaseUrl(newPlatform, currentOpenCodeOrCNMode(), apiProtocol.value)
        } else {
          apiKeyBaseUrl.value =
            (newPlatform === 'openai')
              ? 'https://api.openai.com'
              : newPlatform === 'gemini'
                ? 'https://generativelanguage.googleapis.com'
                : newPlatform === 'grok'
                  ? 'https://api.x.ai/v1'
                  : newPlatform === 'typesafe'
                    ? 'https://api.typesafe.ai'
                  : 'https://api.anthropic.com'
        }
        // Clear model-related settings
        stepFunOAuthSession.value = undefined
        allowedModels.value = []
        upstreamModelsPreviewed.value = false
        modelMappings.value = []
        if (newPlatform === 'typesafe') {
          accountCategory.value = 'apikey'
          // Grok 等平台会把模式切到映射；TypeSafe 只用白名单写入 jev-latest。
          modelRestrictionMode.value = 'whitelist'
          allowedModels.value = ['jev-latest']
        }
        if (newPlatform === 'ollama_cloud') {
          // Ollama Cloud 后端保存期门禁拒绝空映射且无白名单的账号（防静默零计费），
          // 默认预填平台已定价模型白名单，使默认建号路径直接满足保存期门禁。
          modelRestrictionMode.value = 'whitelist'
          allowedModels.value = [...getModelsByPlatform('ollama_cloud')]
        }
        // Antigravity: 默认使用映射模式并填充默认映射
        if (newPlatform === 'antigravity') {
          antigravityModelRestrictionMode.value = 'mapping'
          fetchAntigravityDefaultMappings().then(mappings => {
            antigravityModelMappings.value = [...mappings]
          })
          antigravityWhitelistModels.value = []
          accountCategory.value = 'oauth-based'
          antigravityAccountType.value = 'oauth'
        } else {
          allowOverages.value = false
          antigravityProjectId.value = ''
          antigravityWhitelistModels.value = []
          antigravityModelMappings.value = []
          antigravityModelRestrictionMode.value = 'mapping'
        }
        if (newPlatform === 'grok') {
          accountCategory.value = 'oauth-based'
          addMethod.value = 'oauth'
          modelRestrictionMode.value = 'mapping'
          form.concurrency = 1
          form.load_factor = null
        }
        if (newPlatform !== 'gemini' && newPlatform !== 'anthropic' && accountCategory.value === 'service_account') {
          accountCategory.value = 'oauth-based'
        }
        if (newPlatform !== 'anthropic' && accountCategory.value === 'bedrock') {
          accountCategory.value = 'oauth-based'
        }
        // Reset Bedrock fields when switching platforms
        bedrockAccessKeyId.value = ''
        bedrockSecretAccessKey.value = ''
        bedrockSessionToken.value = ''
        bedrockRegion.value = 'us-east-1'
        bedrockForceGlobal.value = false
        bedrockAuthMode.value = 'sigv4'
        bedrockApiKeyValue.value = ''
        vertexServiceAccountJson.value = ''
        vertexProjectId.value = ''
        vertexClientEmail.value = ''
        vertexLocation.value = 'global'
        vertexAuthMode.value = 'service_account'
        vertexApiKey.value = ''
        // Reset Anthropic/Antigravity-specific settings when switching to other platforms
        if (newPlatform !== 'anthropic' && newPlatform !== 'antigravity') {
          interceptWarmupRequests.value = false
        }
        if (newPlatform !== 'openai') {
          openaiPassthroughEnabled.value = false
          openaiPassthroughModelFilterEnabled.value = false
          openaiFlattenNamespacesEnabled.value = false
          openAIIgnoreDefaultServiceTierDowngradeEnabled.value = false
          openAIEndpointCapabilities.value = ['chat_completions', 'embeddings']
          openaiOAuthResponsesWebSocketV2Mode.value = OPENAI_WS_MODE_OFF
          openaiAPIKeyResponsesWebSocketV2Mode.value = OPENAI_WS_MODE_OFF
          codexCLIOnlyEnabled.value = false
        }
        if (newPlatform !== 'anthropic') {
          anthropicPassthroughEnabled.value = false
          anthropicAPIKeyAuthScheme.value = 'x_api_key'
          webSearchEmulationMode.value = 'default'
        }
        // 请求头覆写为平台相关配置（常用头集合不同），切换平台时清空，
        // 避免上一平台的配置行被提交到新平台账号
        headerOverrideEnabled.value = false
        headerOverrideRows.value = []
        openAIImagesUrlToB64JsonEnabled.value = false
        openAIImageGenerationEnabled.value = true
        openAIImageSizeTiers.value = [...OPENAI_IMAGE_SIZE_TIERS]
        grokOAuthCustomBaseUrlEnabled.value = false
        grokOAuthBaseUrl.value = ''
        // Reset OAuth states
        oauth.resetState()
        openaiOAuth.resetState()

        geminiOAuth.resetState()
        antigravityOAuth.resetState()
        grokOAuth.resetState()
      }
    )

    watch(() => form.proxy_id, () => {
      oauthFlowGeneration += 1
      openaiOAuth.resetState()
      grokOAuth.resetState()
      openaiDeviceCodeGeneration += 1
      openaiDeviceCode.value = null
      openaiDeviceCodePolling.value = false
    }, { flush: 'sync' })

    // Gemini AI Studio OAuth availability (requires operator-configured OAuth client)
    watch(
      [accountCategory, () => form.platform],
      ([category, platform]) => {
        if (platform === 'openai' && category !== 'oauth-based') {
          codexCLIOnlyEnabled.value = false

        }
        if (platform !== 'openai' || category !== 'apikey') {
          openAIIgnoreDefaultServiceTierDowngradeEnabled.value = false
        }
        if (platform !== 'anthropic' || category !== 'apikey') {
          anthropicPassthroughEnabled.value = false
          anthropicAPIKeyAuthScheme.value = 'x_api_key'
          webSearchEmulationMode.value = 'default'
        }
      }
    )

    watch(
      [() => props.show, () => form.platform, accountCategory],
      async ([show, platform, category]) => {
        if (!show || platform !== 'gemini' || category !== 'oauth-based') {
          geminiAIStudioOAuthEnabled.value = false
          return
        }
        const caps = await geminiOAuth.getCapabilities()
        geminiAIStudioOAuthEnabled.value = !!caps?.ai_studio_oauth_enabled
        if (!geminiAIStudioOAuthEnabled.value && geminiOAuthType.value === 'ai_studio') {
          geminiOAuthType.value = 'code_assist'
        }
      },
      { immediate: true }
    )

    const handleSelectGeminiOAuthType = (oauthType: 'code_assist' | 'google_one' | 'ai_studio') => {
      if (oauthType === 'ai_studio' && !geminiAIStudioOAuthEnabled.value) {
        appStore.showError(t('admin.accounts.oauth.gemini.aiStudioNotConfigured'))
        return
      }
      geminiOAuthType.value = oauthType
    }

    // Auto-fill related models when switching to whitelist mode or changing platform
    watch(
      [modelRestrictionMode, () => form.platform],
      ([newMode]) => {
        if (newMode === 'whitelist') {
          allowedModels.value = [...getModelsByPlatform(form.platform)]
        }
      }
    )

    watch(
      [antigravityModelRestrictionMode, () => form.platform],
      ([, platform]) => {
        if (platform !== 'antigravity') return
        // Antigravity 默认不做限制：白名单留空表示允许所有（包含未来新增模型）。
        // 如果需要快速填充常用模型，可在组件内点“填充相关模型”。
      }
    )

    // Model mapping helpers
    const addModelMapping = () => {
      modelMappings.value.push({ from: '', to: '' })
    }

    const addOpenAICompactModelMapping = () => {
      openAICompactModelMappings.value.push({ from: '', to: '' })
    }

    const removeOpenAICompactModelMapping = (index: number) => {
      openAICompactModelMappings.value.splice(index, 1)
    }

    const removeModelMapping = (index: number) => {
      modelMappings.value.splice(index, 1)
    }

    const addPresetMapping = (from: string, to: string) => {
      if (modelMappings.value.some((m) => m.from === from)) {
        appStore.showInfo(t('admin.accounts.mappingExists', { model: from }))
        return
      }
      modelMappings.value.push({ from, to })
    }

    const addAntigravityModelMapping = () => {
      antigravityModelMappings.value.push({ from: '', to: '' })
    }

    const removeAntigravityModelMapping = (index: number) => {
      antigravityModelMappings.value.splice(index, 1)
    }

    const addAntigravityPresetMapping = (from: string, to: string) => {
      if (antigravityModelMappings.value.some((m) => m.from === from)) {
        appStore.showInfo(t('admin.accounts.mappingExists', { model: from }))
        return
      }
      antigravityModelMappings.value.push({ from, to })
    }

    // Error code toggle helper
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

    // Add custom error code from input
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

    // Remove error code
    const removeErrorCode = (code: number) => {
      const index = selectedErrorCodes.value.indexOf(code)
      if (index !== -1) {
        selectedErrorCodes.value.splice(index, 1)
      }
    }

    const addTempUnschedRule = (preset?: TempUnschedRuleForm) => {
      if (preset) {
        tempUnschedRules.value.push({ ...preset })
        return
      }
      tempUnschedRules.value.push({
        error_code: null,
        keywords: '',
        duration_minutes: 30,
        description: '',
        scope: 'model'
      })
    }

    const removeTempUnschedRule = (index: number) => {
      tempUnschedRules.value.splice(index, 1)
    }

    const moveTempUnschedRule = (index: number, direction: number) => {
      const target = index + direction
      if (target < 0 || target >= tempUnschedRules.value.length) return
      const rules = tempUnschedRules.value
      const current = rules[index]
      rules[index] = rules[target]
      rules[target] = current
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
      if (!tempUnschedEnabled.value) {
        delete credentials.temp_unschedulable_enabled
        delete credentials.temp_unschedulable_rules
        return true
      }

      const rules = buildTempUnschedRules(tempUnschedRules.value)
      if (rules.length === 0) {
        appStore.showError(t('admin.accounts.tempUnschedulable.rulesInvalid'))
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
      showMixedChannelWarning.value = false
      mixedChannelWarningDetails.value = null
      mixedChannelWarningRawMessage.value = ''
      mixedChannelWarningAction.value = null
    }

    const openMixedChannelDialog = (opts: {
      response?: CheckMixedChannelResponse
      message?: string
      onConfirm: () => Promise<void>
    }) => {
      mixedChannelWarningDetails.value = buildMixedChannelDetails(opts.response)
      mixedChannelWarningRawMessage.value =
        opts.message || opts.response?.message || t('admin.accounts.failedToCreate')
      mixedChannelWarningAction.value = opts.onConfirm
      showMixedChannelWarning.value = true
    }

    const withAntigravityConfirmFlag = (payload: CreateAccountRequest): CreateAccountRequest => {
      const normalizedPayload = {
        ...payload,
        extra: withUpstreamRequestIdHeader(payload.extra)
      }
      if (needsMixedChannelCheck(payload.platform) && antigravityMixedChannelConfirmed.value) {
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
      if (!needsMixedChannelCheck(form.platform)) {
        return true
      }
      if (antigravityMixedChannelConfirmed.value) {
        return true
      }

      try {
        const result = await adminAPI.accounts.checkMixedChannelRisk({
          platform: form.platform,
          group_ids: form.group_ids
        })
        if (!result.has_risk) {
          return true
        }
        openMixedChannelDialog({
          response: result,
          onConfirm: async () => {
            antigravityMixedChannelConfirmed.value = true
            await onConfirm()
          }
        })
        return false
      } catch (error: any) {
        appStore.showError(error.response?.data?.message || error.response?.data?.detail || t('admin.accounts.failedToCreate'))
        return false
      }
    }

    const createAccountWithOutboundIdentity = (payload: CreateAccountRequest) => {
      const codexCLI = payload.platform === 'openai' && ['oauth', 'apikey'].includes(payload.type)
        ? codexCLICreateSettings.value?.prepareCreate() : null
      return adminAPI.accounts.create({
        ...payload,
        credentials: {
          ...payload.credentials,
          ...(codexCLI ? { codex_cli: codexCLI } : {}),
          ...(outboundIdentitySelection.value ? { outbound_identity: outboundIdentitySelection.value } : {})
        }
      })
    }

    const submitCreateAccount = async (payload: CreateAccountRequest, run = oauthFlowGeneration) => {
      if (run !== oauthFlowGeneration || submitting.value) return
      const owner = Symbol('account-create')
      createSubmissionOwner = owner
      const isCurrent = () => run === oauthFlowGeneration && createSubmissionOwner === owner
      submitting.value = true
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
        if (upstreamModelsPreviewed.value || hasConcreteMappedTarget) {
          try {
            const result = await adminAPI.accounts.syncUpstreamModels(account.id)
            if (!isCurrent()) return
            const warnings = result.warnings ?? []
            if (warnings.some(warning => warning.code === 'upstream_model_metadata_incomplete')) {
              appStore.showWarning(t('admin.accounts.syncUpstreamModelsMetadataIncomplete'))
            } else if (warnings.some(warning => warning.code === 'upstream_model_metadata_partial')) {
              appStore.showWarning(t('admin.accounts.syncUpstreamModelsMetadataPartial'))
            }
          } catch {
            if (!isCurrent()) return
            appStore.showWarning(t('admin.accounts.syncUpstreamModelsFailed'))
          }
        }
        appStore.showSuccess(t('admin.accounts.accountCreated'))
        emit('created')
        handleClose()
      } catch (error: any) {
        if (!isCurrent()) return
        if (error.response?.status === 409 && error.response?.data?.error === 'mixed_channel_warning' && needsMixedChannelCheck(form.platform)) {
          openMixedChannelDialog({
            message: error.response?.data?.message,
            onConfirm: async () => {
              antigravityMixedChannelConfirmed.value = true
              await submitCreateAccount(payload, run)
            }
          })
          return
        }
        appStore.showError(error.response?.data?.message || error.response?.data?.detail || t('admin.accounts.failedToCreate'))
      } finally {
        if (createSubmissionOwner === owner) {
          createSubmissionOwner = undefined
          submitting.value = false
        }
      }
    }

    // Methods
    const resetForm = () => {
      oauthFlowGeneration += 1
      oauthInputMethod.value = 'manual'
      createSubmissionOwner = undefined
      submitting.value = false
      step.value = 1
      form.name = ''
      form.notes = ''
      form.platform = 'anthropic'
      form.type = 'oauth'
      form.credentials = {}
      form.proxy_id = null
      form.concurrency = 10
      form.load_factor = null
      form.priority = 1
      form.rate_multiplier = 1
      form.group_ids = []
      form.expires_at = null
      accountCategory.value = 'oauth-based'
      addMethod.value = 'oauth'
      accountMode.value = 'payg'
      openCodeAccountMode.value = 'zen'
      ollamaAccountMode.value = 'ollama_legacy'
      ollamaMonthlyCreditUsdInput.value = '60'
      apiProtocol.value = 'adaptive'
      openCodeGoProtocolRules.value = cloneOpenCodeGoProtocolRules(defaultOpenCodeProtocolRules('zen'))
      adaptiveBaseUrls.value = { chat_completions: '', anthropic: '', responses: '' }
      apiKeyBaseUrl.value = 'https://api.anthropic.com'
      stepFunUsageQuery.value = ''
      apiKeyValue.value = ''
      upstreamRequestIdHeader.value = ''
      editQuotaLimit.value = null
      editQuotaDailyLimit.value = null
      editQuotaWeeklyLimit.value = null
      editDailyResetMode.value = null
      editDailyResetHour.value = null
      editWeeklyResetMode.value = null
      editWeeklyResetDay.value = null
      editWeeklyResetHour.value = null
      editResetTimezone.value = null
      modelMappings.value = []
      openAICompactModelMappings.value = []
      modelRestrictionMode.value = 'whitelist'
      stepFunOAuthSession.value = undefined
      allowedModels.value = [...claudeModels] // Default fill related models

      antigravityModelRestrictionMode.value = 'mapping'
      antigravityWhitelistModels.value = []
      fetchAntigravityDefaultMappings().then(mappings => {
        antigravityModelMappings.value = [...mappings]
      })
      poolModeEnabled.value = false
      poolModeRetryCount.value = DEFAULT_POOL_MODE_RETRY_COUNT
      poolModeRetryStatusCodesInput.value = ''
      explicitCacheUpstreamEnabled.value = false
      explicitCacheUpstreamMaxTTL.value = ''
      customErrorCodesEnabled.value = false
      selectedErrorCodes.value = []
      customErrorCodeInput.value = null
      headerOverrideEnabled.value = false
      headerOverrideRows.value = []
      openAIImagesUrlToB64JsonEnabled.value = false
      openAIImageSizeTiers.value = [...OPENAI_IMAGE_SIZE_TIERS]
      openAIImageGenerationEnabled.value = true
      grokOAuthCustomBaseUrlEnabled.value = false
      grokOAuthBaseUrl.value = ''
      interceptWarmupRequests.value = false
      autoPauseOnExpired.value = true
      openaiPassthroughEnabled.value = false
      openaiAccountUserAgent.value = ''
      outboundIdentitySelection.value = null
      codexCLIBridgeEnabled.value = false
      codexCLITaskOnlyEnabled.value = false
      codexCLIConfigTOML.value = ''
      codexCLIDraftTouched.value = false
      openaiOAuthSessionSharingEnabled.value = false
      openaiPassthroughModelFilterEnabled.value = false
      openaiFlattenNamespacesEnabled.value = false
      openAILongContextBillingEnabled.value = false
      openAILongContextBillingTouched.value = false
      openAIIgnoreDefaultServiceTierDowngradeEnabled.value = false
      openAICompactMode.value = 'auto'
      openAIResponsesMode.value = 'auto'
      openAIImagesUrlToB64JsonEnabled.value = false
      openAIEndpointCapabilities.value = ['chat_completions', 'embeddings']
      openaiOAuthResponsesWebSocketV2Mode.value = OPENAI_WS_MODE_OFF
      openaiAPIKeyResponsesWebSocketV2Mode.value = OPENAI_WS_MODE_OFF
      codexCLIOnlyEnabled.value = false
      codexFingerprintMode.value = 'device'
      codexEnvironmentTimezone.value = ''
      codexEgressCountry.value = ''
      anthropicPassthroughEnabled.value = false
      anthropicAPIKeyAuthScheme.value = 'x_api_key'
      webSearchEmulationMode.value = 'default'
      // Reset quota control state
      windowCostEnabled.value = false
      windowCostLimit.value = null
      windowCostStickyReserve.value = null
      sessionLimitEnabled.value = false
      maxSessions.value = null
      sessionIdleTimeout.value = null
      rpmLimitEnabled.value = false
      baseRpm.value = null
      rpmStrategy.value = 'tiered'
      rpmStickyBuffer.value = null
      userMsgQueueMode.value = ''
      tlsFingerprintEnabled.value = false
      tlsFingerprintProfileId.value = null
      sessionIdMaskingEnabled.value = false
      cacheTTLOverrideEnabled.value = false
      cacheTTLOverrideTarget.value = '5m'
      customBaseUrlEnabled.value = false
      customBaseUrl.value = ''
      allowOverages.value = false
      antigravityAccountType.value = 'oauth'
      antigravityProjectId.value = ''
      upstreamBaseUrl.value = ''
      upstreamApiKey.value = ''
      vertexServiceAccountJson.value = ''
      vertexProjectId.value = ''
      vertexClientEmail.value = ''
      vertexLocation.value = 'global'
      vertexAuthMode.value = 'service_account'
      vertexApiKey.value = ''
      tempUnschedEnabled.value = false
      tempUnschedRules.value = []
      geminiOAuthType.value = 'code_assist'
      geminiTierGoogleOne.value = 'google_one_free'
      geminiTierGcp.value = 'gcp_standard'
      geminiTierAIStudio.value = 'aistudio_free'
      oauth.resetState()
      openaiOAuth.resetState()
      geminiOAuth.resetState()
      antigravityOAuth.resetState()
      grokOAuth.resetState()
      oauthFlowRef.value?.reset()
      antigravityMixedChannelConfirmed.value = false
      upstreamModelsPreviewed.value = false
      clearMixedChannelDialog()
    }

    const handleClose = () => {
      oauthFlowGeneration += 1
      oauthInputMethod.value = 'manual'
      createSubmissionOwner = undefined
      submitting.value = false
      openaiOAuth.resetState()
      grokOAuth.resetState()
      openaiDeviceCodeGeneration += 1
      openaiDeviceCode.value = null
      openaiDeviceCodePolling.value = false
      antigravityMixedChannelConfirmed.value = false
      clearMixedChannelDialog()
      emit('close')
    }

    const buildOpenAIExtra = (base?: Record<string, unknown>): Record<string, unknown> | undefined => {
      if (form.platform !== 'openai') {
        return base
      }

      const extra: Record<string, unknown> = { ...(base || {}) }
      if (accountCategory.value === 'oauth-based') {
        extra.openai_oauth_responses_websockets_v2_mode = openaiOAuthResponsesWebSocketV2Mode.value
        extra.openai_oauth_responses_websockets_v2_enabled = isOpenAIWSModeEnabled(openaiOAuthResponsesWebSocketV2Mode.value)
      } else if (accountCategory.value === 'apikey') {
        extra.openai_apikey_responses_websockets_v2_mode = openaiAPIKeyResponsesWebSocketV2Mode.value
        extra.openai_apikey_responses_websockets_v2_enabled = isOpenAIWSModeEnabled(openaiAPIKeyResponsesWebSocketV2Mode.value)
      }
      // 清理兼容旧键，统一改用分类型开关。
      delete extra.responses_websockets_v2_enabled
      delete extra.openai_ws_enabled
      if (openaiPassthroughEnabled.value) {
        extra.openai_passthrough = true
      } else {
        delete extra.openai_passthrough
        delete extra.openai_oauth_passthrough
      }
      if (form.type === 'oauth' && openaiOAuthSessionSharingEnabled.value) {
        extra.openai_oauth_session_policy = {
          enabled: true,
          allowed_group_ids: [...form.group_ids]
        }
      } else {
        delete extra.openai_oauth_session_policy
      }
      if (openaiPassthroughEnabled.value && openaiPassthroughModelFilterEnabled.value) {
        extra.openai_passthrough_model_filter = true
      } else {
        delete extra.openai_passthrough_model_filter
      }
      // 缺省即保留 namespace，不写空值，避免 extra 里堆积默认项
      if (form.type === 'oauth' && openaiFlattenNamespacesEnabled.value) {
        extra.openai_responses_flatten_namespaces = true
      } else {
        delete extra.openai_responses_flatten_namespaces
      }
      extra.openai_long_context_billing_enabled = openAILongContextBillingEnabled.value
      if (accountCategory.value === 'apikey' && ignoreDefaultTierDowngrade.value) {
        extra[OPENAI_IGNORE_DEFAULT_SERVICE_TIER_DOWNGRADE_EXTRA_KEY] = true
      } else {
        delete extra[OPENAI_IGNORE_DEFAULT_SERVICE_TIER_DOWNGRADE_EXTRA_KEY]
      }

      if (accountCategory.value === 'oauth-based' && codexCLIOnlyEnabled.value) {
        extra.codex_cli_only = true
      } else {
        delete extra.codex_cli_only
      }
      delete extra.codex_cli_only_allowed_clients
      // The retired app-server exception must never be persisted by newly created accounts.
      delete extra.codex_cli_only_allow_app_server
      if (form.type === 'oauth') {
        extra.codex_fingerprint_mode = codexFingerprintMode.value
        const envTz = codexEnvironmentTimezone.value.trim()
        if (envTz) {
          extra.codex_environment_timezone = envTz
        } else {
          // Empty means "follow the global default"; do not persist the key.
          delete extra.codex_environment_timezone
        }
        const egressCountry = codexEgressCountry.value.trim().toUpperCase()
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
      if (openAICompactMode.value !== 'auto') {
        extra.openai_compact_mode = openAICompactMode.value
      } else {
        delete extra.openai_compact_mode
      }

      if (
        accountCategory.value === 'apikey' &&
        openAITextGenerationCapabilityEnabled.value &&
        openAIResponsesMode.value !== 'auto'
      ) {
        extra.openai_responses_mode = openAIResponsesMode.value
      } else {
        delete extra.openai_responses_mode
      }

      if (accountCategory.value === 'apikey' && openAIImagesUrlToB64JsonEnabled.value) {
        extra.images_url_to_b64_json = true
      } else {
        delete extra.images_url_to_b64_json
      }
      applyOpenAIImageSizeTiersToExtra(extra, openAIImageSizeTiers.value)
      if (!openAIImageGenerationEnabled.value) {
        extra.openai_image_generation_enabled = false
      }

      return Object.keys(extra).length > 0 ? extra : undefined
    }

    const withUpstreamRequestIdHeader = (
      extra?: Record<string, unknown>
    ): Record<string, unknown> | undefined => {
      const name = upstreamRequestIdHeader.value.trim()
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
      if (!openAILongContextBillingTouched.value) {
        delete extra.openai_long_context_billing_enabled
      }
      return Object.keys(extra).length > 0 ? extra : undefined
    }

    const buildAnthropicExtra = (base?: Record<string, unknown>): Record<string, unknown> | undefined => {
      if (form.platform !== 'anthropic' || accountCategory.value !== 'apikey') {
        return base
      }

      const extra: Record<string, unknown> = { ...(base || {}) }
      if (anthropicPassthroughEnabled.value) {
        extra.anthropic_passthrough = true
      } else {
        delete extra.anthropic_passthrough
      }
      if (anthropicAPIKeyAuthScheme.value === 'authorization_bearer') {
        extra.anthropic_apikey_auth_scheme = 'authorization_bearer'
      } else {
        delete extra.anthropic_apikey_auth_scheme
      }
      if (webSearchEmulationMode.value === 'default') {
        delete extra.web_search_emulation
      } else {
        extra.web_search_emulation = webSearchEmulationMode.value
      }

      return Object.keys(extra).length > 0 ? extra : undefined
    }

    // Helper function to create account with mixed channel warning handling
    const doCreateAccount = async (payload: CreateAccountRequest) => {
      const run = oauthFlowGeneration
      const canContinue = await ensureAntigravityMixedChannelConfirmed(async () => {
        await submitCreateAccount(payload, run)
      })
      if (!canContinue || run !== oauthFlowGeneration) {
        return
      }
      await submitCreateAccount(payload, run)
    }

    // Handle mixed channel warning confirmation
    const handleMixedChannelConfirm = async () => {
      const action = mixedChannelWarningAction.value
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
        vertexProjectId.value = ''
        vertexClientEmail.value = ''
        return false
      }
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>
        const projectId = typeof parsed.project_id === 'string' ? parsed.project_id.trim() : ''
        const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : ''
        const privateKey = typeof parsed.private_key === 'string' ? parsed.private_key.trim() : ''
        if (!projectId || !clientEmail || !privateKey) {
          appStore.showError(t('admin.accounts.vertexSaJsonMissingFields'))
          return false
        }
        vertexProjectId.value = projectId
        vertexClientEmail.value = clientEmail
        vertexServiceAccountJson.value = JSON.stringify(parsed)
        return true
      } catch {
        appStore.showError(t('admin.accounts.vertexSaJsonInvalid'))
        return false
      }
    }

    const parseVertexServiceAccountJson = () => applyVertexServiceAccountJson(vertexServiceAccountJson.value)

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
      vertexServiceAccountDragActive.value = false
      const file = event.dataTransfer?.files?.[0]
      if (!file) return
      applyVertexServiceAccountJson(await file.text())
    }

    const handleSubmit = async () => {
      if (submitting.value) return
      // For OAuth-based type, handle OAuth flow (goes to step 2)
      if (isOAuthFlow.value) {
        if (!isGrokSSOInputMethod.value && !form.name.trim()) {
          appStore.showError(t('admin.accounts.pleaseEnterAccountName'))
          return
        }
        const canContinue = await ensureAntigravityMixedChannelConfirmed(async () => {
          step.value = 2
        })
        if (!canContinue) {
          return
        }
        step.value = 2
        return
      }

      // For Bedrock type, create directly
      if (form.platform === 'anthropic' && accountCategory.value === 'bedrock') {
        if (!form.name.trim()) {
          appStore.showError(t('admin.accounts.pleaseEnterAccountName'))
          return
        }

        const credentials: Record<string, unknown> = {
          auth_mode: bedrockAuthMode.value,
          aws_region: bedrockRegion.value.trim() || 'us-east-1',
        }

        if (bedrockAuthMode.value === 'sigv4') {
          if (!bedrockAccessKeyId.value.trim()) {
            appStore.showError(t('admin.accounts.bedrockAccessKeyIdRequired'))
            return
          }
          if (!bedrockSecretAccessKey.value.trim()) {
            appStore.showError(t('admin.accounts.bedrockSecretAccessKeyRequired'))
            return
          }
          credentials.aws_access_key_id = bedrockAccessKeyId.value.trim()
          credentials.aws_secret_access_key = bedrockSecretAccessKey.value.trim()
          if (bedrockSessionToken.value.trim()) {
            credentials.aws_session_token = bedrockSessionToken.value.trim()
          }
        } else {
          if (!bedrockApiKeyValue.value.trim()) {
            appStore.showError(t('admin.accounts.bedrockApiKeyRequired'))
            return
          }
          credentials.api_key = bedrockApiKeyValue.value.trim()
        }

        if (bedrockForceGlobal.value) {
          credentials.aws_force_global = 'true'
        }

        // Model mapping
        const modelMapping = buildModelMappingObject(
          modelRestrictionMode.value, allowedModels.value, modelMappings.value
        )
        if (modelMapping) {
          credentials.model_mapping = modelMapping
        }

        // Pool mode
        if (poolModeEnabled.value) {
          credentials.pool_mode = true
          credentials.pool_mode_retry_count = normalizePoolModeRetryCount(poolModeRetryCount.value)
          const parsedRetryStatusCodes = parsePoolModeRetryStatusCodes(poolModeRetryStatusCodesInput.value)
          if (parsedRetryStatusCodes.length > 0) {
            credentials.pool_mode_retry_status_codes = parsedRetryStatusCodes
          }
        }

        applyInterceptWarmup(credentials, interceptWarmupRequests.value, 'create')

        await createAccountAndFinish('anthropic', 'bedrock' as AccountType, credentials)
        return
      }

      // For Antigravity upstream type, create directly
      if (form.platform === 'antigravity' && antigravityAccountType.value === 'upstream') {
        if (!form.name.trim()) {
          appStore.showError(t('admin.accounts.pleaseEnterAccountName'))
          return
        }
        if (!upstreamBaseUrl.value.trim()) {
          appStore.showError(t('admin.accounts.upstream.pleaseEnterBaseUrl'))
          return
        }
        if (!upstreamApiKey.value.trim()) {
          appStore.showError(t('admin.accounts.upstream.pleaseEnterApiKey'))
          return
        }

        // Build upstream credentials (and optional model restriction)
        const credentials: Record<string, unknown> = {
          base_url: upstreamBaseUrl.value.trim(),
          api_key: upstreamApiKey.value.trim()
        }

        // Antigravity 只使用映射模式
        const antigravityModelMapping = buildModelMappingObject(
          'mapping',
          [],
          antigravityModelMappings.value
        )
        if (antigravityModelMapping) {
          credentials.model_mapping = antigravityModelMapping
        }

        applyInterceptWarmup(credentials, interceptWarmupRequests.value, 'create')

        const extra = buildAntigravityExtra()
        await createAccountAndFinish(form.platform, 'apikey', credentials, extra)
        return
      }

      if ((form.platform === 'gemini' || form.platform === 'anthropic') && accountCategory.value === 'service_account') {
        if (!form.name.trim()) {
          appStore.showError(t('admin.accounts.pleaseEnterAccountName'))
          return
        }
        if (vertexUsesApiKey.value) {
          if (!vertexApiKey.value.trim()) {
            appStore.showError(t('admin.accounts.vertexApiKeyRequired'))
            return
          }
          const projectId = vertexProjectId.value.trim()
          if (projectId && !vertexLocation.value.trim()) {
            appStore.showError(t('admin.accounts.vertexLocationRequired'))
            return
          }
          const credentials: Record<string, unknown> = {
            auth_mode: 'apikey',
            api_key: vertexApiKey.value.trim(),
            location: vertexLocation.value.trim() || 'global',
            tier_id: 'vertex'
          }
          if (projectId) {
            credentials.project_id = projectId
          }
          await createAccountAndFinish(form.platform, 'service_account' as AccountType, credentials)
          return
        }
        if (!parseVertexServiceAccountJson()) {
          return
        }
        if (!vertexLocation.value.trim()) {
          appStore.showError(t('admin.accounts.vertexLocationRequired'))
          return
        }
        const credentials: Record<string, unknown> = {
          service_account_json: vertexServiceAccountJson.value.trim(),
          project_id: vertexProjectId.value.trim(),
          client_email: vertexClientEmail.value.trim(),
          location: vertexLocation.value.trim(),
          tier_id: 'vertex'
        }
        await createAccountAndFinish(form.platform, 'service_account' as AccountType, credentials)
        return
      }

      // For apikey type, create directly
      if (!form.name.trim()) {
        appStore.showError(t('admin.accounts.pleaseEnterAccountName'))
        return
      }
      if (!apiKeyValue.value.trim()) {
        appStore.showError(t('admin.accounts.pleaseEnterApiKey'))
        return
      }

      // Determine default base URL based on platform
      const defaultBaseUrl =
        form.platform === 'openai'
          ? 'https://api.openai.com'
          : form.platform === 'gemini'
            ? 'https://generativelanguage.googleapis.com'
            : form.platform === 'grok'
              ? 'https://api.x.ai/v1'
              : form.platform === 'typesafe'
                ? 'https://api.typesafe.ai'
              : 'https://api.anthropic.com'

      // Build credentials with optional model mapping
      const credentials: Record<string, unknown> = {
        base_url: apiKeyBaseUrl.value.trim() || defaultBaseUrl,
        api_key: apiKeyValue.value.trim()
      }
      if (form.platform === 'gemini' && isOfficialGeminiBaseUrl(apiKeyBaseUrl.value)) {
        credentials.tier_id = geminiTierAIStudio.value
      }

      // 多协议 API Key 供应商：账号模式 + 协议 + 对应端点写入凭据；后端按 account_mode 路由
      // 额度/余额探测，按 api_protocol 路由转发端点与格式。注意这些 apikey 平台走本函数的
      // 通用路径（直接 doCreateAccount），不经过 createAccountAndFinish。
      if (isMultiProtocolApiKeyPlatform(form.platform)) {
        credentials.account_mode = currentOpenCodeOrCNMode()
        if (form.platform === 'ollama_cloud' && ollamaAccountMode.value === 'ollama_credits') {
          // Ollama Cloud credits 模式需同时录入月度信用额度（USD）作为分母。
          const monthlyCreditUsd = parseOllamaMonthlyCreditUsd(ollamaMonthlyCreditUsdInput.value)
          if (monthlyCreditUsd === null) {
            appStore.showError(t('admin.accounts.ollamaCloud.accountMode.monthlyCreditUsdInvalid'))
            return
          }
          credentials.monthly_credit_usd = monthlyCreditUsd
        }
        credentials.api_protocol = apiProtocol.value
        if (form.platform === 'stepfun') credentials.region = String(credentials.base_url).startsWith('https://api.stepfun.ai/') ? 'global' : 'cn'
        if (apiProtocol.value === 'adaptive') {
          const defaults = defaultCNAdaptiveBaseUrls(form.platform, currentOpenCodeOrCNMode())
          const protocolBaseUrls: Record<string, string> = {}
          for (const item of cnAdaptiveProtocolOptions.value) {
            protocolBaseUrls[item.value] = (adaptiveBaseUrls.value[item.value] || defaults[item.value]).trim()
          }
          credentials.api_base_urls = protocolBaseUrls
          credentials.base_url = protocolBaseUrls.chat_completions
        }
        const resolvedCNBase = (
          apiKeyBaseUrl.value.trim() || defaultCNBaseUrl(form.platform, currentOpenCodeOrCNMode(), apiProtocol.value)
        ).trim()
        if (apiProtocol.value !== 'adaptive' && resolvedCNBase) {
          credentials.base_url = resolvedCNBase
        }
        if (form.platform === 'stepfun' && isStepFunPlanCNBase(String(credentials.base_url)) && stepFunUsageQuery.value) {
          credentials.stepfun_usage_query = stepFunUsageQuery.value
        }
        // 智谱团队版 Coding Plan：组织/项目 ID 写入凭据（非空才写）
        if (form.platform === 'zhipu' && accountMode.value === 'coding') {
          if (zhipuOrganization.value.trim()) credentials.zhipu_organization = zhipuOrganization.value.trim()
          if (zhipuProject.value.trim()) credentials.zhipu_project = zhipuProject.value.trim()
        }
        if (providerRoutesByModel(form.platform)) {
          applyOpenCodeGoProtocolRules(credentials, openCodeGoProtocolRules.value, 'create')
        }
      }

      // Add model mapping if configured（OpenAI 开启自动透传时不应用）
      if (!isOpenAIModelRestrictionDisabled.value) {
        const modelMapping = buildModelMappingObject(modelRestrictionMode.value, allowedModels.value, modelMappings.value)
        if (modelMapping) {
          credentials.model_mapping = modelMapping
        }
      }
      if (form.platform === 'openai') {
        applyOpenAIEndpointCapabilities(credentials)
        const compactModelMapping = buildOpenAICompactModelMapping()
        if (compactModelMapping) {
          credentials.compact_model_mapping = compactModelMapping
        }
      }

      // Add pool mode if enabled
      if (poolModeEnabled.value) {
        credentials.pool_mode = true
        credentials.pool_mode_retry_count = normalizePoolModeRetryCount(poolModeRetryCount.value)
        const parsedRetryStatusCodes = parsePoolModeRetryStatusCodes(poolModeRetryStatusCodesInput.value)
        if (parsedRetryStatusCodes.length > 0) {
          credentials.pool_mode_retry_status_codes = parsedRetryStatusCodes
        }
      }

      applyExplicitCacheUpstreamCredentials(
        credentials,
        form.platform === 'gemini' && !isOfficialGeminiBaseUrl(apiKeyBaseUrl.value) && explicitCacheUpstreamEnabled.value,
        explicitCacheUpstreamMaxTTL.value
      )

      // Add custom error codes if enabled
      if (customErrorCodesEnabled.value) {
        credentials.custom_error_codes_enabled = true
        credentials.custom_error_codes = [...selectedErrorCodes.value]
      }

      // Add header override if enabled for this API-key platform
      if (isHeaderOverrideCapable(form.platform, 'apikey')) {
        if (headerOverrideEnabled.value) {
          const headerError = validateHeaderOverrideRows(headerOverrideRows.value, {
          allowVariables: headerOverrideAllowVariables.value
        })
          if (headerError) {
            appStore.showError(t(`admin.accounts.headerOverride.${headerError}`))
            return
          }
        }
        applyHeaderOverride(credentials, headerOverrideEnabled.value, headerOverrideRows.value, 'create')
      }

      applyInterceptWarmup(credentials, interceptWarmupRequests.value, 'create')
      if (!applyTempUnschedConfig(credentials)) {
        return
      }

      form.credentials = credentials
      if (form.platform === 'openai') {
        applyOpenAIAccountUserAgent(credentials)
      }
      const extra = buildAnthropicExtra(buildOpenAIExtra())

      await doCreateAccount({
        ...form,
        concurrency: resolvedConcurrency.value,
        load_factor: resolvedLoadFactor.value ?? undefined,
        priority: resolvedPriority.value,
        rate_multiplier: resolvedRateMultiplier.value,
        group_ids: form.group_ids,
        extra,
        auto_pause_on_expired: autoPauseOnExpired.value
      })
    }

    const goBackToBasicInfo = () => {
      oauthFlowGeneration += 1
      oauthInputMethod.value = 'manual'
      createSubmissionOwner = undefined
      submitting.value = false
      openaiDeviceCodeGeneration += 1
      openaiDeviceCode.value = null
      openaiDeviceCodePolling.value = false
      step.value = 1
      oauth.resetState()
      openaiOAuth.resetState()
      geminiOAuth.resetState()
      antigravityOAuth.resetState()
      grokOAuth.resetState()
      oauthFlowRef.value?.reset()
    }

    const handleGenerateUrl = async () => {
      oauthFlowGeneration += 1
      if (form.platform === 'openai') {
        await openaiOAuth.generateAuthUrl(form.proxy_id)
      } else if (form.platform === 'gemini') {
        await geminiOAuth.generateAuthUrl(
          form.proxy_id,
          oauthFlowRef.value?.projectId,
          geminiOAuthType.value,
          geminiSelectedTier.value
        )
      } else if (form.platform === 'antigravity') {
        await antigravityOAuth.generateAuthUrl(form.proxy_id)
      } else if (form.platform === 'grok') {
        await grokOAuth.generateAuthUrl(form.proxy_id)
      } else {
        await oauth.generateAuthUrl(addMethod.value, form.proxy_id)
      }
    }

    const handleValidateRefreshToken = (rt: string) => {
      if (form.platform === 'openai') {
        handleOpenAIValidateRT(rt)
      } else if (form.platform === 'antigravity') {
        handleAntigravityValidateRT(rt)
      } else if (form.platform === 'grok') {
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
        if (editQuotaLimit.value != null && editQuotaLimit.value > 0) {
          quotaExtra.quota_limit = editQuotaLimit.value
        }
        if (editQuotaDailyLimit.value != null && editQuotaDailyLimit.value > 0) {
          quotaExtra.quota_daily_limit = editQuotaDailyLimit.value
        }
        if (editQuotaWeeklyLimit.value != null && editQuotaWeeklyLimit.value > 0) {
          quotaExtra.quota_weekly_limit = editQuotaWeeklyLimit.value
        }
        // Quota reset mode config
        if (editDailyResetMode.value === 'fixed') {
          quotaExtra.quota_daily_reset_mode = 'fixed'
          quotaExtra.quota_daily_reset_hour = editDailyResetHour.value ?? 0
        }
        if (editWeeklyResetMode.value === 'fixed') {
          quotaExtra.quota_weekly_reset_mode = 'fixed'
          quotaExtra.quota_weekly_reset_day = editWeeklyResetDay.value ?? 1
          quotaExtra.quota_weekly_reset_hour = editWeeklyResetHour.value ?? 0
        }
        if (editDailyResetMode.value === 'fixed' || editWeeklyResetMode.value === 'fixed') {
          quotaExtra.quota_reset_timezone = editResetTimezone.value || 'UTC'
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
          credentials.base_url = apiKeyBaseUrl.value.trim() || 'https://api.x.ai/v1'
        }
        const modelMapping = buildModelMappingObject(modelRestrictionMode.value, allowedModels.value, modelMappings.value)
        if (modelMapping) {
          credentials.model_mapping = modelMapping
        } else {
          delete credentials.model_mapping
        }
      }
      await doCreateAccount({
        name: form.name,
        notes: form.notes,
        platform,
        type,
        credentials,
        extra: finalExtra,
        proxy_id: form.proxy_id,
        concurrency: resolvedConcurrency.value,
        load_factor: resolvedLoadFactor.value ?? undefined,
        priority: resolvedPriority.value,
        rate_multiplier: resolvedRateMultiplier.value,
        group_ids: form.group_ids,
        expires_at: form.expires_at,
        auto_pause_on_expired: autoPauseOnExpired.value
      })
    }

    const applyOpenAIAccountUserAgent = (credentials: Record<string, unknown>) => {
      const userAgent = openaiAccountUserAgent.value.trim()
      if (userAgent) {
        credentials.user_agent = userAgent
      } else {
        delete credentials.user_agent
      }
    }

    // Grok 手动 RT 批量验证和创建
    const handleGrokValidateRT = async (refreshTokenInput: string) => {
      const run = ++oauthFlowGeneration
      if (!refreshTokenInput.trim()) return

      const refreshTokens = refreshTokenInput
        .split('\n')
        .map((rt) => rt.trim())
        .filter((rt) => rt)

      if (refreshTokens.length === 0) {
        grokOAuth.error.value = t('admin.accounts.oauth.grok.pleaseEnterRefreshToken')
        return
      }
      if (!validateGrokOAuthUpstreamConfig()) return

      grokOAuth.loading.value = true
      grokOAuth.error.value = ''

      let successCount = 0
      let failedCount = 0
      const errors: string[] = []

      try {
        for (let i = 0; i < refreshTokens.length; i++) {
          try {
            const tokenInfo = await grokOAuth.validateRefreshToken(refreshTokens[i], form.proxy_id)
            if (run !== oauthFlowGeneration) return
            if (!tokenInfo) {
              failedCount++
              errors.push(`#${i + 1}: ${grokOAuth.error.value || 'Validation failed'}`)
              grokOAuth.error.value = ''
              continue
            }

            const credentials = grokOAuth.buildCredentials(tokenInfo)
            applyGrokOAuthUpstreamConfig(credentials)
            const extra = grokOAuth.buildExtraInfo(tokenInfo)
            const accountName = refreshTokens.length > 1 ? `${form.name || tokenInfo.email || 'Grok OAuth Account'} #${i + 1}` : (form.name || tokenInfo.email || 'Grok OAuth Account')

            const modelMapping = buildModelMappingObject(modelRestrictionMode.value, allowedModels.value, modelMappings.value)
            if (modelMapping) {
              credentials.model_mapping = modelMapping
            }
            if (!applyTempUnschedConfig(credentials)) {
              return
            }

            await createAccountWithOutboundIdentity({
              name: accountName,
              notes: form.notes,
              platform: 'grok',
              type: 'oauth',
              credentials,
              extra: withUpstreamRequestIdHeader(extra),
              proxy_id: form.proxy_id,
              concurrency: resolvedConcurrency.value,
              load_factor: resolvedLoadFactor.value ?? undefined,
              priority: resolvedPriority.value,
              rate_multiplier: resolvedRateMultiplier.value,
              group_ids: form.group_ids,
              expires_at: form.expires_at,
              auto_pause_on_expired: autoPauseOnExpired.value
            })
            if (run !== oauthFlowGeneration) return
            successCount++
          } catch (error: any) {
            if (run !== oauthFlowGeneration) return
            failedCount++
            const errMsg = error.response?.data?.detail || error.message || 'Unknown error'
            errors.push(`#${i + 1}: ${errMsg}`)
          }
        }

        if (successCount > 0 && failedCount === 0) {
          appStore.showSuccess(
            refreshTokens.length > 1
              ? t('admin.accounts.oauth.batchSuccess', { count: successCount })
              : t('admin.accounts.accountCreated')
          )
          emit('created')
          handleClose()
        } else if (successCount > 0) {
          appStore.showWarning(t('admin.accounts.oauth.batchPartialSuccess', { success: successCount, failed: failedCount }))
          grokOAuth.error.value = errors.join('\n')
          emit('created')
        } else {
          grokOAuth.error.value = errors.join('\n')
          appStore.showError(t('admin.accounts.oauth.batchFailed'))
        }
      } finally {
        if (run === oauthFlowGeneration) grokOAuth.loading.value = false
      }
    }

    const handleGrokImportSSO = async (ssoInput: string) => {
      const run = ++oauthFlowGeneration
      // Align with OpenAI/Grok RT batch import: one token per line, no client-side dedupe.
      const ssoTokens = ssoInput
        .split('\n')
        .map((token) => token.trim())
        .filter((token) => token)
      if (ssoTokens.length === 0) return
      if (!validateGrokOAuthUpstreamConfig()) return

      grokOAuth.loading.value = true
      grokOAuth.error.value = ''

      const credentials: Record<string, unknown> = {}
      applyGrokOAuthUpstreamConfig(credentials)
      const modelMapping = buildModelMappingObject(modelRestrictionMode.value, allowedModels.value, modelMappings.value)
      if (modelMapping) {
        credentials.model_mapping = modelMapping
      }
      if (!applyTempUnschedConfig(credentials)) {
        grokOAuth.loading.value = false
        return
      }

      try {
        const result = await adminAPI.grok.createFromSSO({
          sso_tokens: ssoTokens,
          name: form.name || undefined,
          notes: form.notes || undefined,
          proxy_id: form.proxy_id,
          group_ids: form.group_ids,
          credentials,
          concurrency: resolvedConcurrency.value,
          load_factor: resolvedLoadFactor.value ?? undefined,
          priority: resolvedPriority.value,
          rate_multiplier: resolvedRateMultiplier.value,
          expires_at: form.expires_at,
          auto_pause_on_expired: autoPauseOnExpired.value
        })
        if (run !== oauthFlowGeneration) return

        const successCount = result.created?.length || 0
        const failedCount = result.failed?.length || 0
        if (successCount > 0 && failedCount === 0) {
          appStore.showSuccess(
            ssoTokens.length > 1
              ? t('admin.accounts.oauth.batchSuccess', { count: successCount })
              : t('admin.accounts.accountCreated')
          )
          emit('created')
          handleClose()
        } else if (successCount > 0 && failedCount > 0) {
          // Same as OpenAI/Grok RT: keep input, show failures, refresh list.
          appStore.showWarning(
            t('admin.accounts.oauth.batchPartialSuccess', { success: successCount, failed: failedCount })
          )
          grokOAuth.error.value = (result.failed || [])
            .map((item) => `#${item.index}: ${item.error || 'Unknown error'}`)
            .join('\n')
          emit('created')
        } else {
          grokOAuth.error.value = (result.failed || [])
            .map((item) => `#${item.index}: ${item.error || 'Unknown error'}`)
            .join('\n') || t('admin.accounts.oauth.grok.failedToConvertSSO')
          appStore.showError(t('admin.accounts.oauth.batchFailed'))
        }
      } catch (error: any) {
        if (run !== oauthFlowGeneration) return
        grokOAuth.error.value = error.response?.data?.detail || error.message || t('admin.accounts.oauth.grok.failedToConvertSSO')
        appStore.showError(grokOAuth.error.value)
      } finally {
        if (run === oauthFlowGeneration) grokOAuth.loading.value = false
      }
    }

    /**
     * Grok password login: each line is email----password.
     * Password is only used for the authorize API call; buildCredentials never stores it.
     */
    const handleGrokAuthorizePassword = async (emailPasswordInput: string) => {
      const run = ++oauthFlowGeneration
      if (!emailPasswordInput.trim()) return
      if (!validateGrokOAuthUpstreamConfig()) return

      const lines = emailPasswordInput
        .split('\n')
        // Keep the password portion byte-for-byte; trim is only for determining
        // whether this textarea line is blank.
        .filter((line) => line.trim() && line.includes('----'))

      if (lines.length === 0) {
        grokOAuth.error.value = t(
          'admin.accounts.oauth.grok.pleaseEnterPassword',
          'Please enter email----password (one per line)'
        )
        return
      }

      grokOAuth.loading.value = true
      grokOAuth.error.value = ''

      let successCount = 0
      let failedCount = 0
      const errors: string[] = []

      try {
        for (let i = 0; i < lines.length; i++) {
          try {
            const tokenInfo = await grokOAuth.authorizePassword(lines[i], form.proxy_id)
            if (run !== oauthFlowGeneration) return
            if (!tokenInfo) {
              failedCount++
              errors.push(`#${i + 1}: ${grokOAuth.error.value || 'Authorization failed'}`)
              grokOAuth.error.value = ''
              continue
            }

            const credentials = grokOAuth.buildCredentials(tokenInfo)
            applyGrokOAuthUpstreamConfig(credentials)
            const extra = grokOAuth.buildExtraInfo(tokenInfo)
            const accountName =
              lines.length > 1
                ? `${form.name || tokenInfo.email || 'Grok OAuth Account'} #${i + 1}`
                : form.name || tokenInfo.email || 'Grok OAuth Account'

            const modelMapping = buildModelMappingObject(
              modelRestrictionMode.value,
              allowedModels.value,
              modelMappings.value
            )
            if (modelMapping) {
              credentials.model_mapping = modelMapping
            }
            if (!applyTempUnschedConfig(credentials)) {
              return
            }

            await createAccountWithOutboundIdentity({
              name: accountName,
              notes: form.notes,
              platform: 'grok',
              type: 'oauth',
              credentials,
              extra: withUpstreamRequestIdHeader(extra),
              proxy_id: form.proxy_id,
              concurrency: resolvedConcurrency.value,
              load_factor: resolvedLoadFactor.value ?? undefined,
              priority: resolvedPriority.value,
              rate_multiplier: resolvedRateMultiplier.value,
              group_ids: form.group_ids,
              expires_at: form.expires_at,
              auto_pause_on_expired: autoPauseOnExpired.value
            })
            if (run !== oauthFlowGeneration) return
            successCount++
          } catch (error: any) {
            if (run !== oauthFlowGeneration) return
            failedCount++
            const errMsg = error.response?.data?.detail || error.message || 'Unknown error'
            errors.push(`#${i + 1}: ${errMsg}`)
          }
        }

        if (successCount > 0 && failedCount === 0) {
          appStore.showSuccess(
            lines.length > 1
              ? t('admin.accounts.oauth.batchSuccess', { count: successCount })
              : t('admin.accounts.accountCreated')
          )
          emit('created')
          handleClose()
        } else if (successCount > 0) {
          appStore.showWarning(
            t('admin.accounts.oauth.batchPartialSuccess', {
              success: successCount,
              failed: failedCount
            })
          )
          grokOAuth.error.value = errors.join('\n')
          emit('created')
        } else {
          grokOAuth.error.value = errors.join('\n')
          appStore.showError(t('admin.accounts.oauth.batchFailed'))
        }
      } finally {
        if (run === oauthFlowGeneration) grokOAuth.loading.value = false
      }
    }

    // OpenAI OAuth 授权码兑换
    const createOpenAIAccountFromTokenInfo = async (tokenInfo: OpenAITokenInfo) => {
      const run = oauthFlowGeneration
      const oauthClient = openaiOAuth
      oauthClient.loading.value = true
      oauthClient.error.value = ''
      try {
        const credentials = oauthClient.buildCredentials(tokenInfo)
        applyOpenAIAccountUserAgent(credentials)
        const oauthExtra = oauthClient.buildExtraInfo(tokenInfo) as Record<string, unknown> | undefined
        const extra = buildOpenAIExtra(oauthExtra)
        const shouldCreateOpenAI = form.platform === 'openai'

        // Add model mapping for OpenAI OAuth accounts（透传模式下不应用）
        if (shouldCreateOpenAI && !isOpenAIModelRestrictionDisabled.value) {
          const modelMapping = buildModelMappingObject(modelRestrictionMode.value, allowedModels.value, modelMappings.value)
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
            name: form.name,
            notes: form.notes,
            platform: 'openai',
            type: 'oauth',
            credentials,
            extra: withUpstreamRequestIdHeader(extra),
            proxy_id: form.proxy_id,
            concurrency: resolvedConcurrency.value,
            load_factor: resolvedLoadFactor.value ?? undefined,
            priority: resolvedPriority.value,
            rate_multiplier: resolvedRateMultiplier.value,
            group_ids: form.group_ids,
            expires_at: form.expires_at,
            auto_pause_on_expired: autoPauseOnExpired.value
          })
          if (run !== oauthFlowGeneration) return
          appStore.showSuccess(t('admin.accounts.accountCreated'))
        }

        if (run !== oauthFlowGeneration) return
        emit('created')
        handleClose()
      } catch (error: any) {
        if (run !== oauthFlowGeneration) return
        oauthClient.error.value = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
        appStore.showError(oauthClient.error.value)
      } finally {
        if (run === oauthFlowGeneration) oauthClient.loading.value = false
      }
    }

    // The link panel creates the account server-side, so the modal only reports
    // success and closes, matching every other created-account path.
    const handleZhipuLinkCreated = () => {
      appStore.showSuccess(t('admin.accounts.accountCreated'))
      emit('created')
      handleClose()
    }

    const handleOpenAIExchange = async (authCode: string) => {
      const oauthClient = openaiOAuth
      if (!authCode.trim() || !oauthClient.sessionId.value) return
      const stateToUse = (oauthFlowRef.value?.oauthState || oauthClient.oauthState.value || '').trim()
      if (!stateToUse) {
        oauthClient.error.value = t('admin.accounts.oauth.authFailed')
        appStore.showError(oauthClient.error.value)
        return
      }
      const tokenInfo = await oauthClient.exchangeAuthCode(
        authCode.trim(),
        oauthClient.sessionId.value,
        stateToUse,
        form.proxy_id
      )
      if (!tokenInfo) return
      await createOpenAIAccountFromTokenInfo(tokenInfo)
    }

    const handleStartOpenAIDeviceCode = async () => {
      const generation = ++openaiDeviceCodeGeneration
      openaiDeviceCodePolling.value = false
      const started = await openaiOAuth.startDeviceCode(form.proxy_id)
      if (!started || generation !== openaiDeviceCodeGeneration) return
      openaiDeviceCode.value = started
      openaiDeviceCodePolling.value = true
      const intervalMs = Math.max(1, started.interval_seconds || 5) * 1000
      const startedAt = Date.now()
      const timeoutMs = 15 * 60 * 1000
      while (generation === openaiDeviceCodeGeneration) {
        const result = await openaiOAuth.pollDeviceCode(started.session_id)
        if (generation !== openaiDeviceCodeGeneration) return
        if (!result) {
          openaiDeviceCodePolling.value = false
          return
        }
        if ('pending' in result && result.pending) {
          if (Date.now() - startedAt >= timeoutMs) {
            openaiDeviceCodePolling.value = false
            appStore.showError(t('admin.accounts.oauth.openai.deviceCodeTimeout'))
            return
          }
          await new Promise((resolve) => setTimeout(resolve, intervalMs))
          continue
        }
        openaiDeviceCodePolling.value = false
        await createOpenAIAccountFromTokenInfo(result as OpenAITokenInfo)
        return
      }
    }

    // OpenAI 手动 RT 批量验证和创建
    // OpenAI Mobile RT client_id
    const OPENAI_MOBILE_RT_CLIENT_ID = 'app_LlGpXReQgckcGGUo2JrYvtJK'

    const buildOpenAICodexImportCredentialExtras = (includeCLI = false): Record<string, unknown> | null => {
      const credentials: Record<string, unknown> = {}

      if (includeCLI && codexCLIDraftTouched.value && codexCLICreateSettings.value) {
        try {
          const codexCLI = codexCLICreateSettings.value.prepareCreate()
          if (codexCLI) credentials.codex_cli = codexCLI
        } catch (error) {
          appStore.showError(error instanceof Error ? error.message : t('codexCli.account.runtimeUnavailable'))
          return null
        }
      }
        applyOpenAIAccountUserAgent(credentials)
      if (!isOpenAIModelRestrictionDisabled.value) {
        const modelMapping = buildModelMappingObject(modelRestrictionMode.value, allowedModels.value, modelMappings.value)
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
        oauthClient.error.value = t('admin.accounts.oauth.openai.codexSessionEmpty')
        return
      }
      if (currentOAuthInputMethod() === 'agent_identity' && !isAgentIdentityImportContent(trimmed)) {
        oauthClient.error.value = t('admin.accounts.oauth.openai.agentIdentityInvalid')
        return
      }

      const credentialExtras = buildOpenAICodexImportCredentialExtras(!isAgentIdentityImportContent(trimmed))
      if (credentialExtras === null) {
        return
      }

      oauthClient.loading.value = true
      oauthClient.error.value = ''

      try {
        const extra = buildOpenAICodexImportExtra()
        const result = await adminAPI.accounts.importCodexSession({
          content: trimmed,
          name: form.name,
          notes: form.notes || null,
          proxy_id: form.proxy_id,
          concurrency: resolvedConcurrency.value,
          load_factor: resolvedLoadFactor.value ?? undefined,
          priority: resolvedPriority.value,
          rate_multiplier: resolvedRateMultiplier.value,
          group_ids: form.group_ids,
          expires_at: form.expires_at,
          auto_pause_on_expired: autoPauseOnExpired.value,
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
          appStore.showSuccess(t('admin.accounts.oauth.openai.codexSessionImportSuccess', params))
          emit('created')
          handleClose()
          return
        }

        const errorText = formatCodexImportMessages(result.errors)
        const warningText = formatCodexImportMessages(result.warnings)
        oauthClient.error.value = [errorText, warningText].filter(Boolean).join('\n')

        if (result.failed === 0) {
          appStore.showWarning(t('admin.accounts.oauth.openai.codexSessionImportSuccess', params))
          return
        }

        if (successCount > 0) {
          appStore.showWarning(t('admin.accounts.oauth.openai.codexSessionImportPartial', params))
          emit('created')
          return
        }

        appStore.showError(t('admin.accounts.oauth.openai.codexSessionImportFailed'))
      } catch (error: any) {
        oauthClient.error.value =
          error.response?.data?.detail ||
          error.response?.data?.message ||
          error.message ||
          t('admin.accounts.oauth.openai.codexSessionImportFailed')
        appStore.showError(oauthClient.error.value)
      } finally {
        oauthClient.loading.value = false
      }
    }

    const handleOpenAIImportCodexPAT = async (accessToken: string) => {
      const oauthClient = openaiOAuth
      const trimmed = accessToken.trim()
      if (!trimmed) {
        oauthClient.error.value = t('admin.accounts.oauth.openai.codexPatEmpty')
        return
      }

      const credentialExtras = buildOpenAICodexImportCredentialExtras()
      if (credentialExtras === null) {
        return
      }

      oauthClient.loading.value = true
      oauthClient.error.value = ''

      try {
        const extra = buildOpenAICodexImportExtra()
        await adminAPI.accounts.createOpenAICodexPAT({
          access_token: trimmed,
          name: form.name,
          notes: form.notes || null,
          proxy_id: form.proxy_id,
          concurrency: resolvedConcurrency.value,
          load_factor: resolvedLoadFactor.value ?? undefined,
          priority: resolvedPriority.value,
          rate_multiplier: resolvedRateMultiplier.value,
          group_ids: form.group_ids,
          expires_at: form.expires_at,
          auto_pause_on_expired: autoPauseOnExpired.value,
          credential_extras: Object.keys(credentialExtras).length > 0 ? credentialExtras : undefined,
          extra: withUpstreamRequestIdHeader(extra)
        })

        appStore.showSuccess(t('admin.accounts.accountCreated'))
        emit('created')
        handleClose()
      } catch (error: any) {
        oauthClient.error.value =
          error.response?.data?.detail ||
          error.response?.data?.message ||
          error.message ||
          t('admin.accounts.oauth.openai.codexPatImportFailed')
        appStore.showError(oauthClient.error.value)
      } finally {
        oauthClient.loading.value = false
      }
    }

    // OpenAI RT 批量验证和创建（共享逻辑）
    const handleOpenAIBatchRT = async (refreshTokenInput: string, clientId?: string) => {
      const run = ++oauthFlowGeneration
      const oauthClient = openaiOAuth
      if (!refreshTokenInput.trim()) return

      const refreshTokens = refreshTokenInput
        .split('\n')
        .map((rt) => rt.trim())
        .filter((rt) => rt)

      if (refreshTokens.length === 0) {
        oauthClient.error.value = t('admin.accounts.oauth.openai.pleaseEnterRefreshToken')
        return
      }

      oauthClient.loading.value = true
      oauthClient.error.value = ''

      let successCount = 0
      let failedCount = 0
      const errors: string[] = []
      const shouldCreateOpenAI = form.platform === 'openai'

      try {
        for (let i = 0; i < refreshTokens.length; i++) {
          try {
            const tokenInfo = await oauthClient.validateRefreshToken(
              refreshTokens[i],
              form.proxy_id,
              clientId
            )
            if (run !== oauthFlowGeneration) return
            if (!tokenInfo) {
              failedCount++
              errors.push(`#${i + 1}: ${oauthClient.error.value || 'Validation failed'}`)
              oauthClient.error.value = ''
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
            if (shouldCreateOpenAI && !isOpenAIModelRestrictionDisabled.value) {
              const modelMapping = buildModelMappingObject(modelRestrictionMode.value, allowedModels.value, modelMappings.value)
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
            const baseName = form.name || tokenInfo.email || 'OpenAI OAuth Account'
            const accountName = refreshTokens.length > 1 ? `${baseName} #${i + 1}` : baseName

            if (shouldCreateOpenAI) {
              await createAccountWithOutboundIdentity({
                name: accountName,
                notes: form.notes,
                platform: 'openai',
                type: 'oauth',
                credentials,
                extra: withUpstreamRequestIdHeader(extra),
                proxy_id: form.proxy_id,
                concurrency: resolvedConcurrency.value,
                load_factor: resolvedLoadFactor.value ?? undefined,
                priority: resolvedPriority.value,
                rate_multiplier: resolvedRateMultiplier.value,
                group_ids: form.group_ids,
                expires_at: form.expires_at,
                auto_pause_on_expired: autoPauseOnExpired.value
              })
            }

            if (run !== oauthFlowGeneration) return
            successCount++
          } catch (error: any) {
            if (run !== oauthFlowGeneration) return
            failedCount++
            const errMsg = error.response?.data?.detail || error.message || 'Unknown error'
            errors.push(`#${i + 1}: ${errMsg}`)
          }
        }

        // Show results
        if (successCount > 0 && failedCount === 0) {
          appStore.showSuccess(
            refreshTokens.length > 1
              ? t('admin.accounts.oauth.batchSuccess', { count: successCount })
              : t('admin.accounts.accountCreated')
          )
          emit('created')
          handleClose()
        } else if (successCount > 0 && failedCount > 0) {
          appStore.showWarning(
            t('admin.accounts.oauth.batchPartialSuccess', { success: successCount, failed: failedCount })
          )
          oauthClient.error.value = errors.join('\n')
          emit('created')
        } else {
          oauthClient.error.value = errors.join('\n')
          appStore.showError(t('admin.accounts.oauth.batchFailed'))
        }
      } finally {
        if (run === oauthFlowGeneration) oauthClient.loading.value = false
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
        antigravityOAuth.error.value = t('admin.accounts.oauth.antigravity.pleaseEnterRefreshToken')
        return
      }

      antigravityOAuth.loading.value = true
      antigravityOAuth.error.value = ''

      let successCount = 0
      let failedCount = 0
      const errors: string[] = []

      try {
        for (let i = 0; i < refreshTokens.length; i++) {
          try {
            const tokenInfo = await antigravityOAuth.validateRefreshToken(
              refreshTokens[i],
              form.proxy_id
            )
            if (!tokenInfo) {
              failedCount++
              errors.push(`#${i + 1}: ${antigravityOAuth.error.value || 'Validation failed'}`)
              antigravityOAuth.error.value = ''
              continue
            }

            const credentials = antigravityOAuth.buildCredentials(tokenInfo, refreshTokens[i])
            applyAntigravityProjectID(credentials, antigravityProjectId.value, 'create')

            // Generate account name with index for batch
            const accountName = refreshTokens.length > 1 ? `${form.name} #${i + 1}` : form.name

            // Note: Antigravity doesn't have buildExtraInfo, so we pass empty extra or rely on credentials
            const createPayload = withAntigravityConfirmFlag({
              name: accountName,
              notes: form.notes,
              platform: 'antigravity',
              type: 'oauth',
              credentials,
              extra: {},
              proxy_id: form.proxy_id,
              concurrency: resolvedConcurrency.value,
              load_factor: resolvedLoadFactor.value ?? undefined,
              priority: resolvedPriority.value,
              rate_multiplier: resolvedRateMultiplier.value,
              group_ids: form.group_ids,
              expires_at: form.expires_at,
              auto_pause_on_expired: autoPauseOnExpired.value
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
          appStore.showSuccess(
            refreshTokens.length > 1
              ? t('admin.accounts.oauth.batchSuccess', { count: successCount })
              : t('admin.accounts.accountCreated')
          )
          emit('created')
          handleClose()
        } else if (successCount > 0 && failedCount > 0) {
          appStore.showWarning(
            t('admin.accounts.oauth.batchPartialSuccess', { success: successCount, failed: failedCount })
          )
          antigravityOAuth.error.value = errors.join('\n')
          emit('created')
        } else {
          antigravityOAuth.error.value = errors.join('\n')
          appStore.showError(t('admin.accounts.oauth.batchFailed'))
        }
      } finally {
        antigravityOAuth.loading.value = false
      }
    }

    // Gemini OAuth 授权码兑换
    const handleGeminiExchange = async (authCode: string) => {
      if (!authCode.trim() || !geminiOAuth.sessionId.value) return

      geminiOAuth.loading.value = true
      geminiOAuth.error.value = ''

      try {
        const stateFromInput = oauthFlowRef.value?.oauthState || ''
        const stateToUse = stateFromInput || geminiOAuth.state.value
        if (!stateToUse) {
          geminiOAuth.error.value = t('admin.accounts.oauth.authFailed')
          appStore.showError(geminiOAuth.error.value)
          return
        }

        const tokenInfo = await geminiOAuth.exchangeAuthCode({
          code: authCode.trim(),
          sessionId: geminiOAuth.sessionId.value,
          state: stateToUse,
          proxyId: form.proxy_id,
          oauthType: geminiOAuthType.value,
          tierId: geminiSelectedTier.value
        })
        if (!tokenInfo) return

        const credentials = geminiOAuth.buildCredentials(tokenInfo)
        const extra = geminiOAuth.buildExtraInfo(tokenInfo)
        await createAccountAndFinish('gemini', 'oauth', credentials, extra)
      } catch (error: any) {
        geminiOAuth.error.value = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
        appStore.showError(geminiOAuth.error.value)
      } finally {
        geminiOAuth.loading.value = false
      }
    }

    // Antigravity OAuth 授权码兑换
    const handleAntigravityExchange = async (authCode: string) => {
      if (!authCode.trim() || !antigravityOAuth.sessionId.value) return

      antigravityOAuth.loading.value = true
      antigravityOAuth.error.value = ''

      try {
        const stateFromInput = oauthFlowRef.value?.oauthState || ''
        const stateToUse = stateFromInput || antigravityOAuth.state.value
        if (!stateToUse) {
          antigravityOAuth.error.value = t('admin.accounts.oauth.authFailed')
          appStore.showError(antigravityOAuth.error.value)
          return
        }

        const tokenInfo = await antigravityOAuth.exchangeAuthCode({
          code: authCode.trim(),
          sessionId: antigravityOAuth.sessionId.value,
          state: stateToUse,
          proxyId: form.proxy_id
        })
            if (!tokenInfo) return

            const credentials = antigravityOAuth.buildCredentials(tokenInfo)
            applyAntigravityProjectID(credentials, antigravityProjectId.value, 'create')
            applyInterceptWarmup(credentials, interceptWarmupRequests.value, 'create')
            // Antigravity 只使用映射模式
            const antigravityModelMapping = buildModelMappingObject(
                'mapping',
                [],
                antigravityModelMappings.value
            )
            if (antigravityModelMapping) {
                credentials.model_mapping = antigravityModelMapping
            }
            const extra = buildAntigravityExtra()
            await createAccountAndFinish('antigravity', 'oauth', credentials, extra)
      } catch (error: any) {
        antigravityOAuth.error.value = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
        appStore.showError(antigravityOAuth.error.value)
      } finally {
        antigravityOAuth.loading.value = false
      }
    }

    // Grok OAuth 授权码兑换
    const handleGrokExchange = async (authCode: string) => {
      const run = ++oauthFlowGeneration
      if (!authCode.trim() || !grokOAuth.sessionId.value) return
      if (!validateGrokOAuthUpstreamConfig()) return

      grokOAuth.loading.value = true
      grokOAuth.error.value = ''

      try {
        const stateFromInput = oauthFlowRef.value?.oauthState || ''
        const stateToUse = stateFromInput || grokOAuth.state.value
        if (!stateToUse) {
          grokOAuth.error.value = t('admin.accounts.oauth.authFailed')
          appStore.showError(grokOAuth.error.value)
          return
        }

        const tokenInfo = await grokOAuth.exchangeAuthCode({
          code: authCode.trim(),
          sessionId: grokOAuth.sessionId.value,
          state: stateToUse,
          proxyId: form.proxy_id
        })
        if (!tokenInfo || run !== oauthFlowGeneration) return

        const credentials = grokOAuth.buildCredentials(tokenInfo)
        applyGrokOAuthUpstreamConfig(credentials)
        const extra = grokOAuth.buildExtraInfo(tokenInfo)
        await createAccountAndFinish('grok', 'oauth', credentials, extra)
      } catch (error: any) {
        if (run !== oauthFlowGeneration) return
        grokOAuth.error.value = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
        appStore.showError(grokOAuth.error.value)
      } finally {
        if (run === oauthFlowGeneration) grokOAuth.loading.value = false
      }
    }

    // Anthropic OAuth 授权码兑换
    const handleAnthropicExchange = async (authCode: string) => {
      if (!authCode.trim() || !oauth.sessionId.value) return

      oauth.loading.value = true
      oauth.error.value = ''

      try {
        const proxyConfig = form.proxy_id ? { proxy_id: form.proxy_id } : {}
        const endpoint =
          addMethod.value === 'oauth'
            ? '/admin/accounts/exchange-code'
            : '/admin/accounts/exchange-setup-token-code'

        const tokenInfo = await adminAPI.accounts.exchangeCode(endpoint, {
          session_id: oauth.sessionId.value,
          code: authCode.trim(),
          ...proxyConfig
        })

        // Build extra with quota control settings
        const baseExtra = oauth.buildExtraInfo(tokenInfo) || {}
        const extra: Record<string, unknown> = { ...baseExtra }

        // Add window cost limit settings
        if (windowCostEnabled.value && windowCostLimit.value != null && windowCostLimit.value > 0) {
          extra.window_cost_limit = windowCostLimit.value
          extra.window_cost_sticky_reserve = windowCostStickyReserve.value ?? 10
        }

        // Add session limit settings
        if (sessionLimitEnabled.value && maxSessions.value != null && maxSessions.value > 0) {
          extra.max_sessions = maxSessions.value
          extra.session_idle_timeout_minutes = sessionIdleTimeout.value ?? 5
        }

        // Add RPM limit settings
        if (rpmLimitEnabled.value) {
          const DEFAULT_BASE_RPM = 15
          extra.base_rpm = (baseRpm.value != null && baseRpm.value > 0)
            ? baseRpm.value
            : DEFAULT_BASE_RPM
          extra.rpm_strategy = rpmStrategy.value
          if (rpmStickyBuffer.value != null && rpmStickyBuffer.value > 0) {
            extra.rpm_sticky_buffer = rpmStickyBuffer.value
          }
        }

        // UMQ mode（独立于 RPM）
        if (userMsgQueueMode.value) {
          extra.user_msg_queue_mode = userMsgQueueMode.value
        }

        // Add TLS fingerprint settings
        if (tlsFingerprintEnabled.value) {
          extra.enable_tls_fingerprint = true
          if (tlsFingerprintProfileId.value) {
            extra.tls_fingerprint_profile_id = tlsFingerprintProfileId.value
          }
        } else if (isCodexTLSPlatform(form.platform, form.type)) {
          // OpenAI 账号默认开启官方 Codex CLI 兼容握手，关闭时必须显式写入 false，
          // 否则后端会回落到平台默认值。
          extra.enable_tls_fingerprint = false
        }

        // task 专用账号不参与普通 Responses/WS 调度。
        if (codexCLITaskOnlyEnabled.value) {
          extra.codex_cli_task_only = true
        }

        // Add session ID masking settings
        if (sessionIdMaskingEnabled.value) {
          extra.session_id_masking_enabled = true
        }

        // Add cache TTL override settings
        if (cacheTTLOverrideEnabled.value) {
          extra.cache_ttl_override_enabled = true
          extra.cache_ttl_override_target = cacheTTLOverrideTarget.value
        }

        // Add custom base URL settings
        if (customBaseUrlEnabled.value && customBaseUrl.value.trim()) {
          extra.custom_base_url_enabled = true
          extra.custom_base_url = customBaseUrl.value.trim()
        }

        const credentials: Record<string, unknown> = { ...tokenInfo }
        applyInterceptWarmup(credentials, interceptWarmupRequests.value, 'create')
        await createAccountAndFinish(form.platform, addMethod.value as AccountType, credentials, extra)
      } catch (error: any) {
        oauth.error.value = error.response?.data?.detail || t('admin.accounts.oauth.authFailed')
        appStore.showError(oauth.error.value)
      } finally {
        oauth.loading.value = false
      }
    }

    // 主入口：根据平台路由到对应处理函数
    const handleExchangeCode = async () => {
      const authCode = oauthFlowRef.value?.authCode || ''

      switch (form.platform) {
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
      oauth.loading.value = true
      oauth.error.value = ''

      try {
        const proxyConfig = form.proxy_id ? { proxy_id: form.proxy_id } : {}
        const keys = oauth.parseSessionKeys(sessionKey)

        if (keys.length === 0) {
          oauth.error.value = t('admin.accounts.oauth.pleaseEnterSessionKey')
          return
        }

        const tempUnschedPayload = tempUnschedEnabled.value
          ? buildTempUnschedRules(tempUnschedRules.value)
          : []
        if (tempUnschedEnabled.value && tempUnschedPayload.length === 0) {
          appStore.showError(t('admin.accounts.tempUnschedulable.rulesInvalid'))
          return
        }

        const endpoint =
          addMethod.value === 'oauth'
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
            if (windowCostEnabled.value && windowCostLimit.value != null && windowCostLimit.value > 0) {
              extra.window_cost_limit = windowCostLimit.value
              extra.window_cost_sticky_reserve = windowCostStickyReserve.value ?? 10
            }

            // Add session limit settings
            if (sessionLimitEnabled.value && maxSessions.value != null && maxSessions.value > 0) {
              extra.max_sessions = maxSessions.value
              extra.session_idle_timeout_minutes = sessionIdleTimeout.value ?? 5
            }

            // Add RPM limit settings
            if (rpmLimitEnabled.value) {
              const DEFAULT_BASE_RPM = 15
              extra.base_rpm = (baseRpm.value != null && baseRpm.value > 0)
                ? baseRpm.value
                : DEFAULT_BASE_RPM
              extra.rpm_strategy = rpmStrategy.value
              if (rpmStickyBuffer.value != null && rpmStickyBuffer.value > 0) {
                extra.rpm_sticky_buffer = rpmStickyBuffer.value
              }
            }

            // UMQ mode（独立于 RPM）
            if (userMsgQueueMode.value) {
              extra.user_msg_queue_mode = userMsgQueueMode.value
            }

            // Add TLS fingerprint settings
            if (tlsFingerprintEnabled.value) {
              extra.enable_tls_fingerprint = true
              if (tlsFingerprintProfileId.value) {
                extra.tls_fingerprint_profile_id = tlsFingerprintProfileId.value
              }
            } else if (isCodexTLSPlatform(form.platform, form.type)) {
              // OpenAI 账号默认开启官方 Codex CLI 兼容握手，关闭时必须显式写入 false。
              extra.enable_tls_fingerprint = false
            }

            // task 专用账号不参与普通 Responses/WS 调度。
            if (codexCLITaskOnlyEnabled.value) {
              extra.codex_cli_task_only = true
            }

            // Add session ID masking settings
            if (sessionIdMaskingEnabled.value) {
              extra.session_id_masking_enabled = true
            }

            // Add cache TTL override settings
            if (cacheTTLOverrideEnabled.value) {
              extra.cache_ttl_override_enabled = true
              extra.cache_ttl_override_target = cacheTTLOverrideTarget.value
            }

            // Add custom base URL settings
            if (customBaseUrlEnabled.value && customBaseUrl.value.trim()) {
              extra.custom_base_url_enabled = true
              extra.custom_base_url = customBaseUrl.value.trim()
            }

            const accountName = keys.length > 1 ? `${form.name} #${i + 1}` : form.name

            const credentials: Record<string, unknown> = { ...tokenInfo }
            applyInterceptWarmup(credentials, interceptWarmupRequests.value, 'create')
            if (tempUnschedEnabled.value) {
              credentials.temp_unschedulable_enabled = true
              credentials.temp_unschedulable_rules = tempUnschedPayload
            }

            await createAccountWithOutboundIdentity({
              name: accountName,
              notes: form.notes,
              platform: form.platform,
              type: addMethod.value, // Use addMethod as type: 'oauth' or 'setup-token'
              credentials,
              extra: withUpstreamRequestIdHeader(extra),
              proxy_id: form.proxy_id,
              concurrency: resolvedConcurrency.value,
              load_factor: resolvedLoadFactor.value ?? undefined,
              priority: resolvedPriority.value,
              rate_multiplier: resolvedRateMultiplier.value,
              group_ids: form.group_ids,
              expires_at: form.expires_at,
              auto_pause_on_expired: autoPauseOnExpired.value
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
          appStore.showSuccess(t('admin.accounts.oauth.successCreated', { count: successCount }))
          if (failedCount === 0) {
            emit('created')
            handleClose()
          } else {
            emit('created')
          }
        }

        if (failedCount > 0) {
          oauth.error.value = errors.join('\n')
        }
      } catch (error: any) {
        oauth.error.value = error.response?.data?.detail || t('admin.accounts.oauth.cookieAuthFailed')
      } finally {
        oauth.loading.value = false
      }
    }

    return { t, handleClose, goBackToBasicInfo, handleExchangeCode, handleSubmit, vertexServiceAccountJson, mixedChannelWarningDetails, mixedChannelWarningAction, buildOpenAIExtra, buildAnthropicExtra, buildAntigravityExtra, withUpstreamRequestIdHeader, parsePoolModeRetryStatusCodes, normalizePoolModeRetryCount, buildTempUnschedRules, applyTempUnschedConfig, applyVertexServiceAccountJson, validateGrokOAuthUpstreamConfig, applyGrokOAuthUpstreamConfig, openMixedChannelDialog, buildMixedChannelDetails, needsMixedChannelCheck, geminiSelectedTier, tlsFingerprintProfiles, doCreateAccount, antigravityMixedChannelConfirmed, handleGeminiExchange, handleAntigravityExchange, handleGrokExchange, handleAnthropicExchange, handleOpenAIExchange, handleGrokValidateRT, handleOpenAIBatchRT, handleAntigravityValidateRT, oauth, openaiOAuth, geminiOAuth, antigravityOAuth, grokOAuth, form, resolvedConcurrency, resolvedLoadFactor, resolvedPriority, resolvedRateMultiplier, selectTypeSafePlatform, selectCNPlatform, selectOpenCodeGoPlatform, selectGenericMultiProtocolPlatform, selectOllamaCloudPlatform, handleZhipuLinkCreated, geminiHelpLinks, handleSelectGeminiOAuthType, handleVertexServiceAccountFile, handleVertexServiceAccountDrop, getAntigravityModelMappingKey, removeAntigravityModelMapping, addAntigravityModelMapping, addAntigravityPresetMapping, onCnPresetSelect, currentOpenCodeOrCNMode, getModelMappingKey, removeModelMapping, addModelMapping, addPresetMapping, MAX_POOL_MODE_RETRY_COUNT, DEFAULT_POOL_MODE_RETRY_COUNT, DEFAULT_POOL_MODE_RETRY_STATUS_CODES, toggleErrorCode, addCustomErrorCode, removeErrorCode, bedrockRegionOptions, quotaNotifyGlobalEnabled, quotaNotifyState, addTempUnschedRule, getTempUnschedRuleKey, moveTempUnschedRule, removeTempUnschedRule, browserTimeZone, toggleOpenAILongContextBilling, getOpenAICompactModelMappingKey, removeOpenAICompactModelMapping, addOpenAICompactModelMapping, toggleOpenAIEndpointCapability, handleGenerateUrl, handleStartOpenAIDeviceCode, handleCookieAuth, handleValidateRefreshToken, handleOpenAIValidateMobileRT, handleValidateSessionToken, handleOpenAIImportCodexSession, handleOpenAIImportCodexPAT, handleGrokImportSSO, handleGrokAuthorizePassword, geminiQuotaDocs, handleMixedChannelConfirm, handleMixedChannelCancel, oauthAuthCodeVersion, submitting, isOAuthFlow, step, canExchangeCode, currentOAuthLoading, isManualInputMethod, oauthStepTitle, openaiAccountUserAgent, outboundIdentitySelection, isGrokSSOInputMethod, extraMultiProtocolPlatforms, accountCategory, openCodeAccountMode, cnAccentActiveClass, cnAccentIconClass, isOpenCodeGoPlatform, ollamaAccountMode, ollamaMonthlyCreditUsdInput, genericAccountModes, accountMode, isGenericMultiProtocolPlatform, isCNPlatform, cnProtocolOptions, apiProtocol, isMultiProtocolPlatform, zhipuOrganization, zhipuProject, modelRestrictionMode, allowedModels, modelMappings, stepFunOAuthSession, showGeminiHelpDialog, apiKeyBaseUrl, geminiOAuthType, showAdvancedOAuth, geminiAIStudioOAuthEnabled, geminiTierGoogleOne, geminiTierGcp, geminiTierAIStudio, antigravityAccountType, antigravityProjectId, upstreamBaseUrl, upstreamApiKey, vertexAuthMode, vertexApiKey, vertexProjectId, vertexLocation, vertexUsesApiKey, vertexServiceAccountFileInput, vertexServiceAccountDragActive, vertexClientEmail, antigravityModelMappings, antigravityPresetMappings, addMethod, apiKeyBaseUrlPlaceholder, baseUrlHint, cnPresetPlatform, cnPresetMode, cnAdaptiveProtocolOptions, adaptiveBaseUrls, openCodeGoProtocolRules, routesByModel, apiKeyValuePlaceholder, apiKeyValue, apiKeyHint, stepFunUsageQuery, isOpenAIModelRestrictionDisabled, syncPreviewCredentials, upstreamModelsPreviewed, presetMappings, poolModeEnabled, poolModeRetryCount, poolModeRetryStatusCodesInput, explicitCacheUpstreamEnabled, explicitCacheUpstreamMaxTTL, customErrorCodesEnabled, selectedErrorCodes, customErrorCodeInput, headerOverrideEnabled, headerOverrideRows, headerOverrideAllowVariables, bedrockAuthMode, bedrockAccessKeyId, bedrockSecretAccessKey, bedrockSessionToken, bedrockApiKeyValue, bedrockRegion, bedrockForceGlobal, bedrockPresets, editQuotaLimit, editQuotaDailyLimit, editQuotaWeeklyLimit, editDailyResetMode, editDailyResetHour, editWeeklyResetMode, editWeeklyResetDay, editWeeklyResetHour, editResetTimezone, grokOAuthCustomBaseUrlEnabled, grokOAuthBaseUrl, tempUnschedEnabled, tempUnschedPresets, tempUnschedRules, tempUnschedScopeOptions, interceptWarmupRequests, windowCostEnabled, windowCostLimit, windowCostStickyReserve, sessionLimitEnabled, maxSessions, sessionIdleTimeout, rpmLimitEnabled, baseRpm, rpmStrategy, rpmStickyBuffer, umqModeOptions, userMsgQueueMode, sessionIdMaskingEnabled, cacheTTLOverrideEnabled, cacheTTLOverrideTarget, customBaseUrlEnabled, customBaseUrl, tlsFingerprintEnabled, tlsFingerprintLoadFailed, tlsFingerprintProfileOptions, tlsFingerprintProfileId, tlsFingerprintEligible, upstreamRequestIdHeader, expiresAtInput, openaiPassthroughEnabled, openaiPassthroughModelFilterEnabled, codexCLICreateSettings, codexCLIConfigTOML, codexCLIDraftTouched, oauthFlowRef, currentOAuthInputMethod, oauthInputMethod, openaiOAuthSessionSharingEnabled, openaiFlattenNamespacesEnabled, codexCLIBridgeEnabled, codexCLITaskOnlyEnabled, openAIWSModeHintKey, openAIWSModeOptions, openaiResponsesWebSocketV2Mode, anthropicPassthroughEnabled, anthropicAPIKeyAuthScheme, webSearchEmulationMode, webSearchGlobalEnabled, openAILongContextBillingEnabled, hideAccountLongContextBilling, ignoreDefaultTierDowngrade, openAIIgnoreDefaultServiceTierDowngradeEnabled, codexCLIOnlyEnabled, codexFingerprintModeOptions, codexFingerprintMode, codexTimezoneOptions, codexEnvironmentTimezone, codexEgressCountryOptions, codexEgressCountry, openAICompactModeOptions, openAICompactMode, openAICompactModelMappings, openAIResponsesModeOptions, openAITextGenerationCapabilityEnabled, openAIResponsesMode, openAIImagesUrlToB64JsonEnabled, openAIEndpointCapabilityOptions, openAIEndpointCapabilities, openAIImageGenerationEnabled, openAIImageSizeTiers, autoPauseOnExpired, mixedScheduling, allowOverages, currentAuthUrl, currentSessionId, currentOAuthError, openaiDeviceCode, openaiDeviceCodePolling, showMixedChannelWarning, mixedChannelWarningMessageText }
  }, props)
  const { t, handleClose, goBackToBasicInfo, handleExchangeCode, handleSubmit, form, resolvedConcurrency, resolvedPriority, selectTypeSafePlatform, selectCNPlatform, selectOpenCodeGoPlatform, selectGenericMultiProtocolPlatform, selectOllamaCloudPlatform, handleZhipuLinkCreated, geminiHelpLinks, handleSelectGeminiOAuthType, handleVertexServiceAccountFile, handleVertexServiceAccountDrop, getAntigravityModelMappingKey, removeAntigravityModelMapping, addAntigravityModelMapping, addAntigravityPresetMapping, onCnPresetSelect, currentOpenCodeOrCNMode, getModelMappingKey, removeModelMapping, addModelMapping, addPresetMapping, MAX_POOL_MODE_RETRY_COUNT, DEFAULT_POOL_MODE_RETRY_COUNT, DEFAULT_POOL_MODE_RETRY_STATUS_CODES, toggleErrorCode, addCustomErrorCode, removeErrorCode, bedrockRegionOptions, quotaNotifyGlobalEnabled, quotaNotifyState, addTempUnschedRule, getTempUnschedRuleKey, moveTempUnschedRule, removeTempUnschedRule, browserTimeZone, toggleOpenAILongContextBilling, getOpenAICompactModelMappingKey, removeOpenAICompactModelMapping, addOpenAICompactModelMapping, toggleOpenAIEndpointCapability, handleGenerateUrl, handleStartOpenAIDeviceCode, handleCookieAuth, handleValidateRefreshToken, handleOpenAIValidateMobileRT, handleValidateSessionToken, handleOpenAIImportCodexSession, handleOpenAIImportCodexPAT, handleGrokImportSSO, handleGrokAuthorizePassword, geminiQuotaDocs, handleMixedChannelConfirm, handleMixedChannelCancel, oauthAuthCodeVersion, submitting, isOAuthFlow, step, canExchangeCode, currentOAuthLoading, isManualInputMethod, oauthStepTitle, openaiAccountUserAgent, outboundIdentitySelection, isGrokSSOInputMethod, extraMultiProtocolPlatforms, accountCategory, openCodeAccountMode, cnAccentActiveClass, cnAccentIconClass, isOpenCodeGoPlatform, ollamaAccountMode, ollamaMonthlyCreditUsdInput, genericAccountModes, accountMode, isGenericMultiProtocolPlatform, isCNPlatform, cnProtocolOptions, apiProtocol, isMultiProtocolPlatform, zhipuOrganization, zhipuProject, modelRestrictionMode, allowedModels, modelMappings, stepFunOAuthSession, showGeminiHelpDialog, apiKeyBaseUrl, geminiOAuthType, showAdvancedOAuth, geminiAIStudioOAuthEnabled, geminiTierGoogleOne, geminiTierGcp, geminiTierAIStudio, antigravityAccountType, antigravityProjectId, upstreamBaseUrl, upstreamApiKey, vertexAuthMode, vertexApiKey, vertexProjectId, vertexLocation, vertexUsesApiKey, vertexServiceAccountFileInput, vertexServiceAccountDragActive, vertexClientEmail, antigravityModelMappings, antigravityPresetMappings, addMethod, apiKeyBaseUrlPlaceholder, baseUrlHint, cnPresetPlatform, cnPresetMode, cnAdaptiveProtocolOptions, adaptiveBaseUrls, openCodeGoProtocolRules, routesByModel, apiKeyValuePlaceholder, apiKeyValue, apiKeyHint, stepFunUsageQuery, isOpenAIModelRestrictionDisabled, syncPreviewCredentials, upstreamModelsPreviewed, presetMappings, poolModeEnabled, poolModeRetryCount, poolModeRetryStatusCodesInput, explicitCacheUpstreamEnabled, explicitCacheUpstreamMaxTTL, customErrorCodesEnabled, selectedErrorCodes, customErrorCodeInput, headerOverrideEnabled, headerOverrideRows, headerOverrideAllowVariables, bedrockAuthMode, bedrockAccessKeyId, bedrockSecretAccessKey, bedrockSessionToken, bedrockApiKeyValue, bedrockRegion, bedrockForceGlobal, bedrockPresets, editQuotaLimit, editQuotaDailyLimit, editQuotaWeeklyLimit, editDailyResetMode, editDailyResetHour, editWeeklyResetMode, editWeeklyResetDay, editWeeklyResetHour, editResetTimezone, grokOAuthCustomBaseUrlEnabled, grokOAuthBaseUrl, tempUnschedEnabled, tempUnschedPresets, tempUnschedRules, tempUnschedScopeOptions, interceptWarmupRequests, windowCostEnabled, windowCostLimit, windowCostStickyReserve, sessionLimitEnabled, maxSessions, sessionIdleTimeout, rpmLimitEnabled, baseRpm, rpmStrategy, rpmStickyBuffer, umqModeOptions, userMsgQueueMode, sessionIdMaskingEnabled, cacheTTLOverrideEnabled, cacheTTLOverrideTarget, customBaseUrlEnabled, customBaseUrl, tlsFingerprintEnabled, tlsFingerprintLoadFailed, tlsFingerprintProfileOptions, tlsFingerprintProfileId, tlsFingerprintEligible, upstreamRequestIdHeader, expiresAtInput, openaiPassthroughEnabled, openaiPassthroughModelFilterEnabled, codexCLICreateSettings, codexCLIConfigTOML, codexCLIDraftTouched, oauthFlowRef, currentOAuthInputMethod, oauthInputMethod, openaiOAuthSessionSharingEnabled, openaiFlattenNamespacesEnabled, codexCLIBridgeEnabled, codexCLITaskOnlyEnabled, openAIWSModeHintKey, openAIWSModeOptions, openaiResponsesWebSocketV2Mode, anthropicPassthroughEnabled, anthropicAPIKeyAuthScheme, webSearchEmulationMode, webSearchGlobalEnabled, openAILongContextBillingEnabled, hideAccountLongContextBilling, ignoreDefaultTierDowngrade, openAIIgnoreDefaultServiceTierDowngradeEnabled, codexCLIOnlyEnabled, codexFingerprintModeOptions, codexFingerprintMode, codexTimezoneOptions, codexEnvironmentTimezone, codexEgressCountryOptions, codexEgressCountry, openAICompactModeOptions, openAICompactMode, openAICompactModelMappings, openAIResponsesModeOptions, openAITextGenerationCapabilityEnabled, openAIResponsesMode, openAIImagesUrlToB64JsonEnabled, openAIEndpointCapabilityOptions, openAIEndpointCapabilities, openAIImageGenerationEnabled, openAIImageSizeTiers, autoPauseOnExpired, mixedScheduling, allowOverages, currentAuthUrl, currentSessionId, currentOAuthError, openaiDeviceCode, openaiDeviceCodePolling, showMixedChannelWarning, mixedChannelWarningMessageText } = $s
  return (
    <>
      <BaseDialog open={props.show}
              title={t('admin.accounts.createAccount')}
              width="wide"
              onClose={handleClose}
              footer={<Fragment>{step.value === 1 ? <div className="flex justify-end gap-3">
                    <button className="btn btn-secondary" onClick={handleClose} type="button">{t('common.cancel')}</button>
                    <button className="btn btn-primary"
                      type="submit"
                      form="create-account-form"
                      disabled={submitting.value}
                      data-tour="account-form-submit">
                      {submitting.value ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75"
                            fill="currentColor"
                            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg> : null}
                      {isOAuthFlow.value
                    ? t('common.next')
                    : submitting.value
                      ? t('admin.accounts.creating')
                      : t('common.create')}
                    </button>
                  </div> : <div className="flex justify-between gap-3">
                    <button className="btn btn-secondary" type="button" onClick={goBackToBasicInfo}>{t('common.back')}</button>
                    {isManualInputMethod.value ? <button className="btn btn-primary" type="button" disabled={!canExchangeCode.value} onClick={handleExchangeCode}>
                        {currentOAuthLoading.value ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                            <path className="opacity-75"
                              fill="currentColor"
                              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                          </svg> : null}
                        {currentOAuthLoading.value
                    ? t('admin.accounts.oauth.verifying')
                    : t('admin.accounts.oauth.completeAuth')}
                      </button> : null}
                  </div>}</Fragment>}>
              {isOAuthFlow.value ? <div className="mb-6 flex items-center justify-center">
                  <div className="flex items-center space-x-4">
                    <div className="flex items-center">
                      <div className={cls([
                    'flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold',
                    step.value >= 1 ? 'bg-primary-500 text-white' : 'surface-inset text-gray-500'
                  ])}>{" 1 "}</div>
                      <span className="ml-2 text-sm font-medium surface-muted">{t('admin.accounts.oauth.authMethod')}</span>
                    </div>
                    <div className="h-0.5 w-8 bg-gray-300 dark:bg-dark-600"></div>
                    <div className="flex items-center">
                      <div className={cls([
                    'flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold',
                    step.value >= 2 ? 'bg-primary-500 text-white' : 'surface-inset text-gray-500'
                  ])}>{" 2 "}</div>
                      <span className="ml-2 text-sm font-medium surface-muted">{oauthStepTitle.value}</span>
                    </div>
                  </div>
                </div> : null}
              <form className="space-y-5"
                id="create-account-form"
                onSubmit={($event: any) => { $event.preventDefault(); handleSubmit() }}
                style={sty({ display: (step.value === 1) ? undefined : 'none' })}>
                <OutboundIdentityEditor platform={form.platform}
                  accountType={form.type}
                  codexUserAgent={openaiAccountUserAgent.value}
                  modelValue={outboundIdentitySelection.value}
                  onUpdateModelValue={(v: any) => { outboundIdentitySelection.value = v }} />
                <div>
                  <label className="input-label">{t('admin.accounts.accountName')}</label>
                  <input className="input"
                    type="text"
                    required={!isGrokSSOInputMethod.value}
                    placeholder={t('admin.accounts.enterAccountName')}
                    data-tour="account-form-name"
                    value={form.name ?? ''}
                    onChange={($event: any) => { form.name = $event.target.value }} />
                </div>
                <div>
                  <label className="input-label">{t('admin.accounts.notes')}</label>
                  <textarea className="input"
                    rows={3}
                    placeholder={t('admin.accounts.notesPlaceholder')}
                    value={form.notes ?? ''}
                    onChange={($event: any) => { form.notes = $event.target.value }}></textarea>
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
                      onClick={() => form.platform = 'anthropic'}><Icon name="sparkles" size="sm" />{" Anthropic "}</button>
                    <button className={cls([
                    'flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-all',
                    form.platform === 'openai'
                      ? 'surface-inset text-green-600 shadow-sm dark:text-green-400'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                  ])}
                      type="button"
                      onClick={() => form.platform = 'openai'}>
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
                      onClick={() => form.platform = 'gemini'}>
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
                      onClick={() => form.platform = 'antigravity'}><Icon name="cloud" size="sm" />{" Antigravity "}</button>
                    <button className={cls([
                    'flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-all',
                    form.platform === 'grok'
                      ? 'surface-inset text-zinc-900 shadow-sm dark:text-zinc-100'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                  ])}
                      type="button"
                      onClick={() => form.platform = 'grok'}><PlatformIcon platform="grok" size="sm" />{" Grok "}</button>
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
                    {vFor(extraMultiProtocolPlatforms.value, (spec) => (<button className={cls([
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
                    accountCategory.value === 'oauth-based'
                      ? 'border-orange-500 bg-orange-50/[0.15] dark:bg-orange-900/20'
                      : 'border-[var(--surface-edge)] hover:border-orange-300 dark:hover:border-orange-700'
                  ])}
                        type="button"
                        onClick={() => accountCategory.value = 'oauth-based'}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory.value === 'oauth-based'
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
                    accountCategory.value === 'apikey'
                      ? 'border-purple-500 bg-purple-50/[0.15] dark:bg-purple-900/20'
                      : 'border-[var(--surface-edge)] hover:border-purple-300 dark:hover:border-purple-700'
                  ])}
                        type="button"
                        onClick={() => accountCategory.value = 'apikey'}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory.value === 'apikey'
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
                    accountCategory.value === 'bedrock'
                      ? 'border-amber-500 bg-amber-50/[0.15] dark:bg-amber-900/20'
                      : 'border-[var(--surface-edge)] hover:border-amber-300 dark:hover:border-amber-700'
                  ])}
                        type="button"
                        onClick={() => accountCategory.value = 'bedrock'}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory.value === 'bedrock'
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
                    accountCategory.value === 'service_account'
                      ? 'border-sky-500 bg-sky-50/[0.15] dark:bg-sky-900/20'
                      : 'border-[var(--surface-edge)] hover:border-sky-300 dark:hover:border-sky-700'
                  ])}
                        type="button"
                        onClick={() => accountCategory.value = 'service_account'}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory.value === 'service_account'
                        ? 'bg-sky-500 text-white'
                        : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="cloud" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.vertexLabel')}</span>
                          <span className="text-xs surface-muted">{t('admin.accounts.vertexDesc')}</span>
                        </div>
                      </button>
                    </div>
                    {accountCategory.value === 'service_account' ? <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50/[0.15] px-3 py-2 text-xs text-sky-800 dark:border-sky-800/40 dark:bg-sky-900/20 dark:text-sky-200"><p>{t('admin.accounts.vertexAnthropicHint')}</p></div> : null}
                  </div> : null}
                {form.platform === 'openai' ? <div>
                    <label className="input-label">{t('admin.accounts.accountType')}</label>
                    <div className="mt-2 grid grid-cols-2 gap-3" data-tour="account-form-type">
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    accountCategory.value === 'oauth-based'
                      ? 'border-green-500 bg-green-50/[0.15] dark:bg-green-900/20'
                      : 'border-[var(--surface-edge)] hover:border-green-300 dark:hover:border-green-700'
                  ])}
                        type="button"
                        onClick={() => accountCategory.value = 'oauth-based'}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory.value === 'oauth-based'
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
                    accountCategory.value === 'apikey'
                      ? 'border-purple-500 bg-purple-50/[0.15] dark:bg-purple-900/20'
                      : 'border-[var(--surface-edge)] hover:border-purple-300 dark:hover:border-purple-700'
                  ])}
                        type="button"
                        onClick={() => accountCategory.value = 'apikey'}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory.value === 'apikey'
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
                    accountCategory.value === 'oauth-based'
                      ? 'border-zinc-800 bg-zinc-50 dark:bg-zinc-900/30'
                      : 'border-[var(--surface-edge)] hover:border-zinc-400 dark:hover:border-zinc-600'
                  ])}
                        type="button"
                        onClick={() => accountCategory.value = 'oauth-based'}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory.value === 'oauth-based'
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
                    accountCategory.value === 'apikey'
                      ? 'border-purple-500 bg-purple-50/[0.15] dark:bg-purple-900/20'
                      : 'border-[var(--surface-edge)] hover:border-purple-300 dark:hover:border-purple-700'
                  ])}
                        type="button"
                        data-testid="grok-account-type-api-key"
                        onClick={() => accountCategory.value = 'apikey'}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory.value === 'apikey'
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
                {isOpenCodeGoPlatform.value ? <div>
                    <label className="input-label">{t('admin.accounts.cnProviders.accountMode.title')}</label>
                    <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    openCodeAccountMode.value === 'zen'
                      ? cnAccentActiveClass.value
                      : 'border-[var(--surface-edge)] hover:border-gray-400 dark:hover:border-gray-600'
                  ])}
                        type="button"
                        onClick={() => openCodeAccountMode.value = 'zen'}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      openCodeAccountMode.value === 'zen' ? cnAccentIconClass.value : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="creditCard" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.opencodeGo.accountMode.zen')}</span>
                          <span className="text-xs surface-muted">{t('admin.accounts.opencodeGo.accountMode.zenDesc')}</span>
                        </div>
                      </button>
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    openCodeAccountMode.value === 'go'
                      ? cnAccentActiveClass.value
                      : 'border-[var(--surface-edge)] hover:border-gray-400 dark:hover:border-gray-600'
                  ])}
                        type="button"
                        onClick={() => openCodeAccountMode.value = 'go'}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      openCodeAccountMode.value === 'go' ? cnAccentIconClass.value : 'surface-inset text-gray-500 dark:text-gray-400'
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
                    ollamaAccountMode.value === 'ollama_legacy'
                      ? cnAccentActiveClass.value
                      : 'border-gray-200 hover:border-gray-400 dark:border-dark-600 dark:hover:border-gray-600'
                  ])}
                        type="button"
                        onClick={() => ollamaAccountMode.value = 'ollama_legacy'}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      ollamaAccountMode.value === 'ollama_legacy'
                        ? cnAccentIconClass.value
                        : 'bg-gray-100 text-gray-500 dark:bg-dark-600 dark:text-gray-400'
                    ])}><Icon name="bolt" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.ollamaCloud.accountMode.legacy')}</span>
                          <span className="text-xs text-gray-500 dark:text-gray-400">{t('admin.accounts.ollamaCloud.accountMode.legacyDesc')}</span>
                        </div>
                      </button>
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    ollamaAccountMode.value === 'ollama_credits'
                      ? cnAccentActiveClass.value
                      : 'border-gray-200 hover:border-gray-400 dark:border-dark-600 dark:hover:border-gray-600'
                  ])}
                        type="button"
                        onClick={() => ollamaAccountMode.value = 'ollama_credits'}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      ollamaAccountMode.value === 'ollama_credits'
                        ? cnAccentIconClass.value
                        : 'bg-gray-100 text-gray-500 dark:bg-dark-600 dark:text-gray-400'
                    ])}><Icon name="creditCard" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.ollamaCloud.accountMode.credits')}</span>
                          <span className="text-xs text-gray-500 dark:text-gray-400">{t('admin.accounts.ollamaCloud.accountMode.creditsDesc')}</span>
                        </div>
                      </button>
                    </div>
                    {ollamaAccountMode.value === 'ollama_credits' ? <div className="mt-3">
                        <label className="input-label">{t('admin.accounts.ollamaCloud.accountMode.monthlyCreditUsd')}</label>
                        <input className="input"
                          type="number"
                          min="0"
                          step="any"
                          placeholder={t('admin.accounts.ollamaCloud.accountMode.monthlyCreditUsdPlaceholder')}
                          data-testid="ollama-monthly-credit-usd"
                          value={ollamaMonthlyCreditUsdInput.value ?? ''}
                          onChange={($event: any) => { ollamaMonthlyCreditUsdInput.value = $event.target.value }} />
                        <div className="mt-2 flex gap-2">
                          <button className="rounded-md border border-gray-200 px-3 py-1 text-xs font-medium text-gray-600 transition-all hover:border-stone-400 hover:text-stone-600 dark:border-dark-600 dark:text-gray-400 dark:hover:border-stone-500 dark:hover:text-stone-300"
                            type="button"
                            data-testid="ollama-credit-preset-60"
                            onClick={() => ollamaMonthlyCreditUsdInput.value = '60'}>{" 60 "}</button>
                          <button className="rounded-md border border-gray-200 px-3 py-1 text-xs font-medium text-gray-600 transition-all hover:border-stone-400 hover:text-stone-600 dark:border-dark-600 dark:text-gray-400 dark:hover:border-stone-500 dark:hover:text-stone-300"
                            type="button"
                            data-testid="ollama-credit-preset-300"
                            onClick={() => ollamaMonthlyCreditUsdInput.value = '300'}>{" 300 "}</button>
                        </div>
                      </div> : null}
                  </div> : null}
                {isGenericMultiProtocolPlatform.value && genericAccountModes.value.length > 1 ? <div data-testid="generic-account-mode">
                    <label className="input-label">{t('admin.accounts.cnProviders.accountMode.title')}</label>
                    <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {vFor(genericAccountModes.value, (mode) => (<button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    accountMode.value === mode
                      ? cnAccentActiveClass.value
                      : 'border-[var(--surface-edge)] hover:border-gray-400 dark:hover:border-gray-600'
                  ])}
                          type="button"
                          onClick={() => accountMode.value = mode}
                          key={mode}>
                          <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountMode.value === mode ? cnAccentIconClass.value : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="creditCard" size="sm" /></div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">{providerModeLabel(mode, t)}</span>
                        </button>))}
                    </div>
                  </div> : null}
                {isCNPlatform.value && !isOpenCodeGoPlatform.value ? <div>
                    <label className="input-label">{t('admin.accounts.cnProviders.accountMode.title')}</label>
                    <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2" data-tour="account-form-mode">
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    accountMode.value === 'payg'
                      ? cnAccentActiveClass.value
                      : 'border-[var(--surface-edge)] hover:border-gray-400 dark:hover:border-gray-600'
                  ])}
                        type="button"
                        onClick={() => accountMode.value = 'payg'}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountMode.value === 'payg'
                        ? cnAccentIconClass.value
                        : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="creditCard" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.cnProviders.accountMode.payg')}</span>
                          <span className="text-xs surface-muted">{t('admin.accounts.cnProviders.accountMode.paygDesc')}</span>
                        </div>
                      </button>
                      {form.platform !== 'deepseek' ? <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    accountMode.value === 'coding'
                      ? cnAccentActiveClass.value
                      : 'border-[var(--surface-edge)] hover:border-gray-400 dark:hover:border-gray-600'
                  ])}
                          type="button"
                          onClick={() => accountMode.value = 'coding'}>
                          <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountMode.value === 'coding'
                        ? cnAccentIconClass.value
                        : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="bolt" size="sm" /></div>
                          <div>
                            <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.cnProviders.accountMode.coding')}</span>
                            <span className="text-xs surface-muted">{t('admin.accounts.cnProviders.accountMode.codingDesc')}</span>
                          </div>
                        </button> : null}
                    </div>
                  </div> : null}
                {isMultiProtocolPlatform.value ? <div className="mt-4">
                    <label className="input-label">{t('admin.accounts.cnProviders.apiProtocol.title')}</label>
                    <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
                      {vFor(cnProtocolOptions.value, (opt) => (<button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    apiProtocol.value === opt.value
                      ? cnAccentActiveClass.value
                      : 'border-[var(--surface-edge)] hover:border-gray-400 dark:hover:border-gray-600'
                  ])}
                          type="button"
                          onClick={() => apiProtocol.value = opt.value}
                          key={opt.value}>
                          <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      apiProtocol.value === opt.value
                        ? cnAccentIconClass.value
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
                {form.platform === 'zhipu' && accountMode.value === 'coding' ? <div className="mt-4">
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
                          value={zhipuOrganization.value ?? ''}
                          onChange={($event: any) => { zhipuOrganization.value = $event.target.value }} />
                      </div>
                      <div>
                        <label className="input-label">{t('admin.accounts.cnProviders.zhipuTeam.project')}</label>
                        <input className="input"
                          type="text"
                          placeholder={t('admin.accounts.cnProviders.zhipuTeam.projectPlaceholder')}
                          value={zhipuProject.value ?? ''}
                          onChange={($event: any) => { zhipuProject.value = $event.target.value }} />
                      </div>
                    </div>
                    <p className="input-hint mt-2">{t('admin.accounts.cnProviders.zhipuTeam.hint')}</p>
                  </div> : null}
                {isCNOAuthPlatform(form.platform) ? <CNOAuthPanel platform={form.platform}
                    proxyId={form.proxy_id ?? undefined}
                    accountInput={{ name: form.name, concurrency: resolvedConcurrency.value, priority: resolvedPriority.value, group_ids: form.group_ids, model_mapping: buildModelMappingObject(modelRestrictionMode.value, allowedModels.value, modelMappings.value) ?? undefined }}
                    onReadySession={($event: any) => stepFunOAuthSession.value = form.platform === 'stepfun' ? $event : undefined}
                    onCompleted={handleZhipuLinkCreated}
                    key={form.platform} /> : null}
                {form.platform === 'zhipu' ? <div className="mt-4"><ZhipuLinkPanel proxyId={form.proxy_id ?? undefined} onCreated={handleZhipuLinkCreated} /></div> : null}
                {form.platform === 'gemini' ? <div>
                    <div className="flex items-center justify-between">
                      <label className="input-label">{t('admin.accounts.accountType')}</label>
                      <button className="flex items-center gap-1 rounded px-2 py-1 text-xs text-blue-600 hover:bg-blue-50/25 dark:text-blue-400 dark:hover:bg-blue-900/20 surface-control"
                        type="button"
                        onClick={() => showGeminiHelpDialog.value = true}>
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
                    accountCategory.value === 'oauth-based'
                      ? 'border-blue-500 bg-blue-50/[0.15] dark:bg-blue-900/20'
                      : 'border-[var(--surface-edge)] hover:border-blue-300 dark:hover:border-blue-700'
                  ])}
                        type="button"
                        onClick={() => accountCategory.value = 'oauth-based'}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory.value === 'oauth-based'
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
                    accountCategory.value === 'apikey'
                      ? 'border-purple-500 bg-purple-50/[0.15] dark:bg-purple-900/20'
                      : 'border-[var(--surface-edge)] hover:border-purple-300 dark:hover:border-purple-700'
                  ])}
                        type="button"
                        onClick={() => accountCategory.value = 'apikey'}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory.value === 'apikey'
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
                    accountCategory.value === 'service_account'
                      ? 'border-sky-500 bg-sky-50/[0.15] dark:bg-sky-900/20'
                      : 'border-[var(--surface-edge)] hover:border-sky-300 dark:hover:border-sky-700'
                  ])}
                        type="button"
                        onClick={() => accountCategory.value = 'service_account'}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      accountCategory.value === 'service_account'
                        ? 'bg-sky-500 text-white'
                        : 'surface-inset text-gray-500 dark:text-gray-400'
                    ])}><Icon name="cloud" size="sm" /></div>
                        <div>
                          <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.vertexLabel')}</span>
                          <span className="text-xs surface-muted">{t('admin.accounts.vertexGeminiDesc')}</span>
                        </div>
                      </button>
                    </div>
                    {accountCategory.value === 'apikey' && isOfficialGeminiBaseUrl(apiKeyBaseUrl.value) ? <div className="mt-3 rounded-lg border border-purple-200 bg-purple-50/[0.15] px-3 py-2 text-xs text-purple-800 dark:border-purple-800/40 dark:bg-purple-900/20 dark:text-purple-200"
                        data-testid="gemini-apikey-note">
                        <p>{t('admin.accounts.gemini.accountType.apiKeyNote')}</p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <a className="font-medium text-blue-600 hover:underline dark:text-blue-400"
                            href={geminiHelpLinks.apiKey}
                            target="_blank"
                            rel="noreferrer">{t('admin.accounts.gemini.accountType.apiKeyLink')}</a>
                        </div>
                      </div> : null}
                    {accountCategory.value === 'service_account' ? <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50/[0.15] px-3 py-2 text-xs text-sky-800 dark:border-sky-800/40 dark:bg-sky-900/20 dark:text-sky-200"><p>{t('admin.accounts.vertexGeminiHint')}</p></div> : null}
                    {accountCategory.value === 'oauth-based' ? <div className="mt-4">
                        <label className="input-label">{t('admin.accounts.oauth.gemini.oauthTypeLabel')}</label>
                        <div className="mt-2 grid grid-cols-2 gap-3">
                          <button className={cls([
                      'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                      geminiOAuthType.value === 'google_one'
                        ? 'border-purple-500 bg-purple-50/[0.15] dark:bg-purple-900/20'
                        : 'border-[var(--surface-edge)] hover:border-purple-300 dark:hover:border-purple-700'
                    ])}
                            type="button"
                            onClick={() => handleSelectGeminiOAuthType('google_one')}>
                            <div className={cls([
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                        geminiOAuthType.value === 'google_one'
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
                      geminiOAuthType.value === 'code_assist'
                        ? 'border-blue-500 bg-blue-50/[0.15] dark:bg-blue-900/20'
                        : 'border-[var(--surface-edge)] hover:border-blue-300 dark:hover:border-blue-700'
                    ])}
                            type="button"
                            onClick={() => handleSelectGeminiOAuthType('code_assist')}>
                            <div className={cls([
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                        geminiOAuthType.value === 'code_assist'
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
                            onClick={() => showAdvancedOAuth.value = !showAdvancedOAuth.value}>
                            <svg className={cls(['h-4 w-4 transition-transform', showAdvancedOAuth.value ? 'rotate-90' : ''])}
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                              strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7"></path></svg>
                            <span>
                              {showAdvancedOAuth.value
                          ? t('admin.accounts.gemini.oauthType.hideAdvanced')
                          : t('admin.accounts.gemini.oauthType.showAdvanced')}
                            </span>
                          </button>
                        </div>
                        {showAdvancedOAuth.value ? <div className="mt-3 group relative">
                            <button className={cls([
                      'flex w-full items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                      !geminiAIStudioOAuthEnabled.value ? 'cursor-not-allowed opacity-60' : '',
                      geminiOAuthType.value === 'ai_studio'
                        ? 'border-amber-500 bg-amber-50/[0.15] dark:bg-amber-900/20'
                        : 'border-[var(--surface-edge)] hover:border-amber-300 dark:hover:border-amber-700'
                    ])}
                              type="button"
                              disabled={!geminiAIStudioOAuthEnabled.value}
                              onClick={() => handleSelectGeminiOAuthType('ai_studio')}>
                              <div className={cls([
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                        geminiOAuthType.value === 'ai_studio'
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
                              {!geminiAIStudioOAuthEnabled.value ? <span className="ml-auto shrink-0 rounded bg-amber-100/[0.15] px-2 py-0.5 text-xs text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">{t('admin.accounts.oauth.gemini.aiStudioNotConfiguredShort')}</span> : null}
                            </button>
                            {!geminiAIStudioOAuthEnabled.value ? <div className="pointer-events-none absolute right-0 top-full z-50 mt-2 w-80 rounded-[var(--surface-radius-panel)] border border-amber-200 bg-amber-50/[0.15] px-3 py-2 text-xs text-amber-800 opacity-0 shadow-lg transition-opacity group-hover:opacity-100 dark:border-amber-700 dark:bg-amber-900/40 dark:text-amber-200">{t('admin.accounts.oauth.gemini.aiStudioNotConfiguredTip')}</div> : null}
                          </div> : null}
                      </div> : null}
                    {accountCategory.value === 'oauth-based' ? <div className="mt-4" data-testid="gemini-oauth-tier">
                        <label className="input-label">{t('admin.accounts.gemini.tier.label')}</label>
                        <div className="mt-2">
                          {geminiOAuthType.value === 'google_one' ? <Select searchable={false}
                              options={[{ value: 'google_one_free', label: t('admin.accounts.gemini.tier.googleOne.free') }, { value: 'google_ai_pro', label: t('admin.accounts.gemini.tier.googleOne.pro') }, { value: 'google_ai_ultra', label: t('admin.accounts.gemini.tier.googleOne.ultra') }]}
                              value={geminiTierGoogleOne.value}
                              onChange={(v: any) => { geminiTierGoogleOne.value = v }} /> : geminiOAuthType.value === 'code_assist' ? <Select searchable={false}
                              options={[{ value: 'gcp_standard', label: t('admin.accounts.gemini.tier.gcp.standard') }, { value: 'gcp_enterprise', label: t('admin.accounts.gemini.tier.gcp.enterprise') }]}
                              value={geminiTierGcp.value}
                              onChange={(v: any) => { geminiTierGcp.value = v }} /> : <Select searchable={false}
                              options={[{ value: 'aistudio_free', label: t('admin.accounts.gemini.tier.aiStudio.free') }, { value: 'aistudio_paid', label: t('admin.accounts.gemini.tier.aiStudio.paid') }]}
                              value={geminiTierAIStudio.value}
                              onChange={(v: any) => { geminiTierAIStudio.value = v }} />}
                        </div>
                        <p className="input-hint">{t('admin.accounts.gemini.tier.hint')}</p>
                      </div> : null}
                  </div> : null}
                {form.platform === 'antigravity' ? <div>
                    <label className="input-label">{t('admin.accounts.accountType')}</label>
                    <div className="mt-2 grid grid-cols-2 gap-3">
                      <button className={cls([
                    'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                    antigravityAccountType.value === 'oauth'
                      ? 'border-purple-500 bg-purple-50/[0.15] dark:bg-purple-900/20'
                      : 'border-[var(--surface-edge)] hover:border-purple-300 dark:hover:border-purple-700'
                  ])}
                        type="button"
                        onClick={() => antigravityAccountType.value = 'oauth'}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      antigravityAccountType.value === 'oauth'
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
                    antigravityAccountType.value === 'upstream'
                      ? 'border-purple-500 bg-purple-50/[0.15] dark:bg-purple-900/20'
                      : 'border-[var(--surface-edge)] hover:border-purple-300 dark:hover:border-purple-700'
                  ])}
                        type="button"
                        onClick={() => antigravityAccountType.value = 'upstream'}>
                        <div className={cls([
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      antigravityAccountType.value === 'upstream'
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
                {form.platform === 'antigravity' && antigravityAccountType.value === 'oauth' ? <div>
                    <label className="input-label">{t('admin.accounts.antigravityProjectIdLabel')}</label>
                    <input className="input font-mono"
                      data-testid="antigravity-project-id-input"
                      type="text"
                      placeholder={t('admin.accounts.antigravityProjectIdPlaceholder')}
                      value={antigravityProjectId.value ?? ''}
                      onChange={($event: any) => { antigravityProjectId.value = $event.target.value }} />
                    <p className="input-hint">{t('admin.accounts.antigravityProjectIdHint')}</p>
                  </div> : null}
                {form.platform === 'antigravity' && antigravityAccountType.value === 'upstream' ? <div className="space-y-4">
                    <div>
                      <label className="input-label">{t('admin.accounts.upstream.baseUrl')}</label>
                      <input className="input"
                        type="text"
                        required
                        placeholder="https://cloudcode-pa.googleapis.com"
                        value={upstreamBaseUrl.value ?? ''}
                        onChange={($event: any) => { upstreamBaseUrl.value = $event.target.value }} />
                      <p className="input-hint">{t('admin.accounts.upstream.baseUrlHint')}</p>
                    </div>
                    <div>
                      <label className="input-label">{t('admin.accounts.upstream.apiKey')}</label>
                      <input className="input font-mono"
                        type="password"
                        required
                        placeholder="sk-..."
                        value={upstreamApiKey.value ?? ''}
                        onChange={($event: any) => { upstreamApiKey.value = $event.target.value }} />
                      <p className="input-hint">{t('admin.accounts.upstream.apiKeyHint')}</p>
                    </div>
                  </div> : null}
                {(form.platform === 'gemini' || form.platform === 'anthropic') && accountCategory.value === 'service_account' ? <div className="space-y-4">
                    {form.platform === 'gemini' ? <div>
                        <label className="input-label">{t('admin.accounts.vertexAuthMode')}</label>
                        <div className="mt-2 flex gap-4">
                          <label className="flex cursor-pointer items-center">
                            <input className="mr-2 text-primary-600 focus:ring-primary-500"
                              type="radio"
                              value="service_account"
                              checked={looseEq(vertexAuthMode.value, "service_account")}
                              onChange={() => { vertexAuthMode.value = "service_account" }} />
                            <span className="text-sm surface-muted">{t('admin.accounts.vertexAuthModeServiceAccount')}</span>
                          </label>
                          <label className="flex cursor-pointer items-center">
                            <input className="mr-2 text-primary-600 focus:ring-primary-500"
                              type="radio"
                              value="apikey"
                              data-testid="vertex-auth-mode-apikey"
                              checked={looseEq(vertexAuthMode.value, "apikey")}
                              onChange={() => { vertexAuthMode.value = "apikey" }} />
                            <span className="text-sm surface-muted">{t('admin.accounts.vertexAuthModeApiKey')}</span>
                          </label>
                        </div>
                      </div> : null}
                    {vertexUsesApiKey.value ? <Fragment><div>
                          <label className="input-label">API Key</label>
                          <input className="input font-mono"
                            type="password"
                            required
                            data-testid="vertex-api-key-input"
                            value={vertexApiKey.value ?? ''}
                            onChange={($event: any) => { vertexApiKey.value = $event.target.value }} />
                          <p className="input-hint">{t('admin.accounts.vertexApiKeyHint')}</p>
                        </div><div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <div>
                            <label className="input-label">Project ID</label>
                            <input className="input font-mono"
                              type="text"
                              data-testid="vertex-api-key-project-id-input"
                              placeholder={t('admin.accounts.vertexApiKeyProjectIdPlaceholder')}
                              value={vertexProjectId.value ?? ''}
                              onChange={($event: any) => { vertexProjectId.value = $event.target.value }} />
                            <p className="input-hint">{t('admin.accounts.vertexApiKeyProjectIdHint')}</p>
                          </div>
                          {vertexProjectId.value.trim() ? <div>
                              <label className="input-label">Location</label>
                              <Select aria-required="true"
                                triggerClass="font-mono"
                                searchable={false}
                                options={VERTEX_LOCATION_OPTIONS.flatMap(group => [{ value: 'group:' + group.label, label: group.label, kind: 'group' as const, disabled: true }, ...group.options.map(option => ({ value: option.value, label: option.label }))])}
                                value={vertexLocation.value}
                                onChange={(v: any) => { vertexLocation.value = v }} />
                              <p className="input-hint">{t('admin.accounts.vertexLocationHint')}</p>
                            </div> : null}
                        </div></Fragment> : <Fragment><div>
                          <label className="input-label">Service Account JSON</label>
                          <input className="hidden"
                            type="file"
                            accept="application/json,.json"
                            onChange={handleVertexServiceAccountFile}
                            ref={__refSetter(vertexServiceAccountFileInput)} />
                          <div className={cls([
                      'rounded-lg border-2 border-dashed px-4 py-5 transition-colors',
                      vertexServiceAccountDragActive.value
                        ? 'border-sky-500 bg-sky-50/[0.15] dark:border-sky-500 dark:bg-sky-900/20'
                        : 'border-[var(--surface-edge)] surface-inset hover:border-sky-400 hover:bg-sky-50/60 dark:hover:border-sky-600 dark:hover:bg-sky-900/10'
                    ])}
                            onDragEnter={($event: any) => { $event.preventDefault(); vertexServiceAccountDragActive.value = true }}
                            onDragOver={($event: any) => { $event.preventDefault(); vertexServiceAccountDragActive.value = true }}
                            onDragLeave={($event: any) => { $event.preventDefault(); vertexServiceAccountDragActive.value = false }}
                            onDrop={($event: any) => { $event.preventDefault(); handleVertexServiceAccountDrop($event) }}>
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 text-sm font-medium text-gray-900 dark:text-white">
                                  <Icon name="upload" size="sm" />
                                  <span>
                                    {vertexClientEmail.value ? t('admin.accounts.vertexSaJsonLoaded') : t('admin.accounts.vertexSaJsonDrop')}
                                  </span>
                                </div>
                                <p className="mt-1 text-xs surface-muted">
                                  {vertexClientEmail.value ? t('admin.accounts.vertexSaJsonKeyHidden') : t('admin.accounts.vertexSaJsonDropHint')}
                                </p>
                              </div>
                              <button className="btn btn-secondary shrink-0"
                                type="button"
                                onClick={() => vertexServiceAccountFileInput.value?.click()}><Icon name="upload" size="sm" />{" "}{t('admin.accounts.vertexSaJsonSelectBtn')}</button>
                            </div>
                            {vertexClientEmail.value ? <div className="mt-3 rounded-lg border border-sky-200 surface-inset px-3 py-2 text-xs text-sky-900 dark:border-sky-800/50 dark:text-sky-200">
                                <div className="truncate">{"Project ID: "}<span className="font-mono">{vertexProjectId.value}</span></div>
                                <div className="truncate">{"Client Email: "}<span className="font-mono">{vertexClientEmail.value}</span></div>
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
                              value={vertexProjectId.value ?? ''}
                              onChange={($event: any) => { vertexProjectId.value = $event.target.value }} />
                          </div>
                          <div>
                            <label className="input-label">Location</label>
                            <Select aria-required="true"
                              triggerClass="font-mono"
                              searchable={false}
                              options={VERTEX_LOCATION_OPTIONS.flatMap(group => [{ value: 'group:' + group.label, label: group.label, kind: 'group' as const, disabled: true }, ...group.options.map(option => ({ value: option.value, label: option.label }))])}
                              value={vertexLocation.value}
                              onChange={(v: any) => { vertexLocation.value = v }} />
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
                      {antigravityModelMappings.value.length > 0 ? <div className="mb-3 space-y-2">
                          {vFor(antigravityModelMappings.value, (mapping, index) => (<div className="space-y-1" key={getAntigravityModelMappingKey(mapping)}>
                              <div className="flex items-center gap-2">
                                <input className={cls([
                          'input flex-1',
                          !isValidWildcardPattern(mapping.from) ? 'border-red-500 dark:border-red-500' : ''
                        ])}
                                  type="text"
                                  placeholder={t('admin.accounts.requestModel')}
                                  value={mapping.from ?? ''}
                                  onChange={($event: any) => { mapping.from = $event.target.value }} />
                                <svg className="h-4 w-4 flex-shrink-0 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3"></path>
                                </svg>
                                <input className={cls([
                          'input flex-1',
                          mapping.to.includes('*') ? 'border-red-500 dark:border-red-500' : ''
                        ])}
                                  type="text"
                                  placeholder={t('admin.accounts.actualModel')}
                                  value={mapping.to ?? ''}
                                  onChange={($event: any) => { mapping.to = $event.target.value }} />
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
                        {vFor(antigravityPresetMappings.value, (preset) => (<button className={cls(['rounded-lg px-3 py-1 text-xs transition-colors', preset.color])}
                            type="button"
                            onClick={() => addAntigravityPresetMapping(preset.from, preset.to)}
                            key={preset.label}>{" + "}{preset.label}</button>))}
                      </div>
                    </div>
                  </div> : null}
                {form.platform === 'anthropic' && isOAuthFlow.value ? <div>
                    <label className="input-label">{t('admin.accounts.addMethod')}</label>
                    <div className="mt-2 flex gap-4">
                      <label className="flex cursor-pointer items-center">
                        <input className="mr-2 text-primary-600 focus:ring-primary-500"
                          type="radio"
                          value="oauth"
                          checked={looseEq(addMethod.value, "oauth")}
                          onChange={() => { addMethod.value = "oauth" }} />
                        <span className="text-sm surface-muted">{t('admin.accounts.types.oauth')}</span>
                      </label>
                      <label className="flex cursor-pointer items-center">
                        <input className="mr-2 text-primary-600 focus:ring-primary-500"
                          type="radio"
                          value="setup-token"
                          checked={looseEq(addMethod.value, "setup-token")}
                          onChange={() => { addMethod.value = "setup-token" }} />
                        <span className="text-sm surface-muted">{t('admin.accounts.setupTokenLongLived')}</span>
                      </label>
                    </div>
                  </div> : null}
                {form.type === 'apikey' && form.platform !== 'antigravity' ? <div className="space-y-4">
                    {!isMultiProtocolPlatform.value || apiProtocol.value !== 'adaptive' ? <div>
                        <label className="input-label">{t('admin.accounts.baseUrl')}</label>
                        <input className="input"
                          type="text"
                          placeholder={apiKeyBaseUrlPlaceholder.value}
                          value={apiKeyBaseUrl.value ?? ''}
                          onChange={($event: any) => { apiKeyBaseUrl.value = $event.target.value }} />
                        {baseUrlHint.value ? <p className="input-hint">{baseUrlHint.value}</p> : null}
                        {form.platform === 'grok' ? <GrokBaseUrlPresets className="mt-2" onSelect={($event: any) => apiKeyBaseUrl.value = $event} /> : null}
                        {isCNPlatform.value && !isOpenCodeGoPlatform.value ? <CnBaseUrlPresets className="mt-2"
                            platform={cnPresetPlatform.value}
                            mode={cnPresetMode.value}
                            protocol={apiProtocol.value}
                            currentUrl={apiKeyBaseUrl.value}
                            onSelect={onCnPresetSelect} /> : null}
                      </div> : <div>
                        <label className="input-label">{t('admin.accounts.cnProviders.apiProtocol.endpoints')}</label>
                        <div className="mt-2 space-y-3">
                          {vFor(cnAdaptiveProtocolOptions.value, (item) => (<div key={item.value}>
                              <label className="mb-1 block text-xs font-medium surface-muted">{t(`admin.accounts.cnProviders.apiProtocol.${item.labelKey}`)}</label>
                              <input className="input"
                                type="text"
                                data-testid={`cn-adaptive-base-url-${item.value}`}
                                value={adaptiveBaseUrls.value[item.value] ?? ''}
                                onChange={($event: any) => { adaptiveBaseUrls.value[item.value] = $event.target.value }} />
                            </div>))}
                        </div>
                        {!cnSupportsNativeResponses(form.platform, currentOpenCodeOrCNMode()) ? <p className="input-hint">{t('admin.accounts.cnProviders.apiProtocol.responsesFallbackDesc')}</p> : null}
                      </div>}
                    {routesByModel.value && apiProtocol.value === 'adaptive' ? <OpenCodeGoProtocolRulesEditor platform={form.platform}
                        plan={currentOpenCodeOrCNMode()}
                        rows={openCodeGoProtocolRules.value}
                        onUpdateRows={(v: any) => { openCodeGoProtocolRules.value = v }} /> : null}
                    <div>
                      <label className="input-label">{t('admin.accounts.apiKeyRequired')}</label>
                      <input className="input font-mono"
                        type="password"
                        required
                        placeholder={apiKeyValuePlaceholder.value}
                        value={apiKeyValue.value ?? ''}
                        onChange={($event: any) => { apiKeyValue.value = $event.target.value }} />
                      {apiKeyHint.value ? <p className="input-hint">{apiKeyHint.value}</p> : null}
                    </div>
                    {form.platform === 'stepfun' && isStepFunPlanCNBase(apiKeyBaseUrl.value) ? <StepFunUsageSettings modelValue={stepFunUsageQuery.value} onUpdateModelValue={(v: any) => { stepFunUsageQuery.value = v }} /> : null}
                    {form.platform === 'gemini' && isOfficialGeminiBaseUrl(apiKeyBaseUrl.value) ? <div>
                        <label className="input-label">{t('admin.accounts.gemini.tier.label')}</label>
                        <Select data-testid="gemini-apikey-tier"
                          searchable={false}
                          options={[{ value: 'aistudio_free', label: t('admin.accounts.gemini.tier.aiStudio.free') }, { value: 'aistudio_paid', label: t('admin.accounts.gemini.tier.aiStudio.paid') }]}
                          value={geminiTierAIStudio.value}
                          onChange={(v: any) => { geminiTierAIStudio.value = v }} />
                        <p className="input-hint">{t('admin.accounts.gemini.tier.aiStudioHint')}</p>
                      </div> : null}
                    <div className="border-t border-[var(--surface-edge)] pt-4">
                      <label className="input-label">{t('admin.accounts.modelRestriction')}</label>
                      {isOpenAIModelRestrictionDisabled.value ? <div className="mb-3 rounded-lg bg-amber-50/[0.15] p-3 dark:bg-amber-900/20">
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
                              <ModelWhitelistSelector modelMappings={modelMappings.value}
                                platform={form.platform}
                                syncCredentials={syncPreviewCredentials.value}
                                oauthSessionId={stepFunOAuthSession.value}
                                onUpstreamSynced={() => upstreamModelsPreviewed.value = true}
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
                                  {vFor(modelMappings.value, (mapping, index) => (<div className="flex items-center gap-2" key={getModelMappingKey(mapping)}>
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
                                {vFor(presetMappings.value, (preset) => (<button className={cls(['rounded-lg px-3 py-1 text-xs transition-colors', preset.color])}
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
                        <Toggle modelValue={poolModeEnabled.value} onChange={(v: any) => { poolModeEnabled.value = v }} />
                      </div>
                      {poolModeEnabled.value ? <div className="rounded-lg bg-blue-50/[0.15] p-3 dark:bg-blue-900/20">
                          <p className="text-xs text-blue-700 dark:text-blue-400">
                            <Icon className="mr-1 inline" name="exclamationCircle" size="sm" strokeWidth={2} />
                            {" "}
                            {t('admin.accounts.poolModeInfo')}
                          </p>
                        </div> : null}
                      {poolModeEnabled.value ? <div className="mt-3">
                          <label className="input-label">{t('admin.accounts.poolModeRetryCount')}</label>
                          <input className="input"
                            type="number"
                            min="0"
                            max={MAX_POOL_MODE_RETRY_COUNT}
                            step="1"
                            value={poolModeRetryCount.value ?? ''}
                            onChange={($event: any) => { poolModeRetryCount.value = toNumber($event.target.value) }} />
                          <p className="mt-1 text-xs surface-muted">
                            {t('admin.accounts.poolModeRetryCountHint', {
                        default: DEFAULT_POOL_MODE_RETRY_COUNT,
                        max: MAX_POOL_MODE_RETRY_COUNT
                      })}
                          </p>
                        </div> : null}
                      {poolModeEnabled.value ? <div className="mt-3">
                          <label className="input-label">{t('admin.accounts.poolModeRetryStatusCodes')}</label>
                          <input className="input"
                            type="text"
                            placeholder={DEFAULT_POOL_MODE_RETRY_STATUS_CODES.join(', ')}
                            value={poolModeRetryStatusCodesInput.value ?? ''}
                            onChange={($event: any) => { poolModeRetryStatusCodesInput.value = $event.target.value }} />
                          <p className="mt-1 text-xs surface-muted">
                            {t('admin.accounts.poolModeRetryStatusCodesHint', { default: DEFAULT_POOL_MODE_RETRY_STATUS_CODES.join(', ') })}
                          </p>
                        </div> : null}
                    </div>
                    {form.platform === 'gemini' && !isOfficialGeminiBaseUrl(apiKeyBaseUrl.value) ? <div className="border-t border-[var(--surface-edge)] pt-4" data-testid="explicit-cache-upstream-section">
                        <div className="flex items-center justify-between gap-4">
                          <div>
                            <label className="input-label mb-0">{t('admin.accounts.explicitCacheUpstream')}</label>
                            <p className="mt-1 text-xs surface-muted">{t('admin.accounts.explicitCacheUpstreamHint')}</p>
                          </div>
                          <Toggle data-testid="explicit-cache-upstream-toggle"
                            aria-label={t('admin.accounts.explicitCacheUpstream')}
                            modelValue={explicitCacheUpstreamEnabled.value}
                            onChange={(v: any) => { explicitCacheUpstreamEnabled.value = v }} />
                        </div>
                        {explicitCacheUpstreamEnabled.value ? <div className="mt-3 rounded-lg bg-blue-50/[0.15] p-3 dark:bg-blue-900/20">
                            <p className="text-xs text-blue-700 dark:text-blue-400">
                              <Icon className="mr-1 inline" name="exclamationCircle" size="sm" strokeWidth={2} />
                              {" "}
                              {t('admin.accounts.explicitCacheUpstreamInfo')}
                            </p>
                          </div> : null}
                        {explicitCacheUpstreamEnabled.value ? <div className="mt-3">
                            <label className="input-label">{t('admin.accounts.explicitCacheUpstreamMaxTTL')}</label>
                            <input className="input"
                              data-testid="explicit-cache-upstream-max-ttl"
                              type="number"
                              min="1"
                              step="1"
                              placeholder="86400"
                              value={explicitCacheUpstreamMaxTTL.value ?? ''}
                              onChange={($event: any) => { explicitCacheUpstreamMaxTTL.value = toNumber($event.target.value) }} />
                            <p className="mt-1 text-xs surface-muted">{t('admin.accounts.explicitCacheUpstreamMaxTTLHint')}</p>
                          </div> : null}
                      </div> : null}
                    <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="mb-3 flex items-center justify-between">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.customErrorCodes')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.customErrorCodesHint')}</p>
                        </div>
                        <Toggle modelValue={customErrorCodesEnabled.value} onChange={(v: any) => { customErrorCodesEnabled.value = v }} />
                      </div>
                      {customErrorCodesEnabled.value ? <div className="space-y-3">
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
                              type="number"
                              min="100"
                              max="599"
                              placeholder={t('admin.accounts.enterErrorCode')}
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
                                  onClick={() => removeErrorCode(code)}><Icon name="x" size="sm" strokeWidth={2} /></button>
                              </span>))}
                            {selectedErrorCodes.value.length === 0 ? <span className="text-xs surface-muted">{t('admin.accounts.noneSelectedUsesDefault')}</span> : null}
                          </div>
                        </div> : null}
                    </div>
                    {isHeaderOverrideCapable(form.platform, 'apikey') ? <div className="border-t border-[var(--surface-edge)] pt-4">
                        <div className="mb-3 flex items-center justify-between">
                          <div>
                            <label className="input-label mb-0">{t('admin.accounts.headerOverride.title')}</label>
                            <p className="mt-1 text-xs surface-muted">{t('admin.accounts.headerOverride.hint')}</p>
                          </div>
                          <Toggle modelValue={headerOverrideEnabled.value} onChange={(v: any) => { headerOverrideEnabled.value = v }} />
                        </div>
                        {headerOverrideEnabled.value ? <div className="space-y-3">
                            <div className="rounded-lg bg-blue-50/[0.15] p-3 dark:bg-blue-900/20">
                              <p className="text-xs text-blue-700 dark:text-blue-400">
                                <Icon className="mr-1 inline" name="exclamationCircle" size="sm" strokeWidth={2} />
                                {" "}
                                {t('admin.accounts.headerOverride.info')}
                              </p>
                            </div>
                            <HeaderOverrideEditor rows={headerOverrideRows.value}
                              allowVariables={headerOverrideAllowVariables.value}
                              onUpdateRows={($event: any) => headerOverrideRows.value = $event} />
                          </div> : null}
                      </div> : null}
                  </div> : null}
                {form.platform === 'anthropic' && accountCategory.value === 'bedrock' ? <div className="space-y-4">
                    <div>
                      <label className="input-label">{t('admin.accounts.bedrockAuthMode')}</label>
                      <div className="mt-2 flex gap-4">
                        <label className="flex cursor-pointer items-center">
                          <input className="mr-2 text-primary-600 focus:ring-primary-500"
                            type="radio"
                            value="sigv4"
                            checked={looseEq(bedrockAuthMode.value, "sigv4")}
                            onChange={() => { bedrockAuthMode.value = "sigv4" }} />
                          <span className="text-sm surface-muted">{t('admin.accounts.bedrockAuthModeSigv4')}</span>
                        </label>
                        <label className="flex cursor-pointer items-center">
                          <input className="mr-2 text-primary-600 focus:ring-primary-500"
                            type="radio"
                            value="apikey"
                            checked={looseEq(bedrockAuthMode.value, "apikey")}
                            onChange={() => { bedrockAuthMode.value = "apikey" }} />
                          <span className="text-sm surface-muted">{t('admin.accounts.bedrockAuthModeApikey')}</span>
                        </label>
                      </div>
                    </div>
                    {bedrockAuthMode.value === 'sigv4' ? <Fragment><div>
                          <label className="input-label">{t('admin.accounts.bedrockAccessKeyId')}</label>
                          <input className="input font-mono"
                            type="text"
                            required
                            placeholder="AKIA..."
                            value={bedrockAccessKeyId.value ?? ''}
                            onChange={($event: any) => { bedrockAccessKeyId.value = $event.target.value }} />
                        </div><div>
                          <label className="input-label">{t('admin.accounts.bedrockSecretAccessKey')}</label>
                          <input className="input font-mono"
                            type="password"
                            required
                            value={bedrockSecretAccessKey.value ?? ''}
                            onChange={($event: any) => { bedrockSecretAccessKey.value = $event.target.value }} />
                        </div><div>
                          <label className="input-label">{t('admin.accounts.bedrockSessionToken')}</label>
                          <input className="input font-mono"
                            type="password"
                            value={bedrockSessionToken.value ?? ''}
                            onChange={($event: any) => { bedrockSessionToken.value = $event.target.value }} />
                          <p className="input-hint">{t('admin.accounts.bedrockSessionTokenHint')}</p>
                        </div></Fragment> : null}
                    {bedrockAuthMode.value === 'apikey' ? <div>
                        <label className="input-label">{t('admin.accounts.bedrockApiKeyInput')}</label>
                        <input className="input font-mono"
                          type="password"
                          required
                          value={bedrockApiKeyValue.value ?? ''}
                          onChange={($event: any) => { bedrockApiKeyValue.value = $event.target.value }} />
                      </div> : null}
                    <div>
                      <label className="input-label">{t('admin.accounts.bedrockRegion')}</label>
                      <Select searchable={false}
                        options={bedrockRegionOptions}
                        value={bedrockRegion.value}
                        onChange={(v: any) => { bedrockRegion.value = v }} />
                      <p className="input-hint">{t('admin.accounts.bedrockRegionHint')}</p>
                    </div>
                    <div>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                          type="checkbox"
                          checked={chkChecked(bedrockForceGlobal.value, undefined, undefined)}
                          onChange={($event: any) => { bedrockForceGlobal.value = chkNext(bedrockForceGlobal.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                        <span className="text-sm surface-muted">{t('admin.accounts.bedrockForceGlobal')}</span>
                      </label>
                      <p className="input-hint mt-1">{t('admin.accounts.bedrockForceGlobalHint')}</p>
                    </div>
                    <div className="border-t border-[var(--surface-edge)] pt-4">
                      <label className="input-label">{t('admin.accounts.modelRestriction')}</label>
                      <div className="mb-4 flex gap-2">
                        <button className={cls([
                      'flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-all',
                      modelRestrictionMode.value === 'whitelist'
                        ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                        : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:bg-dark-500'
                    ])}
                          type="button"
                          onClick={() => modelRestrictionMode.value = 'whitelist'}>{t('admin.accounts.modelWhitelist')}</button>
                        <button className={cls([
                      'flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-all',
                      modelRestrictionMode.value === 'mapping'
                        ? 'bg-purple-100/[0.15] text-purple-700 dark:bg-purple-900/30 dark:text-purple-400'
                        : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:bg-dark-500'
                    ])}
                          type="button"
                          onClick={() => modelRestrictionMode.value = 'mapping'}>{t('admin.accounts.modelMapping')}</button>
                      </div>
                      {modelRestrictionMode.value === 'whitelist' ? <div>
                          <ModelWhitelistSelector modelMappings={modelMappings.value}
                            platform="anthropic"
                            syncCredentials={syncPreviewCredentials.value}
                            onUpstreamSynced={() => upstreamModelsPreviewed.value = true}
                            modelValue={allowedModels.value}
                            onUpdateModelValue={(v: any) => { allowedModels.value = v }} />
                          <p className="text-xs surface-muted">
                            {t('admin.accounts.selectedModels', { count: allowedModels.value.length })}
                            {" "}
                            {allowedModels.value.length === 0 ? <span>{t('admin.accounts.supportsAllModels')}</span> : null}
                          </p>
                        </div> : <div className="space-y-3">
                          {vFor(modelMappings.value, (mapping, index) => (<div className="flex items-center gap-2" key={index}>
                              <input className="input flex-1"
                                type="text"
                                placeholder={t('admin.accounts.fromModel')}
                                value={mapping.from ?? ''}
                                onChange={($event: any) => { mapping.from = $event.target.value }} />
                              <span className="surface-muted">→</span>
                              <input className="input flex-1"
                                type="text"
                                placeholder={t('admin.accounts.toModel')}
                                value={mapping.to ?? ''}
                                onChange={($event: any) => { mapping.to = $event.target.value }} />
                              <button className="text-red-500 hover:text-red-700 surface-control"
                                type="button"
                                onClick={() => modelMappings.value.splice(index, 1)}><Icon name="trash" size="sm" /></button>
                            </div>))}
                          <button className="btn btn-secondary text-sm"
                            type="button"
                            onClick={() => modelMappings.value.push({ from: '', to: '' })}>{" + "}{t('admin.accounts.addMapping')}</button>
                          <div className="flex flex-wrap gap-2">
                            {vFor(bedrockPresets.value, (preset) => (<button className={cls(['rounded-lg px-3 py-1 text-xs transition-colors', preset.color])}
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
                        <Toggle modelValue={poolModeEnabled.value} onChange={(v: any) => { poolModeEnabled.value = v }} />
                      </div>
                      {poolModeEnabled.value ? <div className="rounded-lg bg-blue-50/[0.15] p-3 dark:bg-blue-900/20">
                          <p className="text-xs text-blue-700 dark:text-blue-400">
                            <Icon className="mr-1 inline" name="exclamationCircle" size="sm" strokeWidth={2} />
                            {" "}
                            {t('admin.accounts.poolModeInfo')}
                          </p>
                        </div> : null}
                      {poolModeEnabled.value ? <div className="mt-3">
                          <label className="input-label">{t('admin.accounts.poolModeRetryCount')}</label>
                          <input className="input"
                            type="number"
                            min="0"
                            max={MAX_POOL_MODE_RETRY_COUNT}
                            step="1"
                            value={poolModeRetryCount.value ?? ''}
                            onChange={($event: any) => { poolModeRetryCount.value = toNumber($event.target.value) }} />
                          <p className="mt-1 text-xs surface-muted">
                            {t('admin.accounts.poolModeRetryCountHint', {
                        default: DEFAULT_POOL_MODE_RETRY_COUNT,
                        max: MAX_POOL_MODE_RETRY_COUNT
                      })}
                          </p>
                        </div> : null}
                      {poolModeEnabled.value ? <div className="mt-3">
                          <label className="input-label">{t('admin.accounts.poolModeRetryStatusCodes')}</label>
                          <input className="input"
                            type="text"
                            placeholder={DEFAULT_POOL_MODE_RETRY_STATUS_CODES.join(', ')}
                            value={poolModeRetryStatusCodesInput.value ?? ''}
                            onChange={($event: any) => { poolModeRetryStatusCodesInput.value = $event.target.value }} />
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
                    <QuotaLimitCard totalLimit={editQuotaLimit.value}
                      dailyLimit={editQuotaDailyLimit.value}
                      weeklyLimit={editQuotaWeeklyLimit.value}
                      quotaNotifyGlobalEnabled={quotaNotifyGlobalEnabled.value}
                      quotaNotifyDailyEnabled={quotaNotifyState.daily.enabled}
                      quotaNotifyDailyThreshold={quotaNotifyState.daily.threshold}
                      quotaNotifyDailyThresholdType={quotaNotifyState.daily.thresholdType}
                      quotaNotifyWeeklyEnabled={quotaNotifyState.weekly.enabled}
                      quotaNotifyWeeklyThreshold={quotaNotifyState.weekly.threshold}
                      quotaNotifyWeeklyThresholdType={quotaNotifyState.weekly.thresholdType}
                      quotaNotifyTotalEnabled={quotaNotifyState.total.enabled}
                      quotaNotifyTotalThreshold={quotaNotifyState.total.threshold}
                      quotaNotifyTotalThresholdType={quotaNotifyState.total.thresholdType}
                      dailyResetMode={editDailyResetMode.value}
                      dailyResetHour={editDailyResetHour.value}
                      weeklyResetMode={editWeeklyResetMode.value}
                      weeklyResetDay={editWeeklyResetDay.value}
                      weeklyResetHour={editWeeklyResetHour.value}
                      resetTimezone={editResetTimezone.value}
                      onUpdateTotalLimit={($event: any) => editQuotaLimit.value = $event}
                      onUpdateDailyLimit={($event: any) => editQuotaDailyLimit.value = $event}
                      onUpdateWeeklyLimit={($event: any) => editQuotaWeeklyLimit.value = $event}
                      onUpdateQuotaNotifyDailyEnabled={($event: any) => quotaNotifyState.daily.enabled = $event}
                      onUpdateQuotaNotifyDailyThreshold={($event: any) => quotaNotifyState.daily.threshold = $event}
                      onUpdateQuotaNotifyDailyThresholdType={($event: any) => quotaNotifyState.daily.thresholdType = $event}
                      onUpdateQuotaNotifyWeeklyEnabled={($event: any) => quotaNotifyState.weekly.enabled = $event}
                      onUpdateQuotaNotifyWeeklyThreshold={($event: any) => quotaNotifyState.weekly.threshold = $event}
                      onUpdateQuotaNotifyWeeklyThresholdType={($event: any) => quotaNotifyState.weekly.thresholdType = $event}
                      onUpdateQuotaNotifyTotalEnabled={($event: any) => quotaNotifyState.total.enabled = $event}
                      onUpdateQuotaNotifyTotalThreshold={($event: any) => quotaNotifyState.total.threshold = $event}
                      onUpdateQuotaNotifyTotalThresholdType={($event: any) => quotaNotifyState.total.thresholdType = $event}
                      onUpdateDailyResetMode={($event: any) => editDailyResetMode.value = $event}
                      onUpdateDailyResetHour={($event: any) => editDailyResetHour.value = $event}
                      onUpdateWeeklyResetMode={($event: any) => editWeeklyResetMode.value = $event}
                      onUpdateWeeklyResetDay={($event: any) => editWeeklyResetDay.value = $event}
                      onUpdateWeeklyResetHour={($event: any) => editWeeklyResetHour.value = $event}
                      onUpdateResetTimezone={($event: any) => editResetTimezone.value = $event} />
                  </div> : supportsAccountQuota(form.type) ? <div className="border-t border-[var(--surface-edge)] pt-4 space-y-4">
                    <div className="mb-3">
                      <h3 className="input-label mb-0 text-base font-semibold">{t('admin.accounts.quotaControl.title')}</h3>
                      <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaLimitHint')}</p>
                    </div>
                    <QuotaLimitCard totalLimit={editQuotaLimit.value}
                      dailyLimit={editQuotaDailyLimit.value}
                      weeklyLimit={editQuotaWeeklyLimit.value}
                      quotaNotifyGlobalEnabled={quotaNotifyGlobalEnabled.value}
                      quotaNotifyDailyEnabled={quotaNotifyState.daily.enabled}
                      quotaNotifyDailyThreshold={quotaNotifyState.daily.threshold}
                      quotaNotifyDailyThresholdType={quotaNotifyState.daily.thresholdType}
                      quotaNotifyWeeklyEnabled={quotaNotifyState.weekly.enabled}
                      quotaNotifyWeeklyThreshold={quotaNotifyState.weekly.threshold}
                      quotaNotifyWeeklyThresholdType={quotaNotifyState.weekly.thresholdType}
                      quotaNotifyTotalEnabled={quotaNotifyState.total.enabled}
                      quotaNotifyTotalThreshold={quotaNotifyState.total.threshold}
                      quotaNotifyTotalThresholdType={quotaNotifyState.total.thresholdType}
                      dailyResetMode={editDailyResetMode.value}
                      dailyResetHour={editDailyResetHour.value}
                      weeklyResetMode={editWeeklyResetMode.value}
                      weeklyResetDay={editWeeklyResetDay.value}
                      weeklyResetHour={editWeeklyResetHour.value}
                      resetTimezone={editResetTimezone.value}
                      onUpdateTotalLimit={($event: any) => editQuotaLimit.value = $event}
                      onUpdateDailyLimit={($event: any) => editQuotaDailyLimit.value = $event}
                      onUpdateWeeklyLimit={($event: any) => editQuotaWeeklyLimit.value = $event}
                      onUpdateQuotaNotifyDailyEnabled={($event: any) => quotaNotifyState.daily.enabled = $event}
                      onUpdateQuotaNotifyDailyThreshold={($event: any) => quotaNotifyState.daily.threshold = $event}
                      onUpdateQuotaNotifyDailyThresholdType={($event: any) => quotaNotifyState.daily.thresholdType = $event}
                      onUpdateQuotaNotifyWeeklyEnabled={($event: any) => quotaNotifyState.weekly.enabled = $event}
                      onUpdateQuotaNotifyWeeklyThreshold={($event: any) => quotaNotifyState.weekly.threshold = $event}
                      onUpdateQuotaNotifyWeeklyThresholdType={($event: any) => quotaNotifyState.weekly.thresholdType = $event}
                      onUpdateQuotaNotifyTotalEnabled={($event: any) => quotaNotifyState.total.enabled = $event}
                      onUpdateQuotaNotifyTotalThreshold={($event: any) => quotaNotifyState.total.threshold = $event}
                      onUpdateQuotaNotifyTotalThresholdType={($event: any) => quotaNotifyState.total.thresholdType = $event}
                      onUpdateDailyResetMode={($event: any) => editDailyResetMode.value = $event}
                      onUpdateDailyResetHour={($event: any) => editDailyResetHour.value = $event}
                      onUpdateWeeklyResetMode={($event: any) => editWeeklyResetMode.value = $event}
                      onUpdateWeeklyResetDay={($event: any) => editWeeklyResetDay.value = $event}
                      onUpdateWeeklyResetHour={($event: any) => editWeeklyResetHour.value = $event}
                      onUpdateResetTimezone={($event: any) => editResetTimezone.value = $event} />
                  </div> : null}
                {form.platform === 'grok' && isOAuthFlow.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.grokCustomBaseUrl.title')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.grokCustomBaseUrl.hint')}</p>
                      </div>
                      <Toggle data-testid="grok-custom-base-url-toggle"
                        modelValue={grokOAuthCustomBaseUrlEnabled.value}
                        onChange={(v: any) => { grokOAuthCustomBaseUrlEnabled.value = v }} />
                    </div>
                    {grokOAuthCustomBaseUrlEnabled.value ? <div className="space-y-2">
                        <input className="input"
                          type="text"
                          data-testid="grok-custom-base-url-input"
                          placeholder={t('admin.accounts.grokCustomBaseUrl.placeholder')}
                          value={grokOAuthBaseUrl.value ?? ''}
                          onChange={($event: any) => { grokOAuthBaseUrl.value = $event.target.value }} />
                        <GrokBaseUrlPresets onSelect={($event: any) => grokOAuthBaseUrl.value = $event} />
                      </div> : null}
                  </div> : null}
                {form.platform === 'grok' && isOAuthFlow.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.headerOverride.title')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.headerOverride.hint')}</p>
                      </div>
                      <Toggle modelValue={headerOverrideEnabled.value} onChange={(v: any) => { headerOverrideEnabled.value = v }} />
                    </div>
                    {headerOverrideEnabled.value ? <div className="space-y-3">
                        <div className="rounded-lg bg-blue-50/[0.15] p-3 dark:bg-blue-900/20">
                          <p className="text-xs text-blue-700 dark:text-blue-400">
                            <Icon className="mr-1 inline" name="exclamationCircle" size="sm" strokeWidth={2} />
                            {" "}
                            {t('admin.accounts.headerOverride.info')}
                          </p>
                        </div>
                        <HeaderOverrideEditor rows={headerOverrideRows.value}
                          allowVariables={headerOverrideAllowVariables.value}
                          onUpdateRows={($event: any) => headerOverrideRows.value = $event} />
                      </div> : null}
                  </div> : null}
                {(form.platform === 'openai' || form.platform === 'grok') && isOAuthFlow.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <label className="input-label">{t('admin.accounts.modelRestriction')}</label>
                    {isOpenAIModelRestrictionDisabled.value ? <div className="mb-3 rounded-lg bg-amber-50/[0.15] p-3 dark:bg-amber-900/20">
                        <p className="text-xs text-amber-700 dark:text-amber-400">{t('admin.accounts.openai.modelRestrictionDisabledByPassthrough')}</p>
                      </div> : <Fragment><div className="mb-4 flex gap-2">
                          <button className={cls([
                      'flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-all',
                      modelRestrictionMode.value === 'whitelist'
                        ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                        : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:bg-dark-500'
                    ])}
                            type="button"
                            onClick={() => modelRestrictionMode.value = 'whitelist'}>{t('admin.accounts.modelWhitelist')}</button>
                          <button className={cls([
                      'flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-all',
                      modelRestrictionMode.value === 'mapping'
                        ? 'bg-purple-100/[0.15] text-purple-700 dark:bg-purple-900/30 dark:text-purple-400'
                        : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:bg-dark-500'
                    ])}
                            type="button"
                            onClick={() => modelRestrictionMode.value = 'mapping'}>{t('admin.accounts.modelMapping')}</button>
                        </div>{modelRestrictionMode.value === 'whitelist' ? <div>
                            <ModelWhitelistSelector modelMappings={modelMappings.value}
                              platform={form.platform}
                              syncCredentials={syncPreviewCredentials.value}
                              onUpstreamSynced={() => upstreamModelsPreviewed.value = true}
                              modelValue={allowedModels.value}
                              onUpdateModelValue={(v: any) => { allowedModels.value = v }} />
                            <p className="text-xs surface-muted">
                              {t('admin.accounts.selectedModels', { count: allowedModels.value.length })}
                              {" "}
                              {allowedModels.value.length === 0 ? <span>{t('admin.accounts.supportsAllModels')}</span> : null}
                            </p>
                          </div> : <div>
                            <div className="mb-3 rounded-lg bg-purple-50/[0.15] p-3 dark:bg-purple-900/20">
                              <p className="text-xs text-purple-700 dark:text-purple-400">{t('admin.accounts.mapRequestModels')}</p>
                            </div>
                            {modelMappings.value.length > 0 ? <div className="mb-3 space-y-2">
                                {vFor(modelMappings.value, (mapping, index) => (<div className="flex items-center gap-2" key={'oauth-' + getModelMappingKey(mapping)}>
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
                              onClick={addModelMapping}>{" + "}{t('admin.accounts.addMapping')}</button>
                            <div className="flex flex-wrap gap-2">
                              {vFor(presetMappings.value, (preset) => (<button className={cls(['rounded-lg px-3 py-1 text-xs transition-colors', preset.color])}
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
                    <Toggle modelValue={tempUnschedEnabled.value} onChange={(v: any) => { tempUnschedEnabled.value = v }} />
                  </div>
                  {tempUnschedEnabled.value ? <div className="space-y-3">
                      <div className="rounded-lg bg-blue-50/[0.15] p-3 dark:bg-blue-900/20">
                        <p className="text-xs text-blue-700 dark:text-blue-400">
                          <Icon className="mr-1 inline" name="exclamationTriangle" size="sm" strokeWidth={2} />
                          {" "}
                          {t('admin.accounts.tempUnschedulable.notice')}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {vFor(tempUnschedPresets.value, (preset) => (<button className="rounded-lg px-3 py-1.5 text-xs font-medium transition-colors hover:surface-hover dark:hover:bg-dark-500 surface-control surface-muted"
                            type="button"
                            onClick={() => addTempUnschedRule(preset.rule)}
                            key={preset.label}>{" + "}{preset.label}</button>))}
                      </div>
                      {tempUnschedRules.value.length > 0 ? <div className="space-y-3">
                          {vFor(tempUnschedRules.value, (rule, index) => (<div className="rounded-lg border border-[var(--surface-edge)] p-3" key={getTempUnschedRuleKey(rule)}>
                              <div className="mb-2 flex items-center justify-between">
                                <span className="text-xs font-medium surface-muted">{t('admin.accounts.tempUnschedulable.ruleIndex', { index: index + 1 })}</span>
                                <div className="flex items-center gap-2">
                                  <button className="rounded p-1 transition-colors hover:text-gray-600 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:text-gray-200 surface-control surface-muted"
                                    type="button"
                                    disabled={index === 0}
                                    onClick={() => moveTempUnschedRule(index, -1)}><Icon name="chevronUp" size="sm" strokeWidth={2} /></button>
                                  <button className="rounded p-1 transition-colors hover:text-gray-600 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:text-gray-200 surface-control surface-muted"
                                    type="button"
                                    disabled={index === tempUnschedRules.value.length - 1}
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
                                    onChange={($event: any) => { rule.error_code = toNumber($event.target.value) }} />
                                </div>
                                <div>
                                  <label className="input-label">{t('admin.accounts.tempUnschedulable.durationMinutes')}</label>
                                  <input className="input"
                                    type="number"
                                    min="1"
                                    placeholder={t('admin.accounts.tempUnschedulable.durationPlaceholder')}
                                    value={rule.duration_minutes ?? ''}
                                    onChange={($event: any) => { rule.duration_minutes = toNumber($event.target.value) }} />
                                </div>
                                <div className="sm:col-span-2">
                                  <label className="input-label">{t('admin.accounts.tempUnschedulable.scope')}</label>
                                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                                    role="radiogroup"
                                    aria-label={t('admin.accounts.tempUnschedulable.scope')}>
                                    {vFor(tempUnschedScopeOptions.value, (option) => (<button className={cls([
                              'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                              rule.scope === option.value
                                ? 'border-primary-500 bg-primary-50/[0.15] dark:bg-primary-900/20'
                                : 'border-[var(--surface-edge)] hover:border-gray-400 dark:hover:border-gray-600'
                            ])}
                                        type="button"
                                        role="radio"
                                        aria-checked={rule.scope === option.value}
                                        data-testid={`temp-unsched-scope-${option.value}`}
                                        onClick={() => rule.scope = option.value}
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
                                    onChange={($event: any) => { rule.keywords = $event.target.value }} />
                                  <p className="input-hint">{t('admin.accounts.tempUnschedulable.keywordsHint')}</p>
                                </div>
                                <div className="sm:col-span-2">
                                  <label className="input-label">{t('admin.accounts.tempUnschedulable.description')}</label>
                                  <input className="input"
                                    type="text"
                                    placeholder={t('admin.accounts.tempUnschedulable.descriptionPlaceholder')}
                                    value={rule.description ?? ''}
                                    onChange={($event: any) => { rule.description = $event.target.value }} />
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
                      <Toggle modelValue={interceptWarmupRequests.value} onChange={(v: any) => { interceptWarmupRequests.value = v }} />
                    </div>
                  </div> : null}
                {form.platform === 'anthropic' && accountCategory.value === 'oauth-based' ? <div className="border-t border-[var(--surface-edge)] pt-4 space-y-4">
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
                        <Toggle modelValue={windowCostEnabled.value} onChange={(v: any) => { windowCostEnabled.value = v }} />
                      </div>
                      {windowCostEnabled.value ? <div className="grid grid-cols-2 gap-4">
                          <div>
                            <label className="input-label">{t('admin.accounts.quotaControl.windowCost.limit')}</label>
                            <div className="relative">
                              <span className="absolute left-3 top-1/2 -translate-y-1/2 surface-muted">$</span>
                              <input className="input pl-7"
                                type="number"
                                min="0"
                                step="1"
                                placeholder={t('admin.accounts.quotaControl.windowCost.limitPlaceholder')}
                                value={windowCostLimit.value ?? ''}
                                onChange={($event: any) => { windowCostLimit.value = toNumber($event.target.value) }} />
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
                                value={windowCostStickyReserve.value ?? ''}
                                onChange={($event: any) => { windowCostStickyReserve.value = toNumber($event.target.value) }} />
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
                        <Toggle modelValue={sessionLimitEnabled.value} onChange={(v: any) => { sessionLimitEnabled.value = v }} />
                      </div>
                      {sessionLimitEnabled.value ? <div className="grid grid-cols-2 gap-4">
                          <div>
                            <label className="input-label">{t('admin.accounts.quotaControl.sessionLimit.maxSessions')}</label>
                            <input className="input"
                              type="number"
                              min="1"
                              step="1"
                              placeholder={t('admin.accounts.quotaControl.sessionLimit.maxSessionsPlaceholder')}
                              value={maxSessions.value ?? ''}
                              onChange={($event: any) => { maxSessions.value = toNumber($event.target.value) }} />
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
                                value={sessionIdleTimeout.value ?? ''}
                                onChange={($event: any) => { sessionIdleTimeout.value = toNumber($event.target.value) }} />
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
                        <Toggle modelValue={rpmLimitEnabled.value} onChange={(v: any) => { rpmLimitEnabled.value = v }} />
                      </div>
                      {rpmLimitEnabled.value ? <div className="space-y-4">
                          <div>
                            <label className="input-label">{t('admin.accounts.quotaControl.rpmLimit.baseRpm')}</label>
                            <input className="input"
                              type="number"
                              min="1"
                              max="1000"
                              step="1"
                              placeholder={t('admin.accounts.quotaControl.rpmLimit.baseRpmPlaceholder')}
                              value={baseRpm.value ?? ''}
                              onChange={($event: any) => { baseRpm.value = toNumber($event.target.value) }} />
                            <p className="input-hint">{t('admin.accounts.quotaControl.rpmLimit.baseRpmHint')}</p>
                          </div>
                          <div>
                            <label className="input-label">{t('admin.accounts.quotaControl.rpmLimit.strategy')}</label>
                            <div className="flex gap-2">
                              <button className={cls([
                          'flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-all',
                          rpmStrategy.value === 'tiered'
                            ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                            : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:bg-dark-500'
                        ])}
                                type="button"
                                onClick={() => rpmStrategy.value = 'tiered'}>
                                <div className="text-center">
                                  <div>{t('admin.accounts.quotaControl.rpmLimit.strategyTiered')}</div>
                                  <div className="mt-0.5 text-[10px] opacity-70">{t('admin.accounts.quotaControl.rpmLimit.strategyTieredHint')}</div>
                                </div>
                              </button>
                              <button className={cls([
                          'flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-all',
                          rpmStrategy.value === 'sticky_exempt'
                            ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                            : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400 dark:hover:bg-dark-500'
                        ])}
                                type="button"
                                onClick={() => rpmStrategy.value = 'sticky_exempt'}>
                                <div className="text-center">
                                  <div>{t('admin.accounts.quotaControl.rpmLimit.strategyStickyExempt')}</div>
                                  <div className="mt-0.5 text-[10px] opacity-70">{t('admin.accounts.quotaControl.rpmLimit.strategyStickyExemptHint')}</div>
                                </div>
                              </button>
                            </div>
                          </div>
                          {rpmStrategy.value === 'tiered' ? <div>
                              <label className="input-label">{t('admin.accounts.quotaControl.rpmLimit.stickyBuffer')}</label>
                              <input className="input"
                                type="number"
                                min="1"
                                step="1"
                                placeholder={t('admin.accounts.quotaControl.rpmLimit.stickyBufferPlaceholder')}
                                value={rpmStickyBuffer.value ?? ''}
                                onChange={($event: any) => { rpmStickyBuffer.value = toNumber($event.target.value) }} />
                              <p className="input-hint">{t('admin.accounts.quotaControl.rpmLimit.stickyBufferHint')}</p>
                            </div> : null}
                        </div> : null}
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
                              onClick={() => userMsgQueueMode.value = opt.value}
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
                        <Toggle modelValue={sessionIdMaskingEnabled.value} onChange={(v: any) => { sessionIdMaskingEnabled.value = v }} />
                      </div>
                    </div>
                    <div className="rounded-lg border border-[var(--surface-edge)] p-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.quotaControl.cacheTTLOverride.label')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaControl.cacheTTLOverride.hint')}</p>
                        </div>
                        <Toggle modelValue={cacheTTLOverrideEnabled.value} onChange={(v: any) => { cacheTTLOverrideEnabled.value = v }} />
                      </div>
                      {cacheTTLOverrideEnabled.value ? <div className="mt-3">
                          <label className="input-label text-xs">{t('admin.accounts.quotaControl.cacheTTLOverride.target')}</label>
                          <Select className="mt-1"
                            searchable={false}
                            options={[{ value: '5m', label: '5m' }, { value: '1h', label: '1h' }]}
                            value={cacheTTLOverrideTarget.value}
                            onChange={(v: any) => { cacheTTLOverrideTarget.value = v }} />
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaControl.cacheTTLOverride.targetHint')}</p>
                        </div> : null}
                    </div>
                    <div className="rounded-lg border border-[var(--surface-edge)] p-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.quotaControl.customBaseUrl.label')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaControl.customBaseUrl.hint')}</p>
                        </div>
                        <Toggle modelValue={customBaseUrlEnabled.value} onChange={(v: any) => { customBaseUrlEnabled.value = v }} />
                      </div>
                      {customBaseUrlEnabled.value ? <div className="mt-3">
                          <input className="input"
                            type="text"
                            placeholder={t('admin.accounts.quotaControl.customBaseUrl.urlHint')}
                            value={customBaseUrl.value ?? ''}
                            onChange={($event: any) => { customBaseUrl.value = $event.target.value }} />
                        </div> : null}
                    </div>
                  </div> : null}
                {tlsFingerprintEligible.value ? <div className="border-t border-[var(--surface-edge)] pt-4" data-testid="create-tls-fingerprint">
                    {tlsFingerprintLoadFailed.value ? <p role="alert" className="mb-3 text-sm text-red-600">{t('admin.tlsFingerprintProfiles.loadFailed')}</p> : null}
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.quotaControl.tlsFingerprint.label')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaControl.tlsFingerprint.hint')}</p>
                      </div>
                      <Toggle data-testid="create-tls-fingerprint-toggle"
                        modelValue={tlsFingerprintEnabled.value}
                        onChange={(v: any) => { tlsFingerprintEnabled.value = v }} />
                    </div>
                    {tlsFingerprintEnabled.value ? <div className="mt-3">
                        <Select searchable={false}
                          options={tlsFingerprintProfileOptions.value}
                          value={tlsFingerprintProfileId.value}
                          onChange={(v: any) => { tlsFingerprintProfileId.value = v }} />
                      </div> : null}
                  </div> : null}
                <div>
                  <label className="input-label">{t('admin.accounts.proxy')}</label>
                  <ProxySelector proxies={props.proxies} modelValue={form.proxy_id} onUpdateModelValue={(v: any) => { form.proxy_id = v }} />
                </div>
                <UpstreamRequestIdHeaderField platform={form.platform}
                  type={form.type}
                  modelValue={upstreamRequestIdHeader.value}
                  onUpdateModelValue={(v: any) => { upstreamRequestIdHeader.value = v }} />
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
                      onBlur={($event: any) => { form.concurrency = normalizePositiveIntOnBlur($event.target.value) }}
                      onChange={($event: any) => { form.concurrency = $event.target.value === '' ? '' : Number($event.target.value) }} />
                  </div>
                  <div>
                    <label className="input-label">{t('admin.accounts.loadFactor')}</label>
                    <input className="input"
                      type="number"
                      inputMode="numeric"
                      min="1"
                      step="1"
                      placeholder={String(resolvedConcurrency.value)}
                      value={form.load_factor ?? ''}
                      onBlur={($event: any) => { form.load_factor = resolveOptionalPositiveIntInput($event.target.value) }}
                      onChange={($event: any) => { form.load_factor = $event.target.value === '' ? '' : Number($event.target.value) }} />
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
                      onBlur={($event: any) => { form.priority = normalizePositiveIntOnBlur($event.target.value) }}
                      onChange={($event: any) => { form.priority = $event.target.value === '' ? '' : Number($event.target.value) }} />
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
                      onBlur={($event: any) => { form.rate_multiplier = normalizeNonNegativeNumberOnBlur($event.target.value) }}
                      onChange={($event: any) => { form.rate_multiplier = $event.target.value === '' ? '' : Number($event.target.value) }} />
                    <p className="input-hint">{t('admin.accounts.billingRateMultiplierHint')}</p>
                  </div>
                </div>
                <div className="border-t border-[var(--surface-edge)] pt-4">
                  <label className="input-label">{t('admin.accounts.expiresAt')}</label>
                  <DateTimePicker className="input"
                    aria-label={t('admin.accounts.expiresAt')}
                    type="datetime-local"
                    value={expiresAtInput.value}
                    onChange={(v: any) => { expiresAtInput.value = v }} />
                  <div className="mt-2 flex gap-2">
                    <button className="btn btn-secondary btn-sm"
                      type="button"
                      onClick={() => form.expires_at = getAccountExpiryTimestamp(1)}>{t('payment.oneMonth')}</button>
                    <button className="btn btn-secondary btn-sm"
                      type="button"
                      onClick={() => form.expires_at = getAccountExpiryTimestamp(12)}>{t('payment.oneYear')}</button>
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
                        modelValue={openaiPassthroughEnabled.value}
                        onChange={(v: any) => { openaiPassthroughEnabled.value = v }} />
                    </div>
                    {openaiPassthroughEnabled.value ? <label className="mt-3 flex items-start gap-2">
                        <input className="mt-1 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                          type="checkbox"
                          data-testid="create-openai-passthrough-model-filter"
                          checked={chkChecked(openaiPassthroughModelFilterEnabled.value, undefined, undefined)}
                          onChange={($event: any) => { openaiPassthroughModelFilterEnabled.value = chkNext(openaiPassthroughModelFilterEnabled.value, undefined, $event.target.checked, undefined, undefined) as any }} />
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
                      value={openaiAccountUserAgent.value ?? ''}
                      onChange={($event: any) => { openaiAccountUserAgent.value = $event.target.value }} />
                    <p className="input-hint">{t('admin.accounts.openai.accountUserAgentDesc')}</p>
                  </div> : null}
                {form.platform === 'openai' && (accountCategory.value === 'apikey' || (accountCategory.value === 'oauth-based' && !['agent_identity', 'codex_pat'].includes(currentOAuthInputMethod()))) ? <CodexCLICreateSettings active={props.show}
                    enabled={codexCLIBridgeEnabled.value}
                    disabled={submitting.value || currentOAuthLoading.value}
                    onInitializeConfigToml={($event: any) => codexCLIConfigTOML.value = $event}
                    onUpdateEnabled={($event: any) => { codexCLIDraftTouched.value = true; codexCLIBridgeEnabled.value = $event }}
                    configToml={codexCLIConfigTOML.value}
                    onUpdateConfigToml={(v: any) => { codexCLIDraftTouched.value = true; codexCLIConfigTOML.value = v }}
                    ref={__refSetter(codexCLICreateSettings)} /> : null}
                {form.platform === 'openai' && form.type === 'oauth' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.openai.oauthSessionSharing')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.oauthSessionSharingDesc')}</p>
                      </div>
                      <Toggle modelValue={openaiOAuthSessionSharingEnabled.value}
                        onChange={(v: any) => { openaiOAuthSessionSharingEnabled.value = v }} />
                    </div>
                    {openaiOAuthSessionSharingEnabled.value ? <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{t('admin.accounts.openai.oauthSessionSharingGroupsHint')}</p> : null}
                  </div> : null}
                {form.platform === 'openai' && form.type === 'oauth' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.openai.flattenNamespaces')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.flattenNamespacesDesc')}</p>
                      </div>
                      <Toggle data-testid="create-openai-flatten-namespaces-toggle"
                        modelValue={openaiFlattenNamespacesEnabled.value}
                        onChange={(v: any) => { openaiFlattenNamespacesEnabled.value = v }} />
                    </div>
                  </div> : null}
                {form.platform === 'openai' && accountCategory.value === 'oauth-based' && !['agent_identity', 'codex_pat'].includes(currentOAuthInputMethod()) ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.openai.codexCliTaskOnly')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.codexCliTaskOnlyDesc')}</p>
                        {!codexCLIBridgeEnabled.value ? <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">{t('admin.accounts.openai.codexCliTaskOnlyNeedsBridge')}</p> : null}
                      </div>
                      <Toggle disabled={!codexCLIBridgeEnabled.value}
                        data-testid="codex-cli-task-only"
                        modelValue={codexCLITaskOnlyEnabled.value}
                        onChange={(v: any) => { codexCLITaskOnlyEnabled.value = v }} />
                    </div>
                  </div> : null}
                {form.platform === 'openai' && (accountCategory.value === 'oauth-based' || accountCategory.value === 'apikey') ? <div className="border-t border-[var(--surface-edge)] pt-4" data-testid="create-openai-ws-mode">
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.openai.wsMode')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.wsModeDesc')}</p>
                        {openAIWSModeHintKey.value ? <p className="mt-1 text-xs surface-muted">{t(openAIWSModeHintKey.value)}</p> : null}
                      </div>
                      <div className="w-52">
                        <Select options={openAIWSModeOptions.value}
                          value={openaiResponsesWebSocketV2Mode.value}
                          onChange={(v: any) => { openaiResponsesWebSocketV2Mode.value = v }} />
                      </div>
                    </div>
                  </div> : null}
                {form.platform === 'anthropic' && accountCategory.value === 'apikey' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.anthropic.apiKeyPassthrough')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.anthropic.apiKeyPassthroughDesc')}</p>
                      </div>
                      <Toggle modelValue={anthropicPassthroughEnabled.value} onChange={(v: any) => { anthropicPassthroughEnabled.value = v }} />
                    </div>
                  </div> : null}
                {form.platform === 'anthropic' && accountCategory.value === 'apikey' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.anthropic.apiKeyAuthScheme')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.anthropic.apiKeyAuthSchemeDesc')}</p>
                      </div>
                      <Select className="w-52"
                        triggerClass="text-sm"
                        searchable={false}
                        options={[{ value: 'x_api_key', label: t('admin.accounts.anthropic.apiKeyAuthSchemeXApiKey') }, { value: 'authorization_bearer', label: t('admin.accounts.anthropic.apiKeyAuthSchemeBearer') }]}
                        value={anthropicAPIKeyAuthScheme.value}
                        onChange={(v: any) => { anthropicAPIKeyAuthScheme.value = v }} />
                    </div>
                  </div> : null}
                {form.platform === 'anthropic' && accountCategory.value === 'apikey' && webSearchGlobalEnabled.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.anthropic.webSearchEmulation')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.anthropic.webSearchEmulationDesc')}</p>
                      </div>
                      <Select className="w-32 shrink-0"
                        triggerClass="text-sm"
                        searchable={false}
                        options={[{ value: 'default', label: t('admin.accounts.anthropic.webSearchDefault') }, { value: 'enabled', label: t('admin.accounts.anthropic.webSearchEnabled') }, { value: 'disabled', label: t('admin.accounts.anthropic.webSearchDisabled') }]}
                        value={webSearchEmulationMode.value}
                        onChange={(v: any) => { webSearchEmulationMode.value = v }} />
                    </div>
                  </div> : null}
                {form.platform === 'openai' && !hideAccountLongContextBilling.value && (accountCategory.value === 'oauth-based' || accountCategory.value === 'apikey') ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.openai.longContextBilling')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.longContextBillingDesc')}</p>
                      </div>
                      <Toggle modelValue={!!openAILongContextBillingEnabled.value}
                        onChange={toggleOpenAILongContextBilling}
                        data-testid="openai-long-context-billing-toggle" />
                    </div>
                  </div> : null}
                {form.platform === 'openai' && accountCategory.value === 'apikey' ? <div className="border-t border-gray-200 pt-4 dark:border-dark-600">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <label className="input-label mb-0" id="create-openai-ignore-default-service-tier-downgrade-label">{t('admin.accounts.openai.ignoreDefaultServiceTierDowngrade')}</label>
                        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t('admin.accounts.openai.ignoreDefaultServiceTierDowngradeDesc')}</p>
                      </div>
                      <button className={cls([
                    'relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2',
                    'disabled:cursor-not-allowed disabled:opacity-50',
                    ignoreDefaultTierDowngrade.value ? 'bg-primary-600' : 'bg-gray-200 dark:bg-dark-600'
                  ])}
                        type="button"
                        data-testid="openai-ignore-default-service-tier-downgrade-toggle"
                        role="switch"
                        aria-labelledby="create-openai-ignore-default-service-tier-downgrade-label"
                        disabled={!isCustomOpenAIBaseUrl(apiKeyBaseUrl.value)}
                        aria-checked={ignoreDefaultTierDowngrade.value}
                        onClick={() => openAIIgnoreDefaultServiceTierDowngradeEnabled.value = !openAIIgnoreDefaultServiceTierDowngradeEnabled.value}>
                        <span className={cls([
                      'pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out',
                      ignoreDefaultTierDowngrade.value ? 'translate-x-5' : 'translate-x-0'
                    ])}></span>
                      </button>
                    </div>
                    {isCustomOpenAIBaseUrl(apiKeyBaseUrl.value) && !openAIIgnoreDefaultServiceTierDowngradeEnabled.value ? <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
                        data-testid="openai-ignore-default-service-tier-downgrade-custom-base-url-hint">{t('admin.accounts.openai.ignoreDefaultServiceTierDowngradeCustomBaseUrlHint')}</p> : null}
                  </div> : null}
                {form.platform === 'openai' && accountCategory.value === 'oauth-based' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.openai.codexCLIOnly')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.codexCLIOnlyDesc')}</p>
                      </div>
                      <Toggle modelValue={codexCLIOnlyEnabled.value} onChange={(v: any) => { codexCLIOnlyEnabled.value = v }} />
                    </div>
                  </div> : null}
                {form.platform === 'openai' && form.type === 'oauth' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <label className="input-label mb-0">{t('admin.accounts.openai.codexFingerprintMode')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.codexFingerprintModeDesc')}</p>
                      </div>
                      <div className="w-52 flex-shrink-0">
                        <Select data-testid="create-codex-fingerprint-mode-select"
                          options={codexFingerprintModeOptions.value}
                          value={codexFingerprintMode.value}
                          onChange={(v: any) => { codexFingerprintMode.value = v }} />
                      </div>
                    </div>
                    <div className="mt-4 space-y-2">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.openai.codexEnvironmentTimezone')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.codexEnvironmentTimezoneDesc')}</p>
                      </div>
                      <Select data-testid="create-codex-environment-timezone-input"
                        options={codexTimezoneOptions.value}
                        searchable
                        value={codexEnvironmentTimezone.value}
                        onChange={(v: any) => { codexEnvironmentTimezone.value = v }} />
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.openai.codexEgressCountry')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.codexEgressCountryDesc')}</p>
                      </div>
                      <Select data-testid="create-codex-egress-country-input"
                        options={codexEgressCountryOptions.value}
                        searchable
                        value={codexEgressCountry.value}
                        onChange={(v: any) => { codexEgressCountry.value = v }} />
                    </div>
                  </div> : null}
                {form.platform === 'openai' && (accountCategory.value === 'oauth-based' || accountCategory.value === 'apikey') ? <div className="border-t border-[var(--surface-edge)] pt-4 space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.openai.compactMode')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.compactModeDesc')}</p>
                      </div>
                      <div className="w-44">
                        <Select options={openAICompactModeOptions.value}
                          value={openAICompactMode.value}
                          onChange={(v: any) => { openAICompactMode.value = v }} />
                      </div>
                    </div>
                    <div>
                      <label className="input-label">{t('admin.accounts.openai.compactModelMapping')}</label>
                      <p className="input-hint">{t('admin.accounts.openai.compactModelMappingDesc')}</p>
                      {openAICompactModelMappings.value.length > 0 ? <div className="mb-3 space-y-2">
                          {vFor(openAICompactModelMappings.value, (mapping, index) => (<div className="flex items-center gap-2" key={getOpenAICompactModelMappingKey(mapping)}>
                              <input className="input flex-1"
                                type="text"
                                placeholder={t('admin.accounts.fromModel')}
                                value={mapping.from ?? ''}
                                onChange={($event: any) => { mapping.from = $event.target.value }} />
                              <span className="surface-muted">→</span>
                              <input className="input flex-1"
                                type="text"
                                placeholder={t('admin.accounts.toModel')}
                                value={mapping.to ?? ''}
                                onChange={($event: any) => { mapping.to = $event.target.value }} />
                              <button className="text-red-500 hover:text-red-700 surface-control"
                                type="button"
                                onClick={() => removeOpenAICompactModelMapping(index)}><Icon name="trash" size="sm" /></button>
                            </div>))}
                        </div> : null}
                      <button className="btn btn-secondary text-sm" type="button" onClick={addOpenAICompactModelMapping}>{" + "}{t('admin.accounts.addMapping')}</button>
                    </div>
                  </div> : null}
                {form.platform === 'openai' && accountCategory.value === 'apikey' ? <div className="space-y-4 border-t border-[var(--surface-edge)] pt-4">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.openai.responsesMode')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.responsesModeDesc')}</p>
                      </div>
                      <div className="w-56">
                        <Select options={openAIResponsesModeOptions.value}
                          disabled={!openAITextGenerationCapabilityEnabled.value}
                          data-testid="openai-responses-mode-select"
                          value={openAIResponsesMode.value}
                          onChange={(v: any) => { openAIResponsesMode.value = v }} />
                      </div>
                    </div>
                    {!openAITextGenerationCapabilityEnabled.value ? <p className="rounded-lg bg-amber-50/[0.15] px-3 py-2 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
                        data-testid="openai-responses-mode-not-applicable">{t('admin.accounts.openai.responsesModeTextDisabledHint')}</p> : null}
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.openai.imagesUrlToB64Json')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.imagesUrlToB64JsonDesc')}</p>
                      </div>
                      <Toggle data-testid="openai-images-url-to-b64-json-toggle"
                        modelValue={openAIImagesUrlToB64JsonEnabled.value}
                        onChange={(v: any) => { openAIImagesUrlToB64JsonEnabled.value = v }} />
                    </div>
                    <div>
                      <label className="input-label mb-2 block">{t('admin.accounts.openai.endpointCapabilities')}</label>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {vFor(openAIEndpointCapabilityOptions.value, (option) => (<label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--surface-edge)] px-3 py-2 text-sm"
                            key={option.value}>
                            <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                              type="checkbox"
                              data-testid={`openai-endpoint-capability-${option.value}`}
                              checked={openAIEndpointCapabilities.value.includes(option.value)}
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
                        modelValue={openAIImageGenerationEnabled.value}
                        onChange={(v: any) => { openAIImageGenerationEnabled.value = v }} />
                    </div>
                    {openAIImageGenerationEnabled.value ? <OpenAIImageSizeTiersField modelValue={openAIImageSizeTiers.value} onUpdateModelValue={(v: any) => { openAIImageSizeTiers.value = v }} /> : null}
                  </div> : null}
                <div>
                  <div className="flex items-center justify-between">
                    <div>
                      <label className="input-label mb-0">{t('admin.accounts.autoPauseOnExpired')}</label>
                      <p className="mt-1 text-xs surface-muted">{t('admin.accounts.autoPauseOnExpiredDesc')}</p>
                    </div>
                    <Toggle modelValue={autoPauseOnExpired.value} onChange={(v: any) => { autoPauseOnExpired.value = v }} />
                  </div>
                </div>
                <div className="border-t border-[var(--surface-edge)] pt-4">
                  {form.platform === 'antigravity' ? <div className="flex items-center gap-2">
                      <label className="flex cursor-pointer items-center gap-2">
                        <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-500 focus:ring-primary-500"
                          type="checkbox"
                          checked={chkChecked(mixedScheduling.value, undefined, undefined)}
                          onChange={($event: any) => { mixedScheduling.value = chkNext(mixedScheduling.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                        <span className="text-sm font-medium surface-muted">{t('admin.accounts.mixedScheduling')}</span>
                      </label>
                      <HelpTooltip content={t('admin.accounts.mixedSchedulingTooltip')} widthClass="w-72" />
                    </div> : null}
                  {form.platform === 'antigravity' ? <div className="mt-3 flex items-center gap-2">
                      <label className="flex cursor-pointer items-center gap-2">
                        <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-500 focus:ring-primary-500"
                          type="checkbox"
                          checked={chkChecked(allowOverages.value, undefined, undefined)}
                          onChange={($event: any) => { allowOverages.value = chkNext(allowOverages.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                        <span className="text-sm font-medium surface-muted">{t('admin.accounts.allowOverages')}</span>
                      </label>
                      <HelpTooltip content={t('admin.accounts.allowOveragesTooltip')} widthClass="w-72" />
                    </div> : null}
                  <GroupSelector groups={props.groups}
                    platform={form.platform}
                    mixedScheduling={mixedScheduling.value}
                    data-tour="account-form-groups"
                    value={form.group_ids}
                    onChange={(v: any) => { form.group_ids = v }} />
                </div>
              </form>
              {step.value !== 1 ? <div className="space-y-5">
                  <OAuthAuthorizationFlow addMethod={form.platform === 'anthropic' ? addMethod.value : 'oauth'}
                    authUrl={currentAuthUrl.value}
                    sessionId={currentSessionId.value}
                    loading={currentOAuthLoading.value}
                    error={currentOAuthError.value}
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
                    deviceUserCode={openaiDeviceCode.value?.user_code || ''}
                    deviceVerificationUrl={openaiDeviceCode.value?.verification_url || ''}
                    deviceCodePolling={openaiDeviceCodePolling.value}
                    initialInputMethod={'manual'}
                    platform={form.platform}
                    showProjectId={geminiOAuthType.value === 'code_assist'}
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
                    onInputMethodChange={(method: AuthInputMethod) => { oauthInputMethod.value = method }}
                    onAuthCodeChange={() => { oauthAuthCodeVersion.value += 1 }}
                    ref={__refSetter(oauthFlowRef)} />
                </div> : null}
            </BaseDialog>
      <BaseDialog open={showGeminiHelpDialog.value}
              title={t('admin.accounts.gemini.helpDialog.title')}
              width="wide"
              onClose={() => { showGeminiHelpDialog.value = false }}
              footer={<Fragment><div className="flex justify-end">
                  <button className="btn btn-primary" onClick={() => showGeminiHelpDialog.value = false} type="button">{t('common.close')}</button>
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
      <ConfirmDialog open={showMixedChannelWarning.value}
              title={t('admin.accounts.mixedChannelWarningTitle')}
              message={mixedChannelWarningMessageText.value}
              confirmText={t('common.confirm')}
              cancelText={t('common.cancel')}
              danger={true}
              onConfirm={handleMixedChannelConfirm}
              onClose={handleMixedChannelCancel} />
    </>
  )
}
