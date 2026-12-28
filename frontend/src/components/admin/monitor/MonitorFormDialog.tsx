/* eslint-disable @typescript-eslint/ban-ts-comment, react-hooks/rules-of-hooks, @typescript-eslint/no-explicit-any, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unused-vars */
// Ported 1:1 from frontend/src/components/admin/monitor/MonitorFormDialog.vue
import { useSetup, ref, reactive, computed, watch, useI18n, cls, vFor, toNumber } from '@/lib/vueCompat'
import { Fragment } from 'react'
import { supportsStreamProbe } from '@/constants/channelMonitor'
import { useAppStore } from '@/lib/vueCompatServices'
import { extractApiErrorMessage } from '@/utils/apiError'
import { adminAPI } from '@/api/admin'
import { keysAPI } from '@/api/keys'
import { userGroupsAPI } from '@/api/groups'
import type {
  BodyOverrideMode,
  ChannelMonitor,
  CreateParams,
  APIMode,
  CheckMode,
  Provider,
  UpdateParams,
} from '@/api/admin/channelMonitor'
import type { ChannelMonitorTemplate } from '@/api/admin/channelMonitorTemplate'
import type { ApiKey } from '@/types'
import { getPlatformTextClass } from '@/components/admin/channel/types'
import { useChannelMonitorFormat } from '@/composables/useChannelMonitorFormat'
import {
  PROVIDER_OPENAI,
  PROVIDER_ANTHROPIC,
  PROVIDER_GEMINI,
  PROVIDER_GROK,
  PROVIDER_ANTIGRAVITY,
  PROVIDER_KIMI,
  PROVIDER_ZHIPU,
  PROVIDER_DEEPSEEK,
  PROVIDER_MINIMAX,
  PROVIDER_STEPFUN,
  PROVIDER_OPENCODE_GO,
  PROVIDER_OLLAMA_CLOUD,
  API_MODE_CHAT_COMPLETIONS,
  API_MODE_RESPONSES,
  CHECK_MODE_PROBE,
  CHECK_MODE_QUOTA,
  CHECK_MODE_QUOTA_PROBE,
  DEFAULT_GROK_ENDPOINT,
  DEFAULT_GROK_MODEL,
  DEFAULT_KIMI_ENDPOINT,
  DEFAULT_ZHIPU_ENDPOINT,
  DEFAULT_DEEPSEEK_ENDPOINT,
  DEFAULT_MINIMAX_ENDPOINT,
  DEFAULT_OPENCODE_GO_ENDPOINT,
  DEFAULT_OLLAMA_CLOUD_ENDPOINT,
  DEFAULT_INTERVAL_SECONDS,
} from '@/constants/channelMonitor'
import { Dialog as BaseDialog } from '@/components/common/overlay'
import ProviderIcon from '@/components/user/monitor/ProviderIcon'
import { Select } from '@/components/common/Select'
import ModelTagInput from '@/components/admin/channel/ModelTagInput'
import { Toggle } from '@/components/common/Toggle'
import { DateTimePicker } from '@/components/common/DateTimePicker'
import MonitorAdvancedRequestConfig from '@/components/admin/monitor/MonitorAdvancedRequestConfig'
import MonitorKeyPickerDialog from '@/components/admin/monitor/MonitorKeyPickerDialog'

interface MonitorForm {
  name: string
  provider: Provider
  api_mode: APIMode
  check_mode: CheckMode
  account_id: number | null
  endpoint: string
  api_key: string
  primary_model: string
  extra_models: string[]
  group_name: string
  interval_seconds: number
  jitter_seconds: number
  enabled: boolean
  // 高级设置快照
  template_id: number | null
  extra_headers: Record<string, string>
  stream_probe: boolean
  body_override_mode: BodyOverrideMode
  body_override: Record<string, unknown> | null
}

interface ProviderOption {
  value: Provider
  label: string
}

interface CheckModeOption {
  value: CheckMode
  label: string
  hint: string
  disabled: boolean
}

interface LinkedAccount {
  id: number
  name: string
}

interface Props {
  show: boolean
  monitor: ChannelMonitor | null
  timezone?: string

  className?: string
  ref?: any
  [key: `on${string}`]: ((...args: any[]) => void) | undefined
}

