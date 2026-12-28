/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars, @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, react/jsx-key, no-mixed-spaces-and-tabs, no-constant-condition */
// Ported 1:1 from frontend/src/components/account/EditAccountModal.vue
import { useSetup, ref, reactive, computed, watch, onBeforeUnmount, onScopeDispose, nextTick, useI18n, cls, sty, vFor, toNumber, chkChecked, chkNext } from '@/lib/vueCompat'
import { Fragment } from 'react'
const __refCache = new WeakMap<object, (el: any) => void>()
function __refSetter(refObj: any) { let fn = __refCache.get(refObj); if (!fn) { fn = (el: any) => { refObj.value = el }; __refCache.set(refObj, fn) } return fn }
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
import { useAppStore } from '@/lib/vueCompatServices'
import { adminAPI } from '@/api/admin'
import { useQuotaNotifyState } from '@/lib/vueQuotaNotifyState'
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
} from '@/composables/useModelWhitelist'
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

export default function EditAccountModal(rawProps: Props) {
  const $s = useSetup(function useSetupState(props: Props) {


    // 身份上报变量仅 api_key 账号可用：OAuth 订阅上游不能收到网关用户身份
    const headerOverrideAllowVariables = computed(() => props.account?.type === 'apikey')
    const codexCLIEditor = ref<CodexCLIEditorHandle | null>(null)
    const cnOAuthGeneration = ref(0)
    watch(
      [() => props.show, () => accountOAuthOwnerSnapshot(props.account)],
      () => { cnOAuthGeneration.value += 1 },
      { flush: 'sync' },
    )
    onScopeDispose(() => { cnOAuthGeneration.value += 1 })
    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t, locale } = useI18n()
    const appStore = useAppStore()
    const browserTimeZone = getBrowserTimeZone()

    const selectableGroups = computed(() => {
      const groups = new Map<number, Group>(props.groups.map(group => [group.id, group]))
      const assignedIds = new Set(props.account?.group_ids ?? [])
      for (const group of props.account?.groups ?? []) {
        if (assignedIds.has(group.id) && !groups.has(group.id)) {
          groups.set(group.id, group)
        }
      }
      return Array.from(groups.values())
    })

    // Spark 影子账号(parent_account_id 非空):代理恒继承母账号,不可独立编辑(外审 B/P1),
    // 故隐藏代理选择器。
    const isSparkShadow = computed(() => props.account?.parent_account_id != null)

    const hideAccountLongContextBilling = computed(() => {
      return allSelectedGroupsEnableLongContextPricing(form.group_ids, props.groups)
    })

    const handleOllamaCloudUsageUpdated = (state: OllamaCloudUsageState) => {
      if (props.account) emit('updated', { ...props.account, ollama_cloud_usage: state })
    }

    // Platform-specific hint for Base URL
    const baseUrlHint = computed(() => {
      if (!props.account) return t('admin.accounts.baseUrlHint')
      if (props.account.platform === 'openai') return t('admin.accounts.openai.baseUrlHint')
      if (props.account.platform === 'gemini') return t('admin.accounts.gemini.baseUrlHint')
      if (props.account.platform === 'grok') return ''
      return t('admin.accounts.baseUrlHint')
    })

    const antigravityPresetMappings = computed(() => getPresetMappingsByPlatform('antigravity'))
    const bedrockPresets = computed(() => getPresetMappingsByPlatform('bedrock'))

    // Model mapping type

    // State
    const submitting = ref(false)
    const submitBusy = ref(false)
    let accountSaveSequence = 0
    watch([() => props.show, () => props.account?.id], () => {
      accountSaveSequence += 1
      submitting.value = false
    })
    const editBaseUrl = ref('https://api.anthropic.com')
    const stepFunUsageQuery = ref<ReturnType<typeof stepFunUsageQueryMode>>('')
    const editApiKey = ref('')

    // ── 国产供应商（Kimi / Zhipu / DeepSeek）account_mode / api_protocol 编辑 ──
    // account_mode 决定额度/余额监控路径，api_protocol 决定转发端点与格式；
    // 二者均可修正（早期创建的账号可能存错默认值），切换时重置 base_url 预置。
    // 覆盖全部多协议 API Key 供应商（国产厂商、OpenCode 与走通用表单的供应商）。
    const isCNApiKeyAccount = computed(
      () => props.account?.type === 'apikey' && isMultiProtocolApiKeyPlatform(props.account.platform)
    )
    // 前端没有专属界面、走通用表单的多协议供应商：模式 / 协议 / 默认端点来自 profile。
    const isGenericMultiProtocolAccount = computed(
      () =>
        isCNApiKeyAccount.value &&
        !isCNProviderPlatform(props.account?.platform ?? '') &&
        props.account?.platform !== 'opencode_go'
    )
    const genericAccountModes = computed(() => providerAccountModes(props.account?.platform ?? ''))
    // Ollama Cloud credits 模式的月度信用额度（USD）输入；仅 credits 模式写入凭据。
    const editOllamaMonthlyCreditUsd = ref('60')
    const isOllamaCreditsAccount = computed(
      () => isGenericMultiProtocolAccount.value && props.account?.platform === 'ollama_cloud' && editAccountMode.value === 'ollama_credits'
    )
    // CnBaseUrlPresets 的 platform prop 是平台字面量联合类型，模板里不能写
    // `as` 断言（其中的 `|` 会被 eslint 误判为 Vue2 filter 语法），经此 computed 传递。
    const cnPresetPlatform = computed<CnProviderPlatform>(() => {
      const platform = props.account?.platform
      if (isCNProviderPlatform(platform ?? '')) {
        return platform as CnProviderPlatform
      }
      return 'kimi'
    })
    const adaptivePresetPlatform = computed<string>(() => {
      if (isCNApiKeyAccount.value) return props.account!.platform
      return cnPresetPlatform.value
    })
    const editApiProtocol = ref<CnApiProtocol>('adaptive')
    const editOpenCodeGoProtocolRules = ref<OpenCodeGoProtocolRule[]>(cloneOpenCodeGoProtocolRules())
    // 多协议供应商（国产厂商与走通用表单的供应商）的接入模式；OpenCode 用 editOpenCodeAccountMode。
    const editAccountMode = ref<string>('payg')
    const editOpenCodeAccountMode = ref<OpenCodeAccountMode>('go')
    // 国产厂商的接入模式只有 payg / coding。
    const cnPresetMode = computed<CnAccountMode>(() => (editAccountMode.value === 'coding' ? 'coding' : 'payg'))
    function currentOpenCodeOrCNMode(): string {
      return props.account?.platform === 'opencode_go' ? editOpenCodeAccountMode.value : editAccountMode.value
    }
    // 智谱团队版 Coding Plan：组织/项目 ID，写入 credentials 供额度探测切换团队端点
    const editZhipuOrganization = ref('')
    const editZhipuProject = ref('')
    const editAdaptiveBaseUrls = ref<Record<CnNativeApiProtocol, string>>({
      chat_completions: '',
      anthropic: '',
      responses: ''
    })
    // 回填窗口标志：syncFormFromAccount 会同步改写 editAccountMode / editApiProtocol，
    // 而 watcher（pre-flush）在同步代码执行完之后才触发——若不抑制，会把刚恢复的
    // 存储版 base_url（可能是用户自定义/中转地址）覆盖为官方预设并在下次保存时持久化。
    // nextTick 后解除，此后用户主动切换模式/协议仍正常联动重置。
    const syncingForm = ref(false)
    const cnAccountModeOptions = computed<Array<{ value: CnAccountMode; labelKey: 'payg' | 'coding' }>>(
      () => {
        // DeepSeek 无 coding 套餐（与创建弹窗一致），仅保留按量付费。
        if (props.account?.platform === 'deepseek') {
          return [{ value: 'payg', labelKey: 'payg' }]
        }
        return [
          { value: 'payg', labelKey: 'payg' },
          { value: 'coding', labelKey: 'coding' }
        ]
      }
    )
    const NATIVE_PROTOCOL_LABEL_KEYS: Record<CnNativeApiProtocol, string> = {
      chat_completions: 'chatCompletions',
      anthropic: 'anthropic',
      responses: 'responses'
    }
    // 当前供应商与接入模式提供原生端点的协议（profile 中有默认基址的协议）。
    const editAdaptiveProtocolOptions = computed<Array<{ value: CnNativeApiProtocol; labelKey: string }>>(() =>
      providerNativeProtocols(props.account?.platform ?? '', currentOpenCodeOrCNMode()).map(value => ({
        value,
        labelKey: NATIVE_PROTOCOL_LABEL_KEYS[value]
      }))
    )
    const cnProtocolOptions = computed<Array<{ value: CnApiProtocol; labelKey: string }>>(() => props.account?.platform === 'stepfun' ? editAdaptiveProtocolOptions.value : [
      { value: 'adaptive', labelKey: 'adaptive' },
      ...editAdaptiveProtocolOptions.value
    ])
    watch(editApiProtocol, (protocol: CnApiProtocol, previousProtocol: CnApiProtocol) => {
      if (!isCNApiKeyAccount.value || syncingForm.value) return
      if (protocol === 'adaptive') {
        const defaults = defaultCNAdaptiveBaseUrls(adaptivePresetPlatform.value, currentOpenCodeOrCNMode())
        for (const item of editAdaptiveProtocolOptions.value) {
          if (!editAdaptiveBaseUrls.value[item.value]) editAdaptiveBaseUrls.value[item.value] = defaults[item.value]
        }
        if (previousProtocol !== 'adaptive' && editBaseUrl.value.trim()) {
          editAdaptiveBaseUrls.value[previousProtocol] = editBaseUrl.value.trim()
        }
        editBaseUrl.value = editAdaptiveBaseUrls.value.chat_completions
        return
      }
      if (previousProtocol === 'adaptive') {
        editBaseUrl.value = editAdaptiveBaseUrls.value[protocol] ||
          defaultCNBaseUrl(props.account!.platform, currentOpenCodeOrCNMode(), protocol)
        return
      }
      const previousDefault = defaultCNBaseUrl(props.account!.platform, currentOpenCodeOrCNMode(), previousProtocol)
      const nextDefault = defaultCNBaseUrl(props.account!.platform, currentOpenCodeOrCNMode(), protocol)
      if (!editBaseUrl.value.trim() || editBaseUrl.value.trim() === previousDefault) {
        editBaseUrl.value = nextDefault
      }
    })
    watch(editAccountMode, (mode, previousMode) => {
      if (!isCNApiKeyAccount.value || syncingForm.value) return
      if (props.account?.platform === 'opencode_go') return
      // 供应商没有的接入模式（如 deepseek 无 coding 套餐）防御性回退默认模式（UI 已隐藏该选项）。
      const effectiveMode = resolveProviderAccountMode(props.account!.platform, mode)
      if (effectiveMode !== mode) {
        editAccountMode.value = effectiveMode
        return
      }
      if (providerRoutesByModel(props.account!.platform)) {
        const previousRules = JSON.stringify(defaultProviderProtocolRules(props.account!.platform, previousMode))
        if (JSON.stringify(editOpenCodeGoProtocolRules.value) === previousRules) {
          editOpenCodeGoProtocolRules.value = cloneOpenCodeGoProtocolRules(
            defaultProviderProtocolRules(props.account!.platform, mode)
          )
        }
      }
      if (editApiProtocol.value === 'adaptive') {
        const previousDefaults = defaultCNAdaptiveBaseUrls(adaptivePresetPlatform.value, previousMode)
        const nextDefaults = defaultCNAdaptiveBaseUrls(adaptivePresetPlatform.value, mode)
        for (const item of editAdaptiveProtocolOptions.value) {
          if (!editAdaptiveBaseUrls.value[item.value] || editAdaptiveBaseUrls.value[item.value] === previousDefaults[item.value]) {
            editAdaptiveBaseUrls.value[item.value] = nextDefaults[item.value]
          }
        }
        editBaseUrl.value = editAdaptiveBaseUrls.value.chat_completions
        return
      }
      const stepGlobal = props.account!.platform === 'stepfun' && editBaseUrl.value.startsWith('https://api.stepfun.ai/')
      const modeDefault = (value: typeof mode) => {
        const url = defaultCNBaseUrl(props.account!.platform, value, editApiProtocol.value)
        return stepGlobal ? url.replace('api.stepfun.com', 'api.stepfun.ai') : url
      }
      if (!editBaseUrl.value.trim() || editBaseUrl.value.trim() === modeDefault(previousMode)) {
        editBaseUrl.value = modeDefault(mode)
      }
    })
    watch(editOpenCodeAccountMode, (mode, previousMode) => {
      if (!isCNApiKeyAccount.value || props.account?.platform !== 'opencode_go' || syncingForm.value) return
      if (editApiProtocol.value === 'adaptive') {
        const previousDefaults = defaultCNAdaptiveBaseUrls('opencode_go', previousMode)
        const nextDefaults = defaultCNAdaptiveBaseUrls('opencode_go', mode)
        for (const item of editAdaptiveProtocolOptions.value) {
          if (!editAdaptiveBaseUrls.value[item.value] || editAdaptiveBaseUrls.value[item.value] === previousDefaults[item.value]) {
            editAdaptiveBaseUrls.value[item.value] = nextDefaults[item.value]
          }
        }
        editBaseUrl.value = editAdaptiveBaseUrls.value.chat_completions
      } else {
        editBaseUrl.value = defaultCNBaseUrl('opencode_go', mode, editApiProtocol.value)
      }
      const previousRules = JSON.stringify(defaultOpenCodeProtocolRules(previousMode))
      if (JSON.stringify(editOpenCodeGoProtocolRules.value) === previousRules) {
        editOpenCodeGoProtocolRules.value = cloneOpenCodeGoProtocolRules(defaultOpenCodeProtocolRules(mode))
      }
    })
    const cnProtocolDescKey = computed(
      () => cnProtocolOptions.value.find(o => o.value === editApiProtocol.value)?.labelKey ?? 'chatCompletions'
    )
    // 点击预设端点：回填 base url 与对应模式/协议。
    function onCnPresetSelect(preset: { mode: CnAccountMode; protocol: CnApiProtocol; url: string }) {
      editAccountMode.value = preset.mode
      editApiProtocol.value = preset.protocol
      editBaseUrl.value = preset.url
    }
    // Bedrock credentials
    const editBedrockAccessKeyId = ref('')
    const editBedrockSecretAccessKey = ref('')
    const editBedrockSessionToken = ref('')
    const editBedrockRegion = ref('')
    const editBedrockForceGlobal = ref(false)
    const editBedrockApiKeyValue = ref('')
    const editVertexProjectId = ref('')
    const editVertexClientEmail = ref('')
    const editVertexLocation = ref('us-central1')
    const editVertexApiKey = ref('')
    const isVertexAPIKeyMode = computed(() =>
      props.account?.platform === 'gemini' &&
      props.account?.type === 'service_account' &&
      (props.account?.credentials as Record<string, unknown>)?.auth_mode === 'apikey'
    )
    const isBedrockAPIKeyMode = computed(() =>
      props.account?.type === 'bedrock' &&
      (props.account?.credentials as Record<string, unknown>)?.auth_mode === 'apikey'
    )
    const modelMappings = ref<ModelMapping[]>([])
    const openAICompactModelMappings = ref<ModelMapping[]>([])
    const modelRestrictionMode = ref<'whitelist' | 'mapping'>('whitelist')
    const allowedModels = ref<string[]>([])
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
    const customErrorCodesEnabled = ref(false)
    const selectedErrorCodes = ref<number[]>([])
    const customErrorCodeInput = ref<number | null>(null)
    const headerOverrideEnabled = ref(false)
    const headerOverrideRows = ref<HeaderOverrideRow[]>([])

    const headerOverrideCapable = computed(
      () => !!props.account && isHeaderOverrideCapable(props.account.platform, props.account.type)
    )

    // Grok OAuth 自定义上游地址（仅转发端点；OAuth 授权/令牌刷新不受影响）
    const grokOAuthCustomBaseUrlEnabled = ref(false)
    const grokOAuthBaseUrl = ref('')
    const grokDiagnostics = ref<GrokModelDiagnostics | null>(null)
    // The saved upstream catalogue lists what the account can actually serve today,
    // including models newer than the bundled per-platform preset list.
    const grokUpstreamModels = computed(() => (props.account?.platform === 'grok' ? grokDiagnostics.value?.models ?? [] : []))
    const diagnosticsLoading = ref(false)
    const diagnosticsRefreshFailed = ref(false)
    const grokDiagnosticsSyncing = ref(false)
    let diagnosticsGeneration = 0
    let grokDiagnosticsSyncVersion = 0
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

    const grokDiagnosticsDirty = computed(() => {
      if (props.account?.platform !== 'grok') return false
      const credentials = (props.account.credentials as Record<string, unknown> | undefined) || {}
      if (!sameGrokMapping(normalizedGrokMapping(credentials.model_mapping), normalizedGrokMapping(buildModelRestrictionMapping()))) {
        return true
      }

      const savedBase = typeof credentials.base_url === 'string' ? credentials.base_url.trim() : ''
      if (props.account.type === 'oauth') {
        const savedCustom = isCustomGrokBaseUrl(savedBase)
        if (grokOAuthCustomBaseUrlEnabled.value !== savedCustom) return true
        return grokOAuthCustomBaseUrlEnabled.value && grokOAuthBaseUrl.value.trim() !== savedBase
      }
      if (props.account.type === 'apikey') {
        const savedEffective = savedBase || GROK_API_KEY_DEFAULT_BASE_URL
        const current = editBaseUrl.value.trim() || GROK_API_KEY_DEFAULT_BASE_URL
        return current !== savedEffective
      }
      return false
    })

    const resetGrokDiagnostics = () => {
      diagnosticsGeneration += 1
      grokDiagnosticsSyncVersion += 1
      grokDiagnostics.value = null
      diagnosticsLoading.value = false
      diagnosticsRefreshFailed.value = false
      grokDiagnosticsSyncing.value = false
    }

    const refreshGrokDiagnostics = async () => {
      const id = props.account?.id
      if (!props.show || props.account?.platform !== 'grok' || !id) return
      const generation = ++diagnosticsGeneration
      diagnosticsLoading.value = true
      diagnosticsRefreshFailed.value = false
      try {
        const fresh = await adminAPI.accounts.getById(id)
        if (generation !== diagnosticsGeneration || !props.show || props.account?.id !== id) return
        grokDiagnostics.value = fresh.grok_model_diagnostics ?? null
      } catch {
        if (generation === diagnosticsGeneration) diagnosticsRefreshFailed.value = true
      } finally {
        if (generation === diagnosticsGeneration) diagnosticsLoading.value = false
      }
    }

    const syncGrokDiagnostics = async () => {
      const id = props.account?.id
      if (!props.show || props.account?.platform !== 'grok' || !id || grokDiagnosticsSyncing.value) return
      const syncVersion = grokDiagnosticsSyncVersion
      grokDiagnosticsSyncing.value = true
      try {
        const result = await adminAPI.accounts.syncUpstreamModels(id)
        if (syncVersion !== grokDiagnosticsSyncVersion || !props.show || props.account?.id !== id) return
        const warnings = result.warnings ?? []
        if (result.discovery_source === 'configured_fallback') {
          appStore.showWarning(t('admin.accounts.grokModelDiagnostics.configuredFallback'))
        }
        const hasIncompleteMetadata = warnings.some((warning) => warning.code === 'upstream_model_metadata_incomplete')
        const hasPartialMetadata = warnings.some((warning) => warning.code === 'upstream_model_metadata_partial')
        if (hasIncompleteMetadata) {
          appStore.showWarning(t('admin.accounts.syncUpstreamModelsMetadataIncomplete'))
        } else if (hasPartialMetadata) {
          appStore.showWarning(t('admin.accounts.syncUpstreamModelsMetadataPartial'))
        }
      } catch (error) {
        if (syncVersion !== grokDiagnosticsSyncVersion || !props.show || props.account?.id !== id) return
        const message = extractApiErrorMessage(error, t('admin.accounts.syncUpstreamModelsFailed'))
        appStore.showError(t('admin.accounts.syncUpstreamModelsError', { message }))
      } finally {
        if (syncVersion === grokDiagnosticsSyncVersion && props.show && props.account?.id === id) {
          grokDiagnosticsSyncing.value = false
          await refreshGrokDiagnostics()
        }
      }
    }

    const grokApiKeyWhitelistRef = ref<ModelWhitelistSelectorHandle | null>(null)
    const grokOAuthWhitelistRef = ref<ModelWhitelistSelectorHandle | null>(null)
    const activeGrokWhitelist = computed(() => props.account?.type === 'oauth'
      ? grokOAuthWhitelistRef.value : grokApiKeyWhitelistRef.value)
    const isGrokCatalogSyncing = computed(() => grokDiagnosticsSyncing.value
      || Boolean(activeGrokWhitelist.value?.isSyncingUpstream))
    const requestGrokCatalogSync = async () => {
      if (!props.show || props.account?.platform !== 'grok' || !props.account.id
          || diagnosticsLoading.value || isGrokCatalogSyncing.value) return
      const mode = modelRestrictionMode.value
      const selector = activeGrokWhitelist.value
      if (mode === 'whitelist') {
        if (!selector) return
        await selector.syncUpstreamModels()
        return
      }
      await syncGrokDiagnostics()
    }

    watch(
      [() => props.show, () => props.account?.id, () => props.account?.platform],
      ([show, id, platform], previous) => {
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
      },
      { immediate: true }
    )

    onBeforeUnmount(() => {
      resetGrokDiagnostics()
    })

    const isGrokOAuthAccount = computed(
      () => props.account?.platform === 'grok' && props.account?.type === 'oauth'
    )
    const grokMediaEligibilityMode = ref<GrokMediaEligibilityMode>('auto')
    const grokMediaEligibilityInitialMode = ref<GrokMediaEligibilityMode>('auto')
    const grokMediaEligibilityState = ref<GrokMediaEligibilityState | null>(null)
    const grokMediaEligibilityLoading = ref(false)
    const grokMediaEligibilityError = ref('')
    let grokMediaEligibilityRequestVersion = 0

    const modeFromGrokMediaExtra = (extra: Record<string, unknown> | undefined): GrokMediaEligibilityMode => {
      if (extra?.grok_media_eligible === true) return 'enabled'
      if (extra?.grok_media_eligible === false) return 'disabled'
      return 'auto'
    }

    const loadGrokMediaEligibility = async (accountID: number): Promise<GrokMediaEligibilityState | null> => {
      if (!isGrokOAuthAccount.value || typeof adminAPI.accounts.getGrokMediaEligibility !== 'function') {
        return null
      }
      const requestVersion = ++grokMediaEligibilityRequestVersion
      grokMediaEligibilityLoading.value = true
      grokMediaEligibilityError.value = ''
      try {
        const state = await adminAPI.accounts.getGrokMediaEligibility(accountID)
        if (requestVersion !== grokMediaEligibilityRequestVersion) return null
        grokMediaEligibilityState.value = state
        grokMediaEligibilityMode.value = state.mode
        grokMediaEligibilityInitialMode.value = state.mode
        return state
      } catch (error: any) {
        if (requestVersion !== grokMediaEligibilityRequestVersion) return null
        grokMediaEligibilityError.value = error?.message || t('admin.accounts.grokMediaEligibility.loadFailed')
        return null
      } finally {
        if (requestVersion === grokMediaEligibilityRequestVersion) {
          grokMediaEligibilityLoading.value = false
        }
      }
    }

    const interceptWarmupRequests = ref(false)
    const autoPauseOnExpired = ref(false)
    const autoPause5hThreshold = ref<number | null>(null)
    const autoPause7dThreshold = ref<number | null>(null)
    const autoPause5hDisabled = ref(false)
    const autoPause7dDisabled = ref(false)
    const autoResetCreditEnabled = ref(false)
    const autoResetCredit5hSelected = ref(true)
    const autoResetCredit7dSelected = ref(true)
    const autoResetCredit5hThreshold = ref(100)
    const autoResetCredit7dThreshold = ref(100)
    const mixedScheduling = ref(false) // For antigravity accounts: enable mixed scheduling
    const allowOverages = ref(false) // For antigravity accounts: enable AI Credits overages
    const antigravityProjectId = ref('')
    const antigravityModelRestrictionMode = ref<'whitelist' | 'mapping'>('whitelist')
    const antigravityWhitelistModels = ref<string[]>([])
    const antigravityModelMappings = ref<ModelMapping[]>([])
    const isSyncingAntigravityUpstream = ref(false)
    const tempUnschedEnabled = ref(false)
    const accountSchedulingThresholdOverrideEnabled = ref(false)
    const accountSchedulingThresholdOverrideValue = ref(100)
    const ACCOUNT_SCHEDULING_THRESHOLD_CREDENTIAL_KEY = 'account_scheduling_threshold'
    const supportsAccountSchedulingThresholdOverride = computed(
      () => supportsAccountSchedulingThresholdOverridePlatform(props.account?.platform) && !isOllamaCreditsAccount.value
    )
    const tempUnschedRules = ref<TempUnschedRuleForm[]>([])
    const getModelMappingKey = createStableObjectKeyResolver<ModelMapping>('edit-model-mapping')
    const getOpenAICompactModelMappingKey = createStableObjectKeyResolver<ModelMapping>('edit-openai-compact-model-mapping')
    const getAntigravityModelMappingKey = createStableObjectKeyResolver<ModelMapping>('edit-antigravity-model-mapping')
    const getTempUnschedRuleKey = createStableObjectKeyResolver<TempUnschedRuleForm>('edit-temp-unsched-rule')

    const showMixedChannelWarning = ref(false)
    const mixedChannelWarningDetails = ref<{ groupName: string; currentPlatform: string; otherPlatform: string } | null>(
      null
    )
    const mixedChannelWarningRawMessage = ref('')
    const mixedChannelWarningAction = ref<(() => Promise<void>) | null>(null)
    const antigravityMixedChannelConfirmed = ref(false)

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

    // 与后端 Account.IsTLSFingerprintEnabled 的平台默认保持一致。
    const isCodexTLSPlatform = (platform: string | undefined, type: string | undefined) =>
      platform === 'openai' && (type === 'oauth' || type === 'setup-token' || type === 'apikey')

    // 指纹控件只对能发送专属 ClientHello 的账号出现；范围与后端
    // Account.IsTLSFingerprintEligible 一致。
    const tlsFingerprintEligible = computed(() => {
      const platform = props.account?.platform
      const type = props.account?.type
      if (platform === 'anthropic') return type === 'oauth' || type === 'setup-token'
      return isCodexTLSPlatform(platform, type)
    })

    const tlsFingerprintProfileOptions = computed(() => {
      const codex = isCodexTLSPlatform(props.account?.platform, props.account?.type)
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
    const sessionIdMaskingEnabled = ref(false)
    const cacheTTLOverrideEnabled = ref(false)
    const cacheTTLOverrideTarget = ref<string>('5m')
    const customBaseUrlEnabled = ref(false)
    const customBaseUrl = ref('')

    // OpenAI 自动透传开关（OAuth/API Key）
    const openaiPassthroughEnabled = ref(false)
    const openaiAccountUserAgent = ref('')
    const outboundIdentitySelection = ref<IdentitySelection | null>(null)
    const openaiOAuthSessionSharingEnabled = ref(false)
    const openaiPassthroughModelFilterEnabled = ref(false)
    // OpenAI Codex namespace 工具摊平兼容开关（仅 OAuth），缺省关闭即原样保留
    const openaiFlattenNamespacesEnabled = ref(false)
    const openAILongContextBillingEnabled = ref(false)
    const isValidAutoResetThreshold = (value: number) => Number.isFinite(value) && value >= 0.1 && value <= 100
    const openAIIgnoreDefaultServiceTierDowngradeEnabled = ref(false)
    const ignoreDefaultTierDowngrade = computed<boolean>(() =>
      isCustomOpenAIBaseUrl(editBaseUrl.value) && openAIIgnoreDefaultServiceTierDowngradeEnabled.value
    )
    // OpenAI 订阅档位（Plus / Pro 20x / Pro 5x / Business Standard / Business Premium / Free）手动覆盖值,
    // 存于 credentials.plan_type;'' 表示清空/自动识别
    const editPlanType = ref<string>('')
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
    const codexCLITaskOnlyEnabled = ref(false)
    // 桥接开关由 CodexCLIEditor 自己维护；任务专用账号必须同时打开它，否则既被普通
    // 流量跳过又无法执行 task，所以这里读它的实时值来门控 task-only 开关。
    const codexCLIBridgeEnabled = computed(() => codexCLIEditor.value?.enabled === true)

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

    const codexImageToolMode = ref<CodexImageToolMode>('inherit')

    const anthropicPassthroughEnabled = ref(false)
    const anthropicAPIKeyAuthScheme = ref<AnthropicAPIKeyAuthScheme>('x_api_key')
    const webSearchEmulationMode = ref('default')
    const webSearchGlobalEnabled = ref(false)
    const {
      globalEnabled: quotaNotifyGlobalEnabled,
      state: quotaNotifyState,
      loadGlobalState: loadQuotaNotifyGlobal,
      loadFromExtra: loadQuotaNotifyFromExtra,
      writeToExtra: writeQuotaNotifyToExtra,
      reset: resetQuotaNotify,
    } = useQuotaNotifyState()

    // Load global feature states once
    adminAPI.settings.getWebSearchEmulationConfig().then(cfg => {
      webSearchGlobalEnabled.value = cfg?.enabled === true && (cfg?.providers?.length ?? 0) > 0
    }).catch(() => { webSearchGlobalEnabled.value = false })

    loadQuotaNotifyGlobal()
    const editQuotaLimit = ref<number | null>(null)
    const editQuotaDailyLimit = ref<number | null>(null)
    const editQuotaWeeklyLimit = ref<number | null>(null)
    const editDailyResetMode = ref<'rolling' | 'fixed' | null>(null)
    const editDailyResetHour = ref<number | null>(null)
    const editWeeklyResetMode = ref<'rolling' | 'fixed' | null>(null)
    const editWeeklyResetDay = ref<number | null>(null)
    const editWeeklyResetHour = ref<number | null>(null)
    const editResetTimezone = ref<string | null>(null)
    const codexFingerprintModeOptions = computed(() => [
      { value: 'off' as CodexFingerprintMode, label: t('admin.accounts.openai.codexFingerprintOff') },
      { value: 'device' as CodexFingerprintMode, label: t('admin.accounts.openai.codexFingerprintDevice') },
      { value: 'session' as CodexFingerprintMode, label: t('admin.accounts.openai.codexFingerprintSession') },
      { value: 'full' as CodexFingerprintMode, label: t('admin.accounts.openai.codexFingerprintFull') },
    ])

    const openAIWSModeOptions = computed(() => [
      { value: OPENAI_WS_MODE_OFF, label: t('admin.accounts.openai.wsModeOff') },
      { value: OPENAI_WS_MODE_CTX_POOL, label: t('admin.accounts.openai.wsModeCtxPool') },
      { value: OPENAI_WS_MODE_PASSTHROUGH, label: t('admin.accounts.openai.wsModePassthrough') },
      { value: OPENAI_WS_MODE_HTTP_BRIDGE, label: t('admin.accounts.openai.wsModeHttpBridge') }
    ])
    const openaiResponsesWebSocketV2Mode = computed({
      get: () => {
        if (props.account?.type === 'apikey') {
          return openaiAPIKeyResponsesWebSocketV2Mode.value
        }
        return openaiOAuthResponsesWebSocketV2Mode.value
      },
      set: (mode: OpenAIWSMode) => {
        if (props.account?.type === 'apikey') {
          openaiAPIKeyResponsesWebSocketV2Mode.value = mode
          return
        }
        openaiOAuthResponsesWebSocketV2Mode.value = mode
      }
    })
    const openAIWSModeHintKey = computed(() =>
      resolveOpenAIWSModeHintKey(openaiResponsesWebSocketV2Mode.value)
    )
    const codexImageToolOptions = computed<Array<{
      value: CodexImageToolMode
      label: string
      description: string
      selectedCardClass: string
      selectedDotClass: string
    }>>(() => [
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
    ])
    const codexImageToolBadgeLabel = computed(() => {
      switch (codexImageToolMode.value) {
        case 'enabled':
          return t('admin.accounts.openai.codexImageToolBadgeEnabled')
        case 'disabled':
          return t('admin.accounts.openai.codexImageToolBadgeDisabled')
        case 'block':
          return t('admin.accounts.openai.codexImageToolBadgeBlock')
        default:
          return t('admin.accounts.openai.codexImageToolBadgeInherit')
      }
    })
    const codexImageToolBadgeClass = computed(() => {
      switch (codexImageToolMode.value) {
        case 'enabled':
          return 'bg-emerald-100/[0.15] text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
        case 'disabled':
          return 'bg-amber-100/[0.15] text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
        case 'block':
          return 'bg-rose-100/[0.15] text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
        default:
          return 'surface-inset text-slate-600 dark:text-slate-300'
      }
    })
    const openAICompactModeOptions = computed(() => [
      { value: 'auto', label: t('admin.accounts.openai.compactModeAuto') },
      { value: 'force_on', label: t('admin.accounts.openai.compactModeForceOn') },
      { value: 'force_off', label: t('admin.accounts.openai.compactModeForceOff') }
    ])
    // OpenAI 订阅档位手动覆盖选项(清空 + Plus/Pro/Free;别名/自定义值友好显示且保留 canonical)
    const planTypeOptions = computed(() =>
      buildPlanTypeOptions(editPlanType.value, t('admin.accounts.openai.planTypeClear'))
    )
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
      const extra = props.account?.extra as Record<string, unknown> | undefined
      if (extra?.openai_responses_supported === true) {
        return t('admin.accounts.openai.capabilityResponsesAuto')
      }
      if (extra?.openai_responses_supported === false) {
        return t('admin.accounts.openai.capabilityChatCompletionsAuto')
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
          openAIEndpointCapabilityOptions.value
            .map((option) => option.value)
            .filter((value) => capabilityMap[value] === true)
        )
      }
      return ['chat_completions', 'embeddings']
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
    const normalizeOpenAIResponsesMode = (mode: unknown): OpenAIResponsesMode => {
      if (mode === 'force_responses' || mode === 'force_chat_completions') {
        return mode
      }
      return 'auto'
    }
    const isOpenAIModelRestrictionDisabled = computed(() =>
      props.account?.platform === 'openai' && openaiPassthroughEnabled.value && !openaiPassthroughModelFilterEnabled.value
    )
    const openAIResponsesStatusKey = computed(() => {
      if (openAIResponsesMode.value === 'force_responses') {
        return 'admin.accounts.openai.responsesStatusForcedResponses'
      }
      if (openAIResponsesMode.value === 'force_chat_completions') {
        return 'admin.accounts.openai.responsesStatusForcedChatCompletions'
      }
      const extra = props.account?.extra as Record<string, unknown> | undefined
      if (extra?.openai_responses_supported === true) {
        return 'admin.accounts.openai.responsesStatusAutoSupported'
      }
      if (extra?.openai_responses_supported === false) {
        return 'admin.accounts.openai.responsesStatusAutoUnsupported'
      }
      return 'admin.accounts.openai.responsesStatusAutoUnknown'
    })
    const openAICompactStatusKey = computed(() => {
      const extra = props.account?.extra as Record<string, unknown> | undefined
      if (!props.account || props.account.platform !== 'openai') return ''
      const mode = typeof extra?.openai_compact_mode === 'string' ? extra.openai_compact_mode : 'auto'
      if (mode === 'force_on') return 'admin.accounts.openai.compactSupported'
      if (mode === 'force_off') return 'admin.accounts.openai.compactUnsupported'
      if (typeof extra?.openai_compact_supported === 'boolean') {
        return extra.openai_compact_supported
          ? 'admin.accounts.openai.compactSupported'
          : 'admin.accounts.openai.compactUnsupported'
      }
      return 'admin.accounts.openai.compactAuto'
    })

    // Computed: current preset mappings based on platform
    const presetMappings = computed(() => getPresetMappingsByPlatform(props.account?.platform || 'anthropic'))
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

    // Computed: default base URL based on platform
    const defaultBaseUrl = computed(() => {
      if (props.account?.platform === 'openai') return 'https://api.openai.com'
      if (props.account?.platform === 'gemini') return 'https://generativelanguage.googleapis.com'
      if (props.account?.platform === 'grok') return 'https://api.x.ai/v1'
      if (props.account?.platform === 'typesafe') return 'https://api.typesafe.ai'
      // CN 供应商：按当前模式/协议回落到官方预设（清空输入框提交时使用），
      // 不能落到 anthropic 默认值（会被当 CC base 拼出错误端点）。
      if (props.account && isMultiProtocolApiKeyPlatform(props.account.platform)) {
        return defaultCNBaseUrl(props.account.platform, currentOpenCodeOrCNMode(), editApiProtocol.value)
      }
      return 'https://api.anthropic.com'
    })

    const mixedChannelWarningMessageText = computed(() => {
      if (mixedChannelWarningDetails.value) {
        return t('admin.accounts.mixedChannelWarning', mixedChannelWarningDetails.value)
      }
      return mixedChannelWarningRawMessage.value
    })

    const form = reactive({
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
    })

    const statusOptions = computed(() => {
      const options = [
        { value: 'active', label: t('common.active') },
        { value: 'inactive', label: t('common.inactive') }
      ]
      if (form.status === 'error') {
        options.push({ value: 'error', label: t('admin.accounts.status.error') })
      }
      return options
    })

    const expiresAtInput = computed({
      get: () => formatDateTimeLocal(form.expires_at),
      set: (value: string) => {
        form.expires_at = parseDateTimeLocal(value)
      }
    })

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
      allowedModels.value = parsed.allowedModels
      modelMappings.value = parsed.modelMappings
      modelRestrictionMode.value =
        parsed.modelMappings.length > 0 && parsed.allowedModels.length === 0
          ? 'mapping'
          : 'whitelist'
    }

    const buildModelRestrictionMapping = () =>
      buildModelMappingObject('combined', allowedModels.value, modelMappings.value)

    const applyOpenAIModelMappingCredentials = (credentials: Record<string, unknown>) => {
      const shouldApplyModelMapping = !isOpenAIModelRestrictionDisabled.value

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

      const compactModelMapping = buildModelMappingObject('mapping', [], openAICompactModelMappings.value)
      if (compactModelMapping) {
        credentials.compact_model_mapping = compactModelMapping
      } else {
        delete credentials.compact_model_mapping
      }
    }

    const applyOpenAIAccountUserAgent = (credentials: Record<string, unknown>) => {
      const userAgent = openaiAccountUserAgent.value.trim()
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
      syncingForm.value = true
      void nextTick(() => {
        syncingForm.value = false
      })
      antigravityMixedChannelConfirmed.value = false
      showMixedChannelWarning.value = false
      mixedChannelWarningDetails.value = null
      mixedChannelWarningRawMessage.value = ''
      mixedChannelWarningAction.value = null
      form.name = newAccount.name
      outboundIdentitySelection.value = (newAccount.credentials?.outbound_identity as IdentitySelection | undefined) || null
      form.notes = newAccount.notes || ''
      form.proxy_id = newAccount.proxy_id
      form.concurrency = newAccount.concurrency
      form.load_factor = newAccount.load_factor ?? null
      form.priority = newAccount.priority
      form.rate_multiplier = newAccount.rate_multiplier ?? 1
      form.status = (newAccount.status === 'active' || newAccount.status === 'inactive' || newAccount.status === 'error')
        ? newAccount.status
        : 'active'
      form.group_ids = newAccount.group_ids || []
      form.expires_at = newAccount.expires_at ?? null

      // Load intercept warmup requests setting (applies to all account types)
      const credentials = newAccount.credentials as Record<string, unknown> | undefined
      interceptWarmupRequests.value = credentials?.intercept_warmup_requests === true
      autoPauseOnExpired.value = newAccount.auto_pause_on_expired === true
      editVertexProjectId.value = ''
      editVertexClientEmail.value = ''
      editVertexLocation.value = 'us-central1'
      editVertexApiKey.value = ''
      antigravityProjectId.value =
        newAccount.platform === 'antigravity' &&
        newAccount.type === 'oauth' &&
        typeof credentials?.antigravity_project_id === 'string'
          ? credentials.antigravity_project_id.trim()
          : ''

      // Load mixed scheduling setting (only for antigravity accounts)
      mixedScheduling.value = false
      allowOverages.value = false
        const extra = newAccount.extra as Record<string, unknown> | undefined
        mixedScheduling.value = extra?.mixed_scheduling === true
        allowOverages.value = extra?.allow_overages === true
      upstreamRequestIdHeader.value =
        typeof extra?.upstream_request_id_header === 'string' ? extra.upstream_request_id_header : ''
        openAIImagesUrlToB64JsonEnabled.value = extra?.images_url_to_b64_json === true
        openAIImageGenerationEnabled.value = extra?.openai_image_generation_enabled !== false
        openAIImageSizeTiers.value = readOpenAIImageSizeTiers(extra)
        autoPause5hThreshold.value = typeof extra?.auto_pause_5h_threshold === 'number' ? extra.auto_pause_5h_threshold * 100 : null
        autoPause7dThreshold.value = typeof extra?.auto_pause_7d_threshold === 'number' ? extra.auto_pause_7d_threshold * 100 : null
        autoPause5hDisabled.value = extra?.auto_pause_5h_disabled === true
        autoPause7dDisabled.value = extra?.auto_pause_7d_disabled === true
        autoResetCreditEnabled.value = extra?.auto_reset_credit_enabled === true
        autoResetCredit5hSelected.value = extra?.auto_reset_credit_5h_disabled !== true
        autoResetCredit7dSelected.value = extra?.auto_reset_credit_7d_disabled !== true
        autoResetCredit5hThreshold.value =
            typeof extra?.auto_reset_credit_5h_threshold === 'number' ? extra.auto_reset_credit_5h_threshold * 100 : 100
        autoResetCredit7dThreshold.value =
            typeof extra?.auto_reset_credit_7d_threshold === 'number' ? extra.auto_reset_credit_7d_threshold * 100 : 100

      // Load OpenAI passthrough toggle (OpenAI OAuth/SetupToken/API Key)
      openaiPassthroughEnabled.value = false
      openaiAccountUserAgent.value = ''
      openaiOAuthSessionSharingEnabled.value = false
      openaiPassthroughModelFilterEnabled.value = false
      openaiFlattenNamespacesEnabled.value = false
      openAILongContextBillingEnabled.value = false
      openAIIgnoreDefaultServiceTierDowngradeEnabled.value = false
      editPlanType.value = ''
      openAICompactMode.value = 'auto'
      openAIResponsesMode.value = 'auto'
      openAIEndpointCapabilities.value = ['chat_completions', 'embeddings']
      openAICompactModelMappings.value = []
      openaiOAuthResponsesWebSocketV2Mode.value = OPENAI_WS_MODE_OFF
      openaiAPIKeyResponsesWebSocketV2Mode.value = OPENAI_WS_MODE_OFF
      codexCLIOnlyEnabled.value = false
      codexFingerprintMode.value = 'device'
      codexImageToolMode.value = 'inherit'
      anthropicPassthroughEnabled.value = false
      anthropicAPIKeyAuthScheme.value = 'x_api_key'
      webSearchEmulationMode.value = 'default'
      if (newAccount.platform === 'openai' && (newAccount.type === 'oauth' || newAccount.type === 'setup-token' || newAccount.type === 'apikey')) {
        openaiPassthroughEnabled.value = typeof extra?.openai_passthrough === 'boolean'
          ? extra.openai_passthrough
          : extra?.openai_oauth_passthrough === true
        const sessionPolicy = extra?.openai_oauth_session_policy as Record<string, unknown> | undefined
        openaiOAuthSessionSharingEnabled.value = newAccount.type === 'oauth' && !isSparkShadow.value && sessionPolicy?.enabled === true
        openaiPassthroughModelFilterEnabled.value = extra?.openai_passthrough_model_filter === true
        openaiFlattenNamespacesEnabled.value =
          newAccount.type === 'oauth' && extra?.openai_responses_flatten_namespaces === true
        const longContextBillingValue = extra?.openai_long_context_billing_enabled
        openAILongContextBillingEnabled.value = longContextBillingValue === true
        // plan_type 手动覆盖仅 OAuth 有实际调度语义(IsOpenAIChatGPTSubscription 要求 oauth),故只对 oauth 回填
        editPlanType.value = newAccount.type === 'oauth'
          ? readPlanType(newAccount.credentials as Record<string, unknown> | undefined)
          : ''
        openAICompactMode.value = (extra?.openai_compact_mode as OpenAICompactMode) || 'auto'
        if (newAccount.type === 'apikey') {
          openAIResponsesMode.value = normalizeOpenAIResponsesMode(extra?.openai_responses_mode)
          openAIEndpointCapabilities.value = readOpenAIEndpointCapabilities(
            newAccount.credentials as Record<string, unknown> | undefined
          )
          if (!openAITextGenerationCapabilityEnabled.value) {
            openAIResponsesMode.value = 'auto'
          }
        }
        const codexImageGenerationBridgeValue = typeof extra?.codex_image_generation_bridge === 'boolean'
          ? extra.codex_image_generation_bridge
          : extra?.codex_image_generation_bridge_enabled
        if (extra?.codex_image_generation_explicit_tool_policy === 'strip') {
          codexImageToolMode.value = 'block'
        } else if (codexImageGenerationBridgeValue === true) {
          codexImageToolMode.value = 'enabled'
        } else if (codexImageGenerationBridgeValue === false) {
          codexImageToolMode.value = 'disabled'
        }
        openaiOAuthResponsesWebSocketV2Mode.value = resolveOpenAIWSModeFromExtra(extra, {
          modeKey: 'openai_oauth_responses_websockets_v2_mode',
          enabledKey: 'openai_oauth_responses_websockets_v2_enabled',
          fallbackEnabledKeys: ['responses_websockets_v2_enabled', 'openai_ws_enabled'],
          defaultMode: OPENAI_WS_MODE_OFF
        })
        openaiAPIKeyResponsesWebSocketV2Mode.value = resolveOpenAIWSModeFromExtra(extra, {
          modeKey: 'openai_apikey_responses_websockets_v2_mode',
          enabledKey: 'openai_apikey_responses_websockets_v2_enabled',
          fallbackEnabledKeys: ['responses_websockets_v2_enabled', 'openai_ws_enabled'],
          defaultMode: OPENAI_WS_MODE_OFF
        })
        if (newAccount.type === 'oauth' || newAccount.type === 'setup-token') {
          codexCLIOnlyEnabled.value = extra?.codex_cli_only === true
          codexCLITaskOnlyEnabled.value = extra?.codex_cli_task_only === true
        }
        if (newAccount.type === 'oauth') {
          const fpMode = extra?.codex_fingerprint_mode as string | undefined
          // Missing or invalid legacy values use the device-only default.
          codexFingerprintMode.value = (['off', 'device', 'session', 'full'].includes(fpMode || '')
            ? fpMode as CodexFingerprintMode
            : 'device')
          const envTz = extra?.codex_environment_timezone as string | undefined
          codexEnvironmentTimezone.value = typeof envTz === 'string' ? envTz.trim() : ''
          const egressCountry = extra?.egress_country as string | undefined
          codexEgressCountry.value = typeof egressCountry === 'string' ? egressCountry.trim() : ''
        }
        const credentials = newAccount.credentials as Record<string, unknown> | undefined
            openaiAccountUserAgent.value = !isSparkShadow.value && typeof credentials?.user_agent === 'string'
                ? credentials.user_agent.trim()
                : ''
        const compactMappings = credentials?.compact_model_mapping as Record<string, string> | undefined
        if (compactMappings && typeof compactMappings === 'object') {
          openAICompactModelMappings.value = Object.entries(compactMappings).map(([from, to]) => ({ from, to }))
        }
      }
      if (newAccount.platform === 'anthropic' && newAccount.type === 'apikey') {
        anthropicPassthroughEnabled.value = extra?.anthropic_passthrough === true
        anthropicAPIKeyAuthScheme.value = extra?.anthropic_apikey_auth_scheme === 'authorization_bearer'
          ? 'authorization_bearer'
          : 'x_api_key'
      }
      if ((newAccount.platform === 'anthropic' || newAccount.platform === 'openai') && newAccount.type === 'apikey') {
        // 三态：string "default"/"enabled"/"disabled"，向后兼容旧 bool
        const wsVal = extra?.web_search_emulation
        if (wsVal === 'enabled' || wsVal === 'disabled') {
          webSearchEmulationMode.value = wsVal
        } else if (wsVal === true) {
          webSearchEmulationMode.value = 'enabled'
        } else {
          webSearchEmulationMode.value = 'default'
        }
      }

      // Load quota limit for apikey/bedrock/service_account accounts (bedrock quota is also loaded in its own branch above)
      if (supportsAccountQuota(newAccount.type)) {
        const quotaVal = extra?.quota_limit as number | undefined
        editQuotaLimit.value = (quotaVal && quotaVal > 0) ? quotaVal : null
        const dailyVal = extra?.quota_daily_limit as number | undefined
        editQuotaDailyLimit.value = (dailyVal && dailyVal > 0) ? dailyVal : null
        const weeklyVal = extra?.quota_weekly_limit as number | undefined
        editQuotaWeeklyLimit.value = (weeklyVal && weeklyVal > 0) ? weeklyVal : null
        // Load quota reset mode config
        editDailyResetMode.value = (extra?.quota_daily_reset_mode as 'rolling' | 'fixed') || null
        editDailyResetHour.value = (extra?.quota_daily_reset_hour as number) ?? null
        editWeeklyResetMode.value = (extra?.quota_weekly_reset_mode as 'rolling' | 'fixed') || null
        editWeeklyResetDay.value = (extra?.quota_weekly_reset_day as number) ?? null
        editWeeklyResetHour.value = (extra?.quota_weekly_reset_hour as number) ?? null
        editResetTimezone.value = (extra?.quota_reset_timezone as string) || null
        // Load quota notify config
        loadQuotaNotifyFromExtra(extra)
      } else {
        editQuotaLimit.value = null
        editQuotaDailyLimit.value = null
        editQuotaWeeklyLimit.value = null
        editDailyResetMode.value = null
        editDailyResetHour.value = null
        editWeeklyResetMode.value = null
        editWeeklyResetDay.value = null
        editWeeklyResetHour.value = null
        editResetTimezone.value = null
        resetQuotaNotify()
      }

      // Load antigravity model mapping (Antigravity 只支持映射模式)
      if (newAccount.platform === 'antigravity') {
        const credentials = newAccount.credentials as Record<string, unknown> | undefined

        // Antigravity 始终使用映射模式
        antigravityModelRestrictionMode.value = 'mapping'
        antigravityWhitelistModels.value = []

        // 从 model_mapping 读取映射配置
        const rawAgMapping = credentials?.model_mapping as Record<string, string> | undefined
        if (rawAgMapping && typeof rawAgMapping === 'object') {
          const entries = Object.entries(rawAgMapping)
          // 无论是白名单样式(key===value)还是真正的映射，都统一转换为映射列表
          antigravityModelMappings.value = entries.map(([from, to]) => ({ from, to }))
        } else {
          // 兼容旧数据：从 model_whitelist 读取，转换为映射格式
          const rawWhitelist = credentials?.model_whitelist
          if (Array.isArray(rawWhitelist) && rawWhitelist.length > 0) {
            antigravityModelMappings.value = rawWhitelist
              .map((v) => String(v).trim())
              .filter((v) => v.length > 0)
              .map((m) => ({ from: m, to: m }))
          } else {
            antigravityModelMappings.value = []
          }
        }
      } else {
        antigravityModelRestrictionMode.value = 'mapping'
        antigravityWhitelistModels.value = []
        antigravityModelMappings.value = []
      }

      // Load quota control settings (Anthropic OAuth/SetupToken only)
      loadQuotaControlSettings(newAccount)

      loadTempUnschedRules(credentials)
      loadAccountSchedulingThresholdOverride(newAccount.platform, credentials)

      // Load header override state for eligible account platforms/types
      headerOverrideEnabled.value = false
      headerOverrideRows.value = []
      if (newAccount.credentials && isHeaderOverrideCapable(newAccount.platform, newAccount.type)) {
        const overrideCreds = newAccount.credentials as Record<string, unknown>
        headerOverrideEnabled.value = overrideCreds[HEADER_OVERRIDE_ENABLED_CREDENTIAL_KEY] === true
        headerOverrideRows.value = splitHeaderOverridesObject(
          overrideCreds[HEADER_OVERRIDES_CREDENTIAL_KEY]
        )
      }

      // Load Grok OAuth custom upstream URL state（存储的官方地址视同未定制）
      grokOAuthCustomBaseUrlEnabled.value = false
      grokOAuthBaseUrl.value = ''
      grokMediaEligibilityMode.value = modeFromGrokMediaExtra(extra)
      grokMediaEligibilityInitialMode.value = grokMediaEligibilityMode.value
      grokMediaEligibilityState.value = null
      grokMediaEligibilityError.value = ''
      if (newAccount.platform === 'grok' && newAccount.type === 'oauth') {
        void loadGrokMediaEligibility(newAccount.id)
      } else {
        grokMediaEligibilityRequestVersion++
      }
      if (newAccount.platform === 'grok' && newAccount.type === 'oauth' && newAccount.credentials) {
        const grokCreds = newAccount.credentials as Record<string, unknown>
        if (isCustomGrokBaseUrl(grokCreds.base_url)) {
          grokOAuthCustomBaseUrlEnabled.value = true
          grokOAuthBaseUrl.value = (grokCreds.base_url as string).trim()
        }
      }

      // Initialize API Key fields for apikey type
      if (newAccount.type === 'apikey' && newAccount.credentials) {
        const credentials = newAccount.credentials as Record<string, unknown>
        stepFunUsageQuery.value = stepFunUsageQueryMode(credentials.stepfun_usage_query)
        // 国产供应商：读取 account_mode 与 api_protocol 作为可编辑初始值
        // （编辑弹窗允许修正两者，用于修复早期存错默认值的账号）。
        if (isMultiProtocolApiKeyPlatform(newAccount.platform)) {
          if (newAccount.platform === 'opencode_go') {
            editOpenCodeAccountMode.value = resolveOpenCodeAccountMode(credentials.account_mode)
          } else if (isCNProviderPlatform(newAccount.platform)) {
            editAccountMode.value = credentials.account_mode === 'coding' ? 'coding' : 'payg'
          } else {
            editAccountMode.value = resolveProviderAccountMode(newAccount.platform, credentials.account_mode)
          }
          if (newAccount.platform === 'ollama_cloud') {
            const storedCredit = Number(credentials.monthly_credit_usd)
            editOllamaMonthlyCreditUsd.value = Number.isFinite(storedCredit) && storedCredit > 0 ? String(storedCredit) : '60'
          }
          const storedProtocol = credentials.api_protocol
          editApiProtocol.value =
            storedProtocol === 'adaptive' ||
            storedProtocol === 'chat_completions' ||
            storedProtocol === 'anthropic' ||
            storedProtocol === 'responses'
              ? storedProtocol
              : defaultProviderApiProtocol(newAccount.platform)
          if (!cnSupportsNativeResponses(newAccount.platform, currentOpenCodeOrCNMode()) && editApiProtocol.value === 'responses') {
            editApiProtocol.value = 'chat_completions'
          }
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
          const legacyProtocol: CnNativeApiProtocol = editApiProtocol.value === 'anthropic'
            ? 'anthropic'
            : editApiProtocol.value === 'responses'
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
          editAdaptiveBaseUrls.value = nextAdaptiveBaseUrls
          // 智谱团队版 Coding Plan：回填组织/项目 ID
          if (newAccount.platform === 'zhipu') {
            editZhipuOrganization.value = typeof credentials.zhipu_organization === 'string' ? credentials.zhipu_organization : ''
            editZhipuProject.value = typeof credentials.zhipu_project === 'string' ? credentials.zhipu_project : ''
          }
          if (providerRoutesByModel(newAccount.platform)) {
            editOpenCodeGoProtocolRules.value =
              parseOpenCodeGoProtocolRules(credentials.protocol_rules) ??
              cloneOpenCodeGoProtocolRules(defaultProviderProtocolRules(newAccount.platform, currentOpenCodeOrCNMode()))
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
                  ? defaultCNBaseUrl(newAccount.platform, currentOpenCodeOrCNMode(), editApiProtocol.value)
                  : 'https://api.anthropic.com'
        editBaseUrl.value = isCNApiKeyAccount.value && editApiProtocol.value === 'adaptive'
          ? editAdaptiveBaseUrls.value.chat_completions
          : (credentials.base_url as string) || platformDefaultUrl

        // Load model mappings and detect mode
        loadModelRestrictionFromMapping(credentials.model_mapping as Record<string, unknown> | undefined)
        if (
          (newAccount.platform === 'ollama_cloud' || newAccount.platform === 'typesafe') &&
          allowedModels.value.length === 0 &&
          modelMappings.value.length === 0 &&
          Array.isArray((newAccount.extra as Record<string, unknown> | undefined)?.allowed_models)
        ) {
          const extraAllowed = ((newAccount.extra as Record<string, unknown>).allowed_models as unknown[])
            .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
            .map((item) => item.trim())
          if (extraAllowed.length > 0) {
            allowedModels.value = Array.from(new Set(extraAllowed))
            modelRestrictionMode.value = 'whitelist'
          }
        }

        // Load pool mode
        poolModeEnabled.value = credentials.pool_mode === true
        poolModeRetryCount.value = normalizePoolModeRetryCount(
          Number(credentials.pool_mode_retry_count ?? DEFAULT_POOL_MODE_RETRY_COUNT)
        )
        poolModeRetryStatusCodesInput.value = formatPoolModeRetryStatusCodes(credentials.pool_mode_retry_status_codes)

        explicitCacheUpstreamEnabled.value = credentials.explicit_cache_upstream === true
        explicitCacheUpstreamMaxTTL.value =
          normalizeExplicitCacheUpstreamMaxTTL(credentials.explicit_cache_upstream_max_ttl_seconds) ?? ''

        // Load custom error codes
        customErrorCodesEnabled.value = credentials.custom_error_codes_enabled === true
        const existingErrorCodes = credentials.custom_error_codes as number[] | undefined
        if (existingErrorCodes && Array.isArray(existingErrorCodes)) {
          selectedErrorCodes.value = [...existingErrorCodes]
        } else {
          selectedErrorCodes.value = []
        }

      } else if (newAccount.type === 'bedrock' && newAccount.credentials) {
        const bedrockCreds = newAccount.credentials as Record<string, unknown>
        const authMode = (bedrockCreds.auth_mode as string) || 'sigv4'
        editBedrockRegion.value = (bedrockCreds.aws_region as string) || ''
        editBedrockForceGlobal.value = (bedrockCreds.aws_force_global as string) === 'true'

        if (authMode === 'apikey') {
          editBedrockApiKeyValue.value = ''
        } else {
          editBedrockAccessKeyId.value = (bedrockCreds.aws_access_key_id as string) || ''
          editBedrockSecretAccessKey.value = ''
          editBedrockSessionToken.value = ''
        }

        // Load pool mode for bedrock
        poolModeEnabled.value = bedrockCreds.pool_mode === true
        const retryCount = bedrockCreds.pool_mode_retry_count
        poolModeRetryCount.value = (typeof retryCount === 'number' && retryCount >= 0) ? retryCount : DEFAULT_POOL_MODE_RETRY_COUNT
        poolModeRetryStatusCodesInput.value = formatPoolModeRetryStatusCodes(bedrockCreds.pool_mode_retry_status_codes)

        // Load quota limits for bedrock
        const bedrockExtra = (newAccount.extra as Record<string, unknown>) || {}
        editQuotaLimit.value = typeof bedrockExtra.quota_limit === 'number' ? bedrockExtra.quota_limit : null
        editQuotaDailyLimit.value = typeof bedrockExtra.quota_daily_limit === 'number' ? bedrockExtra.quota_daily_limit : null
        editQuotaWeeklyLimit.value = typeof bedrockExtra.quota_weekly_limit === 'number' ? bedrockExtra.quota_weekly_limit : null
        // Load quota notify for bedrock
        loadQuotaNotifyFromExtra(bedrockExtra)

        // Load model mappings for bedrock
        loadModelRestrictionFromMapping(bedrockCreds.model_mapping as Record<string, unknown> | undefined)
      } else if (newAccount.type === 'upstream' && newAccount.credentials) {
        const credentials = newAccount.credentials as Record<string, unknown>
        editBaseUrl.value = (credentials.base_url as string) || ''
      } else if ((newAccount.platform === 'gemini' || newAccount.platform === 'anthropic') && newAccount.type === 'service_account' && newAccount.credentials) {
        const credentials = newAccount.credentials as Record<string, unknown>
        editVertexProjectId.value = (credentials.project_id as string) || ''
        editVertexClientEmail.value = (credentials.client_email as string) || ''
        editVertexLocation.value = (credentials.location as string) || (credentials.vertex_location as string) || 'us-central1'
        editVertexApiKey.value = ''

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
        editBaseUrl.value = platformDefaultUrl

        // Load model mappings for OAuth accounts with a restriction editor.
        if ((newAccount.platform === 'openai' || newAccount.platform === 'grok' || newAccount.platform === 'stepfun') && newAccount.credentials) {
          const oauthCredentials = newAccount.credentials as Record<string, unknown>
          loadModelRestrictionFromMapping(oauthCredentials.model_mapping as Record<string, unknown> | undefined)
        } else {
          modelRestrictionMode.value = 'whitelist'
          modelMappings.value = []
          allowedModels.value = []
        }
        poolModeEnabled.value = false
        poolModeRetryCount.value = DEFAULT_POOL_MODE_RETRY_COUNT
        poolModeRetryStatusCodesInput.value = ''
        explicitCacheUpstreamEnabled.value = false
        explicitCacheUpstreamMaxTTL.value = ''
        customErrorCodesEnabled.value = false
        selectedErrorCodes.value = []
      }
      editApiKey.value = ''
      openAIIgnoreDefaultServiceTierDowngradeEnabled.value =
        newAccount.platform === 'openai' && newAccount.type === 'apikey' &&
        isCustomOpenAIBaseUrl(editBaseUrl.value) && extra?.[OPENAI_IGNORE_DEFAULT_SERVICE_TIER_DOWNGRADE_EXTRA_KEY] === true
    }

    async function loadTLSProfiles() {
      try {
        const profiles = await adminAPI.tlsFingerprintProfiles.list()
        tlsFingerprintProfiles.value = profiles.map(p => ({ id: p.id, name: p.name }))
      } catch {
        tlsFingerprintProfiles.value = []
      }
    }

    watch(
      [() => props.show, () => props.account],
      ([show, newAccount], [wasShow, previousAccount]) => {
        if (!show || !newAccount) {
          return
        }
        if (!wasShow || newAccount !== previousAccount) {
          syncFormFromAccount(newAccount)
          loadTLSProfiles()
        }
      },
      { immediate: true }
    )

    // Model mapping helpers
    const addModelMapping = () => {
      modelMappings.value.push({ from: '', to: '' })
    }

    const removeModelMapping = (index: number) => {
      modelMappings.value.splice(index, 1)
    }

    const addPresetMapping = (from: string, to: string) => {
      const exists = modelMappings.value.some((m) => m.from === from)
      if (exists) {
        appStore.showInfo(t('admin.accounts.mappingExists', { model: from }))
        return
      }
      modelMappings.value.push({ from, to })
    }

    const addAntigravityModelMapping = () => {
      antigravityModelMappings.value.push({ from: '', to: '' })
    }

    const addOpenAICompactModelMapping = () => {
      openAICompactModelMappings.value.push({ from: '', to: '' })
    }

    const removeOpenAICompactModelMapping = (index: number) => {
      openAICompactModelMappings.value.splice(index, 1)
    }

    const removeAntigravityModelMapping = (index: number) => {
      antigravityModelMappings.value.splice(index, 1)
    }

    const addAntigravityPresetMapping = (from: string, to: string) => {
      const exists = antigravityModelMappings.value.some((m) => m.from === from)
      if (exists) {
        appStore.showInfo(t('admin.accounts.mappingExists', { model: from }))
        return
      }
      antigravityModelMappings.value.push({ from, to })
    }

    const syncAntigravityUpstreamModels = async () => {
      if (!props.account?.id || isSyncingAntigravityUpstream.value) return

      isSyncingAntigravityUpstream.value = true
      try {
        const result = await adminAPI.accounts.syncUpstreamModels(props.account.id)
        const upstreamModels = result.models.map((model) => model.trim()).filter(Boolean)
        if (upstreamModels.length === 0) {
          appStore.showInfo(t('admin.accounts.syncUpstreamModelsEmpty'))
          return
        }

        let addedCount = 0
        for (const model of upstreamModels) {
          const exists = antigravityModelMappings.value.some((mapping) => mapping.from === model)
          if (!exists) {
            antigravityModelMappings.value.push({ from: model, to: model })
            addedCount += 1
          }
        }

        if (result.warnings?.some((warning) => warning.code === 'upstream_model_metadata_incomplete')) {
          appStore.showWarning(t('admin.accounts.syncUpstreamModelsMetadataIncomplete'))
          return
        }
        if (addedCount > 0) {
          appStore.showSuccess(t('admin.accounts.syncUpstreamModelsSuccess', { count: addedCount, total: upstreamModels.length }))
        } else {
          appStore.showInfo(t('admin.accounts.syncUpstreamModelsNoChanges', { count: upstreamModels.length }))
        }
      } catch (error) {
        const message = extractApiErrorMessage(error, t('admin.accounts.syncUpstreamModelsFailed'))
        appStore.showError(t('admin.accounts.syncUpstreamModelsError', { message }))
      } finally {
        isSyncingAntigravityUpstream.value = false
      }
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
        accountSchedulingThresholdOverrideEnabled.value = false
        accountSchedulingThresholdOverrideValue.value = 100
        return
      }
      const value = normalizeAccountSchedulingThresholdOverride(
        credentials?.[ACCOUNT_SCHEDULING_THRESHOLD_CREDENTIAL_KEY]
      )
      accountSchedulingThresholdOverrideEnabled.value = value !== null
      accountSchedulingThresholdOverrideValue.value = value ?? 100
    }

    const applyAccountSchedulingThresholdOverridePatch = (
      credentials: Record<string, unknown>,
      currentCredentials: Record<string, unknown>,
      platform: Account['platform'] | undefined = props.account?.platform
    ) => {
      if (!supportsAccountSchedulingThresholdOverridePlatform(platform)) {
        return
      }
      const current = normalizeAccountSchedulingThresholdOverride(
        currentCredentials[ACCOUNT_SCHEDULING_THRESHOLD_CREDENTIAL_KEY]
      )
      if (isOllamaCreditsAccount.value) {
        if (current !== null) {
          credentials[ACCOUNT_SCHEDULING_THRESHOLD_CREDENTIAL_KEY] = null
        } else {
          delete credentials[ACCOUNT_SCHEDULING_THRESHOLD_CREDENTIAL_KEY]
        }
        return
      }
      if (!accountSchedulingThresholdOverrideEnabled.value) {
        if (current !== null) {
          credentials[ACCOUNT_SCHEDULING_THRESHOLD_CREDENTIAL_KEY] = null
        }
        return
      }
      const next = clampAccountSchedulingThresholdOverride(accountSchedulingThresholdOverrideValue.value)
      if (current !== next) {
        credentials[ACCOUNT_SCHEDULING_THRESHOLD_CREDENTIAL_KEY] = next
      }
    }

    function loadTempUnschedRules(credentials?: Record<string, unknown>) {
      tempUnschedEnabled.value = credentials?.temp_unschedulable_enabled === true
      const rawRules = credentials?.temp_unschedulable_rules
      if (!Array.isArray(rawRules)) {
        tempUnschedRules.value = []
        return
      }

      tempUnschedRules.value = rawRules.map((rule) => {
        const entry = rule as Record<string, unknown>
        const errorCode = toPositiveNumber(entry.error_code)
        return {
          error_code: errorCode,
          keywords: formatTempUnschedKeywords(entry.keywords),
          duration_minutes: toPositiveNumber(entry.duration_minutes),
          description: typeof entry.description === 'string' ? entry.description : '',
          scope: resolveTempUnschedScope(entry.scope, errorCode)
        }
      })
    }

    // Load quota control settings from account (Anthropic OAuth/SetupToken only)
    function loadQuotaControlSettings(account: Account) {
      // Reset all quota control state first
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
        windowCostEnabled.value = true
        windowCostLimit.value = account.window_cost_limit
        windowCostStickyReserve.value = account.window_cost_sticky_reserve ?? 10
      }

      if (account.max_sessions != null && account.max_sessions > 0) {
        sessionLimitEnabled.value = true
        maxSessions.value = account.max_sessions
        sessionIdleTimeout.value = account.session_idle_timeout_minutes ?? 5
      }

      // RPM limit
      if (account.base_rpm != null && account.base_rpm > 0) {
        rpmLimitEnabled.value = true
        baseRpm.value = account.base_rpm
        rpmStrategy.value = (account.rpm_strategy as 'tiered' | 'sticky_exempt') || 'tiered'
        rpmStickyBuffer.value = account.rpm_sticky_buffer ?? null
      }

      // UMQ mode（独立于 RPM 加载，防止编辑无 RPM 账号时丢失已有配置）
      userMsgQueueMode.value = account.user_msg_queue_mode ?? ''

      // Load TLS fingerprint setting
      // 适用账号的 DTO 始终输出解析结果（平台默认或显式值），直接用它渲染开关。
      tlsFingerprintEnabled.value = account.enable_tls_fingerprint === true
      tlsFingerprintProfileId.value = account.tls_fingerprint_profile_id ?? null

      // Load session ID masking setting
      if (account.session_id_masking_enabled === true) {
        sessionIdMaskingEnabled.value = true
      }

      // Load cache TTL override setting
      if (account.cache_ttl_override_enabled === true) {
        cacheTTLOverrideEnabled.value = true
        cacheTTLOverrideTarget.value = account.cache_ttl_override_target || '5m'
      }

      // Load custom base URL setting
      if (account.custom_base_url_enabled === true) {
        customBaseUrlEnabled.value = true
        customBaseUrl.value = account.custom_base_url || ''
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

    const needsMixedChannelCheck = () => props.account?.platform === 'antigravity' || props.account?.platform === 'anthropic'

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
        opts.message || opts.response?.message || t('admin.accounts.failedToUpdate')
      mixedChannelWarningAction.value = opts.onConfirm
      showMixedChannelWarning.value = true
    }

    const withAntigravityConfirmFlag = (payload: Record<string, unknown>) => {
      if (needsMixedChannelCheck() && antigravityMixedChannelConfirmed.value) {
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
      if (antigravityMixedChannelConfirmed.value) {
        return true
      }
      if (!props.account) {
        return false
      }

      try {
        const result = await adminAPI.accounts.checkMixedChannelRisk({
          platform: props.account.platform,
          group_ids: form.group_ids,
          account_id: props.account.id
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
        appStore.showError(error.message || t('admin.accounts.failedToUpdate'))
        return false
      }
    }

    const formatDateTimeLocal = formatDateTimeLocalInput
    const parseDateTimeLocal = parseDateTimeLocalInput

    // Methods
    const handleClose = () => {
      cnOAuthGeneration.value += 1
      antigravityMixedChannelConfirmed.value = false
      clearMixedChannelDialog()
      emit('close')
    }

    const persistGrokMediaEligibility = async (accountID: number, updatedAccount: Account): Promise<Account | null> => {
      if (
        !isGrokOAuthAccount.value ||
        grokMediaEligibilityMode.value === grokMediaEligibilityInitialMode.value ||
        typeof adminAPI.accounts.updateGrokMediaEligibility !== 'function'
      ) {
        return updatedAccount
      }

      try {
        const state = await adminAPI.accounts.updateGrokMediaEligibility(accountID, grokMediaEligibilityMode.value)
        grokMediaEligibilityState.value = state
        grokMediaEligibilityInitialMode.value = state.mode
        const nextExtra = { ...((updatedAccount.extra as Record<string, unknown> | undefined) || {}) }
        if (state.mode === 'auto') {
          delete nextExtra.grok_media_eligible
        } else {
          nextExtra.grok_media_eligible = state.mode === 'enabled'
        }
        updatedAccount.extra = nextExtra
      } catch (error: any) {
        appStore.showError(t('admin.accounts.grokMediaEligibility.partialSave'))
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
      const generation = cnOAuthGeneration.value
      const isCurrent = () => props.show && props.account?.id === id && generation === cnOAuthGeneration.value
      if (!isCurrent()) return
      try {
        const updated = await adminAPI.accounts.getById(id)
        if (!isCurrent()) return
        emit('updated', updated)
        appStore.showSuccess(t('admin.accounts.accountUpdated'))
        handleClose()
      } catch {
        if (!isCurrent()) return
        appStore.showError(t('admin.accounts.oauth.domestic.reload'))
        handleClose()
      }
    }

    const submitUpdateAccount = async (accountID: number, updatePayload: Record<string, unknown>) => {
      if (props.account && (outboundIdentitySelection.value || props.account.credentials?.outbound_identity)) {
        const credentials = (updatePayload.credentials || { ...props.account.credentials }) as Record<string, unknown>
        credentials.outbound_identity = outboundIdentitySelection.value || null
        updatePayload.credentials = credentials
      }
      const editor = codexCLIEditor.value
      const saveSequence = ++accountSaveSequence
      const currentGeneration = cnOAuthGeneration.value
      const isCurrent = () => props.show && props.account?.id === accountID && currentGeneration === cnOAuthGeneration.value
      let accountSaved = false
      submitting.value = true
      try {
        // Capture the original owner and all edits before saving either resource.
        const cliUpdate = editor?.prepareSave()
        if (cliUpdate && (updatePayload.proxy_id ?? 0) !== (props.account?.proxy_id ?? 0)) {
          // The CLI form is bound to the saved route. Changing that route first
          // would inevitably reject the second write with an obsolete owner.
          throw new Error(t('codexCli.account.saveProxyFirst'))
        }
        if (cliUpdate && props.account?.platform === 'openai' && props.account.type === 'apikey') {
          const currentCredentials = props.account.credentials || {}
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
        appStore.showSuccess(t('admin.accounts.accountUpdated'))
        emit('updated', updatedAccount)
        handleClose()
      } catch (error: any) {
        if (!isCurrent()) return
        if (accountSaved) {
          appStore.showError(t('codexCli.account.partialSave'))
          return
        }
        if (error.status === 409 && error.error === 'mixed_channel_warning' && needsMixedChannelCheck()) {
          openMixedChannelDialog({
            message: error.message,
            onConfirm: async () => {
              antigravityMixedChannelConfirmed.value = true
              await submitUpdateAccount(accountID, updatePayload)
            }
          })
          return
        }
        appStore.showError(error.message || t('admin.accounts.failedToUpdate'))
      } finally {
        if (saveSequence === accountSaveSequence) submitting.value = false
      }
    }

    const handleSubmit = async () => {
      if (submitBusy.value || !props.account) return
      submitBusy.value = true
      try {
      const accountID = props.account.id

      if (form.status !== 'active' && form.status !== 'inactive' && form.status !== 'error') {
        appStore.showError(t('admin.accounts.pleaseSelectStatus'))
        return
      }
      if (
        props.account.platform === 'openai' &&
        props.account.type === 'oauth' &&
        !isSparkShadow.value &&
        autoResetCreditEnabled.value
      ) {
        if (!autoResetCredit5hSelected.value && !autoResetCredit7dSelected.value) {
          appStore.showError(t('admin.accounts.autoResetCredit.conditionRequired'))
          return
        }
        if (
          (autoResetCredit5hSelected.value && !isValidAutoResetThreshold(autoResetCredit5hThreshold.value)) ||
          (autoResetCredit7dSelected.value && !isValidAutoResetThreshold(autoResetCredit7dThreshold.value))
        ) {
          appStore.showError(t('admin.accounts.autoResetCredit.thresholdInvalid'))
          return
        }
      }

      const ollamaMonthlyCreditUsd = isOllamaCreditsAccount.value
        ? parseOllamaMonthlyCreditUsd(editOllamaMonthlyCreditUsd.value)
        : null
      if (isOllamaCreditsAccount.value && ollamaMonthlyCreditUsd === null) {
        appStore.showError(t('admin.accounts.ollamaCloud.accountMode.monthlyCreditUsdInvalid'))
        return
      }

      const updatePayload: Record<string, unknown> = { ...form }
      try {
        const currentAccount = await adminAPI.accounts.getById(accountID)
        assertCredentialOwner(credentialOwner(props.account), currentAccount, props.account.type)
        // 后端期望 proxy_id: 0 表示清除代理，而不是 null
        if (updatePayload.proxy_id === null) {
          updatePayload.proxy_id = 0
        }
        if (form.expires_at === null) {
          updatePayload.expires_at = 0
        }
        // 数值字段允许清空编辑（清空后展示淡色默认占位 1），提交时统一归一化
        updatePayload.concurrency = resolvePositiveIntInput(form.concurrency, 1)
        updatePayload.priority = resolvePositiveIntInput(form.priority, 1)
        updatePayload.rate_multiplier = resolveNonNegativeNumberInput(form.rate_multiplier, 1)
        // load_factor: 空值/NaN/0/负数 时发送 0（后端约定 <= 0 = 清除）
        updatePayload.load_factor = resolveOptionalPositiveIntInput(form.load_factor) ?? 0
        updatePayload.auto_pause_on_expired = autoPauseOnExpired.value
        // For apikey type, handle credentials update
        if (props.account.type === 'apikey') {
          const currentCredentials = (props.account.credentials as Record<string, unknown>) || {}
          const newBaseUrl = editBaseUrl.value.trim() || defaultBaseUrl.value
          const shouldApplyModelMapping = !isOpenAIModelRestrictionDisabled.value

          // Always update credentials for apikey type to handle model mapping changes
          const newCredentials: Record<string, unknown> = {
            ...currentCredentials,
            base_url: newBaseUrl
          }
          if (props.account.platform === 'openai'
            && newBaseUrl === (String(currentCredentials.base_url || '').trim() || defaultBaseUrl.value)) {
            // An unchanged effective default must not mutate the saved owner by
            // converting an absent/empty destination into an explicit URL.
            if (Object.prototype.hasOwnProperty.call(currentCredentials, 'base_url')) {
              newCredentials.base_url = currentCredentials.base_url
            } else {
              delete newCredentials.base_url
            }
          }

          // 国产供应商：模式与协议写入凭据（决定额度/余额探测与转发端点/格式）。
          if (isCNApiKeyAccount.value) {
            newCredentials.account_mode = currentOpenCodeOrCNMode()
            if (props.account.platform === 'ollama_cloud') {
              if (ollamaMonthlyCreditUsd !== null) newCredentials.monthly_credit_usd = ollamaMonthlyCreditUsd
              else delete newCredentials.monthly_credit_usd
            }
            newCredentials.api_protocol = editApiProtocol.value
            if (props.account.platform === 'stepfun') {
              newCredentials.region = editBaseUrl.value.startsWith('https://api.stepfun.ai/') ? 'global' : 'cn'
              if (isStepFunPlanCNBase(editBaseUrl.value) && stepFunUsageQuery.value) {
                newCredentials.stepfun_usage_query = stepFunUsageQuery.value
              } else {
                delete newCredentials.stepfun_usage_query
              }
            }
            if (editApiProtocol.value === 'adaptive') {
              const defaults = defaultCNAdaptiveBaseUrls(adaptivePresetPlatform.value, currentOpenCodeOrCNMode())
              const protocolBaseUrls: Record<string, string> = {}
              for (const item of editAdaptiveProtocolOptions.value) {
                protocolBaseUrls[item.value] = (editAdaptiveBaseUrls.value[item.value] || defaults[item.value]).trim()
              }
              newCredentials.api_base_urls = protocolBaseUrls
              newCredentials.base_url = protocolBaseUrls.chat_completions
            } else {
              delete newCredentials.api_base_urls
            }
            if (providerRoutesByModel(props.account.platform)) {
              applyOpenCodeGoProtocolRules(newCredentials, editOpenCodeGoProtocolRules.value, 'edit')
            }
            // 智谱团队版 Coding Plan：组织/项目 ID 写入凭据（非空才写，清空即移除回落个人版路径）
            if (props.account.platform === 'zhipu') {
              const org = editZhipuOrganization.value.trim()
              const project = editZhipuProject.value.trim()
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
            props.account.credentials_status?.has_api_key ?? Boolean(currentCredentials.api_key)
          if (editApiKey.value.trim()) {
            newCredentials.api_key = editApiKey.value.trim()
          } else if (!hasExistingApiKey) {
            appStore.showError(t('admin.accounts.apiKeyIsRequired'))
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
          if (props.account.platform === 'openai') {
            applyOpenAIEndpointCapabilities(newCredentials)
            const compactModelMapping = buildModelMappingObject('mapping', [], openAICompactModelMappings.value)
            if (compactModelMapping) {
              newCredentials.compact_model_mapping = compactModelMapping
            } else {
              delete newCredentials.compact_model_mapping
            }
          }

          // Add pool mode if enabled
          if (poolModeEnabled.value) {
            newCredentials.pool_mode = true
            newCredentials.pool_mode_retry_count = normalizePoolModeRetryCount(poolModeRetryCount.value)
            const parsedRetryStatusCodes = parsePoolModeRetryStatusCodes(poolModeRetryStatusCodesInput.value)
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
            props.account.platform === 'gemini' && !isOfficialGeminiBaseUrl(editBaseUrl.value) && explicitCacheUpstreamEnabled.value,
            explicitCacheUpstreamMaxTTL.value
          )

          // Add custom error codes if enabled
          if (customErrorCodesEnabled.value) {
            newCredentials.custom_error_codes_enabled = true
            newCredentials.custom_error_codes = [...selectedErrorCodes.value]
          } else {
            delete newCredentials.custom_error_codes_enabled
            delete newCredentials.custom_error_codes
          }

          // Add header override if enabled for this API-key platform
          if (isHeaderOverrideCapable(props.account.platform, 'apikey')) {
            if (headerOverrideEnabled.value) {
              const headerError = validateHeaderOverrideRows(headerOverrideRows.value, {
              allowVariables: headerOverrideAllowVariables.value
            })
              if (headerError) {
                appStore.showError(t(`admin.accounts.headerOverride.${headerError}`))
                return
              }
            }
            applyHeaderOverride(newCredentials, headerOverrideEnabled.value, headerOverrideRows.value, 'edit')
          }

          // Add intercept warmup requests setting
          applyInterceptWarmup(newCredentials, interceptWarmupRequests.value, 'edit')
          applyAccountSchedulingThresholdOverridePatch(newCredentials, currentCredentials)
          if (!applyTempUnschedConfig(newCredentials)) {
            return
          }

          updatePayload.credentials = newCredentials
        } else if (props.account.type === 'upstream') {
          const currentCredentials = (props.account.credentials as Record<string, unknown>) || {}
          const newCredentials: Record<string, unknown> = { ...currentCredentials }

          newCredentials.base_url = editBaseUrl.value.trim()

          if (editApiKey.value.trim()) {
            newCredentials.api_key = editApiKey.value.trim()
          }

          // Add intercept warmup requests setting
          applyInterceptWarmup(newCredentials, interceptWarmupRequests.value, 'edit')

          applyAccountSchedulingThresholdOverridePatch(newCredentials, currentCredentials)
          if (!applyTempUnschedConfig(newCredentials)) {
            return
          }

          updatePayload.credentials = newCredentials
        } else if ((props.account.platform === 'gemini' || props.account.platform === 'anthropic') && props.account.type === 'service_account') {
          const currentCredentials = (props.account.credentials as Record<string, unknown>) || {}
          const newCredentials: Record<string, unknown> = { ...currentCredentials }
          const credentialsStatus = props.account.credentials_status

          if (isVertexAPIKeyMode.value) {
            // API Key 已脱敏不再随 credentials 返回，存在性读 credentials_status；留空表示保留原 Key。
            const newApiKey = editVertexApiKey.value.trim()
            const hasExistingApiKey = credentialsStatus
              ? Boolean(credentialsStatus.has_api_key)
              : Boolean(currentCredentials.api_key)
            if (!newApiKey && !hasExistingApiKey) {
              appStore.showError(t('admin.accounts.vertexApiKeyRequired'))
              return
            }
            const projectId = editVertexProjectId.value.trim()
            if (projectId && !editVertexLocation.value.trim()) {
              appStore.showError(t('admin.accounts.vertexLocationRequired'))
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
            newCredentials.location = editVertexLocation.value.trim() || 'global'
          } else {
            if (!editVertexProjectId.value.trim()) {
              appStore.showError(t('admin.accounts.vertexSaJsonMissingProjectId'))
              return
            }
            if (!editVertexClientEmail.value.trim()) {
              appStore.showError(t('admin.accounts.vertexSaJsonMissingClientEmail'))
              return
            }
            if (!editVertexLocation.value.trim()) {
              appStore.showError(t('admin.accounts.vertexLocationRequired'))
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
              appStore.showError(t('admin.accounts.vertexSaJsonRequired'))
              return
            }
            newCredentials.project_id = editVertexProjectId.value.trim()
            newCredentials.client_email = editVertexClientEmail.value.trim()
            newCredentials.location = editVertexLocation.value.trim()
          }
          newCredentials.tier_id = 'vertex'

          // Add model mapping if configured
          const modelMapping = buildModelRestrictionMapping()
          if (modelMapping) {
            newCredentials.model_mapping = modelMapping
          } else {
            delete newCredentials.model_mapping
          }

          applyInterceptWarmup(newCredentials, interceptWarmupRequests.value, 'edit')
          applyAccountSchedulingThresholdOverridePatch(newCredentials, currentCredentials)
          if (!applyTempUnschedConfig(newCredentials)) {
            return
          }

          updatePayload.credentials = newCredentials
        } else if (props.account.type === 'bedrock') {
          const currentCredentials = (props.account.credentials as Record<string, unknown>) || {}
          const newCredentials: Record<string, unknown> = { ...currentCredentials }

          newCredentials.aws_region = editBedrockRegion.value.trim()
          if (editBedrockForceGlobal.value) {
            newCredentials.aws_force_global = 'true'
          } else {
            delete newCredentials.aws_force_global
          }

          if (isBedrockAPIKeyMode.value) {
            // API Key mode: only update api_key if user provided new value
            if (editBedrockApiKeyValue.value.trim()) {
              newCredentials.api_key = editBedrockApiKeyValue.value.trim()
            }
          } else {
            // SigV4 mode
            newCredentials.aws_access_key_id = editBedrockAccessKeyId.value.trim()
            if (editBedrockSecretAccessKey.value.trim()) {
              newCredentials.aws_secret_access_key = editBedrockSecretAccessKey.value.trim()
            }
            if (editBedrockSessionToken.value.trim()) {
              newCredentials.aws_session_token = editBedrockSessionToken.value.trim()
            }
          }

          // Pool mode
          if (poolModeEnabled.value) {
            newCredentials.pool_mode = true
            newCredentials.pool_mode_retry_count = normalizePoolModeRetryCount(poolModeRetryCount.value)
            const parsedRetryStatusCodes = parsePoolModeRetryStatusCodes(poolModeRetryStatusCodesInput.value)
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

          applyInterceptWarmup(newCredentials, interceptWarmupRequests.value, 'edit')
          applyAccountSchedulingThresholdOverridePatch(newCredentials, currentCredentials)
          if (!applyTempUnschedConfig(newCredentials)) {
            return
          }

          updatePayload.credentials = newCredentials
        } else {
          // For oauth/setup-token types, only update intercept_warmup_requests if changed
          const currentCredentials = (props.account.credentials as Record<string, unknown>) || {}
          const newCredentials: Record<string, unknown> = { ...currentCredentials }

          applyInterceptWarmup(newCredentials, interceptWarmupRequests.value, 'edit')
          applyAccountSchedulingThresholdOverridePatch(newCredentials, currentCredentials)
          if (!applyTempUnschedConfig(newCredentials)) {
            return
          }

          updatePayload.credentials = newCredentials
        }

        // OAuth model restrictions use the same credential mapping as API keys.
        if ((props.account.platform === 'openai' || props.account.platform === 'grok' || props.account.platform === 'stepfun') && props.account.type === 'oauth') {
          const currentCredentials = isSparkShadow.value
            ? {}
            : (updatePayload.credentials as Record<string, unknown>) ||
              ((props.account.credentials as Record<string, unknown>) || {})
          const newCredentials: Record<string, unknown> = { ...currentCredentials }
          if (props.account.platform === 'openai') {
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
        if (props.account.platform === 'grok' && props.account.type === 'oauth') {
          const currentCredentials =
            (updatePayload.credentials as Record<string, unknown>) ||
            ((props.account.credentials as Record<string, unknown>) || {})
          const newCredentials: Record<string, unknown> = { ...currentCredentials }

          if (grokOAuthCustomBaseUrlEnabled.value) {
            const trimmedBaseUrl = grokOAuthBaseUrl.value.trim()
            if (!trimmedBaseUrl) {
              appStore.showError(t('admin.accounts.grokCustomBaseUrl.required'))
              return
            }
            if (!/^https?:\/\//i.test(trimmedBaseUrl)) {
              appStore.showError(t('admin.accounts.grokCustomBaseUrl.invalid'))
              return
            }
            newCredentials.base_url = trimmedBaseUrl
          } else {
            delete newCredentials.base_url
          }

          if (headerOverrideEnabled.value) {
            const headerError = validateHeaderOverrideRows(headerOverrideRows.value, {
              allowVariables: headerOverrideAllowVariables.value
            })
            if (headerError) {
              appStore.showError(t(`admin.accounts.headerOverride.${headerError}`))
              return
            }
          }
          applyHeaderOverride(newCredentials, headerOverrideEnabled.value, headerOverrideRows.value, 'edit')

          updatePayload.credentials = newCredentials
        }

        // OpenAI: 手动覆盖订阅档位 plan_type（Plus / Pro 20x / Pro 5x / Business Standard / Business Premium / Free）。
        // 仅 OAuth 非影子账号：
        // 影子账号凭据由母账号管理(且后端会 sanitize),setup-token 无订阅调度语义。
        if (props.account.platform === 'openai' && props.account.type === 'oauth' && !isSparkShadow.value) {
          const currentCredentials = (updatePayload.credentials as Record<string, unknown>) ||
            ((props.account.credentials as Record<string, unknown>) || {})
          updatePayload.credentials = applyPlanType({ ...currentCredentials }, editPlanType.value)
        }

        // Antigravity: persist model mapping to credentials (applies to all antigravity types)
        // Antigravity 只支持映射模式
        if (props.account.platform === 'antigravity') {
          const currentCredentials = (updatePayload.credentials as Record<string, unknown>) ||
            ((props.account.credentials as Record<string, unknown>) || {})
          const newCredentials: Record<string, unknown> = { ...currentCredentials }
          if (props.account.type === 'oauth') {
            applyAntigravityProjectID(newCredentials, antigravityProjectId.value, 'edit')
          }

          // 移除旧字段
          delete newCredentials.model_whitelist
          delete newCredentials.model_mapping

          // 只使用映射模式
          const antigravityModelMapping = buildModelMappingObject(
            'mapping',
            [],
            antigravityModelMappings.value
          )
          if (antigravityModelMapping) {
            newCredentials.model_mapping = antigravityModelMapping
          }

          updatePayload.credentials = newCredentials
        }

        // For antigravity accounts, handle mixed_scheduling and allow_overages in extra
        if (props.account.platform === 'antigravity') {
          const currentExtra = (props.account.extra as Record<string, unknown>) || {}
          const newExtra: Record<string, unknown> = { ...currentExtra }
          if (mixedScheduling.value) {
            newExtra.mixed_scheduling = true
          } else {
            delete newExtra.mixed_scheduling
          }
          if (allowOverages.value) {
            newExtra.allow_overages = true
          } else {
            delete newExtra.allow_overages
          }
          updatePayload.extra = newExtra
        }

        // For Anthropic OAuth/SetupToken accounts, handle quota control settings in extra
        if (props.account.platform === 'anthropic' && (props.account.type === 'oauth' || props.account.type === 'setup-token')) {
          const currentExtra = (updatePayload.extra as Record<string, unknown>) || (props.account.extra as Record<string, unknown>) || {}
          const newExtra: Record<string, unknown> = { ...currentExtra }

          // Window cost limit settings
          if (windowCostEnabled.value && windowCostLimit.value != null && windowCostLimit.value > 0) {
            newExtra.window_cost_limit = windowCostLimit.value
            newExtra.window_cost_sticky_reserve = windowCostStickyReserve.value ?? 10
          } else {
            delete newExtra.window_cost_limit
            delete newExtra.window_cost_sticky_reserve
          }

          // Session limit settings
          if (sessionLimitEnabled.value && maxSessions.value != null && maxSessions.value > 0) {
            newExtra.max_sessions = maxSessions.value
            newExtra.session_idle_timeout_minutes = sessionIdleTimeout.value ?? 5
          } else {
            delete newExtra.max_sessions
            delete newExtra.session_idle_timeout_minutes
          }

          // RPM limit settings
          if (rpmLimitEnabled.value) {
            const DEFAULT_BASE_RPM = 15
            newExtra.base_rpm = (baseRpm.value != null && baseRpm.value > 0)
              ? baseRpm.value
              : DEFAULT_BASE_RPM
            newExtra.rpm_strategy = rpmStrategy.value
            if (rpmStickyBuffer.value != null && rpmStickyBuffer.value > 0) {
              newExtra.rpm_sticky_buffer = rpmStickyBuffer.value
            } else {
              delete newExtra.rpm_sticky_buffer
            }
          } else {
            delete newExtra.base_rpm
            delete newExtra.rpm_strategy
            delete newExtra.rpm_sticky_buffer
          }

          // UMQ mode（独立于 RPM 保存）
          if (userMsgQueueMode.value) {
            newExtra.user_msg_queue_mode = userMsgQueueMode.value
          } else {
            delete newExtra.user_msg_queue_mode
          }
          delete newExtra.user_msg_queue_enabled  // 清理旧字段

          // TLS fingerprint setting
          if (tlsFingerprintEnabled.value) {
            newExtra.enable_tls_fingerprint = true
            if (tlsFingerprintProfileId.value) {
              newExtra.tls_fingerprint_profile_id = tlsFingerprintProfileId.value
            } else {
              delete newExtra.tls_fingerprint_profile_id
            }
          } else if (isCodexTLSPlatform(props.account?.platform, props.account?.type)) {
            // OpenAI 账号默认开启官方 Codex CLI 兼容握手，关闭时必须显式写入 false。
            newExtra.enable_tls_fingerprint = false
            delete newExtra.tls_fingerprint_profile_id
          } else {
            delete newExtra.enable_tls_fingerprint
            delete newExtra.tls_fingerprint_profile_id
          }

          // Session ID masking setting
          if (sessionIdMaskingEnabled.value) {
            newExtra.session_id_masking_enabled = true
          } else {
            delete newExtra.session_id_masking_enabled
          }

          // Cache TTL override setting
          if (cacheTTLOverrideEnabled.value) {
            newExtra.cache_ttl_override_enabled = true
            newExtra.cache_ttl_override_target = cacheTTLOverrideTarget.value
          } else {
            delete newExtra.cache_ttl_override_enabled
            delete newExtra.cache_ttl_override_target
          }

          // Custom base URL relay setting
          if (customBaseUrlEnabled.value && customBaseUrl.value.trim()) {
            newExtra.custom_base_url_enabled = true
            newExtra.custom_base_url = customBaseUrl.value.trim()
          } else {
            delete newExtra.custom_base_url_enabled
            delete newExtra.custom_base_url
          }

          updatePayload.extra = newExtra
        }

        // For Anthropic API Key accounts, handle passthrough mode + web search emulation in extra
        if (props.account.platform === 'anthropic' && props.account.type === 'apikey') {
          const currentExtra = (updatePayload.extra as Record<string, unknown>) || (props.account.extra as Record<string, unknown>) || {}
          const newExtra: Record<string, unknown> = { ...currentExtra }
          if (anthropicPassthroughEnabled.value) {
            newExtra.anthropic_passthrough = true
          } else {
            delete newExtra.anthropic_passthrough
          }
          if (anthropicAPIKeyAuthScheme.value === 'authorization_bearer') {
            newExtra.anthropic_apikey_auth_scheme = 'authorization_bearer'
          } else {
            delete newExtra.anthropic_apikey_auth_scheme
          }
          if (webSearchEmulationMode.value === 'default') {
            delete newExtra.web_search_emulation
          } else {
            newExtra.web_search_emulation = webSearchEmulationMode.value
          }
          updatePayload.extra = newExtra
        }

        // For OpenAI OAuth/SetupToken/API Key accounts, handle passthrough mode in extra
        if (props.account.platform === 'openai' && (props.account.type === 'oauth' || props.account.type === 'setup-token' || props.account.type === 'apikey')) {
          const currentExtra = (props.account.extra as Record<string, unknown>) || {}
          const newExtra: Record<string, unknown> = { ...currentExtra }
          const hadCodexCLIOnlyEnabled = currentExtra.codex_cli_only === true
          if (props.account.type === 'oauth' || props.account.type === 'setup-token') {
            newExtra.openai_oauth_responses_websockets_v2_mode = openaiOAuthResponsesWebSocketV2Mode.value
            newExtra.openai_oauth_responses_websockets_v2_enabled = isOpenAIWSModeEnabled(openaiOAuthResponsesWebSocketV2Mode.value)
          } else if (props.account.type === 'apikey') {
            newExtra.openai_apikey_responses_websockets_v2_mode = openaiAPIKeyResponsesWebSocketV2Mode.value
            newExtra.openai_apikey_responses_websockets_v2_enabled = isOpenAIWSModeEnabled(openaiAPIKeyResponsesWebSocketV2Mode.value)
          }
          delete newExtra.responses_websockets_v2_enabled
          delete newExtra.openai_ws_enabled
          delete newExtra.openai_oauth_passthrough
          if (openaiPassthroughEnabled.value) {
            newExtra.openai_passthrough = true
          } else {
            delete newExtra.openai_passthrough
          }
          if (!isSparkShadow.value && props.account.type === 'oauth' && openaiOAuthSessionSharingEnabled.value) {
            newExtra.openai_oauth_session_policy = {
              enabled: true,
              allowed_group_ids: [...form.group_ids]
            }
          } else {
            delete newExtra.openai_oauth_session_policy
          }
          if (openaiPassthroughEnabled.value && openaiPassthroughModelFilterEnabled.value) {
            newExtra.openai_passthrough_model_filter = true
          } else {
            delete newExtra.openai_passthrough_model_filter
          }
          // 缺省即保留 namespace，不写空值，避免 extra 里堆积默认项
          if (props.account.type === 'oauth' && openaiFlattenNamespacesEnabled.value) {
            newExtra.openai_responses_flatten_namespaces = true
          } else {
            delete newExtra.openai_responses_flatten_namespaces
          }
          if (isSparkShadow.value) {
            delete newExtra.openai_long_context_billing_enabled
          } else {
            newExtra.openai_long_context_billing_enabled = openAILongContextBillingEnabled.value
          }
            if (!isSparkShadow.value) {
                const currentCredentials = (updatePayload.credentials as Record<string, unknown>) ||
                    ((props.account.credentials as Record<string, unknown>) || {})
                const newCredentials: Record<string, unknown> = { ...currentCredentials }
                applyOpenAIAccountUserAgent(newCredentials)
                updatePayload.credentials = newCredentials
            }
          if (props.account.type === 'apikey' && ignoreDefaultTierDowngrade.value) {
            newExtra[OPENAI_IGNORE_DEFAULT_SERVICE_TIER_DOWNGRADE_EXTRA_KEY] = true
          } else {
            delete newExtra[OPENAI_IGNORE_DEFAULT_SERVICE_TIER_DOWNGRADE_EXTRA_KEY]
          }
          if (openAICompactMode.value === 'auto') {
            delete newExtra.openai_compact_mode
          } else {
            newExtra.openai_compact_mode = openAICompactMode.value
          }
            if (props.account.type === 'apikey') {
            if (!openAITextGenerationCapabilityEnabled.value || openAIResponsesMode.value === 'auto') {
              delete newExtra.openai_responses_mode
            } else {
              newExtra.openai_responses_mode = openAIResponsesMode.value
            }
                if (openAIImagesUrlToB64JsonEnabled.value) {
                    newExtra.images_url_to_b64_json = true
                } else {
                    delete newExtra.images_url_to_b64_json
                }
                if (webSearchEmulationMode.value === 'default') {
                    delete newExtra.web_search_emulation
                } else {
                    newExtra.web_search_emulation = webSearchEmulationMode.value
                }
            }
            applyOpenAIImageSizeTiersToExtra(newExtra, openAIImageSizeTiers.value)
            if (openAIImageGenerationEnabled.value) {
                delete newExtra.openai_image_generation_enabled
            } else {
                newExtra.openai_image_generation_enabled = false
            }
            if (autoPause5hThreshold.value != null && autoPause5hThreshold.value > 0) {
                newExtra.auto_pause_5h_threshold = autoPause5hThreshold.value / 100
            } else {
                delete newExtra.auto_pause_5h_threshold
            }
            if (autoPause7dThreshold.value != null && autoPause7dThreshold.value > 0) {
                newExtra.auto_pause_7d_threshold = autoPause7dThreshold.value / 100
            } else {
                delete newExtra.auto_pause_7d_threshold
            }
            if (autoPause5hDisabled.value) {
                newExtra.auto_pause_5h_disabled = true
            } else {
                delete newExtra.auto_pause_5h_disabled
            }
            if (autoPause7dDisabled.value) {
                newExtra.auto_pause_7d_disabled = true
            } else {
                delete newExtra.auto_pause_7d_disabled
            }
            if (props.account.type === 'oauth' && !isSparkShadow.value) {
                newExtra.auto_reset_credit_enabled = autoResetCreditEnabled.value
                newExtra.auto_reset_credit_5h_disabled = !autoResetCredit5hSelected.value
                newExtra.auto_reset_credit_7d_disabled = !autoResetCredit7dSelected.value
                const assignAutoResetThreshold = (
                    key: 'auto_reset_credit_5h_threshold' | 'auto_reset_credit_7d_threshold',
                    draft: number
                ) => {
                    const saved = props.account?.extra?.[key]
                    if (isValidAutoResetThreshold(draft)) {
                        newExtra[key] = draft / 100
                    } else if (typeof saved === 'number' && isValidAutoResetThreshold(saved * 100)) {
                        newExtra[key] = saved
                    } else {
                        delete newExtra[key]
                    }
                }
                assignAutoResetThreshold('auto_reset_credit_5h_threshold', autoResetCredit5hThreshold.value)
                assignAutoResetThreshold('auto_reset_credit_7d_threshold', autoResetCredit7dThreshold.value)
            }
            // 运行态只允许后端服务更新，账号编辑不得回写旧状态。
            delete newExtra.codex_auto_reset_credit_state

            delete newExtra.codex_image_generation_bridge_enabled
          switch (codexImageToolMode.value) {
            case 'enabled':
            case 'disabled':
              newExtra.codex_image_generation_bridge = codexImageToolMode.value === 'enabled'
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

          if (props.account.type === 'oauth' || props.account.type === 'setup-token') {
            if (codexCLIOnlyEnabled.value) {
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
          if (codexCLITaskOnlyEnabled.value) {
            newExtra.codex_cli_task_only = true
          } else {
            delete newExtra.codex_cli_task_only
          }

          // Every mode is persisted explicitly so account behavior is version-independent.
          if (props.account.type === 'oauth' && !isSparkShadow.value) {
            newExtra.codex_fingerprint_mode = codexFingerprintMode.value
            const envTz = codexEnvironmentTimezone.value.trim()
            if (envTz) {
              newExtra.codex_environment_timezone = envTz
            } else {
              // Empty means "follow the global default"; drop the stale key.
              delete newExtra.codex_environment_timezone
            }
            const egressCountry = codexEgressCountry.value.trim().toUpperCase()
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
        if (supportsAccountQuota(props.account.type)) {
          const currentExtra = (updatePayload.extra as Record<string, unknown>) ||
            (props.account.extra as Record<string, unknown>) || {}
          const newExtra: Record<string, unknown> = { ...currentExtra }
          if ((props.account.platform === 'ollama_cloud' || props.account.platform === 'typesafe') && !isOpenAIModelRestrictionDisabled.value) {
            delete newExtra.allowed_models
          }
          // Total quota
          if (editQuotaLimit.value != null && editQuotaLimit.value > 0) {
            newExtra.quota_limit = editQuotaLimit.value
          } else {
            delete newExtra.quota_limit
          }
          // Daily quota
          if (editQuotaDailyLimit.value != null && editQuotaDailyLimit.value > 0) {
            newExtra.quota_daily_limit = editQuotaDailyLimit.value
          } else {
            delete newExtra.quota_daily_limit
            delete newExtra.quota_daily_used
            delete newExtra.quota_daily_start
          }
          // Weekly quota
          if (editQuotaWeeklyLimit.value != null && editQuotaWeeklyLimit.value > 0) {
            newExtra.quota_weekly_limit = editQuotaWeeklyLimit.value
          } else {
            delete newExtra.quota_weekly_limit
            delete newExtra.quota_weekly_used
            delete newExtra.quota_weekly_start
          }
          // Quota reset mode config
          if (editDailyResetMode.value === 'fixed') {
            newExtra.quota_daily_reset_mode = 'fixed'
            newExtra.quota_daily_reset_hour = editDailyResetHour.value ?? 0
          } else {
            delete newExtra.quota_daily_reset_mode
            delete newExtra.quota_daily_reset_hour
          }
          if (editWeeklyResetMode.value === 'fixed') {
            newExtra.quota_weekly_reset_mode = 'fixed'
            newExtra.quota_weekly_reset_day = editWeeklyResetDay.value ?? 1
            newExtra.quota_weekly_reset_hour = editWeeklyResetHour.value ?? 0
          } else {
            delete newExtra.quota_weekly_reset_mode
            delete newExtra.quota_weekly_reset_day
            delete newExtra.quota_weekly_reset_hour
          }
          if (editDailyResetMode.value === 'fixed' || editWeeklyResetMode.value === 'fixed') {
            newExtra.quota_reset_timezone = editResetTimezone.value || 'UTC'
          } else {
            delete newExtra.quota_reset_timezone
          }
          // Quota notify config
          writeQuotaNotifyToExtra(newExtra, 'update')
          updatePayload.extra = newExtra
        }

        const currentExtra = (updatePayload.extra as Record<string, unknown>) ||
          (props.account.extra as Record<string, unknown>) || {}
        const normalizedExtra: Record<string, unknown> = { ...currentExtra }
        const upstreamHeader = upstreamRequestIdHeader.value.trim()
        if (upstreamHeader) {
          normalizedExtra.upstream_request_id_header = upstreamHeader
        } else {
          delete normalizedExtra.upstream_request_id_header
        }
        updatePayload.extra = normalizedExtra

        if (
          updatePayload.extra &&
          typeof updatePayload.extra === 'object' &&
          !(props.account.platform === 'openai' && props.account.type === 'oauth' && !isSparkShadow.value)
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
        appStore.showError(error.message || t('admin.accounts.failedToUpdate'))
      }
      } finally {
        submitBusy.value = false
      }
    }

    // Handle mixed channel warning confirmation
    const handleMixedChannelConfirm = async () => {
      const action = mixedChannelWarningAction.value
      if (!action) {
        clearMixedChannelDialog()
        return
      }
      clearMixedChannelDialog()
      submitting.value = true
      try {
        await action()
      } finally {
        submitting.value = false
      }
    }

    const handleMixedChannelCancel = () => {
      clearMixedChannelDialog()
    }

    return { t, handleClose, handleSubmit, syncGrokDiagnostics, parsePoolModeRetryStatusCodes, formatPoolModeRetryStatusCodes, normalizedGrokMapping, sameGrokMapping, handleCNOAuthCompleted, form, onCnPresetSelect, currentOpenCodeOrCNMode, requestGrokCatalogSync, refreshGrokDiagnostics, getModelMappingKey, removeModelMapping, addModelMapping, addPresetMapping, MAX_POOL_MODE_RETRY_COUNT, DEFAULT_POOL_MODE_RETRY_COUNT, DEFAULT_POOL_MODE_RETRY_STATUS_CODES, toggleErrorCode, addCustomErrorCode, removeErrorCode, buildTempUnschedRules, syncAntigravityUpstreamModels, getAntigravityModelMappingKey, removeAntigravityModelMapping, addAntigravityModelMapping, addAntigravityPresetMapping, addTempUnschedRule, getTempUnschedRuleKey, moveTempUnschedRule, removeTempUnschedRule, browserTimeZone, toggleOpenAIEndpointCapability, handleOllamaCloudUsageUpdated, quotaNotifyGlobalEnabled, quotaNotifyState, getOpenAICompactModelMappingKey, removeOpenAICompactModelMapping, addOpenAICompactModelMapping, handleMixedChannelConfirm, handleMixedChannelCancel, submitting, cnOAuthGeneration, openaiAccountUserAgent, outboundIdentitySelection, editBaseUrl, baseUrlHint, cnPresetPlatform, cnPresetMode, editApiProtocol, isCNApiKeyAccount, editAdaptiveProtocolOptions, editAdaptiveBaseUrls, stepFunUsageQuery, editOpenCodeAccountMode, genericAccountModes, editAccountMode, isGenericMultiProtocolAccount, editOllamaMonthlyCreditUsd, isOllamaCreditsAccount, cnAccountModeOptions, cnProtocolOptions, cnProtocolDescKey, editOpenCodeGoProtocolRules, editZhipuOrganization, editZhipuProject, editApiKey, isOpenAIModelRestrictionDisabled, modelRestrictionMode, grokDiagnostics, diagnosticsLoading, grokDiagnosticsDirty, diagnosticsRefreshFailed, isGrokCatalogSyncing, grokApiKeyWhitelistRef, modelMappings, grokUpstreamModels, allowedModels, presetMappings, poolModeEnabled, poolModeRetryCount, poolModeRetryStatusCodesInput, explicitCacheUpstreamEnabled, explicitCacheUpstreamMaxTTL, customErrorCodesEnabled, selectedErrorCodes, customErrorCodeInput, grokMediaEligibilityLoading, grokMediaEligibilityMode, grokMediaEligibilityError, grokMediaEligibilityState, isGrokOAuthAccount, grokOAuthCustomBaseUrlEnabled, grokOAuthBaseUrl, headerOverrideEnabled, headerOverrideRows, headerOverrideAllowVariables, headerOverrideCapable, grokOAuthWhitelistRef, editVertexApiKey, isVertexAPIKeyMode, editVertexProjectId, editVertexClientEmail, editVertexLocation, editBedrockAccessKeyId, editBedrockSecretAccessKey, editBedrockSessionToken, isBedrockAPIKeyMode, editBedrockApiKeyValue, editBedrockRegion, editBedrockForceGlobal, bedrockPresets, antigravityProjectId, isSyncingAntigravityUpstream, antigravityModelMappings, antigravityPresetMappings, tempUnschedEnabled, tempUnschedPresets, tempUnschedRules, tempUnschedScopeOptions, accountSchedulingThresholdOverrideEnabled, accountSchedulingThresholdOverrideValue, supportsAccountSchedulingThresholdOverride, interceptWarmupRequests, isSparkShadow, upstreamRequestIdHeader, expiresAtInput, openaiPassthroughEnabled, openaiPassthroughModelFilterEnabled, codexCLIEditor, openaiOAuthSessionSharingEnabled, openaiFlattenNamespacesEnabled, codexCLIBridgeEnabled, codexCLITaskOnlyEnabled, codexImageToolBadgeClass, codexImageToolBadgeLabel, codexImageToolOptions, codexImageToolMode, openAIWSModeHintKey, openAIWSModeOptions, openaiResponsesWebSocketV2Mode, openAIResponsesModeOptions, openAITextGenerationCapabilityEnabled, openAIResponsesMode, openAIResponsesStatusKey, openAIImagesUrlToB64JsonEnabled, openAIEndpointCapabilityOptions, openAIEndpointCapabilities, openAIImageGenerationEnabled, openAIImageSizeTiers, anthropicPassthroughEnabled, anthropicAPIKeyAuthScheme, webSearchEmulationMode, webSearchGlobalEnabled, editQuotaLimit, editQuotaDailyLimit, editQuotaWeeklyLimit, editDailyResetMode, editDailyResetHour, editWeeklyResetMode, editWeeklyResetDay, editWeeklyResetHour, editResetTimezone, openAILongContextBillingEnabled, hideAccountLongContextBilling, ignoreDefaultTierDowngrade, openAIIgnoreDefaultServiceTierDowngradeEnabled, codexCLIOnlyEnabled, codexFingerprintModeOptions, codexFingerprintMode, codexTimezoneOptions, codexEnvironmentTimezone, codexEgressCountryOptions, codexEgressCountry, planTypeOptions, editPlanType, openAICompactModeOptions, openAICompactMode, openAICompactStatusKey, openAICompactModelMappings, autoPauseOnExpired, autoPause5hDisabled, autoPause5hThreshold, autoPause7dDisabled, autoPause7dThreshold, autoResetCreditEnabled, autoResetCredit5hSelected, autoResetCredit5hThreshold, autoResetCredit7dSelected, autoResetCredit7dThreshold, windowCostEnabled, windowCostLimit, windowCostStickyReserve, sessionLimitEnabled, maxSessions, sessionIdleTimeout, rpmLimitEnabled, baseRpm, rpmStrategy, rpmStickyBuffer, umqModeOptions, userMsgQueueMode, sessionIdMaskingEnabled, cacheTTLOverrideEnabled, cacheTTLOverrideTarget, customBaseUrlEnabled, customBaseUrl, tlsFingerprintEnabled, tlsFingerprintProfileOptions, tlsFingerprintProfileId, tlsFingerprintEligible, statusOptions, mixedScheduling, allowOverages, selectableGroups, showMixedChannelWarning, mixedChannelWarningMessageText }
  }, rawProps)
  const { t, handleClose, handleSubmit, handleCNOAuthCompleted, form, onCnPresetSelect, currentOpenCodeOrCNMode, requestGrokCatalogSync, refreshGrokDiagnostics, getModelMappingKey, removeModelMapping, addModelMapping, addPresetMapping, MAX_POOL_MODE_RETRY_COUNT, DEFAULT_POOL_MODE_RETRY_COUNT, DEFAULT_POOL_MODE_RETRY_STATUS_CODES, toggleErrorCode, addCustomErrorCode, removeErrorCode, syncAntigravityUpstreamModels, getAntigravityModelMappingKey, removeAntigravityModelMapping, addAntigravityModelMapping, addAntigravityPresetMapping, addTempUnschedRule, getTempUnschedRuleKey, moveTempUnschedRule, removeTempUnschedRule, browserTimeZone, toggleOpenAIEndpointCapability, handleOllamaCloudUsageUpdated, quotaNotifyGlobalEnabled, quotaNotifyState, getOpenAICompactModelMappingKey, removeOpenAICompactModelMapping, addOpenAICompactModelMapping, handleMixedChannelConfirm, handleMixedChannelCancel, submitting, cnOAuthGeneration, openaiAccountUserAgent, outboundIdentitySelection, editBaseUrl, baseUrlHint, cnPresetPlatform, cnPresetMode, editApiProtocol, isCNApiKeyAccount, editAdaptiveProtocolOptions, editAdaptiveBaseUrls, stepFunUsageQuery, editOpenCodeAccountMode, genericAccountModes, editAccountMode, isGenericMultiProtocolAccount, editOllamaMonthlyCreditUsd, isOllamaCreditsAccount, cnAccountModeOptions, cnProtocolOptions, cnProtocolDescKey, editOpenCodeGoProtocolRules, editZhipuOrganization, editZhipuProject, editApiKey, isOpenAIModelRestrictionDisabled, modelRestrictionMode, grokDiagnostics, diagnosticsLoading, grokDiagnosticsDirty, diagnosticsRefreshFailed, isGrokCatalogSyncing, grokApiKeyWhitelistRef, modelMappings, grokUpstreamModels, allowedModels, presetMappings, poolModeEnabled, poolModeRetryCount, poolModeRetryStatusCodesInput, explicitCacheUpstreamEnabled, explicitCacheUpstreamMaxTTL, customErrorCodesEnabled, selectedErrorCodes, customErrorCodeInput, grokMediaEligibilityLoading, grokMediaEligibilityMode, grokMediaEligibilityError, grokMediaEligibilityState, isGrokOAuthAccount, grokOAuthCustomBaseUrlEnabled, grokOAuthBaseUrl, headerOverrideEnabled, headerOverrideRows, headerOverrideAllowVariables, headerOverrideCapable, grokOAuthWhitelistRef, editVertexApiKey, isVertexAPIKeyMode, editVertexProjectId, editVertexLocation, editBedrockAccessKeyId, editBedrockSecretAccessKey, editBedrockSessionToken, isBedrockAPIKeyMode, editBedrockApiKeyValue, editBedrockRegion, editBedrockForceGlobal, bedrockPresets, antigravityProjectId, isSyncingAntigravityUpstream, antigravityModelMappings, antigravityPresetMappings, tempUnschedEnabled, tempUnschedPresets, tempUnschedRules, tempUnschedScopeOptions, accountSchedulingThresholdOverrideEnabled, accountSchedulingThresholdOverrideValue, supportsAccountSchedulingThresholdOverride, interceptWarmupRequests, isSparkShadow, upstreamRequestIdHeader, expiresAtInput, openaiPassthroughEnabled, openaiPassthroughModelFilterEnabled, codexCLIEditor, openaiOAuthSessionSharingEnabled, openaiFlattenNamespacesEnabled, codexCLIBridgeEnabled, codexCLITaskOnlyEnabled, codexImageToolBadgeClass, codexImageToolBadgeLabel, codexImageToolOptions, codexImageToolMode, openAIWSModeHintKey, openAIWSModeOptions, openaiResponsesWebSocketV2Mode, openAIResponsesModeOptions, openAITextGenerationCapabilityEnabled, openAIResponsesMode, openAIResponsesStatusKey, openAIImagesUrlToB64JsonEnabled, openAIEndpointCapabilityOptions, openAIEndpointCapabilities, openAIImageGenerationEnabled, openAIImageSizeTiers, anthropicPassthroughEnabled, anthropicAPIKeyAuthScheme, webSearchEmulationMode, webSearchGlobalEnabled, editQuotaLimit, editQuotaDailyLimit, editQuotaWeeklyLimit, editDailyResetMode, editDailyResetHour, editWeeklyResetMode, editWeeklyResetDay, editWeeklyResetHour, editResetTimezone, openAILongContextBillingEnabled, hideAccountLongContextBilling, ignoreDefaultTierDowngrade, openAIIgnoreDefaultServiceTierDowngradeEnabled, codexCLIOnlyEnabled, codexFingerprintModeOptions, codexFingerprintMode, codexTimezoneOptions, codexEnvironmentTimezone, codexEgressCountryOptions, codexEgressCountry, planTypeOptions, editPlanType, openAICompactModeOptions, openAICompactMode, openAICompactStatusKey, openAICompactModelMappings, autoPauseOnExpired, autoPause5hDisabled, autoPause5hThreshold, autoPause7dDisabled, autoPause7dThreshold, autoResetCreditEnabled, autoResetCredit5hSelected, autoResetCredit5hThreshold, autoResetCredit7dSelected, autoResetCredit7dThreshold, windowCostEnabled, windowCostLimit, windowCostStickyReserve, sessionLimitEnabled, maxSessions, sessionIdleTimeout, rpmLimitEnabled, baseRpm, rpmStrategy, rpmStickyBuffer, umqModeOptions, userMsgQueueMode, sessionIdMaskingEnabled, cacheTTLOverrideEnabled, cacheTTLOverrideTarget, customBaseUrlEnabled, customBaseUrl, tlsFingerprintEnabled, tlsFingerprintProfileOptions, tlsFingerprintProfileId, tlsFingerprintEligible, statusOptions, mixedScheduling, allowOverages, selectableGroups, showMixedChannelWarning, mixedChannelWarningMessageText } = $s
  return (() => {
    if (!rawProps.account) return null
    const props = rawProps as Props & { account: Account }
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
                      disabled={submitting.value}
                      data-tour="account-form-submit">
                      {submitting.value ? <svg className="-ml-1 mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75"
                            fill="currentColor"
                            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg> : null}
                      {submitting.value ? t('admin.accounts.updating') : t('common.update')}
                    </button>
                  </div> : null}</Fragment>}>
              {props.account ? <form className="space-y-5"
                  id="edit-account-form"
                  onSubmit={($event: any) => { $event.preventDefault(); handleSubmit() }}>
                  {props.account.type === 'oauth' && isCNOAuthPlatform(props.account.platform) ? <CNOAuthPanel platform={props.account.platform}
                      accountId={props.account.id}
                      initialRegion={String(props.account.credentials?.oauth_region || 'cn')}
                      onCompleted={handleCNOAuthCompleted}
                      key={cnOAuthGeneration.value} /> : null}
                  <OutboundIdentityEditor platform={props.account?.platform || ''}
                    accountType={props.account?.type || ''}
                    codexUserAgent={openaiAccountUserAgent.value}
                    modelValue={outboundIdentitySelection.value}
                    onUpdateModelValue={(v: any) => { outboundIdentitySelection.value = v }} />
                  <div>
                    <label className="input-label">{t('common.name')}</label>
                    <input className="input"
                      type="text"
                      required
                      data-tour="edit-account-form-name"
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
                  {props.account.type === 'apikey' ? <div className="space-y-4">
                      {!isCNApiKeyAccount.value || editApiProtocol.value !== 'adaptive' ? <div>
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
                            value={editBaseUrl.value ?? ''}
                            onChange={($event: any) => { editBaseUrl.value = $event.target.value; if (props.account?.platform === 'openai' && props.account.type === 'apikey') openAIIgnoreDefaultServiceTierDowngradeEnabled.value = false }} />
                          {baseUrlHint.value ? <p className="input-hint">{baseUrlHint.value}</p> : null}
                          {props.account.platform === 'grok' ? <GrokBaseUrlPresets className="mt-2" onSelect={($event: any) => editBaseUrl.value = $event} /> : null}
                          {isCNApiKeyAccount.value && isCNProviderPlatform(props.account.platform) ? <CnBaseUrlPresets className="mt-2"
                              platform={cnPresetPlatform.value}
                              mode={cnPresetMode.value}
                              protocol={editApiProtocol.value}
                              currentUrl={editBaseUrl.value}
                              onSelect={onCnPresetSelect} /> : null}
                        </div> : <div>
                          <label className="input-label">{t('admin.accounts.cnProviders.apiProtocol.endpoints')}</label>
                          <div className="mt-2 space-y-3">
                            {vFor(editAdaptiveProtocolOptions.value, (item) => (<div key={item.value}>
                                <label className="mb-1 block text-xs font-medium surface-muted">{t(`admin.accounts.cnProviders.apiProtocol.${item.labelKey}`)}</label>
                                <input className="input"
                                  type="text"
                                  value={editAdaptiveBaseUrls.value[item.value] ?? ''}
                                  onChange={($event: any) => { editAdaptiveBaseUrls.value[item.value] = $event.target.value }} />
                              </div>))}
                          </div>
                          {!cnSupportsNativeResponses(props.account.platform, currentOpenCodeOrCNMode()) ? <p className="input-hint">{t('admin.accounts.cnProviders.apiProtocol.responsesFallbackDesc')}</p> : null}
                        </div>}
                      {props.account.platform === 'stepfun' && isStepFunPlanCNBase(editBaseUrl.value) ? <StepFunUsageSettings modelValue={stepFunUsageQuery.value} onUpdateModelValue={(v: any) => { stepFunUsageQuery.value = v }} /> : null}
                      {isCNApiKeyAccount.value && props.account.platform === 'opencode_go' ? <div>
                          <label className="input-label">{t('admin.accounts.cnProviders.accountMode.title')}</label>
                          <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <button className={cls([
                      'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                      editOpenCodeAccountMode.value === 'zen'
                        ? 'border-amber-500 bg-amber-50/[0.15] dark:bg-amber-900/20'
                        : 'border-[var(--surface-edge)] hover:border-gray-400 dark:hover:border-gray-600'
                    ])}
                              type="button"
                              onClick={() => editOpenCodeAccountMode.value = 'zen'}>
                              <div className={cls([
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                        editOpenCodeAccountMode.value === 'zen' ? 'bg-amber-500 text-white' : 'surface-inset text-gray-500 dark:text-gray-400'
                      ])}><Icon name="creditCard" size="sm" /></div>
                              <div>
                                <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.opencodeGo.accountMode.zen')}</span>
                                <span className="text-xs surface-muted">{t('admin.accounts.opencodeGo.accountMode.zenDesc')}</span>
                              </div>
                            </button>
                            <button className={cls([
                      'flex items-center gap-3 rounded-lg border-2 p-3 text-left transition-all',
                      editOpenCodeAccountMode.value === 'go'
                        ? 'border-amber-500 bg-amber-50/[0.15] dark:bg-amber-900/20'
                        : 'border-[var(--surface-edge)] hover:border-gray-400 dark:hover:border-gray-600'
                    ])}
                              type="button"
                              onClick={() => editOpenCodeAccountMode.value = 'go'}>
                              <div className={cls([
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                        editOpenCodeAccountMode.value === 'go' ? 'bg-amber-500 text-white' : 'surface-inset text-gray-500 dark:text-gray-400'
                      ])}><Icon name="bolt" size="sm" /></div>
                              <div>
                                <span className="block text-sm font-medium text-gray-900 dark:text-white">{t('admin.accounts.opencodeGo.accountMode.go')}</span>
                                <span className="text-xs surface-muted">{t('admin.accounts.opencodeGo.accountMode.goDesc')}</span>
                              </div>
                            </button>
                          </div>
                        </div> : null}
                      {isGenericMultiProtocolAccount.value && genericAccountModes.value.length > 1 ? <div data-testid="edit-generic-account-mode">
                          <label className="input-label">{t('admin.accounts.cnProviders.accountMode.title')}</label>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {vFor(genericAccountModes.value, (mode) => (<button className={cls([
                      'rounded-lg border-2 px-3 py-1.5 text-xs transition-all',
                      editAccountMode.value === mode
                        ? 'border-primary-500 bg-primary-50/[0.15] font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300'
                        : 'border-[var(--surface-edge)] text-gray-700 hover:border-gray-400 dark:text-gray-300 dark:hover:border-gray-600'
                    ])}
                                type="button"
                                onClick={() => editAccountMode.value = mode}
                                key={mode}>{providerModeLabel(mode, t)}</button>))}
                          </div>
                        </div> : null}
                      {isOllamaCreditsAccount.value ? <div data-testid="edit-ollama-monthly-credit">
                          <label className="input-label">{t('admin.accounts.ollamaCloud.accountMode.monthlyCreditUsd')}</label>
                          <input className="input"
                            type="number"
                            min="0"
                            step="any"
                            placeholder={t('admin.accounts.ollamaCloud.accountMode.monthlyCreditUsdPlaceholder')}
                            data-testid="edit-ollama-monthly-credit-usd"
                            value={editOllamaMonthlyCreditUsd.value ?? ''}
                            onChange={($event: any) => { editOllamaMonthlyCreditUsd.value = $event.target.value }} />
                        </div> : null}
                      {isCNApiKeyAccount.value && isCNProviderPlatform(props.account.platform) ? <div>
                          <label className="input-label">{t('admin.accounts.cnProviders.accountMode.title')}</label>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {vFor(cnAccountModeOptions.value, (opt) => (<button className={cls([
                      'rounded-lg border-2 px-3 py-1.5 text-xs transition-all',
                      editAccountMode.value === opt.value
                        ? 'border-primary-500 bg-primary-50/[0.15] font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300'
                        : 'border-[var(--surface-edge)] text-gray-700 hover:border-gray-400 dark:text-gray-300 dark:hover:border-gray-600'
                    ])}
                                type="button"
                                onClick={() => editAccountMode.value = opt.value}
                                key={opt.value}>{t(`admin.accounts.cnProviders.accountMode.${opt.labelKey}`)}</button>))}
                          </div>
                          <p className="input-hint">{t(`admin.accounts.cnProviders.accountMode.${editAccountMode.value}Desc`)}</p>
                        </div> : null}
                      {isCNApiKeyAccount.value ? <div>
                          <label className="input-label">{t('admin.accounts.cnProviders.apiProtocol.title')}</label>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {vFor(cnProtocolOptions.value, (opt) => (<button className={cls([
                      'rounded-lg border-2 px-3 py-1.5 text-xs transition-all',
                      editApiProtocol.value === opt.value
                        ? 'border-primary-500 bg-primary-50/[0.15] font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-300'
                        : 'border-[var(--surface-edge)] text-gray-700 hover:border-gray-400 dark:text-gray-300 dark:hover:border-gray-600'
                    ])}
                                type="button"
                                onClick={() => editApiProtocol.value = opt.value}
                                key={opt.value}>{t(`admin.accounts.cnProviders.apiProtocol.${opt.labelKey}`)}</button>))}
                          </div>
                          <p className="input-hint">{t(`admin.accounts.cnProviders.apiProtocol.${cnProtocolDescKey.value}Desc`)}</p>
                        </div> : null}
                      {isCNApiKeyAccount.value && providerRoutesByModel(props.account.platform) && editApiProtocol.value === 'adaptive' ? <OpenCodeGoProtocolRulesEditor platform={props.account.platform}
                          plan={currentOpenCodeOrCNMode()}
                          rows={editOpenCodeGoProtocolRules.value}
                          onUpdateRows={(v: any) => { editOpenCodeGoProtocolRules.value = v }} /> : null}
                      {props.account.platform === 'zhipu' && editAccountMode.value === 'coding' ? <div>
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
                                value={editZhipuOrganization.value ?? ''}
                                onChange={($event: any) => { editZhipuOrganization.value = $event.target.value }} />
                            </div>
                            <div>
                              <label className="input-label">{t('admin.accounts.cnProviders.zhipuTeam.project')}</label>
                              <input className="input"
                                type="text"
                                placeholder={t('admin.accounts.cnProviders.zhipuTeam.projectPlaceholder')}
                                value={editZhipuProject.value ?? ''}
                                onChange={($event: any) => { editZhipuProject.value = $event.target.value }} />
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
                          value={editApiKey.value ?? ''}
                          onChange={($event: any) => { editApiKey.value = $event.target.value }} />
                        <p className="input-hint">{t('admin.accounts.leaveEmptyToKeep')}</p>
                      </div>
                      {props.account.platform !== 'antigravity' ? <div className="border-t border-[var(--surface-edge)] pt-4"
                          data-testid={props.account.platform === 'grok' ? 'grok-model-settings' : undefined}>
                          <label className="input-label">{t('admin.accounts.modelRestriction')}</label>
                          {isOpenAIModelRestrictionDisabled.value ? <div className="mb-3 rounded-lg bg-amber-50/[0.15] p-3 dark:bg-amber-900/20">
                              <p className="text-xs text-amber-700 dark:text-amber-400">{t('admin.accounts.openai.modelRestrictionDisabledByPassthrough')}</p>
                            </div> : <Fragment><div className={cls(props.account.platform === 'grok'
                      ? 'mb-4 flex gap-1 rounded-lg border border-[var(--surface-edge)] surface-inset p-1'
                      : 'mb-4 flex gap-2')}
                                data-testid={props.account.platform === 'grok' ? 'grok-model-mode-tabs' : undefined}>
                                <button className={cls(props.account.platform === 'grok'
                        ? [
                            'rounded-md px-3 py-2 text-sm font-medium transition-colors',
                            modelRestrictionMode.value === 'whitelist'
                              ? 'surface-card text-cyan-700 shadow-sm dark:text-cyan-300'
                              : 'surface-muted hover:text-gray-900 dark:hover:text-gray-100'
                          ]
                        : [
                            'flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-all',
                            modelRestrictionMode.value === 'whitelist'
                              ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                              : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400'
                          ])}
                                  type="button"
                                  onClick={() => modelRestrictionMode.value = 'whitelist'}
                                  aria-pressed={props.account.platform === 'grok' ? modelRestrictionMode.value === 'whitelist' : undefined}>
                                  {props.account.platform !== 'grok' ? <svg className="mr-1.5 inline h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                                    </svg> : null}
                                  {t('admin.accounts.modelWhitelist')}
                                </button>
                                <button className={cls(props.account.platform === 'grok'
                        ? [
                            'rounded-md px-3 py-2 text-sm font-medium transition-colors',
                            modelRestrictionMode.value === 'mapping'
                              ? 'surface-card text-purple-700 shadow-sm dark:text-purple-300'
                              : 'surface-muted hover:text-gray-900 dark:hover:text-gray-100'
                          ]
                        : [
                            'flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-all',
                            modelRestrictionMode.value === 'mapping'
                              ? 'bg-purple-100/[0.15] text-purple-700 dark:bg-purple-900/30 dark:text-purple-400'
                              : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400'
                          ])}
                                  type="button"
                                  onClick={() => modelRestrictionMode.value = 'mapping'}
                                  aria-pressed={props.account.platform === 'grok' ? modelRestrictionMode.value === 'mapping' : undefined}>
                                  {props.account.platform !== 'grok' ? <svg className="mr-1.5 inline h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"></path>
                                    </svg> : null}
                                  {t('admin.accounts.modelMapping')}
                                </button>
                              </div>{props.account.platform === 'grok' ? <GrokModelDiagnosticsPanel diagnostics={grokDiagnostics.value}
                                  loading={diagnosticsLoading.value}
                                  dirty={grokDiagnosticsDirty.value}
                                  refreshFailed={diagnosticsRefreshFailed.value}
                                  canSync={Boolean(props.account.id)}
                                  syncing={isGrokCatalogSyncing.value}
                                  onSync={requestGrokCatalogSync}
                                  key={'grok-diagnostics-' + props.account.id} /> : null}<ModelWhitelistSelector modelMappings={modelMappings.value}
                                platform={props.account?.platform || 'anthropic'}
                                accountId={props.account?.id}
                                showSyncButton={props.account.platform !== 'grok' || !props.account.id}
                                upstreamModels={grokUpstreamModels.value}
                                onUpstreamSyncFinished={refreshGrokDiagnostics}
                                modelValue={allowedModels.value}
                                onUpdateModelValue={(v: any) => { allowedModels.value = v }}
                                style={sty({ display: (modelRestrictionMode.value === 'whitelist') ? undefined : 'none' })}
                                ref={__refSetter(grokApiKeyWhitelistRef)} />{modelRestrictionMode.value === 'whitelist' ? <div>
                                  <p className="text-xs text-gray-500 dark:text-gray-400">
                                    {t('admin.accounts.selectedModels', { count: allowedModels.value.length })}
                                    {" "}
                                    {allowedModels.value.length === 0 && modelMappings.value.length === 0 ? <span>{t('admin.accounts.supportsAllModels')}</span> : null}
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
                                  {modelMappings.value.length > 0 ? <div className="mb-3 space-y-2">
                                      {vFor(modelMappings.value, (mapping, index) => (<div className={cls(props.account.platform === 'grok'
                        ? 'grid grid-cols-[minmax(0,1fr)_1rem_minmax(0,1.2fr)_2rem] items-center gap-1.5 sm:gap-2'
                        : 'flex items-center gap-2')}
                                          data-testid={props.account.platform === 'grok' ? 'grok-model-mapping-row' : undefined}
                                          key={getModelMappingKey(mapping)}>
                                          <input className={cls(props.account.platform === 'grok' ? 'input min-w-0 w-full font-mono text-xs' : 'input flex-1')}
                                            type="text"
                                            aria-label={props.account.platform === 'grok' ? t('admin.accounts.grokModelDiagnostics.mappingFromAria', { index: index + 1 }) : undefined}
                                            placeholder={t('admin.accounts.requestModel')}
                                            value={mapping.from ?? ''}
                                            onChange={($event: any) => { mapping.from = $event.target.value }} />
                                          {props.account.platform === 'grok' ? <Icon className="w-4 shrink-0 text-gray-400" name="arrowRight" size="sm" aria-hidden="true" /> : <svg className="h-4 w-4 flex-shrink-0 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3"></path>
                                            </svg>}
                                          <input className={cls(props.account.platform === 'grok' ? 'input min-w-0 w-full font-mono text-xs' : 'input flex-1')}
                                            type="text"
                                            aria-label={props.account.platform === 'grok' ? t('admin.accounts.grokModelDiagnostics.mappingTargetAria', { index: index + 1 }) : undefined}
                                            placeholder={t('admin.accounts.actualModel')}
                                            value={mapping.to ?? ''}
                                            onChange={($event: any) => { mapping.to = $event.target.value }} />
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
                                    {vFor(presetMappings.value, (preset) => (<button className={cls(['rounded-lg px-3 py-1 text-xs transition-colors', preset.color])}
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
                      {props.account.platform === 'gemini' && !isOfficialGeminiBaseUrl(editBaseUrl.value) ? <div className="border-t border-[var(--surface-edge)] pt-4" data-testid="explicit-cache-upstream-section">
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
                    </div> : null}
                  {isGrokOAuthAccount.value ? <div className="border-t border-[var(--surface-edge)] pt-4" data-testid="grok-media-eligibility-card">
                      <div className="space-y-3">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.grokMediaEligibility.title')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.grokMediaEligibility.hint')}</p>
                        </div>
                        <Select data-testid="grok-media-eligibility-mode"
                          disabled={grokMediaEligibilityLoading.value}
                          searchable={false}
                          options={[{ value: 'auto', label: t('admin.accounts.grokMediaEligibility.auto') }, { value: 'enabled', label: t('admin.accounts.grokMediaEligibility.enabled') }, { value: 'disabled', label: t('admin.accounts.grokMediaEligibility.disabled') }]}
                          value={grokMediaEligibilityMode.value}
                          onChange={(v: any) => { grokMediaEligibilityMode.value = v }} />
                        {grokMediaEligibilityLoading.value ? <p className="text-xs surface-muted">{t('admin.accounts.grokMediaEligibility.loading')}</p> : grokMediaEligibilityError.value ? <p className="text-xs text-red-600 dark:text-red-400">{grokMediaEligibilityError.value}</p> : grokMediaEligibilityState.value ? <div className="rounded-lg surface-inset p-3 text-xs">
                            <span className="font-medium">{t('admin.accounts.grokMediaEligibility.current')}</span>
                            <span className="ml-1" data-testid="grok-media-eligibility-status">
                              {grokMediaEligibilityState.value.eligible ? t('admin.accounts.grokMediaEligibility.eligible') : t('admin.accounts.grokMediaEligibility.ineligible')}
                              {" · "}
                              {t(`admin.accounts.grokMediaEligibility.reasons.${grokMediaEligibilityState.value.reason}`)}
                            </span>
                          </div> : null}
                        {grokMediaEligibilityMode.value === 'enabled' ? <div className="rounded-lg bg-amber-50/[0.15] p-3 dark:bg-amber-900/20">
                            <p className="text-xs text-amber-700 dark:text-amber-400">
                              <Icon className="mr-1 inline" name="exclamationTriangle" size="sm" strokeWidth={2} />
                              {" "}
                              {t('admin.accounts.grokMediaEligibility.forceEnableWarning')}
                            </p>
                          </div> : grokMediaEligibilityMode.value === 'auto' ? <p className="text-xs surface-muted">{t('admin.accounts.grokMediaEligibility.autoHint')}</p> : null}
                      </div>
                    </div> : null}
                  {props.account.platform === 'grok' && props.account.type === 'oauth' ? <div className="border-t border-[var(--surface-edge)] pt-4">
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
                  {headerOverrideCapable.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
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
                  {(props.account.platform === 'openai' || props.account.platform === 'grok' || props.account.platform === 'stepfun') && props.account.type === 'oauth' ? <div className="border-t border-[var(--surface-edge)] pt-4"
                      data-testid={props.account.platform === 'grok' ? 'grok-model-settings' : undefined}>
                      <label className="input-label">{t('admin.accounts.modelRestriction')}</label>
                      {isOpenAIModelRestrictionDisabled.value ? <div className="mb-3 rounded-lg bg-amber-50/[0.15] p-3 dark:bg-amber-900/20">
                          <p className="text-xs text-amber-700 dark:text-amber-400">{t('admin.accounts.openai.modelRestrictionDisabledByPassthrough')}</p>
                        </div> : <Fragment><div className={cls(props.account.platform === 'grok'
                    ? 'mb-4 flex gap-1 rounded-lg border border-[var(--surface-edge)] surface-inset p-1'
                    : 'mb-4 flex gap-2')}
                            data-testid={props.account.platform === 'grok' ? 'grok-model-mode-tabs' : undefined}>
                            <button className={cls(props.account.platform === 'grok'
                      ? [
                          'rounded-md px-3 py-2 text-sm font-medium transition-colors',
                          modelRestrictionMode.value === 'whitelist'
                            ? 'surface-card text-cyan-700 shadow-sm dark:text-cyan-300'
                            : 'surface-muted hover:text-gray-900 dark:hover:text-gray-100'
                        ]
                      : [
                          'flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-all',
                          modelRestrictionMode.value === 'whitelist'
                            ? 'bg-primary-100/[0.15] text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                            : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400'
                        ])}
                              type="button"
                              onClick={() => modelRestrictionMode.value = 'whitelist'}
                              aria-pressed={props.account.platform === 'grok' ? modelRestrictionMode.value === 'whitelist' : undefined}>{t('admin.accounts.modelWhitelist')}</button>
                            <button className={cls(props.account.platform === 'grok'
                      ? [
                          'rounded-md px-3 py-2 text-sm font-medium transition-colors',
                          modelRestrictionMode.value === 'mapping'
                            ? 'surface-card text-purple-700 shadow-sm dark:text-purple-300'
                            : 'surface-muted hover:text-gray-900 dark:hover:text-gray-100'
                        ]
                      : [
                          'flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-all',
                          modelRestrictionMode.value === 'mapping'
                            ? 'bg-purple-100/[0.15] text-purple-700 dark:bg-purple-900/30 dark:text-purple-400'
                            : 'surface-inset text-gray-600 hover:surface-hover dark:text-gray-400'
                        ])}
                              type="button"
                              onClick={() => modelRestrictionMode.value = 'mapping'}
                              aria-pressed={props.account.platform === 'grok' ? modelRestrictionMode.value === 'mapping' : undefined}>{t('admin.accounts.modelMapping')}</button>
                          </div>{props.account.platform === 'grok' ? <GrokModelDiagnosticsPanel diagnostics={grokDiagnostics.value}
                              loading={diagnosticsLoading.value}
                              dirty={grokDiagnosticsDirty.value}
                              refreshFailed={diagnosticsRefreshFailed.value}
                              canSync={Boolean(props.account.id)}
                              syncing={isGrokCatalogSyncing.value}
                              onSync={requestGrokCatalogSync}
                              key={'grok-diagnostics-' + props.account.id} /> : null}<ModelWhitelistSelector modelMappings={modelMappings.value}
                            platform={props.account?.platform || 'anthropic'}
                            accountId={props.account?.id}
                            showSyncButton={props.account.platform !== 'grok' || !props.account.id}
                            upstreamModels={grokUpstreamModels.value}
                            onUpstreamSyncFinished={refreshGrokDiagnostics}
                            modelValue={allowedModels.value}
                            onUpdateModelValue={(v: any) => { allowedModels.value = v }}
                            style={sty({ display: (modelRestrictionMode.value === 'whitelist') ? undefined : 'none' })}
                            ref={__refSetter(grokOAuthWhitelistRef)} />{modelRestrictionMode.value === 'whitelist' ? <div>
                              <p className="text-xs text-gray-500 dark:text-gray-400">
                                {t('admin.accounts.selectedModels', { count: allowedModels.value.length })}
                                {" "}
                                {allowedModels.value.length === 0 && modelMappings.value.length === 0 ? <span>{t('admin.accounts.supportsAllModels')}</span> : null}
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
                              {modelMappings.value.length > 0 ? <div className="mb-3 space-y-2">
                                  {vFor(modelMappings.value, (mapping, index) => (<div className={cls(props.account.platform === 'grok'
                        ? 'grid grid-cols-[minmax(0,1fr)_1rem_minmax(0,1.2fr)_2rem] items-center gap-1.5 sm:gap-2'
                        : 'flex items-center gap-2')}
                                      data-testid={props.account.platform === 'grok' ? 'grok-model-mapping-row' : undefined}
                                      key={'oauth-' + getModelMappingKey(mapping)}>
                                      <input className={cls(props.account.platform === 'grok' ? 'input min-w-0 w-full font-mono text-xs' : 'input flex-1')}
                                        type="text"
                                        aria-label={props.account.platform === 'grok' ? t('admin.accounts.grokModelDiagnostics.mappingFromAria', { index: index + 1 }) : undefined}
                                        placeholder={t('admin.accounts.requestModel')}
                                        value={mapping.from ?? ''}
                                        onChange={($event: any) => { mapping.from = $event.target.value }} />
                                      {props.account.platform === 'grok' ? <Icon className="w-4 shrink-0 text-gray-400" name="arrowRight" size="sm" aria-hidden="true" /> : <svg className="h-4 w-4 flex-shrink-0 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3"></path>
                                        </svg>}
                                      <input className={cls(props.account.platform === 'grok' ? 'input min-w-0 w-full font-mono text-xs' : 'input flex-1')}
                                        type="text"
                                        aria-label={props.account.platform === 'grok' ? t('admin.accounts.grokModelDiagnostics.mappingTargetAria', { index: index + 1 }) : undefined}
                                        placeholder={t('admin.accounts.actualModel')}
                                        value={mapping.to ?? ''}
                                        onChange={($event: any) => { mapping.to = $event.target.value }} />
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
                                {vFor(presetMappings.value, (preset) => (<button className={cls(['rounded-lg px-3 py-1 text-xs transition-colors', preset.color])}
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
                          value={editBaseUrl.value ?? ''}
                          onChange={($event: any) => { editBaseUrl.value = $event.target.value }} />
                        <p className="input-hint">{t('admin.accounts.upstream.baseUrlHint')}</p>
                      </div>
                      <div>
                        <label className="input-label">{t('admin.accounts.upstream.apiKey')}</label>
                        <input className="input font-mono"
                          type="password"
                          placeholder="sk-..."
                          value={editApiKey.value ?? ''}
                          onChange={($event: any) => { editApiKey.value = $event.target.value }} />
                        <p className="input-hint">{t('admin.accounts.leaveEmptyToKeep')}</p>
                      </div>
                    </div> : null}
                  {(props.account.platform === 'gemini' || props.account.platform === 'anthropic') && props.account.type === 'service_account' ? <div className="space-y-4">
                      {isVertexAPIKeyMode.value ? <div>
                          <label className="input-label">API Key</label>
                          <input className="input font-mono"
                            type="password"
                            data-testid="edit-vertex-api-key-input"
                            placeholder={t('admin.accounts.leaveEmptyToKeep')}
                            value={editVertexApiKey.value ?? ''}
                            onChange={($event: any) => { editVertexApiKey.value = $event.target.value }} />
                          <p className="input-hint">{t('admin.accounts.vertexApiKeyHint')}</p>
                        </div> : null}
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        {isVertexAPIKeyMode.value ? <div>
                            <label className="input-label">Project ID</label>
                            <input className="input font-mono"
                              type="text"
                              data-testid="edit-vertex-api-key-project-id-input"
                              placeholder={t('admin.accounts.vertexApiKeyProjectIdPlaceholder')}
                              value={editVertexProjectId.value ?? ''}
                              onChange={($event: any) => { editVertexProjectId.value = $event.target.value }} />
                            <p className="input-hint">{t('admin.accounts.vertexApiKeyProjectIdHint')}</p>
                          </div> : <div>
                            <label className="input-label">Project ID</label>
                            <input className="input font-mono"
                              type="text"
                              readOnly
                              placeholder={t('admin.accounts.vertexProjectIdPlaceholder')}
                              value={editVertexProjectId.value ?? ''}
                              onChange={($event: any) => { editVertexProjectId.value = $event.target.value }} />
                            <p className="input-hint">{t('admin.accounts.vertexSaJsonEditHint')}</p>
                          </div>}
                        {!isVertexAPIKeyMode.value || editVertexProjectId.value.trim() ? <div>
                            <label className="input-label">Location</label>
                            <Select aria-required="true"
                              triggerClass="font-mono"
                              searchable={false}
                              options={VERTEX_LOCATION_OPTIONS.flatMap(group => [{ value: 'group:' + group.label, label: group.label, kind: 'group', disabled: true }, ...group.options.map(option => ({ value: option.value, label: option.label }))])}
                              value={editVertexLocation.value}
                              onChange={(v: any) => { editVertexLocation.value = v }} />
                            <p className="input-hint">{t('admin.accounts.vertexLocationHint')}</p>
                          </div> : null}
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
                        </div>
                        {modelRestrictionMode.value === 'whitelist' ? <div>
                            <ModelWhitelistSelector modelMappings={modelMappings.value}
                              platform={props.account?.platform || 'anthropic'}
                              accountId={props.account?.id}
                              modelValue={allowedModels.value}
                              onUpdateModelValue={(v: any) => { allowedModels.value = v }} />
                            <p className="text-xs surface-muted">
                              {t('admin.accounts.selectedModels', { count: allowedModels.value.length })}
                              {" "}
                              {allowedModels.value.length === 0 && modelMappings.value.length === 0 ? <span>{t('admin.accounts.supportsAllModels')}</span> : null}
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
                          </div>}
                      </div>
                    </div> : null}
                  {props.account.type === 'bedrock' ? <div className="space-y-4">
                      {!isBedrockAPIKeyMode.value ? <Fragment><div>
                            <label className="input-label">{t('admin.accounts.bedrockAccessKeyId')}</label>
                            <input className="input font-mono"
                              type="text"
                              placeholder="AKIA..."
                              value={editBedrockAccessKeyId.value ?? ''}
                              onChange={($event: any) => { editBedrockAccessKeyId.value = $event.target.value }} />
                          </div><div>
                            <label className="input-label">{t('admin.accounts.bedrockSecretAccessKey')}</label>
                            <input className="input font-mono"
                              type="password"
                              placeholder={t('admin.accounts.bedrockSecretKeyLeaveEmpty')}
                              value={editBedrockSecretAccessKey.value ?? ''}
                              onChange={($event: any) => { editBedrockSecretAccessKey.value = $event.target.value }} />
                            <p className="input-hint">{t('admin.accounts.bedrockSecretKeyLeaveEmpty')}</p>
                          </div><div>
                            <label className="input-label">{t('admin.accounts.bedrockSessionToken')}</label>
                            <input className="input font-mono"
                              type="password"
                              placeholder={t('admin.accounts.bedrockSecretKeyLeaveEmpty')}
                              value={editBedrockSessionToken.value ?? ''}
                              onChange={($event: any) => { editBedrockSessionToken.value = $event.target.value }} />
                            <p className="input-hint">{t('admin.accounts.bedrockSessionTokenHint')}</p>
                          </div></Fragment> : null}
                      {isBedrockAPIKeyMode.value ? <div>
                          <label className="input-label">{t('admin.accounts.bedrockApiKeyInput')}</label>
                          <input className="input font-mono"
                            type="password"
                            placeholder={t('admin.accounts.bedrockApiKeyLeaveEmpty')}
                            value={editBedrockApiKeyValue.value ?? ''}
                            onChange={($event: any) => { editBedrockApiKeyValue.value = $event.target.value }} />
                          <p className="input-hint">{t('admin.accounts.bedrockApiKeyLeaveEmpty')}</p>
                        </div> : null}
                      <div>
                        <label className="input-label">{t('admin.accounts.bedrockRegion')}</label>
                        <input className="input"
                          type="text"
                          placeholder="us-east-1"
                          value={editBedrockRegion.value ?? ''}
                          onChange={($event: any) => { editBedrockRegion.value = $event.target.value }} />
                        <p className="input-hint">{t('admin.accounts.bedrockRegionHint')}</p>
                      </div>
                      <div>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input className="rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                            type="checkbox"
                            checked={chkChecked(editBedrockForceGlobal.value, undefined, undefined)}
                            onChange={($event: any) => { editBedrockForceGlobal.value = chkNext(editBedrockForceGlobal.value, undefined, $event.target.checked, undefined, undefined) as any }} />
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
                              modelValue={allowedModels.value}
                              onUpdateModelValue={(v: any) => { allowedModels.value = v }} />
                            <p className="text-xs surface-muted">
                              {t('admin.accounts.selectedModels', { count: allowedModels.value.length })}
                              {" "}
                              {allowedModels.value.length === 0 && modelMappings.value.length === 0 ? <span>{t('admin.accounts.supportsAllModels')}</span> : null}
                            </p>
                          </div> : <div className="space-y-3">
                            {vFor(modelMappings.value, (mapping, index) => (<div className="flex items-center gap-2" key={getModelMappingKey(mapping)}>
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
                                  onClick={() => modelMappings.value.push({ from: preset.from, to: preset.to })}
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
                  {props.account.platform === 'antigravity' && props.account.type === 'oauth' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <label className="input-label">{t('admin.accounts.antigravityProjectIdLabel')}</label>
                      <input className="input font-mono"
                        data-testid="antigravity-project-id-input"
                        type="text"
                        placeholder={t('admin.accounts.antigravityProjectIdPlaceholder')}
                        value={antigravityProjectId.value ?? ''}
                        onChange={($event: any) => { antigravityProjectId.value = $event.target.value }} />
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
                            disabled={isSyncingAntigravityUpstream.value || !props.account?.id}>
                            {isSyncingAntigravityUpstream.value ? t('admin.accounts.syncUpstreamModelsLoading') : t('admin.accounts.syncUpstreamModels')}
                          </button>
                        </div>
                        {antigravityModelMappings.value.length > 0 ? <div className="mb-3 space-y-2">
                            {vFor(antigravityModelMappings.value, (mapping, index) => (<div className="space-y-1" key={getAntigravityModelMappingKey(mapping)}>
                                <div className="flex items-center gap-2">
                                  <input className={cls([
                          'input flex-1',
                          !isValidWildcardPattern(mapping.from) ? 'border-red-500 dark:border-red-500' : '',
                          mapping.to.includes('*') ? '' : ''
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
                  {supportsAccountSchedulingThresholdOverride.value ? <div className="border-t border-[var(--surface-edge)] pt-4" data-testid="account-scheduling-threshold-section">
                      <div className="mb-3 flex items-center justify-between">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.accountSchedulingThresholdOverride')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.accountSchedulingThresholdOverrideHint')}</p>
                        </div>
                        <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                          data-testid="account-scheduling-threshold-override-enabled"
                          type="checkbox"
                          checked={chkChecked(accountSchedulingThresholdOverrideEnabled.value, undefined, undefined)}
                          onChange={($event: any) => { accountSchedulingThresholdOverrideEnabled.value = chkNext(accountSchedulingThresholdOverrideEnabled.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                      </div>
                      {accountSchedulingThresholdOverrideEnabled.value ? <div>
                          <label className="input-label">{t('admin.accounts.accountSchedulingThresholdOverrideValue')}</label>
                          <input className="input"
                            data-testid="account-scheduling-threshold-override-value"
                            type="number"
                            min="1"
                            max="100"
                            value={accountSchedulingThresholdOverrideValue.value ?? ''}
                            onChange={($event: any) => { accountSchedulingThresholdOverrideValue.value = toNumber($event.target.value) }} />
                          <p className="input-hint">{t('admin.accounts.accountSchedulingThresholdOverrideDisabledHint')}</p>
                        </div> : null}
                    </div> : null}
                  {props.account?.platform === 'anthropic' || props.account?.platform === 'antigravity' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.interceptWarmupRequests')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.interceptWarmupRequestsDesc')}</p>
                        </div>
                        <Toggle modelValue={interceptWarmupRequests.value} onChange={(v: any) => { interceptWarmupRequests.value = v }} />
                      </div>
                    </div> : null}
                  {!isSparkShadow.value ? <div>
                      <label className="input-label">{t('admin.accounts.proxy')}</label>
                      <ProxySelector proxies={props.proxies} modelValue={form.proxy_id} onUpdateModelValue={(v: any) => { form.proxy_id = v }} />
                    </div> : null}
                  <UpstreamRequestIdHeaderField platform={props.account.platform}
                    type={props.account.type}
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
                        placeholder={String(resolvePositiveIntInput(form.concurrency, 1))}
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
                      <input className="input disabled:cursor-not-allowed disabled:opacity-60"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.001"
                        placeholder="1"
                        data-testid="account-rate-multiplier"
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
                  {props.account?.platform === 'openai' && (props.account?.type === 'oauth' || props.account?.type === 'setup-token' || props.account?.type === 'apikey') ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.openai.oauthPassthrough')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.oauthPassthroughDesc')}</p>
                        </div>
                        <Toggle data-testid="edit-openai-passthrough-toggle"
                          aria-label={t('admin.accounts.openai.oauthPassthrough')}
                          modelValue={openaiPassthroughEnabled.value}
                          onChange={(v: any) => { openaiPassthroughEnabled.value = v }} />
                      </div>
                      {openaiPassthroughEnabled.value ? <label className="mt-3 flex items-start gap-2">
                          <input className="mt-1 rounded border-[var(--surface-edge)] text-primary-600 focus:ring-primary-500"
                            type="checkbox"
                            data-testid="edit-openai-passthrough-model-filter"
                            checked={chkChecked(openaiPassthroughModelFilterEnabled.value, undefined, undefined)}
                            onChange={($event: any) => { openaiPassthroughModelFilterEnabled.value = chkNext(openaiPassthroughModelFilterEnabled.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                          <span className="text-sm">
                            {t('admin.accounts.openai.passthroughModelFilter')}
                            {" "}
                            <span className="mt-1 block text-xs text-gray-500 dark:text-gray-400">{t('admin.accounts.openai.passthroughModelFilterDesc')}</span>
                          </span>
                        </label> : null}
                    </div> : null}
                  {props.account?.platform === 'openai' && !isSparkShadow.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <label className="input-label" htmlFor="edit-openai-account-user-agent">{t('admin.accounts.openai.accountUserAgent')}</label>
                      <input className="input"
                        id="edit-openai-account-user-agent"
                        type="text"
                        maxLength={512}
                        data-testid="edit-openai-account-user-agent"
                        placeholder={t('admin.accounts.openai.accountUserAgentPlaceholder')}
                        value={openaiAccountUserAgent.value ?? ''}
                        onChange={($event: any) => { openaiAccountUserAgent.value = $event.target.value }} />
                      <p className="input-hint">{t('admin.accounts.openai.accountUserAgentDesc')}</p>
                    </div> : null}
                  {props.account ? <CodexCLIEditor account={props.account} active={props.show} disabled={submitting.value} ref={__refSetter(codexCLIEditor)} /> : null}
                  {props.account?.platform === 'openai' && props.account?.type === 'oauth' && !isSparkShadow.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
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
                  {props.account?.platform === 'openai' && props.account?.type === 'oauth' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.openai.flattenNamespaces')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.flattenNamespacesDesc')}</p>
                        </div>
                        <Toggle data-testid="edit-openai-flatten-namespaces-toggle"
                          modelValue={openaiFlattenNamespacesEnabled.value}
                          onChange={(v: any) => { openaiFlattenNamespacesEnabled.value = v }} />
                      </div>
                    </div> : null}
                  {props.account?.platform === 'openai' && (props.account?.type === 'oauth' || codexCLITaskOnlyEnabled.value) ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.openai.codexCliTaskOnly')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.codexCliTaskOnlyDesc')}</p>
                          {!codexCLIBridgeEnabled.value ? <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">{t('admin.accounts.openai.codexCliTaskOnlyNeedsBridge')}</p> : null}
                        </div>
                        <Toggle disabled={!codexCLIBridgeEnabled.value && !codexCLITaskOnlyEnabled.value}
                          data-testid="codex-cli-task-only"
                          modelValue={codexCLITaskOnlyEnabled.value}
                          onChange={(v: any) => { codexCLITaskOnlyEnabled.value = v }} />
                      </div>
                    </div> : null}
                  {props.account?.platform === 'openai' && (props.account?.type === 'oauth' || props.account?.type === 'setup-token' || props.account?.type === 'apikey') ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="overflow-hidden rounded-lg border border-sky-100 bg-sky-50/60 shadow-sm dark:border-sky-900/50 dark:bg-sky-950/20">
                        <div className="flex items-start gap-3 px-4 py-3">
                          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md surface-inset text-sky-600 shadow-sm ring-1 ring-sky-100 dark:text-sky-300 dark:ring-sky-900/60"><Icon name="sparkles" size="sm" /></div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="input-label mb-0">{t('admin.accounts.openai.codexImageTool')}</label>
                              <span className={cls("rounded-md px-2 py-0.5 text-[11px] font-medium", codexImageToolBadgeClass.value)}>{codexImageToolBadgeLabel.value}</span>
                            </div>
                            <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-300">{t('admin.accounts.openai.codexImageToolDesc')}</p>
                          </div>
                        </div>
                        <div className="border-t border-sky-100 surface-inset p-2 dark:border-sky-900/50">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {vFor(codexImageToolOptions.value, (option) => (<button className={cls([
                        'group flex min-h-[62px] items-start gap-2 rounded-lg border px-3 py-2 text-left transition-all',
                        codexImageToolMode.value === option.value
                          ? option.selectedCardClass
                          : 'border-transparent bg-transparent text-slate-600 hover:border-[var(--surface-edge)] hover:surface-hover dark:text-slate-300 dark:hover:border-dark-500 dark:hover:surface-hover'
                      ])}
                                type="button"
                                data-testid={`codex-image-tool-${option.value}`}
                                onClick={() => codexImageToolMode.value = option.value}
                                key={option.value}>
                                <span className={cls([
                          'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                          codexImageToolMode.value === option.value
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
                          {openAIWSModeHintKey.value ? <p className="mt-1 text-xs surface-muted">{t(openAIWSModeHintKey.value)}</p> : null}
                        </div>
                        <div className="w-52">
                          <Select data-testid="edit-openai-ws-mode-select"
                            options={openAIWSModeOptions.value}
                            value={openaiResponsesWebSocketV2Mode.value}
                            onChange={(v: any) => { openaiResponsesWebSocketV2Mode.value = v }} />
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
                          <Select options={openAIResponsesModeOptions.value}
                            disabled={!openAITextGenerationCapabilityEnabled.value}
                            data-testid="openai-responses-mode-select"
                            value={openAIResponsesMode.value}
                            onChange={(v: any) => { openAIResponsesMode.value = v }} />
                        </div>
                      </div>
                      {openAITextGenerationCapabilityEnabled.value ? <div className="rounded-lg surface-inset px-3 py-2 text-xs surface-muted"><span className="font-medium">{t(openAIResponsesStatusKey.value)}</span></div> : <div className="rounded-lg bg-amber-50/[0.15] px-3 py-2 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
                          data-testid="openai-responses-mode-not-applicable">{t('admin.accounts.openai.responsesModeTextDisabledHint')}</div>}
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
                  {props.account?.platform === 'openai' ? <div className="space-y-4 border-t border-[var(--surface-edge)] pt-4">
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
                  {props.account?.ollama_cloud_usage?.eligible ? <OllamaCloudUsageSettings account={props.account} onUpdated={handleOllamaCloudUsageUpdated} /> : null}
                  {props.account?.platform === 'anthropic' && props.account?.type === 'apikey' ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.anthropic.apiKeyPassthrough')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.anthropic.apiKeyPassthroughDesc')}</p>
                        </div>
                        <Toggle modelValue={anthropicPassthroughEnabled.value} onChange={(v: any) => { anthropicPassthroughEnabled.value = v }} />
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
                          value={anthropicAPIKeyAuthScheme.value}
                          onChange={(v: any) => { anthropicAPIKeyAuthScheme.value = v }} />
                      </div>
                    </div> : null}
                  {(props.account?.platform === 'anthropic' || props.account?.platform === 'openai') && props.account?.type === 'apikey' && webSearchGlobalEnabled.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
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
                  {props.account?.platform === 'anthropic' && (props.account?.type === 'apikey' || props.account?.type === 'bedrock') ? <div className="border-t border-[var(--surface-edge)] pt-4 space-y-4">
                      <div className="mb-3">
                        <h3 className="input-label mb-0 text-base font-semibold">{t('admin.accounts.quotaControl.title')}</h3>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaControl.hint')}</p>
                      </div>
                      <QuotaLimitCard totalLimit={editQuotaLimit.value}
                        dailyLimit={editQuotaDailyLimit.value}
                        weeklyLimit={editQuotaWeeklyLimit.value}
                        dailyResetMode={editDailyResetMode.value}
                        dailyResetHour={editDailyResetHour.value}
                        weeklyResetMode={editWeeklyResetMode.value}
                        weeklyResetDay={editWeeklyResetDay.value}
                        weeklyResetHour={editWeeklyResetHour.value}
                        resetTimezone={editResetTimezone.value}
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
                        onUpdateTotalLimit={($event: any) => editQuotaLimit.value = $event}
                        onUpdateDailyLimit={($event: any) => editQuotaDailyLimit.value = $event}
                        onUpdateWeeklyLimit={($event: any) => editQuotaWeeklyLimit.value = $event}
                        onUpdateDailyResetMode={($event: any) => editDailyResetMode.value = $event}
                        onUpdateDailyResetHour={($event: any) => editDailyResetHour.value = $event}
                        onUpdateWeeklyResetMode={($event: any) => editWeeklyResetMode.value = $event}
                        onUpdateWeeklyResetDay={($event: any) => editWeeklyResetDay.value = $event}
                        onUpdateWeeklyResetHour={($event: any) => editWeeklyResetHour.value = $event}
                        onUpdateResetTimezone={($event: any) => editResetTimezone.value = $event}
                        onUpdateQuotaNotifyDailyEnabled={($event: any) => quotaNotifyState.daily.enabled = $event}
                        onUpdateQuotaNotifyDailyThreshold={($event: any) => quotaNotifyState.daily.threshold = $event}
                        onUpdateQuotaNotifyDailyThresholdType={($event: any) => quotaNotifyState.daily.thresholdType = $event}
                        onUpdateQuotaNotifyWeeklyEnabled={($event: any) => quotaNotifyState.weekly.enabled = $event}
                        onUpdateQuotaNotifyWeeklyThreshold={($event: any) => quotaNotifyState.weekly.threshold = $event}
                        onUpdateQuotaNotifyWeeklyThresholdType={($event: any) => quotaNotifyState.weekly.thresholdType = $event}
                        onUpdateQuotaNotifyTotalEnabled={($event: any) => quotaNotifyState.total.enabled = $event}
                        onUpdateQuotaNotifyTotalThreshold={($event: any) => quotaNotifyState.total.threshold = $event}
                        onUpdateQuotaNotifyTotalThresholdType={($event: any) => quotaNotifyState.total.thresholdType = $event} />
                    </div> : supportsAccountQuota(props.account?.type) ? <div className="border-t border-[var(--surface-edge)] pt-4 space-y-4">
                      <div className="mb-3">
                        <h3 className="input-label mb-0 text-base font-semibold">{t('admin.accounts.quotaControl.title')}</h3>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaLimitHint')}</p>
                      </div>
                      <QuotaLimitCard totalLimit={editQuotaLimit.value}
                        dailyLimit={editQuotaDailyLimit.value}
                        weeklyLimit={editQuotaWeeklyLimit.value}
                        dailyResetMode={editDailyResetMode.value}
                        dailyResetHour={editDailyResetHour.value}
                        weeklyResetMode={editWeeklyResetMode.value}
                        weeklyResetDay={editWeeklyResetDay.value}
                        weeklyResetHour={editWeeklyResetHour.value}
                        resetTimezone={editResetTimezone.value}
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
                        onUpdateTotalLimit={($event: any) => editQuotaLimit.value = $event}
                        onUpdateDailyLimit={($event: any) => editQuotaDailyLimit.value = $event}
                        onUpdateWeeklyLimit={($event: any) => editQuotaWeeklyLimit.value = $event}
                        onUpdateDailyResetMode={($event: any) => editDailyResetMode.value = $event}
                        onUpdateDailyResetHour={($event: any) => editDailyResetHour.value = $event}
                        onUpdateWeeklyResetMode={($event: any) => editWeeklyResetMode.value = $event}
                        onUpdateWeeklyResetDay={($event: any) => editWeeklyResetDay.value = $event}
                        onUpdateWeeklyResetHour={($event: any) => editWeeklyResetHour.value = $event}
                        onUpdateResetTimezone={($event: any) => editResetTimezone.value = $event}
                        onUpdateQuotaNotifyDailyEnabled={($event: any) => quotaNotifyState.daily.enabled = $event}
                        onUpdateQuotaNotifyDailyThreshold={($event: any) => quotaNotifyState.daily.threshold = $event}
                        onUpdateQuotaNotifyDailyThresholdType={($event: any) => quotaNotifyState.daily.thresholdType = $event}
                        onUpdateQuotaNotifyWeeklyEnabled={($event: any) => quotaNotifyState.weekly.enabled = $event}
                        onUpdateQuotaNotifyWeeklyThreshold={($event: any) => quotaNotifyState.weekly.threshold = $event}
                        onUpdateQuotaNotifyWeeklyThresholdType={($event: any) => quotaNotifyState.weekly.thresholdType = $event}
                        onUpdateQuotaNotifyTotalEnabled={($event: any) => quotaNotifyState.total.enabled = $event}
                        onUpdateQuotaNotifyTotalThreshold={($event: any) => quotaNotifyState.total.threshold = $event}
                        onUpdateQuotaNotifyTotalThresholdType={($event: any) => quotaNotifyState.total.thresholdType = $event} />
                    </div> : null}
                  {props.account?.platform === 'openai' && !isSparkShadow.value && !hideAccountLongContextBilling.value && (props.account?.type === 'oauth' || props.account?.type === 'setup-token' || props.account?.type === 'apikey') ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.openai.longContextBilling')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.longContextBillingDesc')}</p>
                        </div>
                        <Toggle data-testid="openai-long-context-billing-toggle"
                          modelValue={openAILongContextBillingEnabled.value}
                          onChange={(v: any) => { openAILongContextBillingEnabled.value = v }} />
                      </div>
                    </div> : null}
                  {props.account?.platform === 'openai' && props.account?.type === 'apikey' ? <div className="border-t border-gray-200 pt-4 dark:border-dark-600">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <label className="input-label mb-0" id="edit-openai-ignore-default-service-tier-downgrade-label">{t('admin.accounts.openai.ignoreDefaultServiceTierDowngrade')}</label>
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
                          aria-labelledby="edit-openai-ignore-default-service-tier-downgrade-label"
                          disabled={!isCustomOpenAIBaseUrl(editBaseUrl.value)}
                          aria-checked={ignoreDefaultTierDowngrade.value}
                          onClick={() => openAIIgnoreDefaultServiceTierDowngradeEnabled.value = !openAIIgnoreDefaultServiceTierDowngradeEnabled.value}>
                          <span className={cls([
                      'pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out',
                      ignoreDefaultTierDowngrade.value ? 'translate-x-5' : 'translate-x-0'
                    ])}></span>
                        </button>
                      </div>
                      {isCustomOpenAIBaseUrl(editBaseUrl.value) && !openAIIgnoreDefaultServiceTierDowngradeEnabled.value ? <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
                          data-testid="openai-ignore-default-service-tier-downgrade-custom-base-url-hint">{t('admin.accounts.openai.ignoreDefaultServiceTierDowngradeCustomBaseUrlHint')}</p> : null}
                    </div> : null}
                  {props.account?.platform === 'openai' && (props.account?.type === 'oauth' || props.account?.type === 'setup-token') ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.openai.codexCLIOnly')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.codexCLIOnlyDesc')}</p>
                        </div>
                        <Toggle modelValue={codexCLIOnlyEnabled.value} onChange={(v: any) => { codexCLIOnlyEnabled.value = v }} />
                      </div>
                    </div> : null}
                  {props.account?.platform === 'openai' && props.account?.type === 'oauth' && !isSparkShadow.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <label className="input-label mb-0">{t('admin.accounts.openai.codexFingerprintMode')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.codexFingerprintModeDesc')}</p>
                        </div>
                        <div className="w-52 flex-shrink-0">
                          <Select data-testid="edit-codex-fingerprint-mode-select"
                            options={codexFingerprintModeOptions.value}
                            value={codexFingerprintMode.value}
                            onChange={(v: any) => { codexFingerprintMode.value = v }} />
                        </div>
                      </div>
                    </div> : null}
                  {props.account?.platform === 'openai' && props.account?.type === 'oauth' && !isSparkShadow.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="space-y-2">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.openai.codexEnvironmentTimezone')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.codexEnvironmentTimezoneDesc')}</p>
                        </div>
                        <Select data-testid="edit-codex-environment-timezone-input"
                          options={codexTimezoneOptions.value}
                          searchable
                          value={codexEnvironmentTimezone.value}
                          onChange={(v: any) => { codexEnvironmentTimezone.value = v }} />
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.openai.codexEgressCountry')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.codexEgressCountryDesc')}</p>
                        </div>
                        <Select data-testid="edit-codex-egress-country-input"
                          options={codexEgressCountryOptions.value}
                          searchable
                          value={codexEgressCountry.value}
                          onChange={(v: any) => { codexEgressCountry.value = v }} />
                      </div>
                    </div> : null}
                  {props.account?.platform === 'openai' && props.account?.type === 'oauth' && !isSparkShadow.value ? <div className="border-t border-[var(--surface-edge)] pt-4">
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <label className="input-label mb-0">{t('admin.accounts.openai.planType')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.openai.planTypeDesc')}</p>
                        </div>
                        <div className="w-44 flex-shrink-0">
                          <Select options={planTypeOptions.value} value={editPlanType.value} onChange={(v: any) => { editPlanType.value = v }} />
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
                          <Select options={openAICompactModeOptions.value}
                            value={openAICompactMode.value}
                            onChange={(v: any) => { openAICompactMode.value = v }} />
                        </div>
                      </div>
                      <div className="rounded-lg surface-inset px-3 py-2 text-xs surface-muted">
                        <span className="font-medium">{t(openAICompactStatusKey.value)}</span>
                        {props.account?.extra?.openai_compact_checked_at ? <span className="ml-2 surface-muted">
                            {t('admin.accounts.openai.compactLastChecked')}
                            {": "}
                            {formatDateTime(new Date(String(props.account.extra.openai_compact_checked_at)))}
                          </span> : null}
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
                  <div>
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="input-label mb-0">{t('admin.accounts.autoPauseOnExpired')}</label>
                        <p className="mt-1 text-xs surface-muted">{t('admin.accounts.autoPauseOnExpiredDesc')}</p>
                      </div>
                      <Toggle modelValue={autoPauseOnExpired.value} onChange={(v: any) => { autoPauseOnExpired.value = v }} />
                    </div>
                  </div>
                  {props.account?.platform === 'openai' ? <div className="border-t border-[var(--surface-edge)] pt-4 space-y-4">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="input-label mb-0">{t('admin.accounts.autoPause5hDisabled')}</label>
                          <Toggle data-testid="auto-pause-5h-disabled"
                            modelValue={autoPause5hDisabled.value}
                            onChange={(v: any) => { autoPause5hDisabled.value = v }} />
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
                          disabled={autoPause5hDisabled.value}
                          data-testid="auto-pause-5h-threshold"
                          value={autoPause5hThreshold.value ?? ''}
                          onChange={($event: any) => { autoPause5hThreshold.value = toNumber($event.target.value) }} />
                        <p className="input-hint">{t('admin.accounts.autoPauseThresholdHint')}</p>
                      </div>
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="input-label mb-0">{t('admin.accounts.autoPause7dDisabled')}</label>
                          <Toggle data-testid="auto-pause-7d-disabled"
                            modelValue={autoPause7dDisabled.value}
                            onChange={(v: any) => { autoPause7dDisabled.value = v }} />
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
                          disabled={autoPause7dDisabled.value}
                          data-testid="auto-pause-7d-threshold"
                          value={autoPause7dThreshold.value ?? ''}
                          onChange={($event: any) => { autoPause7dThreshold.value = toNumber($event.target.value) }} />
                        <p className="input-hint">{t('admin.accounts.autoPauseThresholdHint')}</p>
                      </div>
                    </div> : null}
                  {props.account?.platform === 'openai' && props.account?.type === 'oauth' && !isSparkShadow.value ? <div className="space-y-4 border-t border-[var(--surface-edge)] pt-4" data-testid="auto-reset-credit-settings">
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <label className="input-label mb-0">{t('admin.accounts.autoResetCredit.title')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.autoResetCredit.hint')}</p>
                        </div>
                        <Toggle data-testid="auto-reset-credit-enabled"
                          modelValue={autoResetCreditEnabled.value}
                          onChange={(v: any) => { autoResetCreditEnabled.value = v }} />
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <label className="mb-2 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                            <input className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500 dark:border-dark-500"
                              type="checkbox"
                              disabled={!autoResetCreditEnabled.value}
                              data-testid="auto-reset-credit-5h-condition"
                              checked={chkChecked(autoResetCredit5hSelected.value, undefined, undefined)}
                              onChange={($event: any) => { autoResetCredit5hSelected.value = chkNext(autoResetCredit5hSelected.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                            {" "}
                            {t('admin.accounts.autoResetCredit.condition5h')}
                          </label>
                          <label className="input-label">{t('admin.accounts.autoResetCredit.threshold5h')}</label>
                          <input className="input"
                            type="number"
                            min="0.1"
                            max="100"
                            step="0.1"
                            disabled={!autoResetCreditEnabled.value || !autoResetCredit5hSelected.value}
                            data-testid="auto-reset-credit-5h-threshold"
                            value={autoResetCredit5hThreshold.value ?? ''}
                            onChange={($event: any) => { autoResetCredit5hThreshold.value = toNumber($event.target.value) }} />
                        </div>
                        <div>
                          <label className="mb-2 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                            <input className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500 dark:border-dark-500"
                              type="checkbox"
                              disabled={!autoResetCreditEnabled.value}
                              data-testid="auto-reset-credit-7d-condition"
                              checked={chkChecked(autoResetCredit7dSelected.value, undefined, undefined)}
                              onChange={($event: any) => { autoResetCredit7dSelected.value = chkNext(autoResetCredit7dSelected.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                            {" "}
                            {t('admin.accounts.autoResetCredit.condition7d')}
                          </label>
                          <label className="input-label">{t('admin.accounts.autoResetCredit.threshold7d')}</label>
                          <input className="input"
                            type="number"
                            min="0.1"
                            max="100"
                            step="0.1"
                            disabled={!autoResetCreditEnabled.value || !autoResetCredit7dSelected.value}
                            data-testid="auto-reset-credit-7d-threshold"
                            value={autoResetCredit7dThreshold.value ?? ''}
                            onChange={($event: any) => { autoResetCredit7dThreshold.value = toNumber($event.target.value) }} />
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
                  {tlsFingerprintEligible.value ? <div className="border-t border-[var(--surface-edge)] pt-4" data-testid="edit-tls-fingerprint">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <label className="input-label mb-0">{t('admin.accounts.quotaControl.tlsFingerprint.label')}</label>
                          <p className="mt-1 text-xs surface-muted">{t('admin.accounts.quotaControl.tlsFingerprint.hint')}</p>
                        </div>
                        <Toggle data-testid="edit-tls-fingerprint-toggle"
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
                  <div className="border-t border-[var(--surface-edge)] pt-4">
                    <div>
                      <label className="input-label">{t('common.status')}</label>
                      <Select options={statusOptions.value} value={form.status} onChange={(v: any) => { form.status = v }} />
                    </div>
                    {props.account?.platform === 'antigravity' ? <div className="flex items-center gap-2">
                        <label className="flex cursor-not-allowed items-center gap-2 opacity-60">
                          <input className="h-4 w-4 cursor-not-allowed rounded border-[var(--surface-edge)] text-primary-500 focus:ring-primary-500"
                            type="checkbox"
                            disabled
                            checked={chkChecked(mixedScheduling.value, undefined, undefined)}
                            onChange={($event: any) => { mixedScheduling.value = chkNext(mixedScheduling.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                          <span className="text-sm font-medium surface-muted">{t('admin.accounts.mixedScheduling')}</span>
                        </label>
                        <HelpTooltip content={t('admin.accounts.mixedSchedulingTooltip')} widthClass="w-72" />
                      </div> : null}
                    {props.account?.platform === 'antigravity' ? <div className="mt-3 flex items-center gap-2">
                        <label className="flex cursor-pointer items-center gap-2">
                          <input className="h-4 w-4 rounded border-[var(--surface-edge)] text-primary-500 focus:ring-primary-500"
                            type="checkbox"
                            checked={chkChecked(allowOverages.value, undefined, undefined)}
                            onChange={($event: any) => { allowOverages.value = chkNext(allowOverages.value, undefined, $event.target.checked, undefined, undefined) as any }} />
                          <span className="text-sm font-medium surface-muted">{t('admin.accounts.allowOverages')}</span>
                        </label>
                        <HelpTooltip content={t('admin.accounts.allowOveragesTooltip')} widthClass="w-72" />
                      </div> : null}
                  </div>
                  <GroupSelector groups={selectableGroups.value}
                    platform={props.account?.platform}
                    mixedScheduling={mixedScheduling.value}
                    value={form.group_ids}
                    onChange={(v: any) => { form.group_ids = v }} />
                </form> : null}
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
  })()
}