export default function MonitorFormDialog(props: Props) {
  const $s = useSetup(function useSetupState(props: Props) {


    const emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }

    const { t } = useI18n()
    const appStore = useAppStore()
    const { providerPickerClass } = useChannelMonitorFormat()

    // System-configured default interval for new monitors. Falls back to the static
    // constant when public settings haven't loaded yet or store the legacy 0 value.
    const systemDefaultInterval = computed<number>(() => {
      const configured = appStore.cachedPublicSettings?.channel_monitor_default_interval_seconds
      return configured && configured > 0 ? configured : DEFAULT_INTERVAL_SECONDS
    })

    // editing is true when we have an existing monitor
    const editing = computed<ChannelMonitor | null>(() => props.monitor)

    const submitting = ref(false)
    const windowEnabled = ref(false)
    const windowStart = ref('')
    const windowEnd = ref('')

    // API key picker
    const showKeyPicker = ref(false)
    const myKeysLoading = ref(false)
    const myActiveKeys = ref<ApiKey[]>([])
    const userGroupRates = ref<Record<number, number>>({})

    const form = reactive<MonitorForm>({
      name: '',
      provider: PROVIDER_ANTHROPIC,
      api_mode: API_MODE_CHAT_COMPLETIONS,
      check_mode: CHECK_MODE_PROBE,
      account_id: null,
      endpoint: '',
      api_key: '',
      primary_model: '',
      extra_models: [],
      group_name: '',
      interval_seconds: systemDefaultInterval.value,
      jitter_seconds: 0,
      enabled: true,
      template_id: null,
      extra_headers: {},
      stream_probe: false,
      body_override_mode: 'off',
      body_override: null,
    })

    // quota / quota_probe 需要关联账号；probe / quota_probe 需要探活字段。
    const usesQuotaMode = computed(() => form.check_mode !== CHECK_MODE_PROBE)
    const usesProbePart = computed(() => form.check_mode !== CHECK_MODE_QUOTA)

    // jitter 上限与后端校验一致：interval - jitter 不得低于最小检测间隔 15 秒。
    const maxJitterSeconds = computed<number>(() => Math.max(0, (form.interval_seconds || 0) - 15))

    let suppressFormWatchers = false

    // 可用模板列表（进入 dialog 时一次性拉取 cache；按 provider / api mode 过滤）。
    const templatesCache = ref<ChannelMonitorTemplate[]>([])
    const templatesLoading = ref(false)

    const templateOptions = computed(() => {
      const items = templatesCache.value.filter((t) => {
        if (t.provider !== form.provider) return false
        if (form.provider !== PROVIDER_OPENAI) return true
        return normalizeAPIMode(t.api_mode) === form.api_mode
      })
      return [
        { value: '', label: t('admin.channelMonitor.templateField.none') },
        ...items.map((t) => ({ value: String(t.id), label: templateOptionLabel(t) })),
      ]
    })

    async function loadTemplates() {
      if (templatesCache.value.length > 0) return
      templatesLoading.value = true
      try {
        const { items } = await adminAPI.channelMonitorTemplate.list()
        templatesCache.value = items
      } catch (err: unknown) {
        // 模板拉取失败不阻塞监控表单，用户可以不选模板
        console.warn('load monitor templates failed', err)
      } finally {
        templatesLoading.value = false
      }
    }

    // 模板下拉绑定：value 是 string（Select 组件约束），需要与 number | null 互转。
    const templateSelectValue = computed<string>({
      get: () => (form.template_id == null ? '' : String(form.template_id)),
      set: (raw: string) => {
        if (raw === '') {
          form.template_id = null
          return
        }
        const id = Number(raw)
        if (!Number.isFinite(id)) return
        form.template_id = id
        // 应用模板 = 拷贝快照
        const tpl = templatesCache.value.find((t) => t.id === id)
        if (tpl) {
          suppressFormWatchers = true
          form.api_mode = normalizeAPIMode(tpl.api_mode)
          form.template_id = id
          form.extra_headers = { ...(tpl.extra_headers || {}) }
          form.stream_probe = tpl.stream_probe ?? false
          form.body_override_mode = tpl.body_override_mode
          form.body_override = tpl.body_override ? { ...tpl.body_override } : null
          queueMicrotask(() => { suppressFormWatchers = false })
        }
      },
    })

    const apiModeOptions = computed<{ value: APIMode; label: string; hint: string }[]>(() => [
      {
        value: API_MODE_CHAT_COMPLETIONS,
        label: t('admin.channelMonitor.form.apiModeChatCompletions'),
        hint: t('admin.channelMonitor.form.apiModeChatCompletionsHint'),
      },
      {
        value: API_MODE_RESPONSES,
        label: t('admin.channelMonitor.form.apiModeResponses'),
        hint: t('admin.channelMonitor.form.apiModeResponsesHint'),
      },
    ])

    function normalizeAPIMode(mode: APIMode | undefined | null): APIMode {
      return mode === API_MODE_RESPONSES ? API_MODE_RESPONSES : API_MODE_CHAT_COMPLETIONS
    }

    function templateOptionLabel(tpl: ChannelMonitorTemplate): string {
      if (tpl.provider !== PROVIDER_OPENAI) return tpl.name
      const labelKey = normalizeAPIMode(tpl.api_mode) === API_MODE_RESPONSES
        ? 'admin.channelMonitor.form.apiModeResponses'
        : 'admin.channelMonitor.form.apiModeChatCompletions'
      return `${tpl.name} · ${t(labelKey)}`
    }

    function clearRequestSnapshot() {
      form.template_id = null
      form.extra_headers = {}
      form.stream_probe = false
      form.body_override_mode = 'off'
      form.body_override = null
    }

    const providerOptions = computed<ProviderOption[]>(() => [
      { value: PROVIDER_ANTHROPIC, label: t('monitorCommon.providers.anthropic') },
      { value: PROVIDER_OPENAI, label: t('monitorCommon.providers.openai') },
      { value: PROVIDER_GEMINI, label: t('monitorCommon.providers.gemini') },
      { value: PROVIDER_GROK, label: t('monitorCommon.providers.grok') },
      { value: PROVIDER_ANTIGRAVITY, label: t('monitorCommon.providers.antigravity') },
      { value: PROVIDER_KIMI, label: t('monitorCommon.providers.kimi') },
      { value: PROVIDER_ZHIPU, label: t('monitorCommon.providers.zhipu') },
      { value: PROVIDER_DEEPSEEK, label: t('monitorCommon.providers.deepseek') },
      { value: PROVIDER_MINIMAX, label: t('monitorCommon.providers.minimax') },
      { value: PROVIDER_STEPFUN, label: t('monitorCommon.providers.stepfun') },
      { value: PROVIDER_OPENCODE_GO, label: t('monitorCommon.providers.opencode_go') },
      { value: PROVIDER_OLLAMA_CLOUD, label: t('monitorCommon.providers.ollama_cloud') },
    ])

    // 国产 provider 预填的官方 endpoint（仅探活侧；配额模式 endpoint 可留空）。
    const PROVIDER_DEFAULT_ENDPOINTS: Partial<Record<Provider, string>> = {
      [PROVIDER_KIMI]: DEFAULT_KIMI_ENDPOINT,
      [PROVIDER_ZHIPU]: DEFAULT_ZHIPU_ENDPOINT,
      [PROVIDER_DEEPSEEK]: DEFAULT_DEEPSEEK_ENDPOINT,
      [PROVIDER_MINIMAX]: DEFAULT_MINIMAX_ENDPOINT,
      [PROVIDER_STEPFUN]: 'https://api.stepfun.com/v1',
      [PROVIDER_OPENCODE_GO]: DEFAULT_OPENCODE_GO_ENDPOINT,
      [PROVIDER_OLLAMA_CLOUD]: DEFAULT_OLLAMA_CLOUD_ENDPOINT,
    }

    const checkModeOptions = computed<CheckModeOption[]>(() => [
      {
        value: CHECK_MODE_PROBE,
        label: t('admin.channelMonitor.form.checkModeProbe'),
        hint: t('admin.channelMonitor.form.checkModeProbeHint'),
        // antigravity 无探活 adapter，仅配额模式。
        disabled: form.provider === PROVIDER_ANTIGRAVITY,
      },
      {
        value: CHECK_MODE_QUOTA,
        label: t('admin.channelMonitor.form.checkModeQuota'),
        hint: t('admin.channelMonitor.form.checkModeQuotaHint'),
        disabled: false,
      },
      {
        value: CHECK_MODE_QUOTA_PROBE,
        label: t('admin.channelMonitor.form.checkModeQuotaProbe'),
        hint: t('admin.channelMonitor.form.checkModeQuotaProbeHint'),
        // antigravity 无探活 adapter，只支持配额模式。
        disabled: form.provider === PROVIDER_ANTIGRAVITY,
      },
    ])

    function selectCheckMode(mode: CheckMode) {
      if (checkModeOptions.value.find((opt) => opt.value === mode)?.disabled) return
      form.check_mode = mode
      if (!usesQuotaMode.value) form.account_id = null
    }

    // --- 关联账号选择器 ---

    const linkedAccounts = ref<LinkedAccount[]>([])
    const accountsLoading = ref(false)
    // 当前搜索词（用于空态文案区分「平台无账号」与「搜索无命中」）。
    const accountSearchQuery = ref('')
    // 已绑定账号回填失败（getById 失败或平台失配）时提示用户重新选择。
    const accountHydrationFailed = ref(false)
    // 固定选项：已绑定/已选中但不在当前结果页里的账号，保证搜索后 label 仍可见。
    const pinnedAccount = ref<LinkedAccount | null>(null)
    let accountSearchSeq = 0
    let accountSearchAbort: AbortController | null = null
    const hydrationAttempted = new Set<number>()

    const accountOptions = computed(() => {
      const opts = linkedAccounts.value.map((a) => ({
        value: String(a.id),
        label: `${a.name} (#${a.id})`,
      }))
      const pinned = pinnedAccount.value
      if (pinned && !linkedAccounts.value.some((a) => a.id === pinned.id)) {
        opts.unshift({ value: String(pinned.id), label: `${pinned.name} (#${pinned.id})` })
      }
      return opts
    })

    // Select 组件绑定 string，与 number | null 互转。
    const accountSelectValue = computed<string>({
      get: () => (form.account_id == null ? '' : String(form.account_id)),
      set: (raw: string) => {
        if (raw === '') {
          form.account_id = null
          pinnedAccount.value = null
          accountHydrationFailed.value = false
          return
        }
        const id = Number(raw)
        if (Number.isFinite(id)) {
          form.account_id = id
          pinnedAccount.value = linkedAccounts.value.find((a) => a.id === id) ?? pinnedAccount.value
        }
      },
    })

    // 服务端搜索当前 provider 平台的账号（支持关键字，避免大分页截断取不齐）。
    // seq + abort 防止快速切换 provider / 连续输入时乱序响应覆盖新结果。
    // 失败不阻塞表单：下拉为空 + 空态提示。
    async function loadLinkedAccounts(search = '') {
      if (!usesQuotaMode.value || !props.show) return
      accountSearchQuery.value = search
      const seq = ++accountSearchSeq
      accountSearchAbort?.abort()
      const controller = new AbortController()
      accountSearchAbort = controller
      accountsLoading.value = true
      try {
        const res = await adminAPI.accounts.list(
          1,
          50,
          { platform: form.provider, ...(search ? { search } : {}) },
          { signal: controller.signal },
        )
        if (seq !== accountSearchSeq) return
        linkedAccounts.value = (res.items || []).map((a) => ({ id: a.id, name: a.name }))
        await ensureSelectedAccountHydrated()
      } catch (err: unknown) {
        if (controller.signal.aborted) return
        console.warn('load linked accounts failed', err)
        if (!search) linkedAccounts.value = []
      } finally {
        if (seq === accountSearchSeq) accountsLoading.value = false
      }
    }

    // 编辑已有 quota 监控时，已绑定账号可能不在搜索结果第一页：用 getById
    // 回填为固定选项，绑定不因分页截断而丢失。仅当账号确实无法加载或平台
    // 失配时才清空绑定（带可见提示），否则绑定只在用户显式切换 provider 时清空。
    async function ensureSelectedAccountHydrated() {
      const id = form.account_id
      if (id == null || !usesQuotaMode.value) return
      if (linkedAccounts.value.some((a) => a.id === id) || pinnedAccount.value?.id === id) return
      if (hydrationAttempted.has(id)) return
      hydrationAttempted.add(id)
      try {
        const account = await adminAPI.accounts.getById(id)
        if (form.account_id !== id) return
        if (String(account.platform) !== form.provider) {
          form.account_id = null
          pinnedAccount.value = null
          accountHydrationFailed.value = true
          return
        }
        pinnedAccount.value = { id: account.id, name: account.name }
      } catch {
        if (form.account_id === id) {
          form.account_id = null
          pinnedAccount.value = null
          accountHydrationFailed.value = true
        }
      }
    }

    function onAccountSearch(query: string) {
      void loadLinkedAccounts(query)
    }

    watch(
      () => [props.show, form.provider, form.check_mode] as const,
      ([show, provider], prev) => {
        const [prevShow, prevProvider] = prev ?? []
        if (!show) {
          accountSearchAbort?.abort()
          return
        }
        // 弹窗重开 / provider 真正变化时重置回填状态（check_mode 变化不重置，
        // 避免 probe↔quota 切换时无谓地重拉列表）。
        if (show !== prevShow || provider !== prevProvider) {
          hydrationAttempted.clear()
          accountHydrationFailed.value = false
          pinnedAccount.value = null
        }
        void loadLinkedAccounts()
      },
      { immediate: true },
    )

    function selectProvider(provider: Provider) {
      if (form.provider === provider) return
      const previousProvider = form.provider
      const clearGrokEndpoint =
        previousProvider === PROVIDER_GROK && form.endpoint === DEFAULT_GROK_ENDPOINT
      const clearGrokModel =
        previousProvider === PROVIDER_GROK && form.primary_model === DEFAULT_GROK_MODEL
      const clearPrevDefaultEndpoint =
        !!PROVIDER_DEFAULT_ENDPOINTS[previousProvider] && form.endpoint === PROVIDER_DEFAULT_ENDPOINTS[previousProvider]
      form.provider = provider
      // 关联账号与平台绑定：切换 provider 时显式清空（这是唯一主动清空的入口）。
      form.account_id = null
      pinnedAccount.value = null
      accountHydrationFailed.value = false
      // antigravity 仅配额模式：切到它时强制 quota（checkModeOptions 同步禁用其余项）。
      if (provider === PROVIDER_ANTIGRAVITY && form.check_mode !== CHECK_MODE_QUOTA) {
        form.check_mode = CHECK_MODE_QUOTA
      }
      // 对称还原：从 antigravity 切走时撤掉强制 quota，否则编辑存量 antigravity
      // 监控换平台后仍停留在 quota（目标平台未必支持），update 会携带残留配置。
      // 同步清掉 quota 占位模型（loadFromMonitor 回填的 'quota'），否则切回
      // probe 后拿 'quota' 当探活模型（与离开 grok 清 DEFAULT_GROK_MODEL 同理）。
      if (previousProvider === PROVIDER_ANTIGRAVITY && form.check_mode === CHECK_MODE_QUOTA) {
        form.check_mode = CHECK_MODE_PROBE
        if (form.primary_model.trim() === 'quota') form.primary_model = ''
      }
      if (provider === PROVIDER_GROK) {
        if (!form.endpoint.trim()) form.endpoint = DEFAULT_GROK_ENDPOINT
        if (!form.primary_model.trim()) form.primary_model = DEFAULT_GROK_MODEL
        return
      }
      if (clearGrokEndpoint || clearPrevDefaultEndpoint) form.endpoint = ''
      if (clearGrokModel) form.primary_model = ''
      const defaultEndpoint = PROVIDER_DEFAULT_ENDPOINTS[provider]
      if (defaultEndpoint && !form.endpoint.trim()) form.endpoint = defaultEndpoint
    }

    // Clear api_key whenever provider changes to avoid cross-provider key mismatch.
    // Editing mode loads api_key='' via loadFromMonitor and only sets it on user
    // typing, so clearing on provider change is always a safe no-op until the user
    // picks a new key.
    // 同时清空 template_id（模板有 provider 归属，跨平台不通用）。
    watch(() => form.provider, () => {
      if (suppressFormWatchers) return
      form.api_key = ''
      if (form.provider !== PROVIDER_OPENAI) {
        form.api_mode = API_MODE_CHAT_COMPLETIONS
      }
      clearRequestSnapshot()
    }, { flush: 'sync' })

    watch(() => form.api_mode, () => {
      if (suppressFormWatchers) return
      if (form.provider === PROVIDER_OPENAI) {
        clearRequestSnapshot()
      }
    }, { flush: 'sync' })

    watch(() => form.check_mode, (mode) => {
      if (mode === CHECK_MODE_QUOTA) form.stream_probe = false
    })

    function resetForm() {
      suppressFormWatchers = true
      form.name = ''
      form.provider = PROVIDER_ANTHROPIC
      form.api_mode = API_MODE_CHAT_COMPLETIONS
      form.check_mode = CHECK_MODE_PROBE
      form.account_id = null
      pinnedAccount.value = null
      accountHydrationFailed.value = false
      form.endpoint = ''
      form.api_key = ''
      form.primary_model = ''
      form.extra_models = []
      form.group_name = ''
      form.interval_seconds = systemDefaultInterval.value
      form.jitter_seconds = 0
      form.enabled = true
      form.template_id = null
      form.extra_headers = {}
      form.stream_probe = false
      form.body_override_mode = 'off'
      form.body_override = null
      queueMicrotask(() => { suppressFormWatchers = false })
    }

    function loadFromMonitor(m: ChannelMonitor) {
      suppressFormWatchers = true
      form.name = m.name
      form.provider = m.provider
      form.api_mode = normalizeAPIMode(m.api_mode)
      form.check_mode = m.check_mode || CHECK_MODE_PROBE
      form.account_id = m.account_id ?? null
      form.endpoint = m.endpoint
      form.api_key = ''
      form.primary_model = m.primary_model
      form.extra_models = [...(m.extra_models || [])]
      form.group_name = m.group_name || ''
      form.interval_seconds = m.interval_seconds || systemDefaultInterval.value
      form.jitter_seconds = m.jitter_seconds || 0
      form.enabled = m.enabled
      form.template_id = m.template_id ?? null
      form.extra_headers = { ...(m.extra_headers || {}) }
      form.stream_probe = m.stream_probe ?? false
      form.body_override_mode = m.body_override_mode || 'off'
      form.body_override = m.body_override ? { ...m.body_override } : null
      queueMicrotask(() => { suppressFormWatchers = false })
    }

    // Re-sync form whenever the dialog is opened or the target monitor changes.
    // 同时拉取模板列表（cache 过的话一次性返回）。
    watch(
      () => [props.show, props.monitor] as const,
      ([show, m]) => {
        if (!show) return
        windowEnabled.value = !!m?.daily_window
        const [start, end] = (m?.daily_window || '08:00-18:00').split('-')
        windowStart.value = start ?? ''
        windowEnd.value = end ?? ''
        void loadTemplates()
        if (m) loadFromMonitor(m)
        else resetForm()
      },
      { immediate: true },
    )

    function useCurrentDomain() {
      form.endpoint = window.location.origin
    }

    async function openMyKeyPicker() {
      showKeyPicker.value = true
      if (myActiveKeys.value.length > 0) return
      myKeysLoading.value = true
      try {
        const [res, rates] = await Promise.all([
          keysAPI.list(1, 100, { status: 'active' }),
          userGroupsAPI.getUserGroupRates(),
        ])
        const items = res.items || []
        const now = Date.now()
        myActiveKeys.value = items.filter(k => {
          if (k.status !== 'active') return false
          if (!k.expires_at) return true
          return new Date(k.expires_at).getTime() > now
        })
        userGroupRates.value = rates
      } catch (err: unknown) {
        appStore.showError(extractApiErrorMessage(err, t('admin.channelMonitor.form.noActiveKey')))
      } finally {
        myKeysLoading.value = false
      }
    }

    function pickMyKey(k: ApiKey) {
      form.api_key = k.key
      showKeyPicker.value = false
    }

    function buildPayload(): CreateParams {
      return {
        name: form.name.trim(),
        provider: form.provider,
        api_mode: form.provider === PROVIDER_OPENAI ? form.api_mode : API_MODE_CHAT_COMPLETIONS,
        check_mode: form.check_mode,
        account_id: usesQuotaMode.value ? form.account_id : null,
        endpoint: usesProbePart.value ? form.endpoint.trim() : '',
        api_key: usesProbePart.value ? form.api_key.trim() : '',
        primary_model: usesProbePart.value ? form.primary_model.trim() : 'quota',
        extra_models: usesProbePart.value ? form.extra_models : [],
        group_name: form.group_name.trim(),
        enabled: form.enabled,
        interval_seconds: form.interval_seconds,
        jitter_seconds: form.jitter_seconds || 0,
        daily_window: windowEnabled.value ? `${windowStart.value}-${windowEnd.value}` : '',
        template_id: usesProbePart.value ? form.template_id : null,
        extra_headers: form.extra_headers,
        stream_probe: form.stream_probe && supportsStreamProbe(form.provider) && usesProbePart.value,
        body_override_mode: form.body_override_mode,
        body_override: form.body_override,
      }
    }

    async function handleSubmit() {
      if (submitting.value) return
      if (windowEnabled.value && (!windowStart.value || !windowEnd.value || windowStart.value === windowEnd.value)) {
        appStore.showError(t('admin.channelMonitor.form.invalidWindow'))
        return
      }
      if (!form.name.trim()) {
        appStore.showError(t('admin.channelMonitor.nameRequired'))
        return
      }
      if (usesQuotaMode.value && form.account_id == null) {
        appStore.showError(t('admin.channelMonitor.linkedAccountRequired'))
        return
      }
      if (usesProbePart.value && !form.primary_model.trim()) {
        appStore.showError(t('admin.channelMonitor.primaryModelRequired'))
        return
      }

      submitting.value = true
      try {
        const target = editing.value
        if (target) {
          const { api_key, ...rest } = buildPayload()
          const req: UpdateParams = { ...rest }
          // Only send api_key if user typed a new value
          if (api_key) req.api_key = api_key
          // template_id=null 用 clear_template=true 明确告诉后端清空（pointer 语义）
          if (usesProbePart.value && form.template_id == null) {
            req.clear_template = true
            delete req.template_id
          }
          // account_id 同理：probe 模式不带账号，update 发 0 显式解绑存量关联
          // （后端 0=清空、null=不动）。仅 update——create 发 0 会落 &0 触发 FK 违约。
          if (!usesQuotaMode.value) req.account_id = 0
          await adminAPI.channelMonitor.update(target.id, req)
          appStore.showSuccess(t('admin.channelMonitor.updateSuccess'))
        } else {
          await adminAPI.channelMonitor.create(buildPayload())
          appStore.showSuccess(t('admin.channelMonitor.createSuccess'))
        }
        emit('saved')
        emit('close')
      } catch (err: unknown) {
        appStore.showError(extractApiErrorMessage(err, t('common.error')))
      } finally {
        submitting.value = false
      }
    }

    return { t, handleSubmit, form, selectCheckMode, providerPickerClass, selectProvider, onAccountSearch, useCurrentDomain, openMyKeyPicker, pickMyKey, editing, submitting, windowEnabled, windowStart, windowEnd, checkModeOptions, providerOptions, accountOptions, accountsLoading, accountSelectValue, accountHydrationFailed, accountSearchQuery, usesQuotaMode, apiModeOptions, usesProbePart, maxJitterSeconds, templateOptions, templateSelectValue, showKeyPicker, myKeysLoading, myActiveKeys, userGroupRates }
  }, props)
  const { t, handleSubmit, form, selectCheckMode, providerPickerClass, selectProvider, onAccountSearch, useCurrentDomain, openMyKeyPicker, pickMyKey, editing, submitting, windowEnabled, windowStart, windowEnd, checkModeOptions, providerOptions, accountOptions, accountsLoading, accountSelectValue, accountHydrationFailed, accountSearchQuery, usesQuotaMode, apiModeOptions, usesProbePart, maxJitterSeconds, templateOptions, templateSelectValue, showKeyPicker, myKeysLoading, myActiveKeys, userGroupRates } = $s
  const $emit = (event: string, ...args: any[]) => { const handler = (props as any)['on' + event.replace(/[:-]+(.)?/g, (_m: string, c?: string) => (c || '').toUpperCase()).replace(/^./, (c: string) => c.toUpperCase())]; if (typeof handler === 'function') handler(...args) }
  return (
    <>
      <BaseDialog open={props.show}
              title={editing.value ? t('admin.channelMonitor.editTitle') : t('admin.channelMonitor.createTitle')}
              width="wide"
              onClose={() => $emit('close')}
              footer={<Fragment><div className="flex justify-end gap-3">
                  <button className="btn btn-secondary" onClick={() => $emit('close')} type="button">{t('common.cancel')}</button>
                  <button className="btn btn-primary" type="submit" form="channel-monitor-form" disabled={submitting.value}>
                    {submitting.value
                  ? t('common.submitting')
                  : editing.value ? t('common.update') : t('common.create')}
                  </button>
                </div></Fragment>}>
              <form className="space-y-5"
                id="channel-monitor-form"
                onSubmit={($event: any) => { $event.preventDefault(); handleSubmit() }}>
                <div>
                  <label className="input-label">{t('admin.channelMonitor.form.name')}{" "}<span className="text-red-500">*</span></label>
                  <input className="input"
                    type="text"
                    required
                    placeholder={t('admin.channelMonitor.form.namePlaceholder')}
                    value={form.name ?? ''}
                    onChange={($event: any) => { form.name = $event.target.value }} />
                </div>
                <div>
                  <label className="input-label">{t('admin.channelMonitor.form.checkMode')}</label>
                  <div className="segmented-control w-full"
                    role="group"
                    aria-label={t('admin.channelMonitor.form.checkMode')}
                    data-testid="monitor-check-mode">
                    {vFor(checkModeOptions.value, (opt) => (<button className="segmented-option basis-40"
                        type="button"
                        data-testid={`monitor-check-mode-${opt.value}`}
                        aria-pressed={form.check_mode === opt.value}
                        disabled={opt.disabled}
                        onClick={() => selectCheckMode(opt.value)}
                        key={opt.value}>
                        <span className="min-w-0 text-left">
                          <span className="block font-semibold">{opt.label}</span>
                          <span className="mt-0.5 block text-xs opacity-80">{opt.hint}</span>
                        </span>
                      </button>))}
                  </div>
                </div>
                <div>
                  <label className="input-label">{t('admin.channelMonitor.form.provider')}{" "}<span className="text-red-500">*</span></label>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {vFor(providerOptions.value, (opt) => (<button className={cls("flex items-center justify-center gap-2 rounded-lg border-2 px-3 py-2.5 text-sm font-medium transition-colors surface-control", providerPickerClass(opt.value, form.provider === opt.value))}
                        type="button"
                        data-testid={`monitor-provider-${opt.value}`}
                        aria-pressed={form.provider === opt.value}
                        onClick={() => selectProvider(opt.value)}
                        key={opt.value}><ProviderIcon provider={opt.value} size={18} /><span>{opt.label}</span></button>))}
                  </div>
                </div>
                {usesQuotaMode.value ? <div>
                    <label className="input-label">{t('admin.channelMonitor.form.linkedAccount')}{" "}<span className="text-red-500">*</span></label>
                    <div data-testid="monitor-linked-account">
                      <Select options={accountOptions.value}
                        placeholder={t('admin.channelMonitor.form.linkedAccountPlaceholder')}
                        remote
                        loading={accountsLoading.value}
                        onSearch={onAccountSearch}
                        value={accountSelectValue.value}
                        onChange={(v: any) => { accountSelectValue.value = v }} />
                    </div>
                    <p className="mt-1 text-xs surface-muted">{t('admin.channelMonitor.form.linkedAccountHint')}</p>
                    {form.provider === PROVIDER_OPENAI ? <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">{t('admin.channelMonitor.form.openAIQuotaProbeHint')}</p> : null}
                    {accountHydrationFailed.value ? <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">{t('admin.channelMonitor.form.linkedAccountMissing')}</p> : null}
                    {accountOptions.value.length === 0 && !accountsLoading.value && !accountSearchQuery.value ? <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">{t('admin.channelMonitor.form.linkedAccountEmpty')}</p> : null}
                  </div> : null}
                {form.provider === PROVIDER_OPENAI && usesProbePart.value ? <div className="rounded-lg border border-blue-100 bg-blue-50/50 p-3 dark:border-blue-500/20 dark:bg-blue-500/10">
                    <label className="input-label">{t('admin.channelMonitor.form.apiMode')}</label>
                    <div className="segmented-control w-full" role="group" aria-label={t('admin.channelMonitor.form.apiMode')}>
                      {vFor(apiModeOptions.value, (opt) => (<button className="segmented-option basis-40"
                          type="button"
                          aria-pressed={form.api_mode === opt.value}
                          onClick={() => form.api_mode = opt.value}
                          key={opt.value}>
                          <span className="min-w-0 text-left">
                            <span className="block font-semibold">{opt.label}</span>
                            <span className="mt-0.5 block text-xs opacity-80">{opt.hint}</span>
                          </span>
                        </button>))}
                    </div>
                  </div> : null}
                {usesProbePart.value ? <div>
                    <label className="input-label">{t('admin.channelMonitor.form.endpoint')}{" "}<span className="text-red-500">*</span></label>
                    <div className="flex gap-2">
                      <input className="input flex-1"
                        data-testid="monitor-endpoint"
                        type="text"
                        required
                        placeholder={t('admin.channelMonitor.form.endpointPlaceholder')}
                        value={form.endpoint ?? ''}
                        onChange={($event: any) => { form.endpoint = $event.target.value }} />
                      <button className="btn btn-secondary whitespace-nowrap" type="button" onClick={useCurrentDomain}>{t('admin.channelMonitor.form.useCurrentDomain')}</button>
                    </div>
                  </div> : null}
                {usesProbePart.value ? <div>
                    <label className="input-label">
                      {t('admin.channelMonitor.form.apiKey')}
                      {!editing.value ? <span className="text-red-500">{" *"}</span> : null}
                    </label>
                    <div className="flex gap-2">
                      <input className="input flex-1"
                        type="password"
                        required={!editing.value}
                        placeholder={editing.value ? t('admin.channelMonitor.form.apiKeyEditPlaceholder') : t('admin.channelMonitor.form.apiKeyPlaceholder')}
                        value={form.api_key ?? ''}
                        onChange={($event: any) => { form.api_key = $event.target.value }} />
                      <button className="btn btn-secondary whitespace-nowrap" type="button" onClick={openMyKeyPicker}>{t('admin.channelMonitor.form.useMyKey')}</button>
                    </div>
                    {editing.value && editing.value.api_key_masked ? <p className="mt-1 text-xs surface-muted">{editing.value.api_key_masked}</p> : null}
                  </div> : null}
                {usesProbePart.value ? <div>
                    <label className="input-label">{t('admin.channelMonitor.form.primaryModel')}{" "}<span className="text-red-500">*</span></label>
                    <input className={cls("input font-medium", getPlatformTextClass(form.provider))}
                      data-testid="monitor-primary-model"
                      type="text"
                      required
                      placeholder={t('admin.channelMonitor.form.primaryModelPlaceholder')}
                      value={form.primary_model ?? ''}
                      onChange={($event: any) => { form.primary_model = $event.target.value }} />
                  </div> : null}
                {usesProbePart.value ? <div>
                    <label className="input-label">{t('admin.channelMonitor.form.extraModels')}</label>
                    <ModelTagInput models={form.extra_models}
                      platform={form.provider}
                      placeholder={t('admin.channelMonitor.form.extraModelsPlaceholder')}
                      onUpdateModels={($event: any) => form.extra_models = $event} />
                  </div> : null}
                <div>
                  <label className="input-label">{t('admin.channelMonitor.form.groupName')}</label>
                  <input className="input"
                    type="text"
                    placeholder={t('admin.channelMonitor.form.groupNamePlaceholder')}
                    value={form.group_name ?? ''}
                    onChange={($event: any) => { form.group_name = $event.target.value }} />
                </div>
                <div>
                  <label className="input-label">
                    {t('admin.channelMonitor.form.intervalSeconds')}
                    {" "}
                    <span className="text-red-500">*</span>
                  </label>
                  <input className="input"
                    type="number"
                    min="15"
                    max="3600"
                    required
                    value={form.interval_seconds ?? ''}
                    onChange={($event: any) => { form.interval_seconds = toNumber($event.target.value) }} />
                  <p className="mt-1 text-xs surface-muted">{t('admin.channelMonitor.form.intervalSecondsHint')}</p>
                </div>
                <div>
                  <label className="input-label">{t('admin.channelMonitor.form.jitterSeconds')}</label>
                  <input className="input"
                    type="number"
                    min="0"
                    max={maxJitterSeconds.value}
                    value={form.jitter_seconds ?? ''}
                    onChange={($event: any) => { form.jitter_seconds = toNumber($event.target.value) }} />
                  <p className="mt-1 text-xs surface-muted">{t('admin.channelMonitor.form.jitterSecondsHint')}</p>
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="monitor-window" className="input-label mb-0">{t('admin.channelMonitor.form.dailyWindow')}</label>
                    <Toggle id="monitor-window" modelValue={windowEnabled.value} onChange={(v: any) => { windowEnabled.value = v }} />
                  </div>
                  {windowEnabled.value ? <div className="mt-2 grid grid-cols-2 gap-3">
                    <div>
                      <label className="input-label">{t('admin.channelMonitor.form.windowStart')}</label>
                      <DateTimePicker value={windowStart.value} onChange={(v: any) => { windowStart.value = v }} type="time" required className="input" aria-label={t('admin.channelMonitor.form.windowStart')} />
                    </div>
                    <div>
                      <label className="input-label">{t('admin.channelMonitor.form.windowEnd')}</label>
                      <DateTimePicker value={windowEnd.value} onChange={(v: any) => { windowEnd.value = v }} type="time" required className="input" aria-label={t('admin.channelMonitor.form.windowEnd')} />
                    </div>
                  </div> : null}
                  <p className="mt-1 text-xs surface-muted">
                    {t(windowEnabled.value ? 'admin.channelMonitor.form.windowHint' : 'admin.channelMonitor.form.allDay')}
                    {windowEnabled.value && props.timezone ? <span> ({props.timezone})</span> : null}
                  </p>
                </div>
                <div className="flex items-center justify-between">
                  <label className="input-label mb-0">{t('admin.channelMonitor.form.enabled')}</label>
                  <Toggle modelValue={form.enabled} onChange={(v: any) => { form.enabled = v }} />
                </div>
                {usesProbePart.value ? <details className="surface-subcard p-3">
                    <summary className="cursor-pointer text-sm font-medium surface-muted">{t('admin.channelMonitor.advanced.section')}</summary>
                    <p className="mt-1 text-xs surface-muted">{t('admin.channelMonitor.advanced.sectionHint')}</p>
                    <div className="mt-4 space-y-4">
                      <div>
                        <label className="input-label">{t('admin.channelMonitor.templateField.label')}</label>
                        <Select options={templateOptions.value}
                          placeholder={t('admin.channelMonitor.templateField.placeholder')}
                          value={templateSelectValue.value}
                          onChange={(v: any) => { templateSelectValue.value = v }} />
                        <p className="mt-1 text-xs surface-muted">{t('admin.channelMonitor.templateField.applyHint')}</p>
                      </div>
                      <MonitorAdvancedRequestConfig provider={form.provider}
                        apiMode={form.api_mode}
                        extraHeaders={form.extra_headers}
                        bodyOverrideMode={form.body_override_mode}
                        bodyOverride={form.body_override}
                        onUpdateExtraHeaders={($event: any) => form.extra_headers = $event}
                        onUpdateBodyOverrideMode={($event: any) => form.body_override_mode = $event}
                        onUpdateBodyOverride={($event: any) => form.body_override = $event}
                        streamProbe={form.stream_probe}
                        onUpdateStreamProbe={(v: any) => { form.stream_probe = v }} />
                    </div>
                  </details> : null}
              </form>
            </BaseDialog>
      <MonitorKeyPickerDialog show={showKeyPicker.value}
              loading={myKeysLoading.value}
              keys={myActiveKeys.value}
              provider={form.provider}
              userGroupRates={userGroupRates.value}
              onClose={() => showKeyPicker.value = false}
              onPick={pickMyKey} />
    </>
  )
}
